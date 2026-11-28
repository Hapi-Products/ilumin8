const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { load } = require('js-yaml');
const { verifyWindowsInstaller } = require('./win-signature.cjs');

function readConfig(resourcesPath) {
  if (!resourcesPath) return null;
  try { return load(readFileSync(join(resourcesPath, 'app-update.yml'), 'utf8')); }
  catch { return null; }
}

function verifyMac(resourcesPath) {
  try {
    execFileSync('/usr/bin/codesign', [
      '--verify', '--strict',
      '-R', 'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists',
      join(resourcesPath, '..', '..')
    ], { stdio: 'ignore', timeout: 5000 });
    return true;
  } catch { return false; }
}

function createUpdates({
  app, resourcesPath = process.resourcesPath, platform = process.platform, config = readConfig(resourcesPath),
  verifyMac: signedMac = verifyMac, updater, nativeUpdater, onState = () => {}, canRestart = () => true
}) {
  const validFeed = config?.provider === 'github' && !config.private && (!config.host || config.host === 'github.com') &&
    (!config.protocol || config.protocol === 'https') &&
    typeof config.owner === 'string' && /^[a-z0-9][a-z0-9-]*$/i.test(config.owner) &&
    typeof config.repo === 'string' && /^[a-z0-9][a-z0-9._-]*$/i.test(config.repo);
  const publishers = Array.isArray(config?.publisherName) ? config.publisherName : [config?.publisherName];
  const enabled = app.isPackaged && validFeed &&
    (platform === 'darwin' && signedMac(resourcesPath) || platform === 'win32' && publishers.some(name => typeof name === 'string' && name.trim()));
  let state = {
    version: app.getVersion(),
    phase: enabled ? 'idle' : 'disabled',
    message: enabled ? 'Updates download automatically and install when you quit Ilumin8.' :
      'Automatic updates are available in signed builds connected to a GitHub release feed.'
  };
  const snapshot = () => ({ ...state });
  function emit(phase, message, extra = {}) {
    state = { ...state, phase, message, ...extra };
    onState(snapshot());
  }
  function failure(message) {
    emit('error', message, { nextVersion: undefined, percent: undefined });
  }
  const checkError = 'Could not check for updates. Try again when your internet connection is available.';
  const downloadError = 'Could not download the update. Check your connection and try again.';
  const installError = 'Could not install the update. Open Updates to try again.';
  let checking;
  let macVersion;
  const ready = version => emit('ready', 'Update ready. Restart now or quit Ilumin8 when convenient.', { nextVersion: version, percent: undefined });
  if (enabled) {
    updater ??= require('electron-updater').autoUpdater;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.disableWebInstaller = true;
    if (platform === 'win32') updater.verifyUpdateCodeSignature = (names, file) => verifyWindowsInstaller(names, file);
    if (platform === 'darwin') {
      nativeUpdater ??= require('electron').autoUpdater;
      nativeUpdater.on('update-downloaded', () => {
        if (macVersion && state.phase === 'downloading') ready(macVersion);
      });
    }
    updater.on('checking-for-update', () => {
      macVersion = undefined;
      emit('checking', 'Checking GitHub for updates…', { nextVersion: undefined, percent: undefined });
    });
    updater.on('update-available', info => emit('downloading', 'Downloading update…', { nextVersion: info.version }));
    updater.on('download-progress', progress => emit('downloading', 'Downloading update…', { percent: Math.min(100, Math.max(0, Math.round(progress.percent))) }));
    updater.on('update-not-available', () => emit('current', 'Ilumin8 is up to date.'));
    updater.on('update-downloaded', info => {
      if (platform === 'darwin') {
        macVersion = info.version;
        emit('downloading', 'Preparing the downloaded update…', { nextVersion: macVersion, percent: undefined });
      } else ready(info.version);
    });
    updater.on('error', () => failure(state.phase === 'installing' || state.phase === 'ready' ? installError :
      state.phase === 'downloading' ? downloadError : checkError));
  }
  async function check() {
    if (!enabled || ['downloading', 'ready', 'installing'].includes(state.phase)) return snapshot();
    checking ??= (async () => {
      try {
        const result = await updater.checkForUpdates();
        await result?.downloadPromise;
      } catch {
        if (state.phase !== 'error') failure(state.phase === 'downloading' ? downloadError : checkError);
      }
      return snapshot();
    })().finally(() => { checking = null; });
    return checking;
  }
  function install() {
    if (state.phase !== 'ready') throw new Error('An update is not ready to install.');
    if (!canRestart()) throw new Error('Close the presentation outputs before restarting to update.');
    emit('installing', 'Restarting Ilumin8 to install the update…');
    try { updater.quitAndInstall(false, true); }
    catch { failure(installError); }
    return snapshot();
  }
  return { enabled, snapshot, check, install };
}

module.exports = { createUpdates };
