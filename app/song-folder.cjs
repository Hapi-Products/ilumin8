const { constants } = require('node:fs');
const { copyFile, lstat, open, opendir, realpath, rm, writeFile } = require('node:fs/promises');
const { createHash, randomUUID } = require('node:crypto');
const { join, resolve } = require('node:path');
const { validateItem } = require('./core.cjs');

const setting = 'song-folder';
const extension = '.ilumin8-song.json';
const filenamePattern = /--([0-9a-f]{32})--([0-9a-f]{32})\.ilumin8-song\.json$/;
const revisionPattern = /^[0-9a-f]{32}$/;
const fileLimit = 16 * 1024 * 1024;
const scanLimit = 128 * 1024 * 1024;
const recordLimit = 20000;
const conflictSuffix = ' (Sync conflict)';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);

function fileName({ songId, revision, title }) {
  const readable = title.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 42);
  return (readable || 'Song') + '--' + digest(songId) + '--' + revision + extension;
}

function portableSong(value, songId, originalTitle) {
  const title = originalTitle && value.title === originalTitle.slice(0, 200 - conflictSuffix.length) + conflictSuffix ? originalTitle : value.title;
  if (value.slides.some(slide => !slide.text?.trim())) throw new Error('A song with a media-only slide stays local.');
  return validateItem({ ...value, id: songId, title, slides: value.slides.map(({ mediaId, backgroundId, backgroundType, mediaType, ...slide }) => slide) });
}

function record(songId, parent, song, title = song?.title) {
  const revision = digest([songId, parent, song, title]);
  return { songId, revision, parent, song, title };
}

function encode(value) {
  const { songId, revision, parent, song, title } = value;
  // Song fields remain at the top level so an individual song file can also be imported by hand.
  return JSON.stringify({ ...song, title, _ilumin8: { format: 'ilumin8-song', version: 1, songId, revision, parent, deleted: !song } }, null, 2) + '\n';
}

function decode(bytes, name) {
  const value = JSON.parse(bytes.toString('utf8'));
  const { format, version, songId, revision, parent, deleted } = value?._ilumin8 ?? {};
  const match = filenamePattern.exec(name);
  if (!match || format !== 'ilumin8-song' || version !== 1 || typeof songId !== 'string' || !songId.length || songId.length > 128 ||
      match[1] !== digest(songId) || match[2] !== revision || typeof deleted !== 'boolean' ||
      (parent !== null && (typeof parent !== 'string' || !revisionPattern.test(parent) || revision === parent)) ||
      typeof value.title !== 'string' || !value.title.trim() || value.title.length > 200) throw new Error('Invalid song file.');
  const song = deleted ? null : portableSong(value, songId);
  if (song && (value.kind !== 'song' || value.id !== songId)) throw new Error('Invalid song identity.');
  const parsed = record(songId, parent, song, value.title);
  if (parsed.revision !== revision) throw new Error('Song version no longer matches its original contents.');
  return parsed;
}

async function readBounded(directory, name) {
  const path = join(directory, name);
  if (await realpath(path) !== path) throw new Error('Song file is not inside its configured folder.');
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size <= 0 || info.size > fileLimit) throw new Error('Invalid song file size.');
    const bytes = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== info.size) throw new Error('Song file changed while being read.');
    return bytes.subarray(0, offset);
  } finally { await file.close(); }
}

function remember(files, revision) {
  const versions = files.get(revision.songId) ?? new Map();
  versions.set(revision.revision, revision);
  files.set(revision.songId, versions);
}

async function scanFolder(folder) {
  const files = new Map();
  const directory = await opendir(folder);
  let count = 0, total = 0, skipped = 0;
  for await (const entry of directory) {
    if (!entry.name.endsWith(extension)) continue;
    if (++count > recordLimit) throw new Error('The song folder contains too many version files.');
    if (!entry.isFile() || !filenamePattern.test(entry.name)) { skipped++; continue; }
    try {
      const bytes = await readBounded(folder, entry.name);
      total += bytes.length;
      if (total <= scanLimit) remember(files, decode(bytes, entry.name));
    } catch { skipped++; }
    if (total > scanLimit) throw new Error('The song folder contains more version data than can be checked safely.');
  }
  return { files, skipped };
}

async function publish(folder, value) {
  const bytes = encode(value);
  if (Buffer.byteLength(bytes) > fileLimit) throw new Error('A song file exceeds the folder size limit.');
  if (await realpath(folder) !== folder) throw new Error('The configured song folder changed location.');
  const path = join(folder, fileName(value));
  const temporary = join(folder, '.ilumin8-saved-' + randomUUID() + '.tmp');
  await writeFile(temporary, bytes, { flag: 'wx' });
  try {
    // Provider replicas need regular files. Never replace a destination, even
    // if it happens to have a name Ilumin8 would use for the same revision.
    await copyFile(temporary, path, constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code !== 'EEXIST' || decode(await readBounded(folder, fileName(value)), fileName(value)).revision !== value.revision) throw error;
  } finally { await rm(temporary, { force: true }); }
}

function library(store) {
  return new Map(store.records("SELECT value FROM items WHERE kind = 'song'").map(song => [song.id, song]));
}

function dirtyIds(songs, tracks) {
  const changed = new Set([...songs.keys(), ...tracks.keys()]);
  for (const id of changed) {
    const fingerprint = songs.has(id) ? digest(songs.get(id)) : null;
    if (fingerprint === tracks.get(id)?.fingerprint) changed.delete(id);
  }
  return changed;
}

function branchId(songId, revision, attempt) {
  const hash = digest(['song-conflict', songId, revision, attempt]);
  return hash.slice(0, 8) + '-' + hash.slice(8, 12) + '-4' + hash.slice(13, 16) + '-8' + hash.slice(17, 20) + '-' + hash.slice(20);
}

function localSong(head, id, conflict, current) {
  const song = { ...head.song, id };
  if (conflict) song.title = song.title.slice(0, 200 - conflictSuffix.length) + conflictSuffix;
  const currentSlides = new Map(current?.slides.map(slide => [slide.id, slide]));
  song.slides = song.slides.map(slide => {
    const local = currentSlides.get(slide.id);
    if (!local) return slide;
    const { mediaId, mediaType, backgroundId, backgroundType } = local;
    return { ...slide, mediaId, mediaType, backgroundId, backgroundType };
  });
  return validateItem(song);
}

class SongFolder {
  constructor(store) {
    this.store = store;
    this.saved = store.readSetting(setting) ?? null;
    this.result = { ready: false, songs: 0, conflicts: 0, skipped: 0, pending: 0, error: null, generation: 0, lastCheckedAt: null };
    this.queue = Promise.resolve();
  }

  status() { return { folder: this.saved?.folder ?? null, ...this.result }; }

  enqueue(action) {
    const operation = this.queue.then(action);
    this.queue = operation.catch(() => {});
    return operation;
  }

  attach(folder) {
    return this.enqueue(async () => {
      const path = await realpath(resolve(folder));
      if (!(await lstat(path)).isDirectory()) throw new Error('Choose an existing local song folder.');
      if (path !== this.saved?.folder) {
        this.saved = this.store.writeSetting(setting, { folder: path, tracks: [], seen: [] });
      }
      return this.sync();
    });
  }

  detach() {
    return this.enqueue(() => {
      this.saved = this.store.writeSetting(setting, null);
      Object.assign(this.result, { ready: false, songs: 0, conflicts: 0, skipped: 0, pending: 0, error: null, lastCheckedAt: null });
      return this.status();
    });
  }

  refresh() {
    if (!this.refreshing) {
      const operation = this.enqueue(async () => {
        do {
          this.catchUp = false;
          await this.sync();
        } while (this.catchUp);
        return this.status();
      });
      this.refreshing = operation.finally(() => { this.refreshing = null; });
    }
    return this.refreshing;
  }

  onSongSaved() {
    this.catchUp = true;
    return this.refresh();
  }

  onSongDeleted() {
    this.catchUp = true;
    return this.refresh();
  }

  async sync() {
    if (!this.saved) return this.status();
    const { folder } = this.saved;
    const previous = new Map(this.saved.tracks);
    const seen = new Map(this.saved.seen);
    const attempts = new Map(this.saved.attempts);
    const before = library(this.store);
    Object.assign(this.result, { ready: false, error: null, pending: dirtyIds(before, previous).size, lastCheckedAt: new Date().toISOString() });

    try {
      if (await realpath(folder) !== folder) throw new Error('The configured song folder changed location.');
      const { files, skipped } = await scanFolder(folder);
      for (const [id, attempt] of attempts) {
        if (!files.get(attempt.songId)?.has(attempt.revision)) continue;
        previous.set(id, attempt);
        attempts.delete(id);
      }
      const failed = new Set();
      const planned = new Map(previous);
      const writes = [];
      let writeError = null;
      for (const id of dirtyIds(before, previous)) {
        const local = before.get(id);
        const track = previous.get(id);
        const songId = track?.songId ?? id;
        try {
          const song = local ? portableSong(local, songId, track?.originalTitle) : null;
          const versions = files.get(songId);
          if (!track && [...(versions?.values() ?? [])].some(version => version.song && digest(version.song) === digest(song))) continue;
          const update = record(songId, track?.revision ?? null, song, song?.title ?? track.originalTitle);
          const next = { songId, revision: update.revision, fingerprint: local ? digest(local) : null, originalTitle: update.title };
          if (versions?.has(update.revision)) {
            planned.set(id, next);
            attempts.delete(id);
          } else {
            writes.push({ id, update, next });
            attempts.set(id, next);
          }
        } catch (error) {
          failed.add(id);
          writeError ??= error.message;
        }
      }
      if (writes.length) {
        // Remember which revisions were attempted before file I/O so a restart can
        // distinguish a just-published local song from a new inbound song.
        this.saved = this.store.writeSetting(setting, { ...this.saved, attempts: [...attempts] });
        for (const { id, update, next } of writes) {
          try {
            await publish(folder, update);
            remember(files, update);
            planned.set(id, next);
            attempts.delete(id);
          } catch (error) {
            failed.add(id);
            writeError ??= error.message;
          }
        }
      }

      const after = library(this.store);
      for (const id of new Set([...before.keys(), ...after.keys()])) {
        if (digest(before.get(id) ?? null) !== digest(after.get(id) ?? null)) failed.add(id);
      }
      const reserved = new Set(this.store.records("SELECT json_quote(id) AS value FROM items WHERE kind <> 'song'"));
      const tracks = new Map(planned);
      const grouped = new Map();
      for (const [id, track] of planned) {
        const members = grouped.get(track.songId) ?? [];
        members.push([id, track]);
        grouped.set(track.songId, members);
      }
      const upserts = [], removals = [];
      let songs = 0, conflicts = 0;
      for (const [songId, versions] of files) {
        const superseded = new Set([...versions.values()].map(entry => entry.parent));
        const heads = [...versions.values()].filter(entry => !superseded.has(entry.revision)).sort((a, b) => a.revision.localeCompare(b.revision));
        const visible = heads.filter(entry => entry.song);
        songs += visible.length;
        conflicts += Math.max(0, visible.length - 1);
        const members = grouped.get(songId) ?? [];
        if (failed.has(songId) || members.some(([id]) => failed.has(id)) ||
            (seen.get(songId) ?? []).some(revision => !versions.has(revision) && !superseded.has(revision))) continue;

        const allocated = new Set();
        for (const [index, head] of visible.entries()) {
          const conflict = index > 0;
          let id = conflict ? branchId(songId, head.revision, 0) : songId;
          let attempt = 1;
          while (reserved.has(id) || allocated.has(id) ||
              (planned.has(id) && planned.get(id).songId !== songId) ||
              (after.has(id) && id !== songId && !planned.has(id))) {
            id = branchId(songId, head.revision, attempt++);
          }
          allocated.add(id);
          reserved.add(id);
          const match = members.find(([, track]) => track.revision === head.revision || track.revision === head.parent);
          const projected = localSong(head, id, conflict, after.get(match?.[0] ?? id));
          const fingerprint = digest(projected);
          if (!after.has(id) || digest(after.get(id)) !== fingerprint) upserts.push(projected);
          tracks.set(id, { songId, revision: head.revision, fingerprint, originalTitle: head.title });
        }
        for (const [id] of members) {
          if (allocated.has(id)) continue;
          tracks.delete(id);
          if (after.has(id)) removals.push(id);
        }
        seen.set(songId, heads.map(head => head.revision));
      }

      const saved = { folder, tracks: [...tracks], seen: [...seen], attempts: [...attempts] };
      if (upserts.length || removals.length || JSON.stringify(saved) !== JSON.stringify(this.saved)) {
        this.store.transaction(() => {
          for (const id of removals) this.store.deleteItem(id);
          for (const item of upserts) this.store.saveItem(item);
          this.store.writeSetting(setting, saved);
        });
        this.saved = saved;
      }
      Object.assign(this.result, { ready: true, songs, conflicts, skipped, pending: failed.size, error: writeError });
      if (upserts.length || removals.length) this.result.generation++;
    } catch (error) {
      this.result.error = error.message;
    }
    return this.status();
  }
}

module.exports = { SongFolder };
