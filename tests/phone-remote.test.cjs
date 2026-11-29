const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { request } = require('node:https');
const { createServer } = require('node:net');
const { networkInterfaces } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { IntegrationServer } = require('../app/api.cjs');
const { Presentation, Store } = require('../app/core.cjs');
const { PhoneRemote } = require('../app/phone-remote.cjs');

function workspace(t, options) {
  const store = new Store(':memory:');
  const presentation = new Presentation();
  const api = new IntegrationServer({ store, presentation, displays: () => [], changes: new EventEmitter(), ...options });
  t.after(async () => { await api.stop(); store.close(); });
  return { api, presentation, store };
}

async function freePort(host) {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

// Only the tests trust this fixture certificate and key. They are excluded from packaged apps.
const servername = 'ilumin8-remote.invalid';
const certificate = join(__dirname, 'fixtures', 'phone-remote-test-cert.pem');
const key = join(__dirname, 'fixtures', 'phone-remote-test-key.pem');

function secureClient(host, origin) {
  const endpoint = new URL(origin);
  const ca = readFileSync(certificate);
  return (path, { data, token, headers, method = data ? 'POST' : 'GET' } = {}) => new Promise((resolve, reject) => {
    const req = request({
      hostname: host, port: endpoint.port, servername, ca, path, method,
      headers: {
        Host: endpoint.host, ...(data && { 'Content-Type': 'application/json' }),
        ...(data && path.startsWith('/remote/') && { Origin: origin }),
        ...(token && { Authorization: 'Bearer ' + token }), ...headers
      }
    }, res => {
      const chunks = [];
      res.on('data', data => chunks.push(data));
      res.once('error', reject);
      res.once('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        const parsed = res.headers['content-type']?.startsWith('application/json') ? JSON.parse(text) : text;
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.once('error', reject);
    req.end(data && JSON.stringify(data));
  });
}

test('phone pairing is off by default and remains unavailable over localhost HTTP', async t => {
  const { api } = workspace(t);
  assert.deepEqual(api.phoneStatus(), { enabled: false, paired: 0, requiresProfile: false, inviteExpiresAt: null, approvalRequests: [], participants: [] });
  assert.throws(() => api.phoneInvite(), /network access with TLS/);
  const { url } = await api.start({ mode: 'local', port: 0 });
  assert.deepEqual(api.phoneStatus(), { enabled: false, paired: 0, requiresProfile: false, inviteExpiresAt: null, approvalRequests: [], participants: [] });
  assert.equal((await fetch(url + '/remote')).status, 404);
  assert.equal((await fetch(url + '/remote/pair', { method: 'POST' })).status, 404);
});

test('TLS phone browser requires desktop approval before reading or changing live cues', async t => {
  const host = Object.values(networkInterfaces()).flat().find(entry => entry.family === 'IPv4' && !entry.internal)?.address;
  if (!host) { t.skip('No LAN interface is available for the TLS integration test.'); return; }
  const { api, presentation, store } = workspace(t);
  const port = await freePort(host);
  const config = { mode: 'network', host, address: servername, port, certificate, key };
  const { url } = await api.start(config);
  assert.equal(url, `https://${servername}:${port}`);
  await assert.rejects(api.start({ ...config, address: 'wrong.invalid' }), /Subject Alternative Names/);
  const send = secureClient(host, url);
  assert.equal((await send('/remote')).status, 404);
  const invite = api.phoneInvite();
  const code = new URL(invite.url).hash.slice(1);
  assert.match(code, /^[a-f0-9]{48}$/);
  assert.equal(api.phoneStatus().inviteExpiresAt, invite.expiresAt);
  const page = await send('/remote');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(page.headers['referrer-policy'], 'no-referrer');
  const navigation = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate' };
  assert.equal((await send('/remote', { headers: navigation })).status, 200);
  assert.equal((await send('/remote.css', { headers: navigation })).status, 403);
  assert.equal((await send('/remote.css')).status, 200);
  assert.equal((await send('/remote.js')).status, 200);
  assert.equal((await send('/remote-songs.js')).status, 200);
  assert.equal((await send('/remote/pair', { data: { code }, headers: { Origin: 'https://unrelated.invalid' } })).status, 403);
  assert.equal((await send('/remote/pair', { data: { code }, headers: { Host: 'unrelated.invalid' } })).status, 403);
  assert.equal((await send('/remote/pair', { data: { code, oversized: 'x'.repeat(2000) } })).status, 413);
  const accepted = await send('/remote/pair', { data: { code } });
  assert.equal(accepted.status, 201);
  const { token, pending } = accepted.body;
  assert.equal(pending, true);
  assert.equal(api.phoneStatus().inviteExpiresAt, null);
  assert.equal(api.phoneStatus().paired, 0);
  const [approval] = api.phoneStatus().approvalRequests;
  assert.match(approval.id, /^[a-f0-9-]{36}$/);
  assert(Number.isSafeInteger(approval.requestedAt));
  assert.equal((await send('/remote')).status, 200);
  assert.deepEqual(store.devices(), []);
  assert.equal((await send('/remote/pair', { data: { code } })).status, 401);
  assert.equal((await send('/v1/songs', { token })).status, 401);
  assert.equal((await send('/v1/live', { token, data: { action: 'clear' } })).status, 401);

  const opening = { label: 'Opening', text: 'Synthetic current cue', heading: 'Top heading', backgroundId: 'ae1bd247-8b33-43b0-b58f-61fd2b02d5c5' };
  const following = { label: 'Next', text: 'Synthetic next cue', secondary: 'Text din exemplu' };
  const deck = { title: 'Fixture', kind: 'song', index: 0, slides: [opening, opening, following, following] };
  presentation.command('take', deck);
  const awaitingApproval = await send('/remote/state', { token });
  assert.equal(awaitingApproval.status, 202);
  assert.deepEqual(awaitingApproval.body, { pending: true });
  assert.equal((await send('/remote/step', { token, data: { direction: 'next', revision: 0 } })).status, 403);
  assert.equal((await send('/remote/songs', { token })).status, 403);
  assert.equal(presentation.state.live.index, 0);
  assert.equal(api.phoneApprove(approval.id).paired, 1);
  assert.deepEqual(api.phoneStatus().approvalRequests, []);
  const { body: state } = await send('/remote/state', { token });
  assert.equal((await send('/remote/songs', { token })).status, 403);
  assert.deepEqual(state.current, { label: 'Opening', text: 'Synthetic current cue', heading: 'Top heading', repeat: { position: 1, count: 2 } });
  assert.deepEqual(state.next, { ...following, repeat: { position: 1, count: 2 } });
  presentation.command('preview', { ...deck, title: 'Private preview' });
  assert.equal((await send('/remote/step', { token, data: { direction: 'clear', revision: state.revision } })).status, 400);
  const { status, body: next } = await send('/remote/step', { token, data: { direction: 'next', revision: state.revision } });
  assert.equal(status, 200);
  assert.equal(next.index, 1);
  assert.deepEqual(next.current.repeat, { position: 2, count: 2 });
  assert.deepEqual(next.next, state.next);
  const { body: later } = await send('/remote/step', { token, data: { direction: 'next', revision: next.revision } });
  assert.equal(later.index, 2);
  assert.deepEqual(later.current, state.next);
  assert.equal(later.next, null);
  assert.equal(presentation.state.preview.title, 'Private preview');
  const conflict = await send('/remote/step', { token, data: { direction: 'previous', revision: state.revision } });
  assert.equal(conflict.status, 409);
  assert.deepEqual(conflict.body.state, later);
  assert.equal(api.phoneDisconnect().paired, 0);
  assert.equal((await send('/remote/state', { token })).status, 401);
  assert.equal((await send('/remote')).status, 404);
  await api.stop();
  assert.equal(api.phoneStatus().enabled, false);
});

test('phone invites, approval requests, and approved sessions expire', () => {
  let now = 1600000000;
  const phone = new PhoneRemote(new Presentation(), () => now);
  const address = 'device';
  const issue = () => new URL(phone.createInvite('https://phone.invalid').url).hash.slice(1);
  const expired = issue();
  now += 2 * 60 * 1000;
  assert.throws(() => phone.pair(expired, address), { status: 401 });
  const code = issue();
  for (let index = 0; index < 12; index++) assert.throws(() => phone.pair('incorrect', address), { status: 401 });
  assert.throws(() => phone.pair(code, address), { status: 429 });
  now += 60 * 1000;
  const { token: pendingToken } = phone.pair(code, address);
  const [pending] = phone.status().approvalRequests;
  assert.throws(() => phone.authenticate('Bearer ' + pendingToken), { status: 403 });
  now += 2 * 60 * 1000;
  assert.throws(() => phone.approve(pending.id), /no longer available/);
  assert.throws(() => phone.authenticate('Bearer ' + pendingToken), { status: 401 });
  const { token } = phone.pair(issue(), address);
  phone.approve(phone.status().approvalRequests[0].id);
  phone.authenticate('Bearer ' + token);
  now += 8 * 60 * 60 * 1000;
  assert.throws(() => phone.authenticate('Bearer ' + token), { status: 401 });
  assert.equal(phone.status().paired, 0);
});

test('declining a phone revokes its pending token and pairing slots are bounded', () => {
  const phone = new PhoneRemote(new Presentation());
  const issue = () => new URL(phone.createInvite('https://phone.invalid').url).hash.slice(1);
  const { token } = phone.pair(issue(), 'device');
  const [pending] = phone.status().approvalRequests;
  phone.decline(pending.id);
  assert.throws(() => phone.authenticate('Bearer ' + token, { allowPending: true }), { status: 401 });
  for (let index = 0; index < 8; index++) phone.pair(issue(), 'device');
  assert.throws(issue, /Disconnect phones/);
  assert.equal(phone.status().approvalRequests.length, 8);
  phone.disconnect();
  assert.deepEqual(phone.status().approvalRequests, []);
});

test('phone song additions are atomic, idempotent and follow the operator’s active schedule', () => {
  const store = new Store(':memory:');
  try {
    const api = new IntegrationServer({ store, presentation: new Presentation(), displays: () => [], changes: new EventEmitter() });
    const original = api.activePhoneSchedule();
    const itemId = '2b3e6553-1972-4156-9c45-5f53d6b12a93';
    const input = { scheduleId: original.id, itemId, song: { title: 'From phone', lyrics: 'First verse\n\nSecond verse' } };
    assert.equal(api.addPhoneSong(input).added, true);
    assert.equal(api.addPhoneSong(input).added, false);
    assert.equal(store.getSchedule(original.id).entries.filter(entry => entry.item.id === itemId).length, 1);
    assert.equal(store.items('From phone', 'song')[0].slides.length, 2);
    store.setSettings({ profileId: 'romanian', scheduleId: 'sunday-evening' });
    assert.throws(() => api.addPhoneSong(input), /active schedule changed/);
    const existing = original.entries.find(entry => entry.item.kind !== 'song');
    assert.throws(() => api.addPhoneSong({ ...input, scheduleId: 'sunday-evening', itemId: existing.item.id }), /already in use/);
  } finally { store.close(); }
});

test('a paired pastor schedules an exact scripture range and gets the operator’s current service', async t => {
  const host = Object.values(networkInterfaces()).flat().find(entry => entry.family === 'IPv4' && !entry.internal)?.address;
  if (!host) { t.skip('No LAN interface is available for the TLS integration test.'); return; }
  const pastor = { id: '160edeb1-8b35-4554-81aa-67ef3833d5ac', firstName: 'Pastor', canAddScripture: true };
  const stationId = '8868b39c-63aa-45c5-9e13-497348240bdb';
  const { api, store, presentation } = workspace(t, { phoneStationId: () => stationId, phoneResolveIdentity: async () => pastor });
  const original = api.activePhoneSchedule();
  const translation = store.saveBible({ title: 'Test Bible', language: 'en', copyright: 'Public domain', books: { 1: 'Genesis' },
    verses: [1, 2, 3, 4].map(verse => ({ book: 1, chapter: 1, verse, text: 'Verse ' + verse })) });
  store.saveProfile({ ...store.profiles().find(item => item.id === original.profileId), translation: translation.id });
  const { url } = await api.start({ mode: 'network', host, address: servername, port: await freePort(host), certificate, key });
  const send = secureClient(host, url);
  const invite = api.phoneInvite({ scheduleAccess: true });
  const { body: { token } } = await send('/remote/pair', { data: { code: new URL(invite.url).hash.slice(1), statiTicket: 'T'.repeat(43) } });
  const add = data => send('/remote/scripture/add', { token, data });
  const selection = { scheduleId: original.id, translationId: translation.id, book: 1, chapter: 1, verse: 2, endVerse: 3 };
  assert.equal((await add(selection)).status, 403);
  api.phoneApprove(api.phoneStatus().approvalRequests[0].id);
  const state = await send('/remote/state', { token });
  assert.equal(state.body.service.name, original.name);
  assert.equal(state.body.scripture.books[0].name, 'Genesis');
  assert.equal((await add({ ...selection, endVerse: 5 })).status, 404);
  assert.deepEqual((await add(selection)).body, { title: 'Genesis 1:2-3', added: true });
  assert.equal((await add(selection)).body.added, false);
  const scheduled = store.getSchedule(original.id).entries.at(-1);
  assert.deepEqual(scheduled.item.slides.map(slide => slide.text), ['Verse 2', 'Verse 3']);
  assert.deepEqual(scheduled.addedBy, { id: pastor.id, firstName: pastor.firstName });
  assert.equal(presentation.state.live, null);
  assert.equal((await send('/remote/state', { token })).body.service.entries.at(-1).title, scheduled.item.title);
  api.phoneSetAccess({ id: pastor.id, access: 'view' });
  const view = (await send('/remote/state', { token })).body;
  assert.equal(view.service.name, original.name);
  assert.equal(view.scripture, undefined);
  assert.equal((await add(selection)).status, 403);
  assert.equal((await add({ ...selection, scheduleId: 'wrong-service' })).status, 403);
});

test('a verified Mixer can take scheduled song cues live with approval and cannot upload songs', async t => {
  const host = Object.values(networkInterfaces()).flat().find(entry => entry.family === 'IPv4' && !entry.internal)?.address;
  if (!host) { t.skip('No LAN interface is available for the TLS integration test.'); return; }
  const mixer = { id: '160edeb1-8b35-4554-81aa-67ef3833d5ac', firstName: 'Mixer', mixer: true, canAddScripture: true };
  const stationId = '8868b39c-63aa-45c5-9e13-497348240bdb';
  const { api, store, presentation } = workspace(t, { phoneStationId: () => stationId, phoneResolveIdentity: async () => mixer });
  const schedule = api.activePhoneSchedule();
  const song = schedule.entries.find(entry => entry.item.kind === 'song');
  const { url } = await api.start({ mode: 'network', host, address: servername, port: await freePort(host), certificate, key });
  const send = secureClient(host, url);
  const invite = api.phoneInvite({ scheduleAccess: true });
  const { body: { token } } = await send('/remote/pair', { data: { code: new URL(invite.url).hash.slice(1), statiTicket: 'M'.repeat(43) } });
  const take = data => send('/remote/schedule/live', { token, data });
  const cue = { scheduleId: schedule.id, entryId: song.id, revision: 0 };
  assert.equal((await take(cue)).status, 403);
  api.phoneApprove(api.phoneStatus().approvalRequests[0].id);
  const state = (await send('/remote/state', { token })).body;
  assert.equal(state.service.canTakeLive, true);
  assert.equal(state.scheduleAccess, undefined);
  assert.equal((await send('/remote/songs', { token })).status, 403);
  assert.equal((await take({ ...cue, scheduleId: 'wrong-service' })).status, 409);
  assert.equal((await take({ ...cue, entryId: 'missing-entry' })).status, 404);
  assert.equal((await take(cue)).status, 200);
  assert.equal(presentation.state.live.entryId, song.id);
  assert.equal(presentation.state.live.index, 0);
  assert.equal((await take(cue)).status, 409);
  assert.equal(store.getSchedule(schedule.id).entries.length, schedule.entries.length);
});


test('a verified Stați account keeps its song credit and shares service-only access across its paired devices', async t => {
  const host = Object.values(networkInterfaces()).flat().find(entry => entry.family === 'IPv4' && !entry.internal)?.address;
  if (!host) { t.skip('No LAN interface is available for the TLS integration test.'); return; }
  const member = { id: '160edeb1-8b35-4554-81aa-67ef3833d5ac', firstName: 'Choir member' };
  const stationId = '8868b39c-63aa-45c5-9e13-497348240bdb';
  const ticket = 'A'.repeat(43);
  let expectedBinding;
  let timer = null;
  let occurrence = 'morning';
  const { api, presentation, store } = workspace(t, {
    phoneStationId: () => stationId, phoneServiceId: () => occurrence,
    phoneResolveIdentity: async (submitted, binding) => {
      assert.equal(submitted, ticket);
      assert.equal(binding, expectedBinding);
      return member;
    },
    phoneTimer: { read: () => timer, write: seconds => (timer = seconds ? Date.now() + seconds * 1000 : null) }
  });
  const port = await freePort(host);
  const { url } = await api.start({ mode: 'network', host, address: servername, port, certificate, key });
  const send = secureClient(host, url);

  async function join() {
    const invitation = new URL(api.phoneInvite({ scheduleAccess: true, slideAccess: false, timerAccess: true }).url);
    const code = invitation.hash.slice(1);
    assert.equal(invitation.searchParams.get('stati'), stationId);
    assert.equal((await send('/remote/pair', { data: { code, name: 'Client supplied name' } })).status, 403);
    expectedBinding = createHash('sha256').update(code).digest('hex');
    const joined = await send('/remote/pair', { data: { code, statiTicket: ticket, name: 'Client supplied name' } });
    if (joined.status !== 201) return joined;
    const [approval] = api.phoneStatus().approvalRequests;
    assert.equal(approval.label, member.firstName);
    api.phoneApprove(approval.id);
    return joined;
  }

  const first = await join();
  const second = await join();
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal(api.phoneStatus().participants.length, 1);
  assert.equal(api.phoneStatus().participants[0].verified, true);
  const firstPhone = path => send(path, { token: first.body.token });
  const firstAction = (path, data) => send(path, { token: first.body.token, data });
  const current = (await firstPhone('/remote/state')).body;
  assert.equal(current.slideAccess, false);
  assert.equal(current.timerAccess, true);
  assert.equal((await firstAction('/remote/step', { direction: 'next', revision: current.revision })).status, 403);
  assert.equal((await firstAction('/remote/timer', { seconds: 300 })).status, 200);
  assert(timer > Date.now());
  const titleMatch = store.saveItem({ title: 'Cer senin', kind: 'song', slides: [{ label: 'Verse', text: 'Aleluia' }] });
  const lyricMatch = store.saveItem({ title: 'Cântare de laudă', kind: 'song', slides: [{ label: 'Verse', text: 'Sub un cer senin cântăm.' }] });
  const { schedule, songs } = (await firstPhone('/remote/songs?q=cer%20senin')).body;
  assert.deepEqual(songs.map(song => song.id), [lyricMatch.id, titleMatch.id]);
  const itemId = '2b3e6553-1972-4156-9c45-5f53d6b12a94';
  const input = { scheduleId: schedule.id, itemId, song: { title: 'Verified sender example', lyrics: 'Verse of a synthetic test song' } };
  assert.equal((await firstAction('/remote/songs/add', { ...input, addedBy: { id: stationId, firstName: 'Spoofed' } })).status, 200);
  assert.deepEqual(store.getSchedule(schedule.id).entries.find(entry => entry.item.id === itemId).addedBy, member);
  assert.equal((await firstAction('/remote/songs/add', input)).body.added, false);
  assert.equal(presentation.state.live, null);

  api.phoneSetAccess({ id: member.id, access: 'view' });
  assert.equal((await firstPhone('/remote/state')).body.access, 'view');
  assert.equal((await firstPhone('/remote/songs')).status, 403);
  assert.equal((await firstAction('/remote/timer', { seconds: null })).status, 403);
  assert.equal((await send('/remote/state', { token: second.body.token })).body.access, 'view');

  api.phoneSetAccess({ id: member.id, access: 'blocked' });
  const blocked = await firstPhone('/remote/state');
  assert.equal(blocked.status, 403);
  assert.deepEqual(blocked.body.state, { access: 'blocked' });
  assert.equal((await join()).status, 403);
  occurrence = 'evening';
  assert.equal((await firstPhone('/remote/state')).status, 200);
  assert.equal((await firstAction('/remote/timer', { seconds: null })).body.timerEndAt, null);
  occurrence = 'morning';
  assert.equal((await firstPhone('/remote/state')).status, 403);
  api.phoneDisconnect();
  assert.equal((await join()).status, 403);
});

test('phone followers get the exact active lyric lines through a long verse and a repeated chorus', () => {
  const presentation = new Presentation(value => value, () => true);
  const remote = new PhoneRemote(presentation);
  const verse = { id: 'verse', label: 'Verse', text: 'One\nTwo\n\nThree\nFour\nFive' };
  const chorus = { id: 'chorus', label: 'Chorus', text: 'A\nB' };
  presentation.command('take', { title: 'Song', kind: 'song', index: 0, slides: [verse, chorus, verse] });
  let current = remote.snapshot();
  assert.deepEqual(current.lyricRange, { start: 0, count: 2 });
  assert.equal(current.canPrevious, false);
  current = remote.step({ direction: 'next', revision: current.revision });
  assert.equal(current.index, 0);
  assert.deepEqual(current.lyricRange, { start: 2, count: 2 });
  current = remote.step({ direction: 'next', revision: current.revision });
  assert.equal(current.index, 0);
  assert.deepEqual(current.lyricRange, { start: 4, count: 1 });
  current = remote.step({ direction: 'next', revision: current.revision });
  assert.equal(current.index, 1);
  assert.deepEqual(current.lyricRange, { start: 0, count: 2 });
  current = remote.step({ direction: 'previous', revision: current.revision });
  assert.deepEqual(current.lyricRange, { start: 4, count: 1 });
  presentation.command('black');
  assert.equal(remote.snapshot().lyricRange, undefined);
});
