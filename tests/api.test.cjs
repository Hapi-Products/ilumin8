const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once, EventEmitter } = require('node:events');
const { WebSocket } = require('ws');
const { Store, Presentation } = require('../app/core.cjs');
const { IntegrationServer } = require('../app/api.cjs');

test('API pairs once, enforces scopes, delivers WebSocket snapshots and revokes access', async t => {
  const store = new Store(':memory:');
  const presentation = new Presentation();
  const changes = new EventEmitter();
  const api = new IntegrationServer({ store, presentation, displays: () => [], changes });
  t.after(async () => { await api.stop(); store.close(); });
  const { url } = await api.start({ mode: 'local', port: 0 });
  const send = (path, { method = 'GET', data, token, headers } = {}) => fetch(url + '/v1' + path, {
    method, headers: { ...(data && { 'Content-Type': 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }), ...headers },
    body: data && JSON.stringify(data)
  });
  assert.equal((await send('/songs')).status, 401);
  const { code } = api.invite({ name: 'Tester', scopes: ['status:read', 'live:control'] });
  const pair = await send('/pair', { method: 'POST', data: { code } });
  assert.equal(pair.status, 201);
  const { token, device } = await pair.json();
  assert.equal((await send('/pair', { method: 'POST', data: { code } })).status, 401);
  assert.equal((await send('/songs', { token })).status, 403);
  assert.equal((await send('/status', { token, headers: { Origin: 'https://example.org' } })).status, 403);
  const ws = new WebSocket(url.replace('http', 'ws') + '/v1/events', { headers: { Authorization: 'Bearer ' + token } });
  const [first] = await once(ws, 'message');
  assert.equal(JSON.parse(first).type, 'presentation');
  assert.equal('preview' in JSON.parse(first).data, false);
  const event = once(ws, 'message');
  const action = await send('/live', { method: 'POST', token, data: { action: 'black' } });
  assert.equal(action.status, 200);
  assert.equal(JSON.parse((await event)[0]).data.mode, 'black');
  const closed = once(ws, 'close');
  api.revoke(device.id);
  assert.equal((await closed)[0], 1008);
  assert.equal((await send('/status', { token })).status, 401);
});

test('separate permission grants protect schedules and support an atomic live take', async t => {
  const store = new Store(':memory:');
  const presentation = new Presentation();
  const api = new IntegrationServer({ store, presentation, displays: () => [], changes: new EventEmitter(), openapi: require('../docs/openapi.json') });
  t.after(async () => { await api.stop(); store.close(); });
  const { url } = await api.start({ mode: 'local', port: 0 });
  const { code } = api.invite({ name: 'Scheduler', scopes: ['schedule:read', 'schedule:write', 'status:read', 'live:control'] });
  const json = { 'Content-Type': 'application/json' };
  const { token } = await fetch(url + '/v1/pair', { method: 'POST', headers: json, body: JSON.stringify({ code }) }).then(r => r.json());
  const headers = { ...json, Authorization: 'Bearer ' + token };
  const contract = await fetch(url + '/v1/openapi.json').then(r => r.json());
  assert.equal(contract.openapi, '3.1.0');
  const schedule = await fetch(url + '/v1/schedules', {
    method: 'POST', headers, body: JSON.stringify({ name: 'Choir', profileId: 'english', entries: [] })
  }).then(r => r.json());
  assert.equal((await fetch(url + '/v1/schedules/' + schedule.id, { headers }).then(r => r.json())).name, 'Choir');
  const deck = title => ({ title, index: 0, slides: [{ label: 'Section', text: title }] });
  presentation.command('preview', deck('Operator preview'));
  const take = await fetch(url + '/v1/live', {
    method: 'POST', headers, body: JSON.stringify({ action: 'take', payload: deck('Remote output') })
  }).then(r => r.json());
  assert.equal(take.live.title, 'Remote output');
  assert.equal(take.part, 0);
  assert.equal('preview' in take, false);
  assert.equal(presentation.state.preview.title, 'Operator preview');
  const person = {id:'verified', firstName:'Singer'};
  const credited = store.saveSchedule({ ...schedule, entries: [{
    id: 'credited', item: { id: 'first', title: 'First', kind: 'song', slides: [{ label: 'Verse', text: 'Original' }] },
    addedBy: person
  }] });
  const spoofed = { id: 'unverified', firstName: 'Fake' };
  const { entries } = await fetch(url + '/v1/schedules', {
    method: 'POST', headers, body: JSON.stringify({ ...credited, entries: [
      { ...credited.entries[0], addedBy: spoofed },
      { id:'uncredited', item:{ ...credited.entries[0].item, id:'second' }, addedBy: spoofed }
    ] })
  }).then(r => r.json());
  assert.deepEqual(entries[0].addedBy, person);
  assert.equal(entries[1].addedBy, undefined);
  assert.equal((await fetch(url + '/v1/schedules/' + schedule.id, { method: 'DELETE', headers })).status, 200);
  assert.equal((await fetch(url + '/v1/schedules/' + schedule.id, { headers })).status, 404);
});
