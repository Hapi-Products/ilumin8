const { readFileSync, readdirSync, statSync } = require('node:fs');
const { basename, dirname, isAbsolute, join, resolve } = require('node:path');

function isDirectory(path) {
  try { return typeof path === 'string' && isAbsolute(path) && statSync(path, { throwIfNoEntry: false })?.isDirectory(); }
  catch { return false; }
}

function dropboxRoots(home, platform, env) {
  const configs = platform === 'darwin'
    ? [join(home, '.dropbox', 'info.json')]
    : [env.APPDATA, env.LOCALAPPDATA].filter(isDirectory).map(root => join(root, 'Dropbox', 'info.json'));
  return configs.flatMap(file => {
    try {
      if (statSync(file).size > 65536) return [];
      const info = JSON.parse(readFileSync(file, 'utf8'));
      return [info.personal?.path, info.business?.path].filter(isDirectory);
    } catch { return []; }
  });
}

function songFolderChoices(home, platform = process.platform, env = process.env) {
  const found = [];
  const unique = new Set();
  function add(id, provider, root) {
    if (!isDirectory(root)) return;
    const normalized = resolve(root);
    const key = platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (unique.has(key)) return;
    unique.add(key);
    found.push({ id, provider, root });
  }
  if (platform === 'darwin') {
    const icloud = join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
    add('icloud', 'iCloud Drive', icloud);
    const cloudStorage = join(home, 'Library', 'CloudStorage');
    let names = [];
    try { names = readdirSync(cloudStorage); } catch {}
    for (const name of names.sort()) {
      if (name.startsWith('OneDrive-')) add('onedrive-' + name, 'OneDrive', join(cloudStorage, name));
      if (name.startsWith('GoogleDrive-')) add('googledrive-' + name, 'Google Drive', join(cloudStorage, name, 'My Drive'));
    }
    const configured = dropboxRoots(home, platform, env);
    const fallback = names.filter(name => /^Dropbox(?:$|[ -])/.test(name)).map(name => join(cloudStorage, name));
    (configured.length ? configured : fallback).forEach((root, index) => add('dropbox-' + index, 'Dropbox', root));
  } else if (platform === 'win32') {
    const paths = [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial, join(home, 'OneDrive')];
    for (const root of paths) add('onedrive-' + found.length, 'OneDrive', root);
    add('googledrive', 'Google Drive', join(home, 'Google Drive'));
    const configured = dropboxRoots(home, platform, env);
    (configured.length ? configured : [join(home, 'Dropbox')]).forEach((root, index) => add('dropbox-' + index, 'Dropbox', root));
  }
  return found.map(choice => ({
    ...choice, label: found.filter(entry => entry.provider === choice.provider).length > 1
      ? (choice.provider === 'Google Drive' ? basename(dirname(choice.root)) : basename(choice.root)) : choice.provider
  }));
}

function songsDirectory(root) {
  const base = resolve(root);
  if (basename(base).toLowerCase() === 'songs' && basename(dirname(base)).toLowerCase() === 'ilumin8') return base;
  if (basename(base).toLowerCase() === 'ilumin8') return join(base, 'Songs');
  return join(base, 'Ilumin8', 'Songs');
}

module.exports = { songFolderChoices, songsDirectory };
