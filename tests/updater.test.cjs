const { strict: assert } = require('node:assert');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const { createUpdates } = require('../app/updater.cjs');
const { verifyWindowsInstaller } = require('../app/win-signature.cjs');

const app = { isPackaged: true, getVersion: () => '0.1.4' };
const feed = { provider: 'github', owner: 'example-org', repo: 'ilumin8-releases', publisherName: ['Hapi Products'] };

function fakeUpdater() {
  return Object.assign(new EventEmitter(), {
    async checkForUpdates() {
      this.emit('checking-for-update');
      this.emit('update-available', { version: '0.1.5' });
      return { downloadPromise: Promise.resolve().then(() => this.emit('update-downloaded', { version: '0.1.5' })) };
    },
    quitAndInstall() { this.installCount = (this.installCount ?? 0) + 1; }
  });
}

test('checks the release, downloads, and waits to restart while outputs are open', async () => {
  const updater = fakeUpdater();
  let outputOpen = true;
  const updates = createUpdates({ app, config: feed, platform: 'win32', updater, canRestart: () => !outputOpen });
  assert.equal((await updates.check()).phase, 'ready');
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.throws(() => updates.install(), /Close the presentation outputs/);
  assert.equal(updater.installCount, undefined);
  outputOpen = false;
  assert.equal(updates.install().phase, 'installing');
  assert.equal(updater.installCount, 1);
});

test('does not offer automatic installation without trusted signed release configuration', async () => {
  const updater = fakeUpdater();
  for (const options of [
    { config: { ...feed, provider: 'generic' }, platform: 'win32' },
    { config: { ...feed, publisherName: undefined }, platform: 'win32' },
    { config: feed, platform: 'darwin', verifyMac: () => false }
  ]) {
    const updates = createUpdates({ app, updater, ...options });
    assert.equal((await updates.check()).phase, 'disabled');
    assert.equal(updater.autoDownload, undefined);
  }
});

test('a provider failure notifies the operator and permits retry', async () => {
  const updater = fakeUpdater();
  const realCheck = updater.checkForUpdates;
  updater.checkForUpdates = async () => { throw new Error('Network is down'); };
  const changes = [];
  const updates = createUpdates({ app, config: feed, platform: 'win32', updater, onState: state => changes.push(state.phase) });
  assert.equal((await updates.check()).phase, 'error');
  assert.equal(changes.at(-1), 'error');
  updater.checkForUpdates = realCheck;
  assert.equal((await updates.check()).phase, 'ready');
});

test('macOS waits for the system updater to stage the archive before offering to restart', async () => {
  const updater = fakeUpdater();
  const nativeUpdater = new EventEmitter();
  const updates = createUpdates({ app, updater, nativeUpdater, config: feed, platform: 'darwin', verifyMac: () => true });
  assert.equal((await updates.check()).phase, 'downloading');
  assert.throws(() => updates.install(), /not ready/);
  nativeUpdater.emit('update-downloaded');
  assert.equal(updates.snapshot().phase, 'ready');
  assert.equal(updates.install().phase, 'installing');
});

test('Windows update requires a valid certificate for the configured publisher', async () => {
  const root = 'C:\\Windows';
  const installer = 'C:\\Temp\\Ilumin8 setup.exe';
  const response = (error, state) => (program, args, options, done) => {
    assert.equal(program, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    assert.equal(options.env.ILUMIN8_VERIFY_INSTALLER, installer);
    assert.equal(args.includes(installer), false);
    done(error, JSON.stringify(state));
  };
  assert.equal(await verifyWindowsInstaller(['Hapi Products'], installer, {
    root, run: response(null, { status: 'Valid', name: 'Hapi Products' })
  }), null);
  for (const run of [
    response(null, { status: 'NotTrusted', name: 'Hapi Products' }),
    response(null, { status: 'Valid', name: 'Other Publisher' }),
    response(new Error('PowerShell timed out'))
  ]) assert(await verifyWindowsInstaller(['Hapi Products'], installer, { root, run }));
});
