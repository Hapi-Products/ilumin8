const { createServer: createHttp } = require('node:http');
const { createServer: createHttps } = require('node:https');
const { createHash, randomBytes, randomUUID, X509Certificate } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { isIP } = require('node:net');
const { networkInterfaces } = require('node:os');
const { dirname, join } = require('node:path');
const { WebSocket, WebSocketServer } = require('ws');
const { z } = require('zod');
const { PhoneRemote, PhoneRemoteError } = require('./phone-remote.cjs');
const { songPresentationSlides } = require('./song-order.mjs');

const scopes = ['library:read', 'bible:read', 'schedule:read', 'schedule:write', 'status:read', 'preview:read', 'displays:read', 'live:control'];
const hash = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(24).toString('base64url');
const appName = z.string().trim().min(1).max(100);
const phoneTicket = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const phoneStageTimer = z.object({ seconds: z.number().int().min(1).max(10800).nullable() });
const phoneAccessKey = 'phone-service-access';
const localDay = () => new Date().setHours(0, 0, 0, 0);
const dnsName = z.string().trim().toLowerCase().max(253).refine(name => !isIP(name) &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name),
  'Enter the DNS name listed on the TLS certificate.');
function isNetworkInterface(host) {
  return Boolean(isIP(host)) && !/^fe80:/i.test(host) && Object.values(networkInterfaces()).flat().some(address => !address.internal && address.address === host);
}
const configSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('off') }),
  z.object({ mode: z.literal('local'), port: z.number().int().min(0).max(65535) }),
  z.object({ mode: z.literal('network'), host: z.string().refine(isNetworkInterface, 'Enter a specific network interface IP address.'), address: dnsName.optional(), port: z.number().int().min(1024).max(65535), certificate: z.string().min(1), key: z.string().min(1) })
]);
const remoteAssets = new Map([
  ['/remote', ['index.html', 'text/html']],
  ['/remote.js', ['remote.js', 'text/javascript']],
  ['/remote.css', ['remote.css', 'text/css']],
  ['/remote-songs.js', ['songs.js', 'text/javascript']],
  ['/remote-scanner.js', ['scanner.js', 'text/javascript']]
]);

function bundledScannerAsset(path) {
  const relative = path.slice('/remote/scanner/'.length);
  const script = ['tesseract.esm.min.js', 'worker.min.js'];
  if (script.includes(relative)) {
    const root = dirname(dirname(require.resolve('tesseract.js')));
    return [join(root, 'dist', relative), 'text/javascript'];
  }
  const model = /^lang\/(eng|ron)\.traineddata\.gz$/.exec(relative);
  if (model) {
    const root = dirname(require.resolve('@tesseract.js-data/' + model[1]));
    return [join(root, '4.0.0_best_int', model[1] + '.traineddata.gz'), 'application/octet-stream'];
  }
  if (/^core\/tesseract-core-(?:(?:relaxedsimd|simd)-)?lstm\.wasm(?:\.js)?$/.test(relative)) {
    const root = dirname(require.resolve('tesseract.js-core'));
    return [join(root, relative.slice('core/'.length)), relative.endsWith('.js') ? 'text/javascript' : 'application/wasm'];
  }
  if (['pdf.min.mjs', 'pdf.worker.min.mjs'].includes(relative)) {
    const root = dirname(require.resolve('pdfjs-dist/package.json'));
    return [join(root, 'legacy', 'build', relative), 'text/javascript'];
  }
  if (/^pdf-wasm\/(?:jbig2|openjpeg|qcms_bg)\.wasm$/.test(relative)) {
    const root = dirname(require.resolve('pdfjs-dist/package.json'));
    return [join(root, 'wasm', relative.slice('pdf-wasm/'.length)), 'application/wasm'];
  }
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(body));
}

async function readJson(req, limit = 2_000_000) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new HttpError(415, 'Use application/json.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw new HttpError(413, limit === 2_000_000 ? 'Request exceeds 2 MB.' : 'Request is too large.');
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks, size).toString('utf8')); }
  catch { throw new HttpError(400, 'Invalid JSON.'); }
}

class IntegrationServer {
  inviteRecord = null;
  hostHeader = '';
  url = null;
  attempts = new Map();

  constructor({ store, presentation, displays, changes, openapi, onPhoneSongSaved, phoneResolveIdentity, phoneStationId, phoneServiceId, phoneTimer }) {
    Object.assign(this, { store, presentation, displays, changes, openapi, onPhoneSongSaved, phoneResolveIdentity, phoneStationId, phoneTimer });
    const serviceId = () => JSON.stringify([localDay(), phoneServiceId?.() ?? this.activePhoneSchedule()?.id ?? this.store.getSettings().profileId]);
    this.phone = new PhoneRemote(presentation, Date.now, {
      serviceId,
      getAccess: service => this.phoneAccessRules().find(entry => entry.service === service)?.rules,
      setAccess: (service, rules) => this.store.writeSetting(phoneAccessKey, {
        day: localDay(), services: [...this.phoneAccessRules().filter(entry => entry.service !== service), { service, rules }].slice(-50)
      })
    });
  }

  phoneAccessRules() {
    const saved = this.store.readSetting(phoneAccessKey);
    return saved?.day === localDay() && Array.isArray(saved.services) ? saved.services : [];
  }

  status() { return { url: this.url, devices: this.store.devices() }; }

  phoneStatus() { return { enabled: Boolean(this.url?.startsWith('https://')), requiresProfile: Boolean(this.phoneStationId?.()), ...this.phone.status() }; }

  phoneInvite(options = {}) {
    if (!this.phoneStatus().enabled) throw new Error('Start network access with TLS before pairing a phone.');
    const request = typeof options === 'boolean' ? { scheduleAccess: options } : options ?? {};
    return this.phone.createInvite(this.url, {
      scheduleAccess: request.scheduleAccess === true, timerAccess: request.timerAccess === true && Boolean(this.phoneTimer),
      slideAccess: request.slideAccess !== false, stationId: request.guestAccess === true ? undefined : this.phoneStationId?.() ?? undefined
    });
  }

  phoneChanged() { this.changes.emit('change', 'phone-participants'); }

  phoneSetAccess(input) {
    this.phone.setAccess(input);
    this.phoneChanged();
    return this.phoneStatus();
  }

  phoneDisconnect() {
    this.phone.disconnect();
    this.phoneChanged();
    return this.phoneStatus();
  }

  phoneApprove(id) {
    this.phone.approve(id);
    this.phoneChanged();
    return this.phoneStatus();
  }

  phoneDecline(id) {
    this.phone.decline(id);
    this.phoneChanged();
    return this.phoneStatus();
  }

  async start(input) {
    const config = configSchema.parse(input);
    if (config.mode === 'off') {
      await this.stop();
      return this.status();
    }
    const handler = (req, res) => void this.handle(req, res);
    const secure = config.mode === 'network';
    const host = secure ? config.host : '127.0.0.1';
    const address = config.address ?? host;
    let cert;
    if (secure) {
      cert = readFileSync(config.certificate);
      const certificate = new X509Certificate(cert);
      const match = isIP(address) ? certificate.checkIP(address) : certificate.checkHost(address, { subject: 'never', partialWildcards: false });
      if (!match) throw new Error('Choose a TLS certificate that lists the advertised address in its Subject Alternative Names.');
    }
    const server = secure
      ? createHttps({ cert, key: readFileSync(config.key), minVersion: 'TLSv1.2' }, handler)
      : createHttp(handler);
    await this.stop();
    server.requestTimeout = 10000;
    server.headersTimeout = 5000;
    server.maxConnections = 128;
    server.keepAliveTimeout = 3000;
    server.setTimeout(10000);
    const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
    this.server = server;
    this.sockets = sockets;
    this.onPresentation = state => this.broadcastPresentation(state);
    this.onChange = (type, scope) => this.broadcast(type, scope);
    server.on('upgrade', (request, socket, head) => this.upgrade(request, socket, head));
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, host, () => { server.removeListener('error', reject); resolve(); });
      });
    } catch (error) {
      await this.stop();
      throw error;
    }
    const endpoint = new URL((secure ? 'https://' : 'http://') + (isIP(address) === 6 ? '[' + address + ']' : address) + ':' + server.address().port);
    this.hostHeader = endpoint.host;
    this.url = endpoint.origin;
    this.presentation.on('change', this.onPresentation);
    this.changes.on('change', this.onChange);
    this.heartbeat = setInterval(() => {
      for (const socket of sockets.clients) {
        if (!socket.alive) { socket.terminate(); continue; }
        socket.alive = false;
        socket.ping();
      }
    }, 20000);
    this.heartbeat.unref();
    return this.status();
  }

  async stop() {
    this.phone.disconnect();
    this.inviteRecord = null;
    this.attempts.clear();
    this.url = null;
    if (!this.server) return;
    clearInterval(this.heartbeat);
    this.presentation.off('change', this.onPresentation);
    this.changes.off('change', this.onChange);
    for (const socket of this.sockets.clients) socket.terminate();
    this.sockets.close();
    const server = this.server;
    this.server = null;
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await closed;
  }

  invite(data) {
    if (!this.url) throw new Error('Enable the API before pairing a device.');
    const { name, scopes: permissions } = z.object({ name: appName, scopes: z.array(z.enum(scopes)).min(1).max(scopes.length) }).parse(data);
    const code = secret();
    const expiresAt = Date.now() + 5 * 60 * 1000;
    this.inviteRecord = { hash: hash(code), expiresAt, name, scopes: [...new Set(permissions)] };
    return { code, expiresAt };
  }

  revoke(id) {
    this.store.revokeDevice(id);
    for (const socket of this.sockets?.clients ?? []) {
      if (socket.device.id === id) socket.close(1008, 'Access revoked');
    }
    return this.status();
  }

  pair(code, address) {
    const cutoff = Date.now() - 60000;
    for (const [key, attempt] of this.attempts) if (attempt.time < cutoff) this.attempts.delete(key);
    const attempt = this.attempts.get(address) ?? { time: Date.now(), count: 0 };
    if (++attempt.count > 12 || this.attempts.size > 500) throw new HttpError(429, 'Try pairing again in a minute.');
    this.attempts.set(address, attempt);
    const invite = this.inviteRecord;
    if (typeof code !== 'string' || code.length !== 32 || !invite || Date.now() > invite.expiresAt || hash(code) !== invite.hash) {
      throw new HttpError(401, 'Pairing code is invalid or expired.');
    }
    this.inviteRecord = null;
    const token = secret();
    const device = { id: randomUUID(), name: invite.name, scopes: invite.scopes, pairedAt: new Date().toISOString() };
    this.store.addDevice(device, hash(token));
    return { device, token };
  }

  verifyHost(req) {
    if (req.headers.origin || req.headers.host?.toLowerCase() !== this.hostHeader.toLowerCase()) {
      throw new HttpError(403, 'Use the configured API address from an authorized desktop client.');
    }
  }

  authenticate(req) {
    const token = /^Bearer ([A-Za-z0-9_-]{32})$/.exec(req.headers.authorization ?? '')?.[1];
    const device = token && this.store.deviceByToken(hash(token));
    if (!device) throw new HttpError(401, 'A paired bearer token is required.');
    return device;
  }

  require(device, scope) {
    if (!device.scopes.includes(scope)) throw new HttpError(403, 'Permission required: ' + scope);
  }

  projection(state, device) {
    const data = { revision: state.revision };
    if (device.scopes.includes('status:read')) Object.assign(data, { live: state.live, mode: state.mode, startedAt: state.startedAt, part: state.part, lyricRange: state.lyricRange });
    if (device.scopes.includes('preview:read')) data.preview = state.preview;
    return data;
  }

  activePhoneSchedule() {
    const { scheduleId, profileId } = this.store.getSettings();
    const schedule = this.store.getSchedule(scheduleId);
    return schedule?.profileId === profileId ? schedule : this.store.schedules(profileId)[0];
  }

  phoneScriptureTranslations(schedule) {
    const profile = this.store.profiles().find(value => value.id === schedule.profileId);
    const translations = this.store.translations();
    const primary = translations.find(value => value.id === profile?.translation) ?? translations[0];
    const secondary = translations.find(value => value.id === profile?.secondary && value.id !== primary?.id);
    return { primary, secondary };
  }

  phoneService(session, canControl) {
    if (!session.participant.verified) return {};
    const schedule = this.activePhoneSchedule();
    if (!schedule) return {};
    const service = {
      id: schedule.id, name: schedule.name,
      entries: schedule.entries.map(({ id, item }) => ({ id, title: item.title, kind: item.kind })),
      ...(canControl && session.slideAccess && session.participant.mixer ? { canTakeLive: true } : {})
    };
    if (!canControl || !session.scheduleAccess || !session.participant.canAddScripture) return { service };
    const { primary } = this.phoneScriptureTranslations(schedule);
    if (!primary) return { service };
    return { service, scripture: { translationId: primary.id, books: Object.entries(primary.books).map(([id, name]) => ({ id: Number(id), name })) } };
  }

  takePhoneServiceItem(input) {
    const { scheduleId, entryId, revision } = z.object({
      scheduleId: z.string().min(1).max(128), entryId: z.string().min(1).max(128), revision: z.number().int().nonnegative()
    }).strict().parse(input);
    const schedule = this.activePhoneSchedule();
    if (!schedule || schedule.id !== scheduleId || revision !== this.phone.snapshot().revision) {
      throw new HttpError(409, 'The service or live cue changed. Check the screen and try again.');
    }
    const item = schedule.entries.find(entry => entry.id === entryId)?.item;
    if (!item || !['song', 'scripture'].includes(item.kind)) throw new HttpError(404, 'That song or passage is no longer in this service.');
    const profile = this.store.profiles().find(value => value.id === schedule.profileId);
    const credit = item.kind === 'song' && item.source
      ? [item.source.author, item.source.copyright, 'Resurse Creștine · CC BY-NC-SA 3.0'].filter(Boolean).join(' · ') : '';
    const slides = songPresentationSlides(item).map(slide => ({
      ...slide, theme: slide.theme ?? profile?.theme, font: slide.font ?? profile?.font, transition: slide.transition ?? profile?.transition,
      ...(credit && { caption: [slide.caption, credit].filter(Boolean).join(' · ').slice(0, 18000) })
    }));
    this.presentation.command('take', { title: item.title, entryId, kind: item.kind, lowerThirdParts: item.lowerThirdParts, index: 0, slides });
    return this.phone.snapshot();
  }

  addPhoneScripture(input, participant) {
    const { scheduleId, translationId, book, chapter, verse, endVerse } = z.object({
      scheduleId: z.string().min(1).max(128), translationId: z.string().min(1).max(128),
      book: z.number().int().positive(), chapter: z.number().int().positive(),
      verse: z.number().int().positive(), endVerse: z.number().int().positive()
    }).strict().refine(value => value.endVerse >= value.verse && value.endVerse - value.verse < 200,
      'Choose a verse range from one chapter.').parse(input);
    const schedule = this.activePhoneSchedule();
    if (!schedule || schedule.id !== scheduleId) throw new HttpError(409, 'The active service changed. Check the schedule and try again.');
    const { primary, secondary } = this.phoneScriptureTranslations(schedule);
    if (primary?.id !== translationId) throw new HttpError(409, 'The service translation changed. Choose the passage again.');
    const rows = this.store.verses({ translation: primary.id, secondary: secondary?.id, book, chapter, verse, endVerse });
    if (rows.length !== endVerse - verse + 1 || rows.some(row => !row.text.trim())) {
      throw new HttpError(404, 'This translation does not have every verse in that range.');
    }
    const id = 'scripture:' + hash([primary.id, secondary?.id, book, chapter, verse, endVerse].join(':'));
    const title = `${rows[0].bookName} ${chapter}:${verse}${endVerse === verse ? '' : '-' + endVerse}`;
    if (schedule.entries.some(entry => entry.item.id === id)) return { title, added: false };
    if (schedule.entries.length >= 150) throw new HttpError(409, 'This schedule is full.');
    const item = { id, title, kind: 'scripture', language: primary.language, author: primary.title, slides: rows.map(row => {
      const reference = ` ${chapter}:${row.verse}`;
      const secondaryBook = row.secondaryBookName && row.secondaryBookName !== row.bookName ? ` (${row.secondaryBookName})` : '';
      return {
        id: id + ':' + row.verse, label: row.bookName + reference,
        heading: row.bookName + secondaryBook + reference, text: row.text, translationId: primary.id,
        secondary: secondary ? row.secondaryText ?? (primary.language === 'ro' ? 'Versetul lipsește în această traducere.' : 'Verse missing in this translation.') : undefined,
        secondaryTranslationId: row.secondaryText == null ? undefined : secondary?.id
      };
    }) };
    this.store.saveSchedule({ ...schedule, entries: [...schedule.entries, { item, addedBy: { id: participant.id, firstName: participant.firstName } }] });
    this.changes.emit('change', 'schedules', 'schedule:read');
    return { title, added: true };
  }

  addPhoneSong(input, participant) {
    const body = z.object({
      scheduleId: z.string().min(1).max(128),
      itemId: z.string().min(1).max(128)
    }).extend({
      song: z.object({
        title: z.string().trim().min(1).max(200),
        lyrics: z.string().trim().min(1).max(18000)
      }).optional()
    }).parse(input);
    const schedule = this.activePhoneSchedule();
    if (!schedule || schedule.id !== body.scheduleId) {
      throw new HttpError(409, 'The active schedule changed. Refresh the song list and try again.');
    }
    if (schedule.entries.some(entry => entry.item.id === body.itemId)) return { title: schedule.name, added: false };
    if (schedule.entries.length >= 150) throw new HttpError(409, 'This schedule is full.');
    const existing = this.store.records('SELECT value FROM items WHERE id = ?', body.itemId)[0];
    if (!body.song && existing?.kind !== 'song') throw new HttpError(404, 'That song is no longer in the library.');
    if (body.song && (!z.uuid().safeParse(body.itemId).success || existing)) {
      throw new HttpError(409, 'That song ID is already in use. Open the scan again.');
    }
    let saved;
    this.store.transaction(() => {
      if (body.song) {
        const profile = this.store.profiles().find(value => value.id === schedule.profileId);
        const sections = body.song.lyrics.replace(/\r\n/g, '\n').split(/\n[ \t]*\n/).map(text => text.trim()).filter(Boolean);
        saved = this.store.saveItem({
          id: body.itemId, title: body.song.title, kind: 'song', language: profile?.language ?? 'en',
          slides: sections.map((text, index) => ({ label: 'Verse ' + (index + 1), text }))
        });
      }
      const addedBy = participant?.verified ? { id: participant.id, firstName: participant.firstName } : undefined;
      this.store.saveSchedule({ ...schedule, entries: [...schedule.entries, { item: saved ?? existing, addedBy }] });
    });
    if (saved) {
      this.onPhoneSongSaved?.(saved);
      this.changes.emit('change', 'library', 'library:read');
    }
    this.changes.emit('change', 'schedules', 'schedule:read');
    return { title: schedule.name, added: true };
  }

  apiSchedule(body) {
    if (!Array.isArray(body?.entries)) return this.store.saveSchedule(body);
    const previous = typeof body.id === 'string' ? this.store.getSchedule(body.id)?.entries ?? [] : [];
    const entries = new Map(previous.map(entry => [entry.id, entry]));
    const input = body.entries.map(entry => {
      if (!entry || typeof entry !== 'object') return entry;
      const existing = entries.get(entry.id);
      return { ...entry, addedBy: existing?.item.id === entry.item?.id ? existing?.addedBy : undefined };
    });
    return this.store.saveSchedule({ ...body, entries: input });
  }

  async handlePhone(req, res, path, params) {
    if (!this.url?.startsWith('https://') || !req.socket.encrypted) {
      throw new HttpError(404, 'Phone remote is unavailable.');
    }
    const { host, origin, authorization } = req.headers;
    const localNavigation = path === '/remote' && req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate';
    if (host?.toLowerCase() !== this.hostHeader || (origin && origin !== this.url) ||
        (req.headers['sec-fetch-site'] === 'cross-site' && !localNavigation)) {
      throw new HttpError(403, 'Open the pairing link at the address shown in Ilumin8.');
    }
    const scanner = path.startsWith('/remote/scanner/');
    if ((remoteAssets.has(path) || scanner) && req.method === 'GET') {
      const { paired, inviteExpiresAt, approvalRequests } = this.phone.status();
      if (!paired && !inviteExpiresAt && !approvalRequests.length) throw new HttpError(404, 'Start phone pairing in Ilumin8.');
      const match = scanner ? bundledScannerAsset(path) : remoteAssets.get(path);
      if (!match) throw new HttpError(404, 'Endpoint not found.');
      const [name, type] = match;
      const asset = readFileSync(scanner ? name : join(__dirname, 'phone', name));
      res.writeHead(200, {
        'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type,
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self'; connect-src 'self'; media-src 'self' blob:; img-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Permissions-Policy': 'camera=(self), microphone=()'
      });
      return res.end(asset);
    }
    if (path === '/remote/pair' && req.method === 'POST') {
      const body = await readJson(req, 1024);
      const ticket = body?.statiTicket === undefined ? undefined : phoneTicket.parse(body.statiTicket);
      const resolved = ticket ? async (binding, stationId) => {
        if (!this.phoneResolveIdentity || this.phoneStationId?.() !== stationId) {
          throw new PhoneRemoteError(403, 'The Stați account is no longer connected to this computer.');
        }
        try { return await this.phoneResolveIdentity(ticket, binding); }
        catch (error) { throw new PhoneRemoteError(error.status === 0 ? 503 : 403, 'Your Stați profile could not be verified. Scan the clicker QR again.'); }
      } : undefined;
      const result = await this.phone.pair(body?.code, req.socket.remoteAddress, resolved);
      this.phoneChanged();
      return json(res, 201, result);
    }
    if (path === '/remote/state' && req.method === 'GET') {
      const session = this.phone.authenticate(authorization, { allowPending: true });
      if (session.request) return json(res, 202, { pending: true });
      const access = this.phone.access(session);
      const canControl = access === 'control';
      return json(res, 200, {
        ...this.phone.snapshot(), ...this.phoneService(session, canControl), ...(access === 'view' ? { access } : {}), ...(!session.slideAccess ? { slideAccess: false } : {}),
        ...(canControl && session.scheduleAccess && !session.participant.mixer ? { scheduleAccess: true } : {}),
        ...(canControl && session.timerAccess ? { timerAccess: true, timerEndAt: this.phoneTimer.read() } : {})
      });
    }
    if (path === '/remote/songs' && req.method === 'GET') {
      const { participant } = this.phone.authenticate(authorization, { permission: 'scheduleAccess' });
      if (participant.mixer) throw new HttpError(403, 'Mixer accounts use the active service.');
      const schedule = this.activePhoneSchedule();
      const query = params.get('q')?.slice(0, 300);
      const songs = this.store.items(query, 'song').slice(0, 30).map(({ id, title }) => ({ id, title }));
      return json(res, 200, { schedule: schedule ? { id: schedule.id, name: schedule.name } : null, songs });
    }
    if (path === '/remote/songs/add' && req.method === 'POST') {
      this.phone.authenticate(authorization, { charge: false, permission: 'scheduleAccess' });
      const body = await readJson(req, 80000);
      const session = this.phone.authenticate(authorization, { permission: 'scheduleAccess' });
      if (session.participant.mixer) throw new HttpError(403, 'Mixer accounts cannot upload or add songs to the service.');
      return json(res, 200, this.addPhoneSong(body, session.participant));
    }
    if (path === '/remote/schedule/live' && req.method === 'POST') {
      this.phone.authenticate(authorization, { charge: false, permission: 'slideAccess' });
      const body = await readJson(req, 1024);
      const { participant } = this.phone.authenticate(authorization, { permission: 'slideAccess' });
      if (!participant.verified || !participant.mixer) throw new HttpError(403, 'This action requires an approved Mixer account.');
      return json(res, 200, this.takePhoneServiceItem(body));
    }
    if (path === '/remote/scripture/add' && req.method === 'POST') {
      this.phone.authenticate(authorization, { charge: false, permission: 'scheduleAccess' });
      const body = await readJson(req, 1024);
      const { participant } = this.phone.authenticate(authorization, { permission: 'scheduleAccess' });
      if (!participant.verified || !participant.canAddScripture) throw new HttpError(403, 'A paired pastor can add scripture to the active service.');
      return json(res, 200, this.addPhoneScripture(body, participant));
    }
    if (path === '/remote/step' && req.method === 'POST') {
      this.phone.authenticate(authorization, { charge: false, permission: 'slideAccess' });
      const body = await readJson(req, 1024);
      this.phone.authenticate(authorization, { permission: 'slideAccess' });
      return json(res, 200, this.phone.step(body));
    }
    if (path === '/remote/timer' && req.method === 'POST') {
      this.phone.authenticate(authorization, { charge: false, permission: 'timerAccess' });
      const { seconds } = phoneStageTimer.parse(await readJson(req, 1024));
      this.phone.authenticate(authorization, { permission: 'timerAccess' });
      return json(res, 200, { timerEndAt: this.phoneTimer.write(seconds) });
    }
    throw new HttpError(404, 'Endpoint not found.');
  }

  async handle(req, res) {
    try {
      const url = new URL(req.url, this.url);
      if (url.origin !== this.url) throw new HttpError(403, 'Use the configured API address.');
      const path = url.pathname;
      if (remoteAssets.has(path) || path.startsWith('/remote/')) return await this.handlePhone(req, res, path, url.searchParams);
      this.verifyHost(req);
      const method = req.method;
      const params = url.searchParams;
      if (path === '/v1/openapi.json' && method === 'GET' && this.openapi) return json(res, 200, this.openapi);
      if (path === '/v1/pair' && method === 'POST') {
        const { code } = await readJson(req);
        return json(res, 201, this.pair(code, req.socket.remoteAddress));
      }
      const device = this.authenticate(req);
      if (method === 'GET') {
        switch (path) {
          case '/v1/songs': this.require(device, 'library:read'); return json(res, 200, this.store.items(params.get('q')?.slice(0, 300), 'song'));
          case '/v1/bible/translations': this.require(device, 'bible:read'); return json(res, 200, this.store.translations());
          case '/v1/bible/chapters':
            this.require(device, 'bible:read');
            return json(res, 200, this.store.chapters(params.get('translation'), Number(params.get('book'))));
          case '/v1/bible/verses': {
            this.require(device, 'bible:read');
            const reference = Object.fromEntries(['book', 'chapter', 'verse', 'endVerse'].filter(key => params.has(key)).map(key => [key, Number(params.get(key))]));
            return json(res, 200, this.store.verses({
              translation: params.get('translation'), secondary: params.get('secondary') ?? undefined, query: params.get('q')?.slice(0, 300), ...reference
            }));
          }
          case '/v1/status': this.require(device, 'status:read'); return json(res, 200, this.projection(this.presentation.state, device));
          case '/v1/preview': this.require(device, 'preview:read'); return json(res, 200, this.presentation.state.preview);
          case '/v1/displays': this.require(device, 'displays:read'); return json(res, 200, this.displays());
          case '/v1/profiles': this.require(device, 'schedule:read'); return json(res, 200, this.store.profiles());
          case '/v1/schedules': this.require(device, 'schedule:read'); return json(res, 200, this.store.schedules(params.get('profile') ?? ''));
        }
      }
      if (method === 'GET' && /^\/v1\/schedules\/[^/]+$/.test(path)) {
        this.require(device, 'schedule:read');
        const schedule = this.store.getSchedule(decodeURIComponent(path.split('/').at(-1)));
        if (!schedule) throw new HttpError(404, 'Schedule not found.');
        return json(res, 200, schedule);
      }
      if (path === '/v1/schedules' && method === 'POST') {
        this.require(device, 'schedule:write');
        const body = await readJson(req);
        this.require(this.authenticate(req), 'schedule:write');
        const value = this.apiSchedule(body);
        this.changes.emit('change', 'schedules', 'schedule:read');
        return json(res, 200, value);
      }
      if (method === 'DELETE' && /^\/v1\/schedules\/[^/]+$/.test(path)) {
        this.require(device, 'schedule:write');
        this.store.deleteSchedule(decodeURIComponent(path.split('/').at(-1)));
        this.changes.emit('change', 'schedules', 'schedule:read');
        return json(res, 200, { deleted: true });
      }
      if (path === '/v1/live' && method === 'POST') {
        this.require(device, 'live:control');
        const { action, payload } = await readJson(req);
        this.require(this.authenticate(req), 'live:control');
        this.presentation.command(action, payload);
        return json(res, 200, this.projection(this.presentation.state, device));
      }
      throw new HttpError(404, 'Endpoint not found.');
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof PhoneRemoteError) return json(res, error.status, { error: error.message, state: error.state });
      if (error instanceof HttpError) return json(res, error.status, { error: error.message });
      const message = error instanceof z.ZodError ? (error.issues[0]?.message ?? 'Invalid input.') : 'The request could not be applied to the current workspace.';
      return json(res, 400, { error: message });
    }
  }

  upgrade(req, socket, head) {
    try {
      this.verifyHost(req);
      if (req.url !== '/v1/events') throw new HttpError(404);
      const device = this.authenticate(req);
      if (this.sockets.clients.size >= 48) throw new HttpError(429);
      this.sockets.handleUpgrade(req, socket, head, ws => {
        ws.device = device;
        ws.alive = true;
        ws.on('pong', () => { ws.alive = true; });
        ws.on('error', () => ws.terminate());
        ws.on('message', () => ws.close(1008, 'Events are read-only'));
        if (device.scopes.some(scope => scope === 'status:read' || scope === 'preview:read')) {
          this.send(ws, { type: 'presentation', data: this.projection(this.presentation.state, device) });
        } else this.send(ws, { type: 'connected' });
      });
    } catch (error) {
      socket.end('HTTP/1.1 ' + (error.status ?? 400) + ' Rejected\r\nConnection: close\r\n\r\n');
    }
  }

  send(socket, event) {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 4_000_000) { socket.terminate(); return; }
    socket.send(JSON.stringify(event));
  }

  broadcastPresentation(state) {
    for (const socket of this.sockets.clients) {
      if (socket.device.scopes.some(scope => scope === 'status:read' || scope === 'preview:read')) {
        this.send(socket, { type: 'presentation', data: this.projection(state, socket.device) });
      }
    }
  }

  broadcast(type, scope) {
    for (const socket of this.sockets.clients) {
      if (socket.device.scopes.includes(scope)) this.send(socket, { type });
    }
  }
}

module.exports = { IntegrationServer, scopes };
