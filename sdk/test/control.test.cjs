const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { EventEmitter, once } = require('node:events');
const { mkdtemp, readFile, rm, stat } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { IntegrationServer } = require('../../app/api.cjs');
const { Store, Presentation } = require('../../app/core.cjs');

const cli = join(__dirname, '..', 'control.mjs');

async function invoke(executable, args, state, input) {
  const child = spawn(executable, args, { env: { ...process.env, ILUMIN8_CONTROL_STATE_DIR: state } });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', value => { stdout += value; });
  child.stderr.setEncoding('utf8').on('data', value => { stderr += value; });
  if (input !== undefined) child.stdin.end(input + '\n');
  else child.stdin.end();
  const [code] = await once(child, 'close');
  return { code, stdout: stdout.trim(), stderr: stderr.trim() };
}

test('paired shortcuts and launchers drive live cues through the authenticated API', async t => {
  const state = await mkdtemp(join(tmpdir(), 'ilumin8-control-'));
  const store = new Store(':memory:');
  const presentation = new Presentation();
  const api = new IntegrationServer({ store, presentation, displays: () => [], changes: new EventEmitter() });
  t.after(async () => { await api.stop(); store.close(); await rm(state, { recursive: true, force: true }); });
  const { url } = await api.start({ mode: 'local', port: 0 });
  const run = (...args) => invoke(process.execPath, [cli, ...args], state);
  const { code } = api.invite({ name: 'Operator bridge', scopes: ['status:read', 'live:control'] });
  const paired = await invoke(process.execPath, [cli, 'pair', url], state, code);
  assert.deepEqual(paired, { code: 0, stdout: 'Paired Operator bridge.', stderr: '' });
  const credential = join(state, 'pairing.json');
  const { token } = JSON.parse(await readFile(credential, 'utf8'));
  assert.equal(paired.stdout.includes(token), false);
  if (process.platform !== 'win32') assert.equal((await stat(credential)).mode & 0o777, 0o600);

  presentation.command('preview', { title: 'A song', kind: 'song', index: 0, slides: [
    { label: 'Verse 1', text: 'Lyric not included in bridge output' }, { label: 'Verse 2', text: 'Next slide text' }
  ] });
  assert.equal((await run('take')).code, 0);
  assert.equal(presentation.state.live.title, 'A song');

  const directory = join(state, "Stream Deck's launchers");
  assert.equal((await run('launchers', directory)).code, 0);
  const launcher = join(directory, 'next' + (process.platform === 'win32' ? '.cmd' : '.sh'));
  assert.equal((await readFile(launcher, 'utf8')).includes(token), false);
  const next = process.platform === 'win32'
    ? await run('next')
    : await invoke(launcher, [], state);
  assert.equal(next.code, 0);
  assert.equal(presentation.state.live.index, 1);

  const status = await run('status');
  assert.deepEqual(JSON.parse(status.stdout), { mode: 'slide', title: 'A song', slide: 2, total: 2 });
  assert.equal(status.stdout.includes('Next slide text'), false);
  api.revoke(store.devices()[0].id);
  assert.equal((await run('black')).code, 1);
  assert.equal(presentation.state.mode, 'slide');
});
