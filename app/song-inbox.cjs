const { createHash } = require('node:crypto');
const { constants } = require('node:fs');
const { copyFile, lstat, mkdir, opendir, realpath, unlink } = require('node:fs/promises');
const { basename, extname, isAbsolute, join, relative, sep } = require('node:path');
const { normalize } = require('./core.cjs');
const { parseSongFile, readSongFile, songExtensions } = require('./song-import.cjs');

const setting = 'song-inbox';
const incompatibleFolder = 'Incompatible Files';
const maxEntriesPerScan = 12;
const filenameKey = value => normalize(value.trim()).replace(/\s+/g, ' ');
const signature = info => [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');
const changes = () => ({ imported: [], replaced: 0, skipped: 0, incompatible: 0, pending: 0 });

function markedTitle(filename, marker) {
  const words = '[\\s_.()\\[\\]-]+';
  const literal = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const name = basename(filename, extname(filename)).trim();
  const title = name.replace(new RegExp('^' + literal + words + '|' + words + literal + '$', 'i'), '').trim();
  return filenameKey(title) === filenameKey(name) || !title ? null : title;
}

async function quarantine(folder, source, name, snapshot) {
  const directory = join(folder, incompatibleFolder);
  await mkdir(directory, { recursive: true });
  if (await realpath(directory) !== directory) throw new Error('The incompatible files folder changed location.');
  const ext = extname(name);
  for (let attempt = 1; attempt <= 100; attempt++) {
    const target = join(directory, attempt === 1 ? name : basename(name, ext).slice(0, 192) + ' (' + attempt + ')' + ext);
    try { await copyFile(source, target, constants.COPYFILE_EXCL); }
    catch (error) { if (error.code === 'EEXIST') continue; throw error; }
    if (signature(await lstat(source)) !== snapshot) {
      await unlink(target);
      return false;
    }
    await unlink(source);
    return true;
  }
  throw new Error('Too many files have the same name in Incompatible Files.');
}

class SongInbox {
  constructor(store) {
    this.store = store;
    this.saved = store.readSetting(setting) ?? null;
    this.seen = new Map();
    this.queue = Promise.resolve();
  }

  status() { return { folder: this.saved?.folder ?? null }; }

  enqueue(action) {
    const work = this.queue.then(action);
    this.queue = work.catch(() => {});
    return work;
  }

  connect(folder, excluded = []) {
    return this.enqueue(async () => {
      const path = await realpath(folder);
      if (!(await lstat(path)).isDirectory()) throw new Error('Choose a folder for importing songs.');
      if (excluded.some(root => {
        const fromInbox = relative(path, root), fromRoot = relative(root, path);
        const within = value => !value || (value !== '..' && !value.startsWith('..' + sep) && !isAbsolute(value));
        return within(fromInbox) || within(fromRoot);
      })) throw new Error('Choose a separate folder outside the Ilumin8 workspace and shared song library.');
      if (this.saved?.folder !== path) {
        this.seen.clear();
        this.saved = this.store.writeSetting(setting, { folder: path, files: [] });
      }
      return this.status();
    });
  }

  disconnect() {
    return this.enqueue(() => {
      this.saved = this.store.writeSetting(setting, null);
      this.seen.clear();
      return this.status();
    });
  }

  scan(language, marker) {
    return this.enqueue(async () => {
      const result = changes();
      const folder = this.saved?.folder;
      if (!folder) return result;
      if (await realpath(folder) !== folder) throw new Error('The song import folder changed location.');
      const entries = await opendir(folder);
      const current = new Map();
      const present = new Set();
      const recorded = new Map(this.saved.files);
      let processed = 0;
      for await (const entry of entries) {
        const name = entry.name;
        if (!entry.isFile() || name.startsWith('.') || /\.(?:part|tmp|download|crdownload|ilumin8-song\.json)$/i.test(name)) continue;
        present.add(name);
        const path = join(folder, name);
        const info = await lstat(path).catch(() => null);
        if (!info?.isFile()) continue;
        const snapshot = signature(info);
        current.set(name, snapshot);
        if (this.seen.get(name) !== snapshot) { result.pending++; continue; }
        const prefix = marker ? markedTitle(name, marker) : null;
        if (marker && !prefix) {
          if (recorded.get(name)?.skipped !== marker || recorded.get(name)?.skippedSnapshot !== snapshot) {
            result.skipped++;
            recorded.set(name, { ...recorded.get(name), skipped: marker, skippedSnapshot: snapshot });
          }
          continue;
        }
        if (recorded.get(name)?.snapshot === snapshot && recorded.get(name)?.importedMarker === marker) continue;
        if (processed++ >= maxEntriesPerScan) { result.pending++; continue; }
        const supported = songExtensions.includes(extname(name).slice(1).toLowerCase());
        const bytes = supported ? await readSongFile(path, { noSymlinks: true }).catch(() => undefined) : null;
        if (bytes === undefined) { result.pending++; continue; }
        const fingerprint = bytes && createHash('sha256').update(bytes).digest('hex');
        const previous = recorded.get(name);
        if (fingerprint && previous?.fingerprint === fingerprint && previous.importedMarker === marker) {
          recorded.set(name, { ...previous, snapshot });
          continue;
        }
        let songs;
        try {
          const draft = await parseSongFile(path, bytes, language);
          songs = draft.draft ? [draft.draft] : draft.songs;
          if (prefix && (songs.length !== 1 || prefix.length > 200)) throw new Error('A marked file must contain one song with a valid title.');
        } catch {
          if (await quarantine(folder, path, name, snapshot)) result.incompatible++;
          continue;
        }
        const after = await lstat(path).catch(() => null);
        if (!after?.isFile() || signature(after) !== snapshot) { result.pending++; continue; }
        const matches = prefix ? this.store.records("SELECT value FROM items WHERE kind = 'song'").filter(value => filenameKey(value.title) === filenameKey(prefix)) : [];
        if (matches.length > 1 || matches[0]?.source) {
          if (await quarantine(folder, path, name, snapshot)) result.incompatible++;
          continue;
        }
        const prior = matches[0];
        const next = this.store.transaction(() => {
          const imported = songs.map(value => this.store.saveItem(prefix ? { ...value, id: prior?.id, title: prefix } : value));
          recorded.set(name, { fingerprint, snapshot, importedMarker: marker });
          this.store.writeSetting(setting, { folder, files: [...recorded] });
          return imported;
        });
        this.saved = { folder, files: [...recorded] };
        if (prior) result.replaced++;
        result.imported.push(...next);
      }
      for (const file of recorded.keys()) if (!present.has(file)) recorded.delete(file);
      this.seen = current;
      const files = [...recorded];
      if (JSON.stringify(files) !== JSON.stringify(this.saved.files)) this.saved = this.store.writeSetting(setting, { folder, files });
      return result;
    });
  }
}

module.exports = { SongInbox, songInboxSetting: setting };
