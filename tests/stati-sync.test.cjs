const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Store } = require('../app/core.cjs');
const { StatiConnection } = require('../app/stati-sync.cjs');

const deviceId = '8868b39c-63aa-45c5-9e13-497348240bdb';
const sourceId = '64335143-a54d-4979-be68-e2a1b136aad6';
const credential = 'x'.repeat(43);
const invite = 'https://stati.ciani01.org/pair/' + 'q'.repeat(16);
const baseSong = {
  id: 'a'.repeat(64), contentHash: 'b'.repeat(64), title: 'From Stați',
  firstSlide: 'Primary verse', text: 'Primary verse\n\nSecond verse', language: 'ron'
};

function fixture(t, extra) {
  const store = new Store(':memory:');
  t.after(() => { connection.stopAutomaticSync(); store.close(); });
  let secret;
  let paired = false;
  const requests = [];
  let sourceSong = baseSong;
  const status = { id: deviceId, name: 'Ilumin8' };
  const request = (url, options) => {
    const path = url.pathname;
    const data = options.body ? JSON.parse(options.body) : null;
    requests.push({ path, data, method: options.method, search: url.search });
    if (path === '/api/ilumin8/compatibility') {
      assert.equal(options.headers.Authorization, undefined);
      return extra?.(url, options) ?? Response.json({ protocol: 'ilumin8-stati-v1' });
    }
    if (path === '/api/devices/pair') {
      assert.equal(options.headers.Authorization, undefined);
      assert.equal(data.purpose, 'ilumin8');
      return Response.json({ ...status, credential, url: invite, expiresAt: 2323760010 });
    }
    assert.equal(options.headers.Authorization, 'Bearer ' + credential);
    const override = extra?.(url, options);
    if (override) return override;
    if (path === '/api/devices/pair/status') return Response.json({ ...status, paired, ...(!paired ? { url: invite, expiresAt: 2323760010 } : {}) });
    if (path === '/api/station/ilumin8/sources') return Response.json({ sources: [{ id: sourceId, name: 'Church library' }] });
    if (path === '/api/station/ilumin8/songs') return Response.json({ items: [sourceSong], nextCursor: null, generation: 'fixture' });
    if (path === '/api/station/catalog') return Response.json({ ok: true });
    if (path === '/api/station/ilumin8/connection') return Response.json({ ok: true });
    return Response.json({ error: 'Missing fixture route' }, { status: 404 });
  };
  const connection = new StatiConnection({
    store, request,
    loadSecret: async () => secret,
    saveSecret: async value => { await Promise.resolve(); secret = value; },
    clearSecret: async () => { await Promise.resolve(); secret = undefined; }
  });
  return { store, connection, requests, approve: () => { paired = true; }, change: song => { sourceSong = song; } };
}

test('pairing waits for approval, automatic publishing can be disabled and both directions preserve presentation order', async t => {
  const { store, connection, requests, approve } = fixture(t);
  assert.equal((await connection.status()).paired, false);
  assert.equal(requests.length, 0);
  const waiting = await connection.pair('Ilumin8');
  assert.equal(waiting.invitation.url, invite);
  assert.equal(Object.hasOwn(waiting, 'credential'), false);
  assert.equal((await connection.pair('Ilumin8')).invitation.url, invite);
  assert.equal(requests.filter(request => request.path === '/api/devices/pair').length, 1);
  await assert.rejects(connection.configure({ publish: true }), /Connect a Stați account/);
  approve();
  assert.equal((await connection.status()).paired, true);
  assert.equal(connection.view().publish,true);
  await connection.configure({ publish:false });
  await connection.sync();
  assert.equal(requests.some(request => request.path === '/api/station/catalog'), false);
  const local = store.saveItem({ title: 'Order test', kind: 'song', language: 'en', order: ['chorus', 'verse', 'chorus'],
    slides: [{ id: 'verse', label: 'Verse', text: 'Verse lines' }, { id: 'chorus', label: 'Chorus', text: 'Chorus lines' }] });
  await connection.configure({ publish: true, source: sourceId });
  const synced = await connection.sync();
  assert.equal(synced.error, '');
  assert.equal(synced.busy, false);
  assert(synced.lastSync);
  const copies = store.items('From Stați', 'song');
  assert.equal(copies.length, 1);
  assert.deepEqual(copies[0].slides.map(slide => slide.text), ['Primary verse', 'Second verse']);
  assert.equal(copies[0].language, 'ro');
  assert(local.id);
  const sent = requests.filter(request => request.path === '/api/station/catalog');
  assert.deepEqual(sent.map(request => request.data.action), ['begin', 'chunk', 'finish']);
  const encoded = sent[1].data.songs.find(item => item.title === 'Order test');
  assert.deepEqual(synced.catalog,{uploaded:sent[1].data.songs.length,localOnly:0});
  assert.equal(encoded.firstSlide, 'Chorus lines');
  assert.equal(encoded.text, 'Chorus lines\n\nVerse lines\n\nChorus lines');
  await connection.sync();
  assert.equal(requests.filter(request => request.path === '/api/station/catalog').length, 3);
  await connection.disconnect();
  assert.equal((await connection.status()).paired, false);
  assert.equal(store.items('From Stați', 'song').length, 1);
  assert.equal(requests.at(-1).method, 'DELETE');
});

test('a temporarily locked credential does not clear the pairing or contact Stați', async t => {
  const { connection, requests } = fixture(t);
  await connection.pair('Ilumin8');
  const load = connection.loadSecret;
  connection.loadSecret = async () => { throw new Error('Secure credential storage is temporarily unavailable.'); };
  const before = requests.length;
  assert.match((await connection.status()).error, /temporarily unavailable/);
  assert.equal(requests.length, before);
  connection.loadSecret = load;
  assert.equal((await connection.status()).invitation.url, invite);
});

test('updating a Stați song preserves a locally edited copy and avoids duplicates on retry', async t => {
  const { store, connection, approve, change } = fixture(t);
  await connection.pair('Ilumin8');
  approve();
  await connection.status();
  await connection.configure({ source: sourceId });
  await connection.sync();
  const [local] = store.items('From Stați', 'song');
  store.saveItem({ ...local, slides: [{ ...local.slides[0], text: 'Local lyrics' }] });
  change({ ...baseSong, contentHash: 'c'.repeat(64), text: 'Changed Stați lyrics' });
  await connection.sync();
  await connection.sync();
  const copies = store.items('From Stați', 'song');
  assert.deepEqual(copies.map(item => item.slides[0].text).sort(), ['Changed Stați lyrics', 'Local lyrics']);
  assert(copies.find(item => item.title.includes('Stați copy')));
});

test('a changing source snapshot does not partially update the Ilumin8 library', async t => {
  const { store, connection, approve } = fixture(t, url => {
    if (url.pathname !== '/api/station/ilumin8/songs') return;
    const second = url.searchParams.has('after');
    return Response.json({ items: second ? [] : [baseSong], nextCursor: second ? null : baseSong.id, generation: second ? 'second' : 'first' });
  });
  await connection.pair('Ilumin8');
  approve();
  await connection.status();
  await connection.configure({ source: sourceId });
  assert.match((await connection.sync()).error, /changed during import/);
  assert.equal(store.items('From Stați', 'song').length, 0);
});

test('older Stați services cannot create an unusable Ilumin8 pairing', async t => {
  const { connection, requests } = fixture(t, url => url.pathname.endsWith('/compatibility')
    ? Response.json({}, { status: 404 }) : undefined);
  await assert.rejects(connection.pair('Ilumin8'), /service update before you can connect/);
  assert.equal(requests.filter(request => request.path === '/api/devices/pair').length, 0);
});


test('uses the paired account profile and passes the verified ticket without exposing credentials', async t => {
  const firstName = 'Verified name';
  const photoVersion = 'a'.repeat(64);
  const binding = 'b'.repeat(64);
  const ticket = 'p'.repeat(43);
  const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64');
  const { connection, approve, requests } = fixture(t, (url, options) => {
    if (url.pathname.endsWith('/account')) return Response.json({ firstName, lastInitial: 'T', photoVersion, privateField: 'not exposed' });
    if (url.pathname.endsWith('/account/photo')) return new Response(photo, { headers: { 'Content-Type': 'image/png', 'Content-Length': photo.length } });
    if (url.pathname.endsWith('/participant-ticket')) {
      assert.deepEqual(JSON.parse(options.body), { ticket, binding });
      return Response.json({ id: sourceId, firstName, lastInitial: 'Z' });
    }
  });
  await connection.pair('Test booth');
  assert.equal(connection.stationId, null);
  approve();
  const status = await connection.status();
  assert.deepEqual(status.profile, { firstName, lastInitial: 'T', avatar: 'data:image/png;base64,' + photo.toString('base64') });
  assert.equal(connection.stationId, deviceId);
  await connection.status();
  assert.equal(requests.filter(request => request.path.endsWith('/account/photo')).length, 1);
  assert.deepEqual(await connection.resolveParticipant(ticket, binding), { id: sourceId, firstName });
  await connection.disconnect();
  assert.equal(connection.stationId, null);
  await assert.rejects(connection.resolveParticipant(ticket, binding), /no longer connected/);
});

test('automatic upload works after the old Stați computer disappears and coalesces saves', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const { store,connection,requests,approve } = fixture(t, url => {
    if (url.pathname.endsWith('/songs')) return Response.json({error:'Old computer unavailable.'},{status:404});
    if (url.pathname.endsWith('/compatibility')) return Response.json({protocol:'ilumin8-stati-v1',catalogSongEndings:true});
  });
  await connection.pair('New computer');
  approve();
  await connection.status();
  await connection.configure({source:sourceId});
  store.saveItem({title:'Cântare',kind:'song',songEnding:'Amin!',slides:[{label:'Refren',text:'Cântăm'}]});
  connection.libraryChanged();
  connection.libraryChanged();
  t.mock.timers.tick(950);
  await connection.syncing;
  const published = requests.filter(r=>r.path.endsWith('/catalog'));
  assert.deepEqual(published.map(r=>r.data.action),['begin','chunk','finish']);
  assert.equal(published[1].data.songs.find(s=>s.title==='Cântare').songEnding,'Amin!');
  assert.match(connection.view().error,/Songs uploaded.*Old computer/);
  await connection.configure({publish:false,source:null});
  connection.libraryChanged();
  t.mock.timers.tick(2000);
  assert.equal(connection.syncing,null);
});

test('a change during publication runs one follow-up and a failed upload retries', async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let count=0;
  const {connection,approve,store,requests}=fixture(t,(url,opts)=>{
    if (!url.pathname.endsWith('/catalog') || JSON.parse(opts.body).action!=='finish') return;
    if (++count===1) {
      store.saveItem({title:'Later song',kind:'song',slides:[{label:'Verse',text:'Second change'}]});
      connection.libraryChanged();
      return Response.json({error:'Offline'},{status:503});
    }
  });
  await connection.pair('Booth');
  approve();
  await connection.status();
  assert.match((await connection.sync()).error,/Offline/);
  assert.equal(connection.settings().sentDigest,null);
  t.mock.timers.tick(1000);
  await connection.syncing;
  assert.equal(count,2);
  assert.equal(connection.view().error,'');
  assert.ok(requests.filter(r=>r.data?.action==='chunk').at(-1).data.songs.some(s=>s.title==='Later song'));
  await connection.sync();
  assert.equal(count,2);
});
