const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { EventEmitter } = require('node:events');
const { statSync } = require('node:fs');
const { isDeepStrictEqual } = require('node:util');
const { SaxesParser } = require('saxes');
const { z } = require('zod');
const { songPresentationSlides } = require('./song-order.mjs');

const id = z.string().min(1).max(128);
const line = z.string().trim().min(1).max(200);
const longText = z.string().max(18000);
const kinds = ['song', 'scripture', 'announcement', 'image', 'video', 'custom'];
const themes = ['Dusk', 'Meadow', 'Paper', 'Midnight'];
const font = z.string().trim().min(1).max(100);
const textColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a valid text color.');
const slide = z.object({
  id: id.default(randomUUID), label: line, text: longText.default(''),
  secondary: longText.optional(), caption: longText.optional(), secondaryCaption: longText.optional(), heading: longText.optional(),
  textColor: textColor.optional(), secondaryTextColor: textColor.optional(), translationId: id.optional(), secondaryTranslationId: id.optional(),
  textFont: font.optional(), secondaryTextFont: font.optional(), textBold: z.boolean().optional(), secondaryTextBold: z.boolean().optional(),
  textItalic: z.boolean().optional(), secondaryTextItalic: z.boolean().optional(),
  mediaId: z.uuid().optional(), mediaType: z.enum(['image', 'video']).optional(),
  backgroundId: z.uuid().nullable().optional(), backgroundType: z.enum(['image', 'video']).optional(),
  theme: z.enum(themes).optional(), font: font.optional(),
  transition: z.enum(['cut', 'fade']).optional()
}).refine(value => Boolean(value.text.trim() || value.mediaId || value.backgroundId), 'A slide needs text or media.');
const item = z.object({
  id: id.default(randomUUID), title: line, kind: z.enum(kinds), language: line.default('en'),
  author: z.string().max(200).default(''), tags: z.string().max(350).default(''), lowerThirdParts: z.boolean().optional(),
  source: z.object({
    provider: z.literal('resurse-crestine'),
    url: z.string().max(2500).regex(/^https:\/\/www\.resursecrestine\.ro\/cantece\/\d{1,12}\/(?:[\w-]|%[a-f0-9]{2})+$/i),
    author: z.string().max(200), copyright: z.string().max(500)
  }).optional(),
  slides: z.array(slide).min(1).max(200), order: z.array(id).max(250).default([])
}).superRefine((value, ctx) => {
  if (value.kind !== 'scripture' && value.slides.length > 150) {
    ctx.addIssue({ code: 'custom', path: ['slides'], message: 'Items other than scripture can contain up to 150 slides.' });
  }
  const ids = new Set(value.slides.map(s => s.id));
  if (ids.size !== value.slides.length || value.order.some(key => !ids.has(key))) {
    ctx.addIssue({ code: 'custom', message: 'Presentation order references an unknown or duplicate section.' });
  }
});
const entry = z.object({ id: id.default(randomUUID), item, addedBy: z.object({ id, firstName: line }).optional() });
const serviceStart = z.iso.datetime().refine(value => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}, 'Choose a valid service date and time.');
const schedule = z.object({ id: id.default(randomUUID), name: line, profileId: id, startsAt: serviceStart.optional(), entries: z.array(entry).max(150) })
  .refine(value => new Set(value.entries.map(e => e.id)).size === value.entries.length, 'Schedule entry IDs must be unique.');
const profile = z.object({
  id: id.default(randomUUID), name: line, language: line, theme: z.enum(themes).default('Dusk'),
  font: font.default('System'), transition: z.enum(['cut', 'fade']).default('fade'),
  translation: id.optional(), secondary: id.optional()
});

// Keep the preset IDs used by existing workspaces and schedule integrations.
const morningService = { id: 'english', name: 'Sunday Morning', language: 'en', theme: 'Dusk' };
const eveningService = { id: 'romanian', name: 'Sunday Evening', language: 'en', theme: 'Meadow' };
const morningSchedule = { id: 'sunday', name: morningService.name, profileId: morningService.id };
const eveningSchedule = { id: 'sunday-evening', name: eveningService.name, profileId: eveningService.id, entries: [] };
const textEffects = z.object({ shadow: z.boolean(), outline: z.boolean() }).default({ shadow: false, outline: false });
const settings = z.object({
  showLibrary: z.boolean().default(true), showSchedule: z.boolean().default(true),
  libraryPosition: z.enum(['above', 'below']).default('below'),
  libraryTab: z.enum(['songs', 'bible', 'media']).default('songs'),
  saveWorkspaceLayout: z.boolean().default(true),
  songTextEffects: textEffects, scriptureTextEffects: textEffects,
  scriptureChurchName: z.string().trim().max(100).default(''),
  appearance: z.enum(['system', 'light', 'dark']).default('system'), profileId: id.default(morningService.id),
  scheduleId: id.default(morningSchedule.id), displayId: z.number().int().nullable().default(null),
  uiLanguage: z.enum(['en', 'ro']).default('en'), logoId: z.uuid().nullable().default(null),
  logoStyle: z.enum(['church', 'app', 'background']).default('church'), logoShadow: z.boolean().default(false),
  logoBackgroundId: z.uuid().nullable().default(null), paymentImageId: z.uuid().nullable().default(null),
  backgroundId: z.uuid().nullable().default(null), backgroundType: z.enum(['image', 'video']).nullable().default(null),
  shortcuts: z.boolean().default(false),
  accentColor: z.union([textColor, z.literal('')]).default(''),
  keyBindings: z.partialRecord(z.enum(['previewPrevious', 'previewNext', 'livePrevious', 'liveNext', 'goLive', 'toggleOutput', 'clearOutput', 'blackOutput']),
    z.string().regex(/^(?:Control\+)?(?:Alt\+)?(?:Shift\+)?(?:Meta\+)?[A-Za-z0-9]{1,32}$/).refine(value => !value.endsWith('Escape')).nullable()).default({}),
  presentationRemote: z.boolean().default(false),
  displayLaunch: z.enum(['manual', 'on-live', 'always']).default('manual'),
  stopDisplaysAtSongEnd: z.boolean().default(false),
  scheduleDateFormat: z.enum(['compact', 'long', 'numeric']).default('compact'),
  scripturePicker: z.enum(['columns', 'dropdowns']).default('dropdowns'),
  resurseCrestine: z.boolean().default(true),
  songInboxUseMarker: z.boolean().default(false),
  songInboxMarker: z.string().trim().min(1).max(32).regex(/^[^\p{C}]+$/u).default('NV'),
  songSectionHighlight: z.boolean().default(true),
  songSectionColor: textColor.default('#eab54b')
});
const deck = z.object({
  title: line, entryId: id.optional(), kind: z.enum(kinds).optional(), lowerThirdParts: z.boolean().optional(), slides: z.array(slide).min(1).max(250), index: z.number().int().min(0)
}).refine(value => value.index < value.slides.length, 'Slide index is outside the deck.');
const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const searchKey = value => '%' + normalize(String(value ?? '').trim()).replace(/[\\%_]/g, '\\$&') + '%';
const phraseSpacing = value => value.replace(/[,.!?;:…\s]+/gu, ' ').trim();
const songPhrase = value => phraseSpacing(normalize(value));

function songSearchRank(term, title, search, value) {
  if (!phraseSpacing(search).includes(term)) return null;
  const opening = songPresentationSlides(JSON.parse(value)).find(slide => slide.text?.trim());
  if (opening) {
    const lyrics = opening.text.trimStart();
    const firstLine = songPhrase(lyrics.split(/\r?\n/, 1)[0]);
    const matchStart = songPhrase(lyrics).indexOf(term);
    if (matchStart === 0) return 0;
    if (matchStart > 0 && matchStart < firstLine.length) return 1;
  }
  const normalizedTitle = songPhrase(title);
  if (normalizedTitle === term) return 2;
  if (normalizedTitle.startsWith(term)) return 3;
  return 4;
}

const bookList = require('./bible-book-names.json').map(([name]) => name);
// A shared song folder can recognize the same examples on fresh installations.
const starterItems = [
  { id: '17ab76b4-b5de-4b2a-b52e-d01030e2b221', title: 'Welcome', kind: 'announcement', slides: [
    { id: '5746b092-d763-49ea-9db5-6ce3cb6ece5e', label: 'Welcome', text: 'Welcome to worship', caption: 'We’re glad you’re here', theme: 'Meadow' }
  ] },
  { id: 'a63e2642-cb0c-4dc8-9bba-d257faa022d4', title: 'Amazing Grace', kind: 'song', author: 'John Newton', tags: 'Hymn · Public domain', slides: [
    { id: '70079111-619a-4fbe-b963-2a6143f7dc93', label: 'Verse 1', text: 'Amazing grace! How sweet the sound\nThat saved a wretch like me!\nI once was lost, but now am found,\nWas blind, but now I see.' },
    { id: '638e324e-4187-4b2c-91b0-39664ea0abe5', label: 'Verse 2', text: '’Twas grace that taught my heart to fear,\nAnd grace my fears relieved;\nHow precious did that grace appear\nThe hour I first believed!' },
    { id: 'c3a36d0a-7c0e-4f88-9a12-584d0f118519', label: 'Verse 3', text: 'Through many dangers, toils, and snares,\nI have already come;\n’Tis grace hath brought me safe thus far,\nAnd grace will lead me home.' }
  ] },
  { id: '034bdd2c-b08c-4631-998a-899fa93e69ff', title: 'Prayer', kind: 'custom', slides: [
    { id: '5d1755d4-397a-4da7-894b-9f512d0ada25', label: 'Prayer', text: 'Let us pray', theme: 'Midnight' }
  ] },
  { id: 'fdc740a7-e39c-4580-a44d-c93e4b3ac6d3', title: 'Holy, Holy, Holy', kind: 'song', author: 'Reginald Heber', tags: 'Hymn · Public domain', slides: [
    { id: 'ad5dd418-5e67-457e-8c45-91c3a18fbeeb', label: 'Verse 1', text: 'Holy, holy, holy! Lord God Almighty!\nEarly in the morning our song shall rise to thee.\nHoly, holy, holy! Merciful and mighty!\nGod in three persons, blessed Trinity!' },
    { id: '54ebe497-9473-4f4f-9173-553a0fc3ef17', label: 'Verse 2', text: 'Holy, holy, holy! All the saints adore thee,\nCasting down their golden crowns around the glassy sea;\nCherubim and seraphim falling down before thee,\nWhich wert, and art, and evermore shalt be.' }
  ] },
  { id: '81ee6072-affe-499b-ad7b-c3e6e0439ae9', title: 'Doxology', kind: 'song', author: 'Thomas Ken', tags: 'Hymn · Public domain', slides: [
    { id: '245d7f21-3ee1-4854-91ac-997a4f9c3eef', label: 'Verse 1', text: 'Praise God, from whom all blessings flow;\nPraise him, all creatures here below;\nPraise him above, ye heavenly host;\nPraise Father, Son, and Holy Ghost.' }
  ] },
  { id: '5a2b2a14-7bcb-4f49-a116-fc0c398b30aa', title: 'Closing', kind: 'announcement', slides: [
    { id: 'd115b3e6-0e62-4eae-960d-5d9dac176305', label: 'Closing', text: 'Thank you for worshiping with us' }
  ] }
];

function sampleContent({ id, slides, ...value }) {
  return { ...value, slides: slides.map(({ id, ...section }) => section) };
}

function lyricParts(deck, index) {
  const slide = deck?.slides[index];
  if (deck?.kind !== 'song' || !slide?.text || slide.secondary) return null;
  const lines = slide.text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length) return null;
  const parts = [];
  for (let index = 0; index < lines.length; index += 2) parts.push(lines.slice(index, index + 2).join('\n'));
  return parts;
}

class Presentation extends EventEmitter {
  #liveSource = null;
  state = { revision: 0, preview: null, live: null, mode: 'clear', startedAt: null, part: 0 };

  constructor(resolveDeck = deck => deck, useParts = () => false) {
    super();
    this.resolveDeck = resolveDeck;
    this.useParts = useParts;
  }

  #activeLyrics(state) {
    const parts = this.useParts() && state.live && lyricParts(state.live, state.live.index);
    if (!parts || state.mode !== 'slide') return undefined;
    const part = Math.min(state.part, parts.length - 1);
    return { start: part * 2, count: parts[part].split('\n').length };
  }

  #update(change) {
    const state = { ...this.state, ...change, revision: this.state.revision + 1 };
    const range = this.#activeLyrics(state);
    state.lyricRange = isDeepStrictEqual(this.state.lyricRange, range) ? this.state.lyricRange : range;
    this.state = state;
    this.emit('change', this.state);
    return this.state;
  }

  refreshLyricRange() {
    const state = this.state;
    if (state.part && !this.useParts()) return this.#update({ part: 0 });
    return isDeepStrictEqual(state.lyricRange, this.#activeLyrics(state)) ? state : this.#update({});
  }

  refreshLive() {
    const { live } = this.state;
    if (!live) return this.state;
    const resolved = this.resolveDeck({ ...this.#liveSource, index: live.index });
    return isDeepStrictEqual(resolved, live) ? this.state : this.#update({ live: resolved });
  }

  command(action, payload) {
    const state = this.state;
    let change;
    switch (action) {
      case 'preview': change = { preview: payload === null ? null : deck.parse(payload) }; break;
      case 'take': case 'take-preview': {
        const takingPreview = action === 'take-preview';
        const selected = takingPreview || payload === undefined ? state.preview : deck.parse(payload);
        if (!selected) throw new Error('Select a slide in Preview first.');
        const effective = this.resolveDeck(selected);
        if (!takingPreview && state.mode === 'slide' && state.live && isDeepStrictEqual(effective, state.live) &&
            isDeepStrictEqual(selected, { ...this.#liveSource, index: state.live.index })) return state;
        this.#liveSource = structuredClone(selected);
        change = { live: structuredClone(effective), mode: 'slide', startedAt: Date.now(), part: 0 };
        if (takingPreview) change.preview = null;
        break;
      }
      case 'return-preview':
        if (!state.live || state.preview) return state;
        change = { preview: { ...this.#liveSource, index: state.live.index }, live: null, mode: 'clear', startedAt: null, part: 0 };
        this.#liveSource = null;
        break;
      case 'next': case 'previous': case 'jump': case 'next-part': case 'previous-part': {
        const live = state.live;
        if (!live) throw new Error('Send a slide live first.');
        const forward = action === 'next' || action === 'next-part';
        let index = action === 'jump' ? z.number().int().parse(payload) : live.index + (forward ? 1 : -1);
        let part = 0;
        if (this.useParts()) {
          if (action === 'next-part' && state.part + 1 < (lyricParts(live, live.index)?.length ?? 1)) {
            index = live.index;
            part = state.part + 1;
          } else if (action === 'previous-part') {
            if (state.part > 0) { index = live.index; part = state.part - 1; }
            else part = (lyricParts(live, index)?.length ?? 1) - 1;
          }
        }
        if (index >= live.slides.length && forward && state.mode === 'slide' && live.kind === 'song') this.emit('song-end');
        if (index < 0 || index >= live.slides.length || (index === live.index && part === state.part)) return state;
        change = index === live.index ? { part } : { live: { ...live, index }, part, startedAt: Date.now() };
        break;
      }
      case 'clear':
        if (state.mode === 'clear' && !state.live) return state;
        this.#liveSource = null;
        change = { mode: 'clear', live: null, startedAt: null, part: 0 }; break;
      case 'black': case 'logo': case 'payment':
        if (state.mode === action) return state;
        change = { mode: action }; break;
      case 'resume': {
        const mode = state.live ? 'slide' : 'clear';
        if (state.mode === mode) return state;
        change = { mode }; break;
      }
      default: throw new Error('Unknown presentation command.');
    }
    const result = this.#update(change);
    if (action === 'take' || action === 'take-preview') this.emit('take');
    return result;
  }
}

class Store {
  constructor(path) {
    this.db = new DatabaseSync(path, { allowExtension: false, enableDefensive: true });
    this.db.function('song_search_rank', { deterministic: true }, songSearchRank);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA trusted_schema = OFF;
      CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, search TEXT NOT NULL, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS schedules (id TEXT PRIMARY KEY, profile TEXT NOT NULL, value TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS schedules_profile ON schedules(profile);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS translations (id TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS verses (translation TEXT REFERENCES translations(id) ON DELETE CASCADE, book INTEGER, chapter INTEGER, verse INTEGER, text TEXT NOT NULL, search TEXT NOT NULL, PRIMARY KEY(translation, book, chapter, verse));
      CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, value TEXT NOT NULL);
    `);
    if (!this.readSetting('sundayServiceDefaults')) this.transaction(() => {
      if (this.readSetting('sundayServiceDefaults')) return;
      if (this.readSetting('initialized')) this.migrateServiceDefaults();
      else {
        this.seed();
        this.writeSetting('initialized', true);
      }
      this.writeSetting('sundayServiceDefaults', true);
    });
    if (!this.readSetting('shortcutOptIn')) this.transaction(() => {
      if (this.readSetting('shortcutOptIn')) return;
      if (this.readSetting('operator')?.shortcuts) this.setSettings({ shortcuts: false });
      this.writeSetting('shortcutOptIn', true);
    });
  }

  close() { this.db.close(); }
  transaction(callback) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  verifyRestorable() {
    this.getSettings();
    const profiles = this.profiles();
    if (!profiles.length) throw new Error('Backup contains no service profiles.');
    profiles.forEach(value => profile.parse(value));
    this.schedules().forEach(value => schedule.parse(value));
    this.records('SELECT value FROM items').forEach(value => item.parse(value));
    for (const translation of this.translations()) {
      if (!translation || typeof translation.id !== 'string' || typeof translation.title !== 'string' || !translation.books || typeof translation.books !== 'object') {
        throw new Error('Backup contains invalid translation settings.');
      }
    }
    this.db.prepare('SELECT id, kind, title, search FROM items LIMIT 0').all();
    this.db.prepare('SELECT translation, book, chapter, verse, text, search FROM verses LIMIT 0').all();
    this.db.prepare('SELECT id, token, value FROM devices LIMIT 0').all();
  }

  seed() {
    this.saveProfile(morningService);
    this.saveProfile(eveningService);
    const entries = starterItems.map(data => ({ item: this.saveItem(data) }));
    this.saveSchedule({ ...morningSchedule, entries });
    this.saveSchedule(eveningSchedule);
  }

  migrateServiceDefaults() {
    const profiles = this.profiles();
    const activeProfile = this.getSettings().profileId;
    const matches = legacy => isDeepStrictEqual(profiles.find(value => value.id === legacy.id), profile.parse(legacy));
    const nameAvailable = preset => !profiles.some(value => value.id !== preset.id && normalize(value.name) === normalize(preset.name));
    const unused = id => activeProfile !== id && this.schedules(id).length === 0;

    if (matches({ ...morningService, name: 'English Service' }) && nameAvailable(morningService)) {
      this.saveProfile(morningService);
    }
    if (matches({ ...eveningService, name: 'Romanian Service', language: 'ro' }) && nameAvailable(eveningService)) {
      const replaceLanguage = unused(eveningService.id);
      this.saveProfile({ ...eveningService, language: replaceLanguage ? eveningService.language : 'ro' });
      if (replaceLanguage && !this.getSchedule(eveningSchedule.id)) this.saveSchedule(eveningSchedule);
    }
    if (matches({ id: 'youth', name: 'Youth Service', language: 'en', theme: 'Midnight' }) && unused('youth')) {
      this.db.prepare('DELETE FROM profiles WHERE id = ?').run('youth');
    }

    const sample = this.getSchedule(morningSchedule.id);
    if (sample?.name === 'Sunday Worship' && sample.profileId === morningSchedule.profileId &&
        isDeepStrictEqual(sample.entries.map(({ item }) => sampleContent(item)), starterItems.map(data => sampleContent(item.parse(data))))) {
      this.saveSchedule({ ...sample, name: morningSchedule.name });
    }
  }

  records(query, ...args) { return this.db.prepare(query).all(...args).map(row => JSON.parse(row.value)); }
  readSetting(key) { return this.records('SELECT value FROM settings WHERE key = ?', key)[0]; }
  writeSetting(key, value) {
    this.db.prepare('INSERT OR REPLACE INTO settings VALUES (?, ?)').run(key, JSON.stringify(value));
    return value;
  }
  getSettings() { return settings.parse(this.readSetting('operator') ?? {}); }
  setSettings(patch) { return this.writeSetting('operator', settings.parse({ ...this.getSettings(), ...patch })); }
  items(query = '', kind = '', language = '') {
    const term = kind === 'song' ? songPhrase(String(query ?? '')) : '';
    if (term) {
      // A phrase can wrap onto the next lyric line. The rank function checks the full phrase
      // after SQL finds candidates with all of its words in the right order.
      const pattern = searchKey(term).replaceAll(' ', '%');
      return this.records(`
        WITH matches AS MATERIALIZED (
          SELECT title, value, song_search_rank(?, title, search, value) AS rank
          FROM items
          WHERE kind = 'song' AND (? = '' OR LOWER(json_extract(value, '$.language')) = LOWER(?))
            AND search LIKE ? ESCAPE '\\'
        )
        SELECT value FROM matches WHERE rank IS NOT NULL
        ORDER BY rank, title COLLATE NOCASE LIMIT 500
      `, term, language, language, pattern);
    }
    return this.records(`
      SELECT value FROM items
      WHERE (? = '' OR kind = ? OR (? = 'media' AND kind NOT IN ('song', 'scripture')))
        AND (? = '' OR LOWER(json_extract(value, '$.language')) = LOWER(?))
        AND search LIKE ? ESCAPE '\\'
      ORDER BY title COLLATE NOCASE LIMIT 500
    `, kind, kind, kind, language, language, searchKey(query));
  }
  saveItem(data) {
    const value = item.parse(data);
    const searchable = normalize([value.title, value.author, value.tags, value.language, ...value.slides.map(s => s.text)].join(' '));
    this.db.prepare('INSERT OR REPLACE INTO items VALUES (?, ?, ?, ?, ?)').run(value.id, value.kind, value.title, searchable, JSON.stringify(value));
    return value;
  }
  deleteItem(key) { this.db.prepare('DELETE FROM items WHERE id = ?').run(id.parse(key)); }
  profiles() { return this.records('SELECT value FROM profiles ORDER BY rowid'); }
  saveProfile(data) {
    const value = profile.parse(data);
    this.db.prepare('INSERT INTO profiles VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').run(value.id, JSON.stringify(value));
    return value;
  }
  deleteProfile(key) {
    return this.transaction(() => {
      const fallback = this.profiles().find(value => value.id !== key);
      if (!fallback) throw new Error('Keep at least one service profile.');
      const active = this.getSettings();
      for (const scheduled of this.schedules(id.parse(key))) this.saveSchedule({ ...scheduled, profileId: fallback.id });
      this.db.prepare('DELETE FROM profiles WHERE id = ?').run(key);
      if (active.profileId === key) this.setSettings({ profileId: fallback.id });
      return this.profiles();
    });
  }
  schedules(profileId = '') {
    return this.records("SELECT value FROM schedules WHERE (? = '' OR profile = ?) ORDER BY rowid DESC", profileId, profileId);
  }
  getSchedule(key) { return this.records('SELECT value FROM schedules WHERE id = ?', id.parse(key))[0]; }
  saveSchedule(data) {
    const value = schedule.parse(data);
    if (data.id && !Object.hasOwn(data, 'startsAt')) {
      const start = this.getSchedule(data.id)?.startsAt;
      if (start) value.startsAt = start;
    }
    if (value.startsAt === undefined) delete value.startsAt;
    if (!this.profiles().some(candidate => candidate.id === value.profileId)) throw new Error('Choose an existing service profile.');
    this.db.prepare('INSERT INTO schedules VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET profile = excluded.profile, value = excluded.value').run(value.id, value.profileId, JSON.stringify(value));
    return value;
  }
  setScheduleStart(key, startsAt) {
    const current = this.getSchedule(key);
    if (!current) throw new Error('Choose an existing schedule.');
    return this.saveSchedule({ ...current, startsAt: startsAt === null ? undefined : serviceStart.parse(startsAt) });
  }
  deleteSchedule(key) { this.db.prepare('DELETE FROM schedules WHERE id = ?').run(id.parse(key)); }
  translations() { return this.records('SELECT value FROM translations ORDER BY rowid'); }
  setBibleProjectCopyright(key, show) { return this.updateBibleAppearance(key, { projectCopyright: z.boolean().parse(show) }); }
  setBibleTextColor(key, color) { return this.updateBibleAppearance(key, { textColor: textColor.parse(color) }); }
  setBibleStyle(key, style) {
    const { color, ...styleFields } = z.object({
      font: font.optional(), bold: z.boolean().optional(), italic: z.boolean().optional(), color: textColor.optional(),
      projectCopyright: z.boolean().optional()
    }).parse(style);
    return this.updateBibleAppearance(key, { ...styleFields, ...(color ? { textColor: color } : {}) });
  }
  updateBibleAppearance(key, patch) {
    const translation = this.records('SELECT value FROM translations WHERE id = ?', id.parse(key))[0];
    if (!translation) throw new Error('Choose an imported translation.');
    const value = { ...translation, ...patch };
    this.db.prepare('UPDATE translations SET value = ? WHERE id = ?').run(JSON.stringify(value), key);
    return value;
  }
  removeBible(key) { this.db.prepare('DELETE FROM translations WHERE id = ?').run(id.parse(key)); }
  saveBible({ verses, ...metadata }) {
    if (!verses.length) throw new Error('No verses were found in the file.');
    const value = { id: randomUUID(), ...metadata, count: verses.length };
    this.transaction(() => {
      this.db.prepare('INSERT INTO translations VALUES (?, ?)').run(value.id, JSON.stringify(value));
      const insert = this.db.prepare('INSERT INTO verses VALUES (?, ?, ?, ?, ?, ?)');
      for (const { book, chapter, verse, text } of verses) insert.run(value.id, book, chapter, verse, text, normalize(text));
    });
    return value;
  }
  verses(options) {
    const { translation, secondary, book, chapter, verse, endVerse, query } = z.object({
      translation: id, secondary: id.optional(), book: z.number().int().positive().optional(),
      chapter: z.number().int().positive().optional(), verse: z.number().int().positive().optional(),
      endVerse: z.number().int().positive().optional(), query: z.string().max(300).optional()
    }).parse(options);
    const t = this.translations().find(value => value.id === translation);
    if (!t) return [];
    const other = this.translations().find(value => value.id === secondary && value.id !== translation);
    const args = [other?.id ?? '', t.id];
    const restrictions = ['v.translation = ?'];
    if (book) { restrictions.push('v.book = ?'); args.push(book); }
    if (chapter) { restrictions.push('v.chapter = ?'); args.push(chapter); }
    if (verse) { restrictions.push('v.verse BETWEEN ? AND ?'); args.push(verse, endVerse ?? verse); }
    if (query?.trim()) { restrictions.push("v.search LIKE ? ESCAPE '\\'"); args.push(searchKey(query)); }
    const rows = this.db.prepare(`
      SELECT v.book, v.chapter, v.verse, v.text, s.text AS secondaryText
      FROM verses v LEFT JOIN verses s ON s.translation = ? AND s.book = v.book AND s.chapter = v.chapter AND s.verse = v.verse
      WHERE ${restrictions.join(' AND ')} ORDER BY v.book, v.chapter, v.verse LIMIT 200
    `).all(...args);
    return rows.map(row => ({
      ...row, bookName: t.books[row.book] ?? bookList[row.book - 1] ?? String(row.book),
      translationTitle: t.title, copyright: t.copyright,
      secondaryBookName: other?.books[row.book], secondaryTitle: other?.title, secondaryCopyright: other?.copyright
    }));
  }
  chapters(translation, book) {
    return this.db.prepare('SELECT DISTINCT chapter FROM verses WHERE translation = ? AND book = ? ORDER BY chapter').all(id.parse(translation), z.number().int().positive().parse(book)).map(row => row.chapter);
  }
  saveMedia(record) { this.db.prepare('INSERT OR REPLACE INTO media VALUES (?, ?)').run(record.id, JSON.stringify(record)); return record; }
  media(key) { return this.records('SELECT value FROM media WHERE id = ?', key)[0]; }
  allMedia() { return this.records('SELECT value FROM media'); }
  devices() { return this.records('SELECT value FROM devices ORDER BY rowid DESC'); }
  deviceByToken(hash) { return this.records('SELECT value FROM devices WHERE token = ?', hash)[0]; }
  addDevice(device, hash) { this.db.prepare('INSERT INTO devices VALUES (?, ?, ?)').run(device.id, hash, JSON.stringify(device)); }
  revokeDevice(key) { this.db.prepare('DELETE FROM devices WHERE id = ?').run(id.parse(key)); }
}

function splitBookNames(value) {
  if (typeof value !== 'string') return {};
  const names = value.split(',').map(name => name.trim().replace(/^"|"$/g, ''));
  return Object.fromEntries(names.map((name, index) => [index + 1, name]).filter(([, name]) => name));
}

function checkedVerse(book, chapter, verse, text) {
  if (![book, chapter, verse].every(number => Number.isSafeInteger(number) && number > 0 && number <= 300) || typeof text !== 'string' || text.length > 18000) {
    throw new Error('The Bible contains an unsupported verse record.');
  }
  return { book, chapter, verse, text: text.trim() };
}

function importVerseView(path, language) {
  if (statSync(path).size > 100 * 1024 * 1024) throw new Error('Bible files must be under 100 MB.');
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false, enableDefensive: true });
  try {
    db.exec('PRAGMA trusted_schema = OFF');
    const tables = db.prepare("SELECT name, type FROM pragma_table_list WHERE schema = 'main' AND name IN ('words','configuration')").all();
    if (tables.length !== 2 || tables.some(t => t.type !== 'table')) throw new Error('The expected VerseVIEW tables were not found.');
    const meta = db.prepare('SELECT title, description, copyrights, booknames FROM configuration LIMIT 1').get();
    if (!meta || !meta.title) throw new Error('The VerseVIEW translation is missing a title.');
    const rows = db.prepare('SELECT bookNum, chNum, verseNum, word FROM words ORDER BY bookNum, chNum, verseNum LIMIT 100001').all();
    if (rows.length > 100000) throw new Error('This file exceeds the verse limit.');
    const books = splitBookNames(meta.booknames);
    const verses = rows.map(row => checkedVerse(row.bookNum, row.chNum, row.verseNum, row.word)).filter(v => v.text);
    for (const v of verses) books[v.book] ??= bookList[v.book - 1] ?? String(v.book);
    return { title: String(meta.title), description: String(meta.description ?? ''), copyright: String(meta.copyrights ?? ''), books, language: line.parse(language), verses };
  } finally { db.close(); }
}

function importXml(xml, language) {
  const parser = new SaxesParser();
  const books = {};
  const verses = [];
  const stack = [];
  let format;
  let title = '';
  let copyright = '';
  let description = '';
  let book = 0, chapter = 0, verse = 0, content = '', collecting = '';
  parser.on('doctype', () => { throw new Error('DOCTYPE declarations are unsupported.'); });
  parser.on('opentag', ({ name, attributes }) => {
    const tag = name.toLowerCase();
    if (stack.length >= 48) throw new Error('This Bible XML is nested more deeply than supported.');
    stack.push(tag);
    const path = stack.join('/');
    switch (path) {
      case 'bible': format = 'legacy'; break;
      case 'xmlbible': format = 'zefania'; title = attributes.biblename ?? ''; break;
      case 'bible/b': book++; chapter = 0; books[book] ??= bookList[book - 1] ?? String(book); break;
      case 'xmlbible/biblebook': book = Number(attributes.bnumber); books[book] = attributes.bname ?? bookList[book - 1] ?? String(book); break;
      case 'bible/b/c': chapter++; verse = 0; break;
      case 'xmlbible/biblebook/chapter': chapter = Number(attributes.cnumber); break;
      case 'bible/b/c/v': verse++; collecting = path; content = ''; break;
      case 'xmlbible/biblebook/chapter/vers': verse = Number(attributes.vnumber); collecting = path; content = ''; break;
      case 'bible/title': case 'bible/copyright': case 'xmlbible/information/title':
      case 'xmlbible/information/rights': case 'xmlbible/information/description':
        collecting = path; content = ''; break;
    }
  });
  function collect(text) {
    if (!collecting) return;
    if (content.length + text.length > 18000) throw new Error('An XML field exceeds the text limit.');
    content += text;
  }
  parser.on('text', collect);
  parser.on('cdata', collect);
  parser.on('closetag', () => {
    if (stack.join('/') === collecting) {
      if (collecting.endsWith('/v') || collecting.endsWith('/vers')) {
        if (verses.length >= 100000) throw new Error('This file exceeds the verse limit.');
        const value = checkedVerse(book, chapter, verse, content);
        if (value.text) verses.push(value);
      } else if (collecting.endsWith('/title')) title ||= content.trim();
      else if (collecting.endsWith('/description')) description = content.trim();
      else copyright = content.trim();
      collecting = '';
    }
    stack.pop();
  });
  parser.write(xml).close();
  if (!format || !verses.length) throw new Error('Choose a VerseVIEW or Zefania XML Bible containing verses.');
  return { title: title || 'Imported Bible', description, copyright, books, language: line.parse(language), verses };
}

module.exports = { lyricParts, Store, Presentation, importVerseView, importXml, normalize, themes, validateItem: data => item.parse(data), validateSettings: data => settings.parse(data) };
