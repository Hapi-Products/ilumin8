const { createHash, randomUUID } = require('node:crypto');
const { z } = require('zod');

const production = 'https://stati.ciani01.org';
const sha = value => createHash('sha256').update(value).digest('hex');
const hashId = z.string().regex(/^[a-f0-9]{64}$/);
const sourceId = z.uuid();
const preference = 'stati-connection';
const replicas = 'stati-imported-songs';
const pagesLimit = 10000;
const snapshotBytes = 8 * 1024 * 1024;
const chunkBytes = 450 * 1024;
const songFields = z.object({
  id: hashId, contentHash: hashId, title: z.string().trim().min(1).max(300),
  text: z.string().max(100000), language: z.enum(['ron', 'eng', 'unknown']), firstSlide: z.string().max(2000),
  songEnding: z.string().trim().min(1).max(100).regex(/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u).nullable().optional()
});
const sourceFields = z.object({ id: sourceId, name: z.string().min(1).max(60) });
const nameField = z.string().trim().min(1).max(80);
const participantTicket = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const profileFields = z.object({ firstName: nameField, lastInitial: z.string().trim().max(8), photoVersion: hashId.nullable() });
const participantFields = z.object({
  id: sourceId, firstName: nameField, avatar: z.string().max(1_398_132)
    .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/).optional()
});
const statusFields = sourceFields.extend({ paired: z.boolean(), url: z.string().optional(), expiresAt: z.number().int().optional() });
const catalogPage = z.object({
  items: z.array(songFields).max(100), nextCursor: hashId.nullable(), generation: z.string().min(1).max(100)
});

function language(code) {
  const prefix = code.split('-')[0].toLowerCase();
  return { en: 'eng', eng: 'eng', ro: 'ron', ron: 'ron', rum: 'ron' }[prefix] ?? 'unknown';
}
function songOrder(song) {
  const slides = song.order.length ? song.order.map(id => song.slides.find(slide => slide.id === id)).filter(Boolean) : song.slides;
  return slides.map(slide => slide.text.trimEnd()).filter(text => text.trim());
}
function matchSong(title, text) {
  return sha(title.trim().normalize('NFC') + '\0' + text.replace(/\s+/gu, ' ').trim().normalize('NFC'));
}
function publishSongs(items, links) {
  const sources = new Map(Object.values(links).map(link => [link.localId, link.remoteId]));
  const songs = [];
  for (const item of items) {
    // The Stați catalog format cannot carry these songs' source and license.
    if (item.source) continue;
    const sections = songOrder(item);
    const text = sections.join('\n\n');
    if (!text || text.length > 100000) continue;
    const id = sha('ilumin8:' + item.id);
    songs.push({
      id, contentHash: matchSong(item.title, text), title: item.title, filename: id + '.txt',
      category: '', language: language(item.language), fontSize: 96,
      text, firstSlide: sections[0].slice(0, 2000), addedAt: 0, modifiedAt: 0,
      sourceSongId: sources.get(item.id) ?? null, ...(item.songEnding && { songEnding:item.songEnding })
    });
  }
  return songs;
}

class StatiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

class StatiConnection {
  constructor({ store, loadSecret, saveSecret, clearSecret, origin = production, request = fetch, changed, onImported }) {
    Object.assign(this, { store, loadSecret, saveSecret, clearSecret, origin, request, changed, onImported });
    this.info = null;
    this.error = '';
    this.events = Promise.resolve();
    this.syncing = null;
  }
  settings() { return { source: null, publish: true, lastSync: null, sentDigest: null, ...(this.store.readSetting(preference) ?? {}) }; }
  view() {
    return {
      name: this.info?.name ?? null, paired: this.info?.paired === true,
      profile: this.info?.paired && this.profile ? {
        firstName: this.profile.firstName, lastInitial: this.profile.lastInitial, avatar: this.profile.avatar
      } : undefined,
      invitation: this.info && !this.info.paired ? this.info.invitation : undefined,
      sources: this.sources ?? [], source: this.settings().source, publish: this.settings().publish,
      busy: !!this.syncing, lastSync: this.settings().lastSync, error: this.error || this.syncError || '',
      sourcesAvailable: this.sourcesAvailable !== false, catalog: this.settings().catalog
    };
  }
  emit() { this.changed?.(this.view()); }
  lock(operation) {
    const run = this.events.then(operation);
    this.events = run.catch(() => {});
    return run;
  }
  async response(path, { method = 'GET', data, credential, accept = 'application/json' } = {}) {
    if (credential === undefined) credential = await this.loadSecret();
    let response;
    try {
      response = await this.request(new URL('/api' + path, this.origin), {
        method, redirect: 'error', signal: AbortSignal.timeout(15000), headers: {
          Accept: accept, ...(data && { 'Content-Type': 'application/json' }),
          ...(credential && { Authorization: 'Bearer ' + credential })
        }, body: data ? JSON.stringify(data) : undefined
      });
    } catch { throw new StatiError('Stați is unreachable. Your local library is still available.', 0); }
    if (!response.ok) {
      const content = await response.json().catch(() => ({}));
      throw new StatiError(content.error || 'Stați could not complete the request.', response.status);
    }
    return response;
  }
  async api(path, options) {
    const response = await this.response(path, options);
    return response.json().catch(() => ({}));
  }
  get stationId() { return this.info?.paired && this.profileSupported === true ? this.info.id : null; }
  async resolveParticipant(ticket, binding) {
    if (!this.stationId) throw new Error('The Stați account is no longer connected to this computer.');
    return participantFields.parse(await this.api('/station/ilumin8/participant-ticket', {
      method: 'POST', data: { ticket: participantTicket.parse(ticket), binding: hashId.parse(binding) }
    }));
  }
  async profilePhoto(version) {
    if (!version) return;
    if (this.profile?.photoVersion === version && this.profile.avatar) return this.profile.avatar;
    try {
      const response = await this.response('/station/ilumin8/account/photo', { accept: 'image/jpeg, image/png, image/webp' });
      const contentType = response.headers.get('content-type');
      const length = Number(response.headers.get('content-length'));
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType) || !Number.isSafeInteger(length) || length <= 0 || length > 1024 * 1024) return;
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength === length) return 'data:' + contentType + ';base64,' + Buffer.from(bytes).toString('base64');
    } catch {}
  }
  async readProfile() {
    try {
      const profile = profileFields.parse(await this.api('/station/ilumin8/account'));
      const avatar = await this.profilePhoto(profile.photoVersion);
      this.profile = { ...profile, avatar };
      this.profileSupported = true;
    } catch (error) {
      if (![0, 403, 404].includes(error.status)) throw error;
      if (error.status !== 0) {
        this.profile = undefined;
        this.profileSupported = false;
      }
    }
  }
  invite(value) {
    const url = new URL(value.url);
    if (url.origin !== this.origin || !/^\/pair\/[A-Za-z0-9_-]{16,50}$/.test(url.pathname) ||
        url.username || url.password || url.search || url.hash || !Number.isSafeInteger(value.expiresAt)) {
      throw new Error('Stați did not return a valid pairing link.');
    }
    return { url: url.href, expiresAt: value.expiresAt * 1000 };
  }
  async readStatus({ sources = true, profile = sources } = {}) {
    this.error = '';
    const credential = await this.loadSecret();
    if (!credential) { this.info = null; this.profile = undefined; this.profileSupported = false; return this.view(); }
    try {
      const value = statusFields.parse(await this.api('/devices/pair/status', { credential }));
      if (this.info?.id !== value.id || !value.paired) { this.profile = undefined; this.profileSupported = false; }
      this.info = { ...value, invitation: value.paired ? undefined : this.invite(value) };
      if (value.paired && profile) await this.readProfile();
      if (value.paired && sources) {
        try {
          this.sources = z.object({ sources: z.array(sourceFields).max(500) }).parse(await this.api('/station/ilumin8/sources')).sources;
          this.sourcesAvailable = true;
        } catch (error) {
          if (![403, 404].includes(error.status)) throw error;
          this.sourcesAvailable = false;
          this.sources = [];
        }
      }
    } catch (error) {
      if (![401, 410].includes(error.status)) throw error;
      this.info = null;
      this.profile = undefined;
      this.profileSupported = false;
      this.sources = [];
      this.stopAutomaticSync();
      this.syncError = '';
      await this.clearSecret();
      this.store.writeSetting(preference, {});
      this.error = 'The Stați connection expired. Connect this computer again.';
    }
    return this.view();
  }
  status() {
    return this.lock(async () => {
      const wasPaired = this.info?.paired;
      try {
        await this.readStatus();
        if (!wasPaired && this.info?.paired) this.libraryChanged();
      }
      catch (error) { this.error = error.message; }
      this.emit();
      return this.view();
    });
  }
  pair(name) {
    return this.lock(async () => {
      const deviceName = z.string().trim().min(1).max(60).parse(name);
      const before = await this.readStatus({ sources: false });
      if (before.paired || before.invitation) return before;
      let compatibility;
      try { compatibility = await this.api('/ilumin8/compatibility', { credential: null }); }
      catch (error) {
        if (![403, 404].includes(error.status)) throw error;
      }
      if (compatibility?.protocol !== 'ilumin8-stati-v1') throw new Error('Stați needs the Ilumin8 service update before you can connect.');
      const value = z.object({
        id: sourceId, credential: z.string().regex(/^[A-Za-z0-9_-]{32,100}$/),
        url: z.string(), expiresAt: z.number().int()
      }).parse(await this.api('/devices/pair', { method: 'POST', data: { name: deviceName, purpose: 'ilumin8' }, credential: null }));
      const invitation = this.invite(value);
      await this.saveSecret(value.credential);
      this.info = { id: value.id, name: deviceName, paired: false, invitation };
      this.error = '';
      return this.view();
    });
  }
  configure(input) {
    return this.lock(async () => {
      const patch = z.object({ source: sourceId.nullable().optional(), publish: z.boolean().optional() }).parse(input);
      if (!this.info?.paired) throw new Error('Connect a Stați account first.');
      if (patch.source && !this.sources?.some(item => item.id === patch.source)) throw new Error('Choose an available Stați library.');
      if (patch.publish === false) {
        this.stopAutomaticSync();
        this.syncError = '';
      }
      this.store.writeSetting(preference, { ...this.settings(), ...patch });
      return this.view();
    });
  }
  disconnect() {
    return this.lock(async () => {
      if (this.info?.paired && await this.loadSecret()) {
        try { await this.api('/station/ilumin8/connection', { method: 'DELETE' }); }
        catch (error) { if (![401, 404, 410].includes(error.status)) throw error; }
      }
      this.stopAutomaticSync();
      this.syncError = '';
      await this.clearSecret();
      this.info = null;
      this.profile = undefined;
      this.profileSupported = false;
      this.sources = [];
      this.store.writeSetting(preference, {});
      this.error = '';
      return this.view();
    });
  }
  async readCatalog(id) {
    const songs = [];
    const seen = new Set();
    let cursor = null;
    let generation;
    let bytes = 0;
    do {
      const query = new URLSearchParams({ source: id, ...(cursor ? { after: cursor } : {}) });
      const page = catalogPage.parse(await this.api('/station/ilumin8/songs?' + query));
      if (generation && generation !== page.generation) throw new Error('The Stați library changed during import. Try again.');
      generation = page.generation;
      for (const song of page.items) {
        if (seen.has(song.id) || songs.length >= pagesLimit) throw new Error('Stați returned an incomplete library.');
        bytes += Buffer.byteLength(JSON.stringify(song));
        if (bytes > snapshotBytes) throw new Error('The Stați library exceeds the import limit.');
        seen.add(song.id);
        songs.push(song);
      }
      if (page.nextCursor && (!page.items.length || page.nextCursor <= (cursor ?? ''))) throw new Error('Stați returned an incomplete library.');
      cursor = page.nextCursor;
    } while (cursor);
    return songs;
  }
  importCatalog(source, songs) {
    // Preserve an operator's local edits. A remote change can update an untouched
    // import. Both versions survive when the same song changes in both places.
    const links = this.store.readSetting(replicas) ?? {};
    const current = this.store.records("SELECT value FROM items WHERE kind = 'song'");
    const items = new Map(current.map(item => [item.id, item]));
    const matches = new Map(current.map(item => [matchSong(item.title, songOrder(item).join('\n\n')), item]));
    const changed = [];
    this.store.transaction(() => {
      for (const song of songs) {
        const text = song.text.trim() || song.firstSlide.trim();
        const sections = text.split(/\r?\n[ \t]*\r?\n/).map(line => line.trim()).filter(Boolean);
        if (!sections.length || sections.length > 150 || sections.some(value => value.length > 18000)) continue;
        const key = source + ':' + song.id;
        const digest = matchSong(song.title.slice(0, 200), text);
        const link = links[key];
        const remoteEnding = song.songEnding;
        if (link?.cloud === song.contentHash && (remoteEnding === undefined || link.ending === remoteEnding)) continue;
        const known = link && items.get(link.localId);
        const exact = matches.get(digest);
        const ending = remoteEnding === undefined ? link?.ending : remoteEnding;
        if (exact) {
          const previous = exact.songEnding ?? null;
          const followsSource = previous === null || link?.localId === exact.id && link.ending === previous;
          if (remoteEnding !== undefined && remoteEnding !== previous && followsSource) {
            const saved = this.store.saveItem({ ...exact, songEnding: remoteEnding ?? undefined });
            items.set(saved.id, saved);
            matches.set(digest, saved);
            changed.push(saved);
          }
          links[key] = { localId: exact.id, remoteId: song.id, cloud: song.contentHash, local: digest, ending };
          continue;
        }
        const safeUpdate = known && (known.songEnding ?? null) === (link.ending ?? null) &&
          matchSong(known.title, songOrder(known).join('\n\n')) === link.local;
        const title = (safeUpdate || !known ? song.title : song.title.slice(0, 177) + ' (Stați copy)').slice(0, 200);
        const variant = link?.cloud === song.contentHash ? ':' + remoteEnding : '';
        const saved = this.store.saveItem({
          id: safeUpdate ? known.id : 'stati-' + sha(key + ':' + song.contentHash + variant),
          title, kind: 'song', language: ({ eng: 'en', ron: 'ro', unknown: 'und' })[song.language],
          songEnding: ending ?? undefined,
          slides: sections.map((section, index) => ({ label: 'Verse ' + (index + 1), text: section }))
        });
        items.set(saved.id, saved);
        matches.set(matchSong(title, text), saved);
        links[key] = { localId: saved.id, remoteId: song.id, cloud: song.contentHash, local: matchSong(title, text), ending };
        changed.push(saved);
      }
      this.store.writeSetting(replicas, links);
    });
    if (changed.length) this.onImported?.(changed);
  }
  async publishCatalog() {
    const items = this.store.records("SELECT value FROM items WHERE kind = 'song' ORDER BY id");
    const songs = publishSongs(items, this.store.readSetting(replicas) ?? {});
    const catalog = { uploaded: songs.length, localOnly: items.length - songs.length };
    if (songs.some(song => song.songEnding)) {
      const support = await this.api('/ilumin8/compatibility', { credential:null });
      if (!support.catalogSongEndings) for (const song of songs) delete song.songEnding;
    }
    const serialized = JSON.stringify(songs);
    const digest = sha(serialized);
    if (digest === this.settings().sentDigest) return { sentDigest: digest, catalog };
    if (songs.length > pagesLimit || Buffer.byteLength(serialized) > snapshotBytes) throw new Error('Stați accepts up to 10,000 songs and 8 MB. Your full library remains in Ilumin8.');
    if (songs.some(song=>Buffer.byteLength(JSON.stringify(song))+1 > chunkBytes)) throw new Error('A song is too large to upload. Your previous catalog is unchanged.');
    const generation = randomUUID();
    const publish = data => this.api('/station/catalog', { method: 'POST', data: { ...data, generation } });
    await publish({ action: 'begin', count: songs.length, unreadable: 0 });
    let batch = [];
    let bytes = 0;
    for (const song of songs) {
      const size = Buffer.byteLength(JSON.stringify(song)) + 1;
      if (batch.length === 40 || bytes + size > chunkBytes) {
        await publish({ action: 'chunk', songs: batch });
        batch = [];
        bytes = 0;
      }
      batch.push(song);
      bytes += size;
    }
    if (batch.length) await publish({ action: 'chunk', songs: batch });
    await publish({ action: 'finish' });
    return { sentDigest: digest, catalog };
  }
  stopAutomaticSync() {
    clearTimeout(this.publishTimer);
    this.publishTimer = null;
    this.publishAgain = false;
  }
  libraryChanged() {
    if (!this.settings().publish || !this.info?.paired) return;
    if (this.syncing) { this.publishAgain = true; return; }
    clearTimeout(this.publishTimer);
    this.publishTimer = setTimeout(() => {
      this.publishTimer = null;
      if (this.settings().publish) void this.sync();
    }, 900);
    this.publishTimer.unref?.();
  }
  sync() {
    if (this.syncing) return this.syncing;
    this.stopAutomaticSync();
    this.syncing = this.lock(async () => {
      const settings = this.settings();
      if (!settings.source && !settings.publish) { this.syncError = ''; return; }
      if (!(await this.readStatus({ sources: false })).paired) return;
      // An old PC can be offline or retired. Its optional inbound feed must
      // never prevent publishing this independently paired Ilumin8 library.
      let importError;
      if (settings.source) {
        try { this.importCatalog(settings.source, await this.readCatalog(settings.source)); }
        catch (error) { importError = error; }
      }
      if (importError && !settings.publish) throw importError;
      const publication = settings.publish ? await this.publishCatalog() : {};
      this.store.writeSetting(preference, { ...settings, ...publication, lastSync: Date.now() });
      this.syncError = importError ? 'Songs uploaded. Import from the selected Stați library failed. ' + importError.message : '';
    }).catch(error => { this.syncError = error.message; }).finally(() => {
      this.syncing = null;
      if (this.publishAgain) { this.publishAgain = false; this.libraryChanged(); }
      this.emit();
    }).then(() => this.view());
    this.emit();
    return this.syncing;
  }
}

module.exports = { StatiConnection, production };
