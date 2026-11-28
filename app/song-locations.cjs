const { readdirSync, statSync } = require('node:fs');
const { basename, dirname, isAbsolute, join, resolve } = require('node:path');

function isDirectory(path) {
  try { return typeof path === 'string' && isAbsolute(path) && statSync(path, { throwIfNoEntry: false })?.isDirectory(); }
  catch { return false; }
}

function songFolderChoices(home, platform = process.platform, env = process.env) {
  const found = [];
  if (platform === 'darwin') {
    const icloud = join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
    if (isDirectory(icloud)) found.push({ id: 'icloud', provider: 'iCloud Drive', root: icloud });
    const cloudStorage = join(home, 'Library', 'CloudStorage');
    let names = [];
    try { names = readdirSync(cloudStorage); } catch {}
    for (const name of names.filter(name => name.startsWith('OneDrive-')).sort()) {
      const root = join(cloudStorage, name);
      if (isDirectory(root)) found.push({ id: 'onedrive-' + name, provider: 'OneDrive', root });
    }
  } else if (platform === 'win32') {
    const paths = [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial, join(home, 'OneDrive')];
    const unique = new Set();
    for (const root of paths.filter(isDirectory)) {
      const key = resolve(root).toLowerCase();
      if (unique.has(key)) continue;
      unique.add(key);
      found.push({ id: 'onedrive-' + found.length, provider: 'OneDrive', root });
    }
  }
  const multipleOneDrive = found.filter(choice => choice.provider === 'OneDrive').length > 1;
  return found.map(choice => ({
    ...choice, label: multipleOneDrive && choice.provider === 'OneDrive' ? basename(choice.root) : choice.provider
  }));
}

function songsDirectory(root) {
  const base = resolve(root);
  if (basename(base).toLowerCase() === 'songs' && basename(dirname(base)).toLowerCase() === 'ilumin8') return base;
  if (basename(base).toLowerCase() === 'ilumin8') return join(base, 'Songs');
  return join(base, 'Ilumin8', 'Songs');
}

module.exports = { songFolderChoices, songsDirectory };
