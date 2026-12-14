const { app, BrowserWindow, Menu, dialog, ipcMain, nativeImage, nativeTheme, systemPreferences, screen, session, protocol, clipboard, shell, safeStorage } = require('electron');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { EventEmitter } = require('node:events');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { closeSync, createReadStream, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { copyFile, mkdir, realpath } = require('node:fs/promises');
const { basename, dirname, extname, join, resolve } = require('node:path');
const { Readable } = require('node:stream');
const { toDataURL } = require('qrcode');
const { Store, Presentation, importVerseView, importXml, lyricParts } = require('./core.cjs');
const { followCues } = require('./song-order.mjs');
const { SongFolder } = require('./song-folder.cjs');
const resurseCrestine = require('./resurse-crestine.cjs');
const { songFolderChoices, songsDirectory } = require('./song-locations.cjs');
const { wallpaperFolder, wallpaperPaths, wallpaperKey, withDefaultBackground } = require('./backgrounds.cjs');
const { IntegrationServer, scopes } = require('./api.cjs');
const { createUpdates } = require('./updater.cjs');
const { OutputWindows } = require('./output-windows.cjs');
const { StatiConnection, production: statiOrigin } = require('./stati-sync.cjs');
const symbolNames = new Set(Object.values(require('./sf-symbols.json')));

app.setName('Ilumin8');
if (process.env.ILUMIN8_TEST_DATA && !app.isPackaged) app.setPath('userData', resolve(process.env.ILUMIN8_TEST_DATA));
protocol.registerSchemesAsPrivileged([
  { scheme: 'ilumin8-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ...(process.platform === 'darwin' ? [{ scheme: 'ilumin8-symbol', privileges: { standard: true, secure: true, corsEnabled: true } }] : [])
]);

const changes = new EventEmitter();
const presentation = new Presentation(
  deck => withDefaultBackground(deck, store.getSettings()),
  () => outputConfiguration().routes.some(route => route.role !== 'stage' && (route.layout ?? defaultLayout(route.role)) === 'lower-third')
);
const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' };
const songFolderSetting = 'song-folder-connection';
const apiNetworkSetting = 'api-network-config';
const fileLimit = 512 * 1024 * 1024;
const bundleLimit = 96 * 1024 * 1024;
const scheduleFileLimit = 150 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
let systemAccent;
let operator, libraryPopup, outputWindows, stageTimerEndAt = null, store, api, dataRoot, mediaRoot, pointer, apiUpdate = Promise.resolve();
let songFolder, songFolderCheck, songFolderTimer, songFolderError;
let songFolderConfiguration = Promise.resolve();
let updates, stati, statiTimer;
let preferencesWindow, preferencesNativeSidebar = false, quitting = false;
let recentBibleReferences = [];
let preferencesPanel = 'appearance';
const onWindows = process.platform === 'win32';
const settingsPanels = new Set(['appearance', 'profiles', 'bible', 'library', 'displays', 'backgrounds', 'features', 'shortcuts', 'api', 'backup', 'updates']);
const settingsEvents = new Set(['appearance', 'system-accent', 'configuration', 'profiles', 'translations', 'library', 'song-folder', 'displays', 'app-update', 'stati', 'phone-participants', 'stage-timer']);
const settingsActions = new Set([
  'bootstrap', 'closePreferences', 'preferencesLocation', 'settingsSidebar', 'settingsControls', 'systemFonts', 'setSettings', 'saveProfile', 'deleteProfile',
  'pickMedia', 'importBible', 'removeBible', 'setBibleProjectCopyright', 'setBibleTextColor', 'setBibleStyle', 'bibleSample', 'libraryInfo', 'openLibraryFolder',
  'songFolderStatus', 'connectSongFolder', 'disconnectSongFolder', 'checkSongFolder', 'openSongFolder',
  'displays', 'outputConfiguration', 'openOutput', 'closeOutput', 'identifyDisplay', 'setStageTimer', 'saveOutputConfiguration',
  'wallpapers', 'pickWallpapers', 'scanWallpaperFolder', 'openWallpaperFolder',
  'apiStatus', 'apiStart', 'apiInvite', 'apiRevoke', 'tlsFile', 'phoneStatus', 'startPhoneNetwork',
  'phoneInvite', 'phoneApprove', 'phoneDecline', 'phoneDisconnect', 'phoneSetAccess',
  'statiStatus', 'statiPair', 'statiOpenPairing', 'statiConfigure', 'statiSync', 'statiDisconnect', 'backup', 'restore', 'updateStatus',
  'checkForUpdates', 'installUpdate', 'copy'
]);

function sendTo(window, event) {
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('workspace-event', event);
}
function send(event) {
  sendTo(operator, event);
  if (settingsEvents.has(event.type)) sendTo(preferencesWindow, event);
}
function notify(type, scope) { changes.emit('change', type, scope); }

const defaultLayout = role => role === 'stream' ? 'lower-third' : 'full';

function getOutput(role, configuredLayout) {
  const { revision, live, mode, startedAt, part, lyricRange } = presentation.state;
  const { logoId, uiLanguage, songTextEffects, scriptureTextEffects } = store.getSettings();
  const textEffects = live?.kind === 'song' ? songTextEffects : live?.kind === 'scripture' ? scriptureTextEffects : undefined;
  const layout = configuredLayout ?? defaultLayout(role);
  let slide = live?.slides[live.index];
  const parts = role !== 'stage' && layout === 'lower-third' && slide ? lyricParts(live, live.index) : null;
  if (parts) slide = { ...slide, text: parts[part] ?? parts[0] };
  const output = { revision, slide, mode, startedAt, logoId, layout, textEffects,
    songLines: !!parts, lyricRange: role === 'stage' ? lyricRange : undefined };
  if (role === 'stage') {
    const cues = followCues(live);
    const stage = outputConfiguration().stage;
    output.stage = {
      title: live?.title, currentRepeat: cues.currentRepeat,
      ...(stage.nextCue && { next: cues.next, nextRepeat: cues.nextRepeat }),
      timerEndAt: stageTimerEndAt, uiLanguage, ...stage
    };
  }
  return output;
}

function operatorDisplay() {
  return operator && !operator.isDestroyed() ? screen.getDisplayMatching(operator.getBounds()).id : screen.getPrimaryDisplay().id;
}

function displayList() {
  const primary = screen.getPrimaryDisplay().id;
  const desktop = operatorDisplay();
  return screen.getAllDisplays().map((display, index) => {
    const role = outputWindows?.role(display.id);
    return {
      id: display.id, label: display.label || 'Display ' + (index + 1), width: display.size.width, height: display.size.height,
      primary: display.id === primary, operator: display.id === desktop, output: role === 'audience', stage: role === 'stage', stream: role === 'stream'
    };
  });
}

function secure(window) {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
}

let macGlass, latestGlassLayout, operatorGlass = false, workspaceGlass = false;
const symbolPNGs = new Map();
function loadMacGlass() {
  const filename = app.isPackaged ? join(process.resourcesPath, '../Frameworks/macos-glass.node') : join(__dirname, '../build/macos-glass.node');
  return macGlass ??= require(filename);
}

function serveSymbol(request) {
  const url = new URL(request.url);
  const name = url.pathname.slice(1);
  if (url.hostname !== 'native' || url.search || !symbolNames.has(name) || !['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, { status: 404 });
  }
  if (!symbolPNGs.has(name)) {
    try { symbolPNGs.set(name, loadMacGlass().renderSymbol(name)); }
    catch { symbolPNGs.set(name, null); }
  }
  const png = symbolPNGs.get(name);
  if (!png) return new Response(null, { status: 404 });
  return new Response(request.method === 'HEAD' ? null : png, {
    headers: {
      'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400',
      'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff'
    }
  });
}

function attachMacGlass(window) {
  if (process.platform !== 'darwin' || Number(process.getSystemVersion().split('.')[0]) < 26) return false;
  try {
    return loadMacGlass().attach(window.getNativeWindowHandle(), panel => {
      if (panel === 'toggle-output') void toggleOutputs().catch(error => send({ type: 'operator-error', message: error.message }));
      else if (panel === 'wallpapers') send({ type: panel });
      else showPreferences(panel === 'displays' ? 'displays' : undefined);
    }, store.getSettings().uiLanguage === 'ro');
  } catch (error) {
    console.warn('Could not load the native macOS toolbar.', error.message);
    return false;
  }
}

function settingsTitle() { return store.getSettings().uiLanguage === 'ro' ? 'Setări' : 'Settings'; }
function revealPreferences(window) {
  window.show();
  sendTo(window, { type: 'settings-visibility', visible: true });
}
function showPreferences(panel) {
  if (process.platform !== 'darwin' && (!onWindows || !operator)) return false;
  if (panel !== undefined && !settingsPanels.has(panel)) throw new Error('Unknown settings section.');
  preferencesPanel = panel ?? preferencesPanel;
  if (preferencesWindow) {
    sendTo(preferencesWindow, { type: 'settings-panel', panel: preferencesPanel });
    if (!preferencesWindow.webContents.isLoadingMainFrame()) revealPreferences(preferencesWindow);
    return true;
  }
  const window = new BrowserWindow({
    width: 780, height: 640, minWidth: 660, minHeight: 520, useContentSize: true, show: false,
    ...(onWindows ? { parent: operator } : {}),
    title: settingsTitle(), backgroundColor: onWindows ? workspaceBackground() : nativeTheme.shouldUseDarkColors ? '#1e1e20' : '#f4f4f7',
    titleBarStyle: 'default', maximizable: false, minimizable: false, fullscreenable: false,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true }
  });
  preferencesWindow = window;
  if (onWindows) window.removeMenu();
  secure(window);
  window.on('page-title-updated', event => event.preventDefault());
  window.once('ready-to-show', () => { if (!window.isDestroyed() && !quitting) revealPreferences(window); });
  window.on('close', event => {
    if (quitting) return;
    event.preventDefault();
    window.hide();
    sendTo(window, { type: 'settings-visibility', visible: false });
  });
  window.on('closed', () => { preferencesWindow = undefined; preferencesNativeSidebar = false; });
  void window.loadFile(join(__dirname, '../dist/index.html'), { hash: 'settings/' + preferencesPanel })
    .catch(error => { if (!window.isDestroyed()) window.destroy(); console.warn('Could not load Settings.', error.message); });
  return true;
}

function updatePreferencesSidebar(input, window) {
  const { sections, selected, searchPlaceholder, emptyLabel, account } = input ?? {};
  if (!settingsPanels.has(selected) || !Array.isArray(sections) || sections.length !== settingsPanels.size ||
      new Set(sections.map(section => section?.id)).size !== settingsPanels.size ||
      !sections.every(section => section && settingsPanels.has(section.id) &&
        typeof section.title === 'string' && section.title.length > 0 && section.title.length <= 120 &&
        symbolNames.has(section.symbol) && Array.isArray(section.destinations) && section.destinations.length <= 16 &&
        section.destinations.every(result => result && /^[A-Za-z0-9-]{1,48}$/.test(result.id) &&
          typeof result.title === 'string' && result.title.length > 0 && result.title.length <= 120 &&
          Array.isArray(result.keywords) && result.keywords.length <= 24 &&
          result.keywords.every(word => typeof word === 'string' && word.length <= 120))) ||
      ![searchPlaceholder, emptyLabel].every(value => typeof value === 'string' && value.length > 0 && value.length <= 120)) {
    throw new Error('Invalid settings sidebar.');
  }
  preferencesPanel = selected;
  if (onWindows) return false;
  if (!app.isPackaged && process.env.ILUMIN8_TEST_SETTINGS_FALLBACK === '1') return false;
  try {
    const addon = loadMacGlass();
    const handle = window.getNativeWindowHandle();
    let profile;
    if (typeof account?.name === 'string' && account.name.length <= 95 && typeof account.subtitle === 'string' && account.subtitle.length <= 120) {
      profile = { name: account.name, subtitle: account.subtitle };
      if (typeof account.avatar === 'string' && account.avatar.length <= 1_398_132 &&
          /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(account.avatar)) {
        const photo = nativeImage.createFromDataURL(account.avatar).resize({ width: 72, height: 72 });
        const jpeg = photo.isEmpty() ? Buffer.alloc(0) : photo.toJPEG(84);
        if (jpeg.length && jpeg.length < 12_000) profile.avatar = jpeg.toString('base64');
      }
    }
    const json = JSON.stringify({ sections, selected, searchPlaceholder, emptyLabel, account: profile, accent: store.getSettings().accentColor || systemAccent });
    if (preferencesNativeSidebar && addon.updateSettingsSidebar?.(handle, json)) return true;
    preferencesNativeSidebar = addon.attachSettingsSidebar?.(handle, json, destination => {
      const [panel, target] = destination.split(':');
      if (settingsPanels.has(panel) && (!target || /^[A-Za-z0-9-]{1,48}$/.test(target)) && window === preferencesWindow) {
        preferencesPanel = panel;
        sendTo(window, { type: 'settings-panel', panel, target });
      }
    }) === true;
    return preferencesNativeSidebar;
  } catch {
    preferencesNativeSidebar = false;
    return false;
  }
}

function refreshSystemAccent() {
  let accent;
  try {
    const rgba = systemPreferences.getAccentColor();
    if (/^[a-f\d]{8}$/i.test(rgba)) accent = '#' + rgba.slice(0, 6).toLowerCase();
  } catch {}
  if (systemAccent !== accent) {
    systemAccent = accent;
    send({ type: 'system-accent', accent });
  }
}

function workspaceBackground() {
  if (onWindows) return nativeTheme.shouldUseDarkColors ? '#202020' : '#f3f3f3';
  return nativeTheme.shouldUseDarkColors ? '#161615' : '#faf9f6';
}

function createOperator() {
  const glassSupported = process.platform === 'darwin' && Number(process.getSystemVersion().split('.')[0]) >= 26;
  const background = workspaceBackground();
  operator = new BrowserWindow({
    width: 1480, height: 980, minWidth: 960, minHeight: 670, show: false,
    // Vibrancy enables Electron's alpha compositor without hiding the native title bar.
    ...(glassSupported ? { backgroundColor: '#00000000', vibrancy: 'under-window' } : { backgroundColor: background }),
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true }
  });
  secure(operator);
  operator.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url !== 'about:blank' || frameName !== 'ilumin8-content-library' || libraryPopup || !store.getSettings().showLibrary) {
      return { action: 'deny' };
    }
    return { action: 'allow', overrideBrowserWindowOptions: {
      parent: operator, title: 'Ilumin8 · Library', width: 425, height: 720, minWidth: 320, minHeight: 380,
      fullscreenable: false, backgroundColor: workspaceBackground()
    } };
  });
  operator.webContents.on('did-create-window', window => {
    libraryPopup = window;
    secure(window);
    window.on('closed', () => { libraryPopup = null; send({ type: 'library-docked' }); });
  });
  operator.on('enter-full-screen', () => libraryPopup?.close());
  operatorGlass = attachMacGlass(operator);
  updateToolbar();
  if (glassSupported && macGlass) {
    try {
      operator.setVibrancy(null);
      workspaceGlass = macGlass.attachWorkspace(operator.getNativeWindowHandle());
    } catch (error) {
      console.warn('Could not load macOS workspace glass.', error.message);
    }
  }
  if (!workspaceGlass) operator.setBackgroundColor(background);
  operator.once('ready-to-show', () => operator?.show());
  operator.on('move', () => { outputWindows.syncBounds(); send({ type: 'displays' }); });
  operator.on('focus', () => { void checkSongFolder(); });
  operator.on('closed', () => {
    operator = null;
    operatorGlass = false;
    workspaceGlass = false;
    latestGlassLayout = null;
    if (onWindows) preferencesWindow?.destroy();
    outputWindows.closeAll();
  });
  void operator.loadFile(join(__dirname, '../dist/index.html'));
}

function outputConfiguration() {
  const settings = store.readSetting('display-routing');
  const legacyDisplayId = store.getSettings().displayId;
  const routes = settings ?? (legacyDisplayId === null ? [] : [{ id: legacyDisplayId, role: 'audience' }]);
  const stage = store.readSetting('stage-presentation') ?? { clock: true, nextCue: true };
  return { routes, stage, timerEndAt: stageTimerEndAt };
}

function updateToolbar() {
  if (operatorGlass && operator && !operator.isDestroyed()) {
    const { live, mode } = presentation.state;
    macGlass.updateToolbar?.(operator.getNativeWindowHandle(), outputWindows?.size > 0,
      mode === 'slide' && live?.kind === 'song');
  }
}

function outputChanged() {
  updateToolbar();
  notify('displays', 'displays:read');
}

function persistRoutes(routes) {
  store.writeSetting('display-routing', routes);
  presentation.refreshLyricRange();
  store.setSettings({ displayId: routes.find(route => route.role === 'audience')?.id ?? null });
}

async function saveOutputConfiguration({ routes, stage }) {
  const selected = outputWindows.validate(routes);
  if (!stage || typeof stage.clock !== 'boolean' || typeof stage.nextCue !== 'boolean') {
    throw new Error('Choose valid stage display options.');
  }
  if (outputWindows.size) await outputWindows.apply(selected);
  persistRoutes(selected);
  store.writeSetting('stage-presentation', { clock: stage.clock, nextCue: stage.nextCue });
  outputWindows.broadcast();
  outputChanged();
  return outputConfiguration();
}

async function openOutput(selection) {
  if (updates.snapshot().phase === 'installing') throw new Error('Ilumin8 is restarting to install an update.');
  const routes = await outputWindows.apply(selection);
  persistRoutes(routes);
  return displayList();
}

function closeOutput() { outputWindows.closeAll(); return displayList(); }

async function identifyDisplay({ id, role } = {}) {
  const display = displayList().find(candidate => candidate.id === id && !candidate.operator);
  if (!display) throw new Error('Choose a connected extended display.');
  if (!['audience', 'stream', 'stage', ''].includes(role)) throw new Error('Choose a role for the display.');
  await outputWindows.identify(id, { name: display.label, role, lang: store.getSettings().uiLanguage });
}

async function toggleOutputs() {
  if (outputWindows.size || outputWindows.pending) return closeOutput();
  if (updates.snapshot().phase === 'installing') throw new Error('Ilumin8 is restarting to install an update.');
  const usable = new Set(displayList().filter(display => !display.operator).map(display => display.id));
  const routes = outputConfiguration().routes.filter(route => usable.has(route.id));
  if (!routes.length) {
    if (!showPreferences('displays')) send({ type: 'display-settings' });
    return displayList();
  }
  await outputWindows.apply(routes);
  return displayList();
}

async function systemFonts() {
  if (process.platform === 'darwin') {
    try { return loadMacGlass().fontFamilies?.() ?? []; } catch { return []; }
  }
  if (!onWindows) return [];
  const command = 'Add-Type -AssemblyName System.Drawing; [System.Drawing.FontFamily]::Families | ForEach-Object Name';
  try {
    const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, timeout: 5000 });
    return [...new Set(stdout.split(/\r?\n/).map(name => name.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  } catch { return []; }
}

function setStageTimer(seconds) {
  if (seconds !== null && (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 180 * 60)) {
    throw new Error('Set a timer between one second and three hours.');
  }
  stageTimerEndAt = seconds === null ? null : Date.now() + seconds * 1000;
  outputWindows.broadcast('stage');
  send({ type: 'stage-timer', timerEndAt: stageTimerEndAt });
  return stageTimerEndAt;
}

function fileOptions(title, name, extensions) { return { title, properties: ['openFile'], filters: [{ name, extensions }] }; }
async function pick(title, name, extensions, window = operator) {
  const selection = await dialog.showOpenDialog(window, fileOptions(title, name, extensions));
  return selection.canceled ? undefined : selection.filePaths[0];
}

async function addMedia(path, metadata = {}) {
  const extension = extname(path).toLowerCase();
  const contentType = mime[extension];
  if (!contentType || statSync(path).size > fileLimit) throw new Error('Choose a supported media file under 512 MB.');
  const media = { id: randomUUID(), name: basename(path), extension, contentType, type: contentType.startsWith('video/') ? 'video' : 'image', ...metadata };
  const destination = join(mediaRoot, media.id + extension);
  try {
    await copyFile(path, destination);
    return store.saveMedia(media);
  }
  catch (error) { rmSync(destination, { force: true }); throw error; }
}

const wallpaperExtensions = Object.keys(mime).map(extension => extension.slice(1));
const wallpapersDirectory = () => join(dataRoot, 'Wallpapers');
let wallpaperBatch = Promise.resolve();

function wallpapers() {
  return store.allMedia().filter(asset => asset.wallpaperKey).sort((first, second) => first.name.localeCompare(second.name));
}

function importWallpaperPaths(paths) {
  const next = wallpaperBatch.then(async () => {
    const known = new Set(wallpapers().map(asset => asset.wallpaperKey));
    const problems = [];
    let imported = 0;
    for (const path of paths) {
      try {
        if (!Object.hasOwn(mime, extname(path).toLowerCase())) throw new Error('Unsupported image or video format.');
        const key = await wallpaperKey(path, fileLimit);
        if (known.has(key)) continue;
        await addMedia(path, { wallpaperKey: key });
        known.add(key);
        imported++;
      } catch (error) { problems.push({ name: basename(path), message: error.message }); }
    }
    return { assets: wallpapers(), imported, problems };
  });
  wallpaperBatch = next.catch(() => {});
  return next;
}

function validateDefaultBackground(patch) {
  if (!patch.backgroundId) return { ...patch, backgroundType: null };
  const asset = store.media(patch.backgroundId);
  if (!asset?.wallpaperKey) throw new Error('Choose a background from the wallpaper library.');
  return { ...patch, backgroundType: asset.type };
}

function serveMedia(request) {
  const key = new URL(request.url).pathname.slice(1);
  const media = uuid.test(key) ? store.media(key) : null;
  if (!media || !Object.hasOwn(mime, media.extension)) return new Response(null, { status: 404 });
  const file = join(mediaRoot, key + media.extension);
  if (!existsSync(file)) return new Response(null, { status: 404 });
  const size = statSync(file).size;
  const headers = { 'Content-Type': mime[media.extension], 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' };
  const range = request.headers.get('range');
  if (!range) return new Response(request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(file)), { headers: { ...headers, 'Content-Length': String(size) } });
  const parts = /^bytes=(\d*)-(\d*)$/.exec(range);
  const start = parts?.[1] ? Number(parts[1]) : Math.max(0, size - Number(parts?.[2]));
  const end = Math.min(size - 1, parts?.[1] && parts[2] ? Number(parts[2]) : size - 1);
  if (!parts || (!parts[1] && !parts[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  return new Response(request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(file, { start, end })), {
    status: 206, headers: { ...headers, 'Content-Length': String(end - start + 1), 'Content-Range': 'bytes ' + start + '-' + end + '/' + size }
  });
}

function readLimited(path, limit) {
  if (statSync(path).size > limit) throw new Error('The selected file exceeds the size limit.');
  return readFileSync(path);
}

function decodeBibleXml(data) {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le', { fatal: true }).decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be', { fatal: true }).decode(data);
  const encoding = /encoding=["']([a-z0-9_-]+)["']/i.exec(data.subarray(0, 240).toString('ascii'))?.[1] ?? 'utf-8';
  return new TextDecoder(encoding, { fatal: true }).decode(data);
}

function importSongText(source, filename, language) {
  const sections = [];
  let label = 'Verse 1';
  let lines = [];
  function flush() {
    if (lines.some(line => line.trim())) sections.push({ label, text: lines.join('\n').trim() });
    lines = [];
  }
  for (const line of source.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const header = /^\s*\[(.+)]\s*$/.exec(line) ??
      /^\s*((?:verse|chorus|bridge|refrain|strof[ăa]|refren|punte)(?:\s+\d+)?)\s*:?\s*$/iu.exec(line);
    if (header) { flush(); label = header[1]; }
    else lines.push(line);
  }
  flush();
  return { title: basename(filename, '.txt'), kind: 'song', language, slides: sections };
}

function mediaReferences(schedule) {
  return [...new Set(schedule.entries.flatMap(({ item }) => item.slides.flatMap(slide => [slide.mediaId, slide.backgroundId].filter(Boolean))))];
}

function portableSchedule(schedule) {
  let total = 0;
  const media = mediaReferences(schedule).map(key => {
    const record = store.media(key);
    if (!record) throw new Error('A schedule media file is missing.');
    const path = join(mediaRoot, record.id + record.extension);
    total += statSync(path).size;
    if (total > bundleLimit) throw new Error('Schedule media exceeds 96 MB. Use a workspace backup for larger media.');
    return { ...record, bytes: readFileSync(path).toString('base64') };
  });
  return { format: 'ilumin8-schedule', version: 1, schedule, media };
}

function unpackSchedule(bundle, profileId) {
  if (!bundle || bundle.format !== 'ilumin8-schedule' || bundle.version !== 1 || !Array.isArray(bundle.media)) throw new Error('Choose an Ilumin8 schedule export.');
  const mappings = new Map();
  const newFiles = [];
  try {
    return store.transaction(() => {
      let total = 0;
      for (const record of bundle.media) {
        if (!uuid.test(record.id) || !Object.hasOwn(mime, record.extension) || typeof record.bytes !== 'string' || mappings.has(record.id)) throw new Error('Invalid schedule media.');
        const bytes = Buffer.from(record.bytes, 'base64');
        total += bytes.length;
        if (!bytes.length || total > bundleLimit) throw new Error('Schedule media is invalid or exceeds 96 MB.');
        const contentType = mime[record.extension];
        const asset = { id: randomUUID(), extension: record.extension, name: String(record.name ?? 'Media').slice(0, 200), contentType, type: contentType.startsWith('video/') ? 'video' : 'image' };
        const path = join(mediaRoot, asset.id + asset.extension);
        newFiles.push(path);
        writeFileSync(path, bytes, { flag: 'wx' });
        store.saveMedia(asset);
        mappings.set(record.id, asset.id);
      }
      for (const entry of bundle.schedule.entries) {
        for (const slide of entry.item.slides) {
          for (const field of ['mediaId', 'backgroundId']) {
            if (!slide[field]) continue;
            const newId = mappings.get(slide[field]);
            if (!newId) throw new Error('A schedule media file is missing from this export.');
            slide[field] = newId;
          }
        }
      }
      return store.saveSchedule({ ...bundle.schedule, id: undefined, profileId });
    });
  } catch (error) {
    for (const file of newFiles) rmSync(file, { force: true });
    throw error;
  }
}

function writeAtomic(path, contents) {
  const temporary = join(dirname(path), '.ilumin8-' + randomUUID());
  try { writeFileSync(temporary, contents); renameSync(temporary, path); }
  finally { rmSync(temporary, { force: true }); }
}

async function copyAssets(from, to, records) {
  mkdirSync(to, { recursive: true });
  for (const record of records) {
    if (!uuid.test(record.id) || !Object.hasOwn(mime, record.extension)) throw new Error('Backup contains invalid media records.');
    const name = record.id + record.extension;
    await copyFile(join(from, name), join(to, name));
  }
}

async function createBackup(_data, window) {
  const result = await dialog.showOpenDialog(window, { title: 'Choose a folder for your backup', properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled) return;
  const base = result.filePaths[0];
  const stamp = new Date().toISOString().slice(0, 10);
  const name = 'Ilumin8 Backup ' + stamp + ' ' + randomUUID().slice(0, 6);
  const target = join(base, name);
  const temporary = target + '.partial';
  mkdirSync(temporary);
  try {
    const database = join(temporary, 'workspace.sqlite');
    store.db.prepare('VACUUM INTO ?').run(database);
    const copy = new DatabaseSync(database);
    try {
      copy.exec("DELETE FROM devices; DELETE FROM settings WHERE key IN ('song-folder', 'song-folder-connection', 'api-network-config'); VACUUM");
    } finally { copy.close(); }
    await copyAssets(mediaRoot, join(temporary, 'media'), store.allMedia());
    writeFileSync(join(temporary, 'manifest.json'), JSON.stringify({ format: 'ilumin8-workspace', version: 1, createdAt: new Date().toISOString() }, null, 2));
    renameSync(temporary, target);
    return name;
  } catch (error) {
    rmSync(temporary, { recursive: true, force: true });
    throw error;
  }
}

async function restoreBackup(_data, window) {
  const result = await dialog.showOpenDialog(window, { title: 'Choose an Ilumin8 backup folder', properties: ['openDirectory'] });
  if (result.canceled) return false;
  const source = result.filePaths[0];
  const manifest = JSON.parse(readLimited(join(source, 'manifest.json'), 2048).toString('utf8'));
  if (manifest.format !== 'ilumin8-workspace' || manifest.version !== 1) throw new Error('Choose a compatible Ilumin8 backup.');
  const confirmed = await dialog.showMessageBox(window, {
    type: 'warning', message: 'Restore this workspace and restart Ilumin8?', detail: 'This closes the audience output and switches to the selected backup. The current workspace folder is kept.',
    buttons: ['Cancel', 'Restore and Restart'], defaultId: 0, cancelId: 0
  });
  if (confirmed.response !== 1) return false;
  const generation = randomUUID();
  const target = join(app.getPath('userData'), generation);
  mkdirSync(target);
  try {
    const database = join(target, 'workspace.sqlite');
    await copyFile(join(source, 'workspace.sqlite'), database);
    const restored = new DatabaseSync(database, { allowExtension: false, enableDefensive: true });
    try {
      restored.exec('PRAGMA trusted_schema = OFF');
      if (restored.prepare('PRAGMA integrity_check(1)').get().integrity_check !== 'ok') throw new Error('Backup database failed its integrity check.');
      const tables = restored.prepare("SELECT name, type FROM pragma_table_list WHERE schema = 'main'").all();
      if (restored.prepare("SELECT 1 FROM sqlite_schema WHERE type IN ('trigger','view') LIMIT 1").get()) throw new Error('Backup contains unsupported schema objects.');
      for (const name of ['settings', 'items', 'profiles', 'schedules', 'translations', 'verses', 'media', 'devices']) {
        if (!tables.some(table => table.name === name && table.type === 'table')) throw new Error('Backup is missing required data.');
      }
      await copyAssets(join(source, 'media'), join(target, 'media'), restored.prepare('SELECT value FROM media').all().map(row => JSON.parse(row.value)));
      restored.exec("DELETE FROM devices; DELETE FROM settings WHERE key IN ('song-folder', 'song-folder-connection', 'api-network-config')");
    } finally { restored.close(); }
    const staged = new Store(database);
    try { staged.verifyRestorable(); }
    finally { staged.close(); }
    writeAtomic(pointer, generation);
  } catch (error) {
    rmSync(target, { recursive: true, force: true });
    throw error;
  }
  app.relaunch();
  app.quit();
  return true;
}

const glassPanelKinds = new Set(['schedule', 'library', 'preview', 'live', 'dialog']);

function validGlassRect(rect) {
  return rect && [rect.x, rect.y, rect.width, rect.height].every(value => Number.isFinite(value) && Math.abs(value) <= 30000)
    && rect.width > 0 && rect.height > 0;
}

function layoutGlass(layout) {
  if (!workspaceGlass || !operator || operator.isDestroyed()) return;
  const { width, height, panels, controls } = layout ?? {};
  if (![width, height].every(value => Number.isFinite(value) && value > 0 && value <= 30000) ||
      !Array.isArray(panels) || panels.length > glassPanelKinds.size ||
      !panels.every(panel => validGlassRect(panel) && glassPanelKinds.has(panel.kind)) ||
      !Array.isArray(controls) || controls.length > 80 ||
      !controls.every(button => validGlassRect(button) &&
        (button.appearance === undefined || button.appearance === 'primary' || button.appearance === 'selected'))) {
    throw new Error('Invalid workspace control layout.');
  }
  latestGlassLayout = { width, height, panels, controls };
  macGlass.layoutWorkspace(operator.getNativeWindowHandle(), latestGlassLayout, nativeTheme.shouldUseDarkColors);
}

function songFolderStatus() {
  const connected = store.readSetting(songFolderSetting) ?? null;
  const choices = songFolderChoices(app.getPath('home')).map(({ root, ...choice }) => choice);
  const result = songFolder.status();
  return { connected, choices, ...result, error: songFolderError ?? result.error };
}

function publishSongFolder(previousGeneration) {
  if (songFolder.status().generation !== previousGeneration) notify('library', 'library:read');
  send({ type: 'song-folder' });
}

function changeSongFolder(operation) {
  const next = songFolderConfiguration.then(operation);
  songFolderConfiguration = next.catch(() => {});
  return next;
}

function checkSongFolder() {
  if (songFolderCheck) return songFolderCheck;
  if (!store?.readSetting(songFolderSetting)) return Promise.resolve();
  const previousGeneration = songFolder.status().generation;
  songFolderCheck = changeSongFolder(async () => {
    const connected = store.readSetting(songFolderSetting);
    if (!connected) return;
    try {
      if (songFolder.status().folder !== connected.folder) await songFolder.attach(connected.folder);
      else await songFolder.refresh();
      songFolderError = null;
    } catch (error) { songFolderError = error.message; }
    finally { publishSongFolder(previousGeneration); }
  }).finally(() => { songFolderCheck = null; });
  return songFolderCheck;
}

async function connectSongFolder(id, window) {
  let root, provider;
  if (id === 'choose') {
    const selection = await dialog.showOpenDialog(window, {
      title: 'Choose a synced location for songs',
      properties: ['openDirectory']
    });
    if (selection.canceled) return songFolderStatus();
    root = selection.filePaths[0];
    provider = 'Synced folder';
  } else {
    const choice = songFolderChoices(app.getPath('home')).find(candidate => candidate.id === id);
    if (!choice) throw new Error('The synced folder is no longer available. Open the provider or choose another folder.');
    ({ root, provider } = choice);
  }
  const folder = songsDirectory(await realpath(root));
  return changeSongFolder(async () => {
    if (store.readSetting(songFolderSetting)) throw new Error('Disconnect the current song folder before linking another one.');
    const previousGeneration = songFolder.status().generation;
    await mkdir(folder, { recursive: true });
    await songFolder.attach(folder);
    const status = songFolder.status();
    if (!status.ready) {
      await songFolder.detach();
      throw new Error(status.error ?? 'Could not open the song folder.');
    }
    store.writeSetting(songFolderSetting, { folder: status.folder ?? folder, provider });
    songFolderError = null;
    publishSongFolder(previousGeneration);
    return songFolderStatus();
  });
}

function disconnectSongFolder() {
  return changeSongFolder(async () => {
    await songFolder.detach();
    store.writeSetting(songFolderSetting, null);
    songFolderError = null;
    send({ type: 'song-folder' });
    return songFolderStatus();
  });
}

function syncSongChange(operation) {
  if (!store.readSetting(songFolderSetting)) return;
  const before = songFolder.status().generation;
  void operation().then(() => {
    songFolderError = null;
    publishSongFolder(before);
  }).catch(error => {
    songFolderError = error.message;
    publishSongFolder(before);
  });
}

let libraryTransferBusy = false;
async function importLibrary(window, language, archivePath) {
  if (libraryTransferBusy) throw new Error('Finish the current library import first.');
  const profileId = store.getSettings().profileId;
  const profile = store.profiles().find(item => item.id === profileId);
  const check = () => {
    if (quitting || window.isDestroyed() || window !== operator ||
        profileId !== store.getSettings().profileId) throw new Error('The window or service profile changed. Start the import again.');
  };
  const { readTransfer, importTransfer, maxArchiveBytes } = require('./stati-transfer.cjs');
  libraryTransferBusy = true;
  try {
    check();
    let transfer;
    if (archivePath) {
      transfer = await readTransfer(readLimited(archivePath, maxArchiveBytes));
    } else {
      const choice = await dialog.showOpenDialog(window, {
        title: 'Choose a song library and its subfolders', properties: ['openDirectory']
      });
      if (choice.canceled) return;
      check();
      const root = await realpath(choice.filePaths[0]);
      const common = ['home','desktop','documents','downloads'].map(key=>app.getPath(key));
      if (common.includes(root) || root === dataRoot) throw new Error('Choose a dedicated song folder, such as your ProPresenter Lyrics library.');
      window.setProgressBar(2);
      transfer = await require('./legacy/library.cjs').scanLibrary(root, language, check);
    }
    check();
    window.setProgressBar(-1);
    const songCount = count => count + (count === 1 ? ' song' : ' songs');
    const samples = [...transfer.songs.values()].slice(0,4).map(song=>song.title).join(' · ');
    const problems = transfer.problems?.slice(0,5).join('\n');
    const detail = [samples, transfer.skipped ? transfer.skipped+' skipped. Review the originals.' : '',
      problems, transfer.recognized ? 'Review lyrics read from '+transfer.recognized+' scanned files.' : '',
      'Originals and existing edits are kept. Exact duplicates are skipped.',
      stati.settings().publish ? 'Eligible songs upload automatically when Ilumin8 is paired with Stați.' : 'Automatic Stați uploads are off.'
    ].filter(Boolean).join('\n\n');
    if (!transfer.songs.size) {
      await dialog.showMessageBox(window,{type:'info',message:'No songs could be converted.',detail});
      return;
    }
    const decision = await dialog.showMessageBox(window,{
      type:'question', message:'Import '+songCount(transfer.songs.size)+(transfer.schedules.length ? ' and '+transfer.schedules.length+(transfer.schedules.length === 1 ? ' schedule' : ' schedules') : '')+' into '+profile.name+'?',
      detail, buttons:['Cancel','Import'], defaultId:1, cancelId:0
    });
    if (decision.response !== 1) return;
    check();
    const {saved,schedules,duplicates} = importTransfer(store,transfer,profileId);
    if (saved.length) {
      syncSongsSaved(saved);
      notify('library','library:read');
    }
    if (schedules.length) notify('schedules','schedule:read');
    await dialog.showMessageBox(window,{
      type:'info', message:'Library import complete',
      detail:songCount(saved.length)+' added · '+duplicates+' already in the library · '+schedules.length+' schedules added · '+transfer.skipped+' skipped.\n\n'+
        (!stati.info?.paired ? 'Connect Ilumin8 to your Stați account to upload songs.' :
          stati.settings().publish ? 'Check the last upload in Stați account settings before uninstalling Stați.' : 'Automatic song uploads are off in Stați account settings.')
    });
  } finally {
    if (!window.isDestroyed()) window.setProgressBar(-1);
    libraryTransferBusy = false;
  }
}

function syncSongsSaved(items) {
  // The folder reconciles the entire library in one pass, even for a large ZIP.
  if (items.some(item => item.kind === 'song')) syncSongChange(() => songFolder.onSongSaved());
}

function createStatiConnection() {
  const secret = join(dataRoot, 'stati-device.enc');
  const temporary = secret + '.part';
  const origin = !app.isPackaged && /^http:\/\/localhost:(?:8787|8790)$/.test(process.env.ILUMIN8_STATI_DEV_ORIGIN ?? '')
    ? process.env.ILUMIN8_STATI_DEV_ORIGIN : statiOrigin;
  const requireProtection = async () => {
    if ((process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') ||
        !(await safeStorage.isAsyncEncryptionAvailable())) {
      throw new Error('Secure credential storage is unavailable on this computer.');
    }
  };
  return new StatiConnection({
    origin, store,
    loadSecret: async () => {
      if (!existsSync(secret)) return null;
      const encrypted = readFileSync(secret);
      await requireProtection();
      const { result } = await safeStorage.decryptStringAsync(encrypted);
      return result;
    },
    saveSecret: async credential => {
      await requireProtection();
      try {
        const encrypted = await safeStorage.encryptStringAsync(credential);
        writeFileSync(temporary, encrypted, { mode: 0o600 });
        renameSync(temporary, secret);
      } finally { rmSync(temporary, { force: true }); }
    },
    clearSecret: () => rmSync(secret, { force: true }),
    changed: status => send({ type: 'stati', status }),
    onImported: songs => {
      syncSongsSaved(songs);
      notify('library', 'library:read');
    }
  });
}

async function statiStatus({ setup = false, name } = {}) {
  const status = setup ? await stati.pair(name) : await stati.status();
  if (!status.invitation) return status;
  return { ...status, invitation: { ...status.invitation, qr: await toDataURL(status.invitation.url, { width: 232, margin: 1 }) } };
}

function startApi(config) {
  const operation = apiUpdate.then(async () => {
    const value = await api.start(config);
    if (config.mode === 'network') {
      const { host, port, certificate, key, address } = config;
      store.writeSetting(apiNetworkSetting, { mode: 'network', host, port, certificate, key, address });
    }
    return value;
  });
  apiUpdate = operation.catch(() => {});
  return operation;
}

function phoneStatus() {
  return { ...api.phoneStatus(), configured: Boolean(store.readSetting(apiNetworkSetting)) };
}

const actions = {
  searchResurseSongs: query => {
    if (!store.getSettings().resurseCrestine) throw new Error('Resurse Creștine is disabled in Settings.');
    return resurseCrestine.searchSongs(query);
  },
  getResurseSong: match => {
    if (!store.getSettings().resurseCrestine) throw new Error('Resurse Creștine is disabled in Settings.');
    return resurseCrestine.getSong(match);
  },
  openPreferences: showPreferences,
  closePreferences: () => preferencesWindow?.close(),
  preferencesLocation: () => preferencesPanel,
  settingsSidebar: updatePreferencesSidebar,
  scheduleNameSheet: async ({ title, field, confirm, cancel, initial }) => {
    if (process.platform !== 'darwin') return { supported: false };
    if (![title, field, confirm, cancel, initial].every(value =>
      typeof value === 'string' && value.length <= 200 && !value.includes('\0'))) throw new Error('Invalid schedule sheet.');
    let native;
    try { native = loadMacGlass(); } catch { return { supported: false }; }
    const sheet = native.showScheduleSheet?.(operator.getNativeWindowHandle(), title, field, confirm, cancel, initial);
    return sheet ? { supported: true, name: await sheet } : { supported: false };
  },
  scheduleMenu: ({ x, y, labels }) => new Promise(resolve => {
    if (!operator || !Number.isFinite(x) || !Number.isFinite(y) ||
      !Array.isArray(labels) || labels.length !== 6 ||
      !labels.every(label => typeof label === 'string' && label.length > 0 && label.length <= 80)) {
      resolve(null);
      return;
    }

    const settings = store.getSettings();
    const profiles = store.profiles();
    const profile = profiles.find(value => value.id === settings.profileId) ?? profiles[0];
    const schedules = store.schedules(profile.id);
    const current = schedules.find(value => value.id === settings.scheduleId) ?? schedules[0];
    let selected = null;
    const separator = { type: 'separator' };
    const select = (kind, value, active) => ({
      id: kind + ':' + value.id, label: value.name, type: 'checkbox', checked: value.id === active,
      click: () => { selected = { kind, id: value.id }; }
    });
    const actions = ['new', 'rename', 'export', 'import', 'delete'].map((action, index) => ({
      id: action, label: labels[index], enabled: action === 'new' || action === 'import' || !!current,
      click: () => { selected = { kind: 'action', action }; }
    }));
    const template = [
      ...schedules.map(value => select('schedule', value, current.id)),
      ...(schedules.length ? [separator] : []),
      ...actions.slice(0, 4),
      separator,
      actions[4],
      separator,
      { label: labels[5], submenu: profiles.map(value => select('profile', value, profile.id)) }
    ];
    const { width, height } = operator.getContentBounds();
    const clamp = (value, maximum) => Math.max(0, Math.min(Math.round(value), maximum - 1));
    const menu = Menu.buildFromTemplate(template);
    menu.popup({ window: operator, x: clamp(x, width), y: clamp(y, height), callback: () => resolve(selected) });
  }),
  bootstrap: () => ({
    nativeGlass: operatorGlass, workspaceGlass, reduceTransparency: workspaceGlass && macGlass.reduceTransparency(),
    darkAppearance: nativeTheme.shouldUseDarkColors, systemAccent,
    settings: store.getSettings(), profiles: store.profiles(), translations: store.translations(), displays: displayList(),
    presentation: presentation.state, api: api.status(), scopes, recentBibleReferences }),
  rememberBibleReference: (value) => {
    const { book, chapter, verse, endVerse } = value ?? {};
    if (![book, chapter, verse].every(number => Number.isSafeInteger(number) && number > 0) ||
        (endVerse !== undefined && (!Number.isSafeInteger(endVerse) || endVerse <= verse))) throw new Error('Invalid Bible reference.');
    const reference = { book, chapter, verse, ...(endVerse === undefined ? {} : { endVerse }) };
    recentBibleReferences = [reference, ...recentBibleReferences.filter(recent =>
      recent.book !== book || recent.chapter !== chapter || recent.verse !== verse || recent.endVerse !== endVerse)].slice(0, 5);
    return recentBibleReferences;
  },
  layoutGlass,
  items: ({ query, kind, language }) => store.items(query, kind, language),
  libraryInfo: () => store.db.prepare('SELECT kind, COUNT(*) AS count FROM items GROUP BY kind').all(),
  songFolderStatus,
  connectSongFolder,
  disconnectSongFolder,
  checkSongFolder: async () => { await checkSongFolder(); return songFolderStatus(); },
  openSongFolder: async () => {
    const folder = store.readSetting(songFolderSetting)?.folder;
    if (!folder) throw new Error('Connect a song folder first.');
    const error = await shell.openPath(folder);
    if (error) throw new Error(error);
  },
  openLibraryFolder: async () => {
    const error = await shell.openPath(dataRoot);
    if (error) throw new Error(error);
  },
  schedules: profileId => store.schedules(profileId),
  saveItem: item => {
    const value = store.saveItem(item);
    syncSongsSaved([value]);
    notify('library', 'library:read');
    return value;
  },
  saveEditor: ({ item, scheduleId, entryId, copyToLibrary }) => {
    if (!scheduleId || !entryId) {
      const saved = store.saveItem(item);
      syncSongsSaved([saved]);
      notify('library', 'library:read');
      return saved;
    }
    const { value: saved, copy } = store.transaction(() => {
      const schedule = store.getSchedule(scheduleId);
      if (!schedule?.entries.some(entry => entry.id === entryId)) throw new Error('The schedule entry was removed while you were editing.');
      const updated = store.saveSchedule({ ...schedule, entries: schedule.entries.map(entry => entry.id === entryId ? { ...entry, item } : entry) });
      const value = updated.entries.find(entry => entry.id === entryId).item;
      const copy = copyToLibrary ? store.saveItem({ ...value, id: undefined }) : null;
      return { value, copy };
    });
    notify('schedules', 'schedule:read');
    if (copy) {
      syncSongsSaved([copy]);
      notify('library', 'library:read');
    }
    return saved;
  },
  deleteItem: id => {
    const wasSong = typeof id === 'string' && store.db.prepare("SELECT 1 FROM items WHERE id = ? AND kind = 'song'").get(id);
    store.deleteItem(id);
    if (wasSong) syncSongChange(() => songFolder.onSongDeleted(id));
    notify('library', 'library:read');
  },
  saveSchedule: schedule => { const value = store.saveSchedule(schedule); notify('schedules', 'schedule:read'); return value; },
  updateSchedule: ({ value, expected }) => {
    const saved = store.transaction(() => {
      const current = store.getSchedule(value.id) ?? null;
      if (JSON.stringify(current) !== JSON.stringify(expected)) return null;
      return store.saveSchedule(value);
    });
    if (saved) notify('schedules', 'schedule:read');
    return saved;
  },
  deleteSchedule: id => { store.deleteSchedule(id); notify('schedules', 'schedule:read'); },
  saveProfile: profile => { const value = store.saveProfile(profile); notify('profiles', 'schedule:read'); return value; },
  deleteProfile: id => {
    const value = store.deleteProfile(id);
    send({ type: 'configuration', settings: store.getSettings() });
    notify('profiles', 'schedule:read');
    notify('schedules', 'schedule:read');
    return value;
  },
  systemFonts,
  settingsControls: (layout, window) => {
    if (process.platform !== 'darwin' || window !== preferencesWindow || !Array.isArray(layout?.controls) || layout.controls.length > 64) return false;
    try { return loadMacGlass().layoutSettingsControls?.(window.getNativeWindowHandle(), JSON.stringify(layout)) === true; }
    catch { return false; }
  },
  toggleSidebar: panel => {
    if (panel !== 'library' && panel !== 'schedule') throw new Error('Choose Library or Schedule.');
    const key = panel === 'library' ? 'showLibrary' : 'showSchedule';
    return actions.setSettings({ [key]: !store.getSettings()[key] });
  },
  setSettings: patch => {
    const value = store.setSettings(Object.hasOwn(patch, 'backgroundId') ? validateDefaultBackground(patch) : patch);
    nativeTheme.themeSource = value.appearance;
    if (operatorGlass && Object.hasOwn(patch, 'uiLanguage')) {
      macGlass.localize(operator.getNativeWindowHandle(), value.uiLanguage === 'ro');
    }
    if (Object.hasOwn(patch, 'backgroundId') || Object.hasOwn(patch, 'backgroundType')) presentation.refreshLive();
    for (const [panel, key] of [['library', 'showLibrary'], ['schedule', 'showSchedule']]) {
      const item = Menu.getApplicationMenu()?.getMenuItemById('workspace-' + panel);
      if (item && Object.hasOwn(patch, key)) item.checked = value[key];
    }
    if (patch.showLibrary === false) libraryPopup?.close();
    if (['logoId', 'uiLanguage', 'songTextEffects', 'scriptureTextEffects'].some(key => Object.hasOwn(patch, key))) outputWindows.broadcast();
    if (Object.hasOwn(patch, 'uiLanguage')) preferencesWindow?.setTitle(settingsTitle());
    send({ type: 'configuration', settings: value });
    return value;
  },
  verses: options => store.verses(options),
  bibleSample: ({ translation, secondary }) => store.verses({ translation, secondary }).find(verse => verse.text.trim()) ?? null,
  chapters: ({ translation, book }) => store.chapters(translation, book),
  displays: displayList,
  outputConfiguration,
  openOutput,
  closeOutput,
  identifyDisplay,
  toggleOutputs,
  saveOutputConfiguration,
  setStageTimer,
  presentation: ({ action, payload }) => presentation.command(action, payload),
  wallpapers,
  pickWallpapers: async (_data, window) => {
    const selection = await dialog.showOpenDialog(window, {
      title: 'Import wallpapers', properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images and videos', extensions: wallpaperExtensions }]
    });
    return selection.canceled ? null : importWallpaperPaths(selection.filePaths);
  },
  scanWallpaperFolder: async () => importWallpaperPaths(await wallpaperPaths(wallpapersDirectory(),
    name => Object.hasOwn(mime, extname(name).toLowerCase()))),
  openWallpaperFolder: async () => {
    const error = await shell.openPath(await wallpaperFolder(wallpapersDirectory()));
    if (error) throw new Error(error);
  },
  pickMedia: async (type, window) => {
    const extensions = Object.keys(mime).filter(extension => type !== 'image' || mime[extension].startsWith('image/')).map(extension => extension.slice(1));
    const path = await pick('Choose local media', 'Media', extensions, window);
    return path ? addMedia(path) : null;
  },
  convertSongFolder: (language, window) => importLibrary(window, language),
  importSong: async (language, window) => {
    const path = await pick('Import songs or Stați ZIP', 'Song files and Stați transfers', ['txt', 'json', 'zip'], window);
    if (!path) return [];
    if (extname(path).toLowerCase() === '.zip') {
      await importLibrary(window, language, path);
      return [];
    }
    const source = readLimited(path, 4 * 1024 * 1024).toString('utf8');
    const data = extname(path).toLowerCase() === '.json' ? JSON.parse(source) : importSongText(source, path, language);
    const songs = Array.isArray(data) ? data : [data];
    if (songs.length > 500) throw new Error('Import up to 500 songs at a time.');
    const values = store.transaction(() => songs.map(song => store.saveItem({ ...song, id: undefined, kind: 'song' })));
    syncSongsSaved(values);
    notify('library', 'library:read');
    return values;
  },
  importBible: async ({ language, licensed }, window) => {
    if (licensed !== true) throw new Error('Confirm your permission to use this translation.');
    const path = await pick('Import Bible translation', 'Bible database or XML', ['db', 'sqlite', 'sqlite3', 'xml'], window);
    if (!path) return null;
    const fd = openSync(path, 'r');
    const header = Buffer.alloc(16);
    try { readSync(fd, header, 0, 16, 0); } finally { closeSync(fd); }
    const data = header.toString() === 'SQLite format 3\0' ? importVerseView(path, language) : importXml(decodeBibleXml(readLimited(path, 32 * 1024 * 1024)), language);
    const value = store.saveBible(data);
    notify('translations', 'bible:read');
    return value;
  },
  removeBible: id => { store.removeBible(id); notify('translations', 'bible:read'); },
  setBibleProjectCopyright: ({ id, show }) => {
    const value = store.setBibleProjectCopyright(id, show);
    notify('translations', 'bible:read');
    return value;
  },
  setBibleStyle: ({ id, ...style }) => {
    const value = store.setBibleStyle(id, style);
    notify('translations', 'bible:read');
    return value;
  },
  setBibleTextColor: ({ id, color }) => {
    const value = store.setBibleTextColor(id, color);
    notify('translations', 'bible:read');
    return value;
  },
  exportSchedule: async id => {
    const schedule = store.getSchedule(id);
    if (!schedule) throw new Error('Save a schedule first.');
    const save = await dialog.showSaveDialog(operator, { title: 'Export schedule', defaultPath: schedule.name.replace(/[\\/:*?"<>|]/g, '-') + '.ilumin8.json', filters: [{ name: 'Ilumin8 Schedule', extensions: ['json'] }] });
    if (save.canceled) return false;
    const serialized = JSON.stringify(portableSchedule(schedule));
    if (Buffer.byteLength(serialized) > scheduleFileLimit) throw new Error('This schedule export exceeds 150 MB. Use a workspace backup.');
    writeAtomic(save.filePath, serialized);
    return true;
  },
  importSchedule: async profileId => {
    const path = await pick('Open exported schedule', 'Ilumin8 Schedule', ['json']);
    if (!path) return null;
    const value = unpackSchedule(JSON.parse(readLimited(path, scheduleFileLimit).toString('utf8')), profileId);
    notify('schedules', 'schedule:read');
    return value;
  },
  backup: createBackup,
  restore: restoreBackup,
  updateStatus: () => updates.snapshot(),
  checkForUpdates: () => updates.check(),
  installUpdate: () => updates.install(),
  apiStatus: () => api.status(),
  apiStart: startApi,
  statiStatus: () => statiStatus(),
  statiPair: name => statiStatus({ setup: true, name }),
  statiOpenPairing: async () => {
    const status = await stati.status();
    if (!status.invitation || status.invitation.expiresAt <= Date.now()) throw new Error('Create a new Stați pairing code.');
    await shell.openExternal(status.invitation.url);
  },
  statiConfigure: input => stati.configure(input),
  statiSync: () => stati.sync(),
  statiDisconnect: () => stati.disconnect(),
  phoneStatus,
  startPhoneNetwork: async () => {
    const config = store.readSetting(apiNetworkSetting);
    if (!config) throw new Error('Set up network access first.');
    if (!api.phoneStatus().enabled) await startApi(config);
    return phoneStatus();
  },
  phoneInvite: async (options) => {
    const invitation = api.phoneInvite({ scheduleAccess: options?.scheduleAccess === true, timerAccess: options?.timerAccess === true, slideAccess: options?.slideAccess !== false, guestAccess: options?.guestAccess === true });
    return { ...invitation, qr: await toDataURL(invitation.url, { width: 440, margin: 4, errorCorrectionLevel: 'M' }) };
  },
  phoneApprove: id => {
    api.phoneApprove(id);
    return phoneStatus();
  },
  phoneSetAccess: input => {
    api.phoneSetAccess(input);
    return phoneStatus();
  },
  phoneDecline: id => {
    api.phoneDecline(id);
    return phoneStatus();
  },
  phoneDisconnect: () => {
    api.phoneDisconnect();
    return phoneStatus();
  },
  apiInvite: data => api.invite(data),
  apiRevoke: id => api.revoke(id),
  tlsFile: (name, window) => pick(name === 'key' ? 'Choose a TLS private key' : 'Choose a TLS certificate', 'PEM files', name === 'key' ? ['key', 'pem'] : ['crt', 'cer', 'pem'], window),
  copy: value => { if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid clipboard text.'); clipboard.writeText(value); }
};

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (operator?.isMinimized()) operator.restore(); operator?.focus(); });
  app.whenReady().then(() => {
    const root = app.getPath('userData');
    mkdirSync(root, { recursive: true });
    pointer = join(root, 'active-workspace');
    const selected = existsSync(pointer) ? readFileSync(pointer, 'utf8').trim() : null;
    dataRoot = selected && uuid.test(selected) ? join(root, selected) : join(root, 'workspace');
    mediaRoot = join(dataRoot, 'media');
    mkdirSync(mediaRoot, { recursive: true });
    store = new Store(join(dataRoot, 'workspace.sqlite'));
    stati = createStatiConnection();
    void stati.status().catch(() => {});
    statiTimer = setInterval(() => { void stati.sync(); }, 60000);
    statiTimer.unref();
    updates = createUpdates({
      app,
      onState: data => send({ type: 'app-update', data }),
      canRestart: () => outputWindows.size === 0 && !outputWindows.pending
    });
    if (updates.enabled) {
      setTimeout(() => { void updates.check(); }, 30000).unref();
      setInterval(() => { void updates.check(); }, 6 * 60 * 60 * 1000).unref();
    }
    outputWindows = new OutputWindows({
      BrowserWindow, screen, operatorDisplay, secure, snapshot: getOutput, notify: outputChanged,
      page: join(__dirname, '../dist/index.html'), preload: join(__dirname, 'output-preload.cjs')
    });
    songFolder = new SongFolder(store);
    nativeTheme.themeSource = store.getSettings().appearance;
    const contract = join(__dirname, '../docs/openapi.json');
    api = new IntegrationServer({ store, presentation, displays: displayList, changes, onPhoneSongSaved: value => syncSongsSaved([value]),
      phoneStationId: () => stati.stationId,
      phoneResolveIdentity: (ticket, binding) => stati.resolveParticipant(ticket, binding),
      phoneTimer: { read: () => stageTimerEndAt, write: setStageTimer },
      openapi: existsSync(contract) ? JSON.parse(readFileSync(contract, 'utf8')) : null });
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    protocol.handle('ilumin8-media', serveMedia);
    if (process.platform === 'darwin') protocol.handle('ilumin8-symbol', serveSymbol);
    refreshSystemAccent();
    systemPreferences.on('accent-color-changed', refreshSystemAccent);
    if (process.platform === 'darwin') {
      for (const name of ['AppleColorPreferencesChangedNotification', 'AppleAquaColorVariantChanged']) {
        systemPreferences.subscribeNotification(name, refreshSystemAccent);
      }
    }
    app.on('browser-window-focus', refreshSystemAccent);
    nativeTheme.on('updated', () => {
      refreshSystemAccent();
      if (latestGlassLayout) layoutGlass(latestGlassLayout);
      send({ type: 'appearance', dark: nativeTheme.shouldUseDarkColors });
    });
    changes.on('change', type => {
      if (type === 'library') stati.libraryChanged();
      send({ type });
    });
    let lastOutput = presentation.state;
    presentation.on('change', state => {
      send({ type: 'presentation', data: state });
      updateToolbar();
      if (state.live !== lastOutput.live || state.mode !== lastOutput.mode || state.startedAt !== lastOutput.startedAt || state.part !== lastOutput.part || state.lyricRange !== lastOutput.lyricRange) {
        lastOutput = state;
        outputWindows.broadcast();
      }
    });
    ipcMain.handle('operator', async (event, method, data) => {
      const settingsSender = event.sender === preferencesWindow?.webContents;
      if (event.senderFrame !== event.sender.mainFrame || typeof method !== 'string' || !Object.hasOwn(actions, method) ||
          (settingsSender ? !settingsActions.has(method) : event.sender !== operator?.webContents || ['settingsSidebar', 'settingsControls', 'closePreferences', 'preferencesLocation'].includes(method))) {
        return { ok: false, error: 'Unavailable operation.' };
      }
      try { return { ok: true, value: await actions[method](data, settingsSender ? preferencesWindow : operator) }; }
      catch (error) { return { ok: false, error: error.issues?.[0]?.message ?? error.message }; }
    });
    ipcMain.handle('audience-snapshot', event => {
      const record = outputWindows.sender(event);
      return record ? getOutput(record.role, record.layout) : null;
    });
    ipcMain.on('audience-close', event => { if (outputWindows.sender(event)) closeOutput(); });
    function openSettingsPane(panel, eventType) {
      if (!showPreferences(panel)) send({ type: eventType });
    }
    const preferences = { id: 'preferences', label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => openSettingsPane(undefined, 'settings') };
    const checkUpdates = { id: 'app-updates', label: 'Check for Updates…', click: () => { openSettingsPane('updates', 'show-updates'); void updates.check(); } };
    const fileMenu = { label: 'File', submenu: [
      { id: 'audience-output', label: 'Audience Output…', accelerator: 'CmdOrCtrl+Shift+O', click: () => openSettingsPane('displays', 'display-settings') },
      { id: 'phone-remote', label: 'Phone Clicker…', click: () => openSettingsPane('shortcuts', 'show-phone-remote') },
      { id: 'import-songs', label: 'Import Songs…', click: () => send({ type: 'import-songs' }) },
      { id: 'convert-song-folder', label: 'Convert Song Folder…', click: () => send({ type: 'convert-song-folder' }) },
      { label: 'New Schedule', accelerator: 'CmdOrCtrl+N', click: () => send({ type: 'new-schedule' }) },
      ...(process.platform === 'darwin' ? [{ role: 'close' }] : [preferences, checkUpdates, { role: 'quit' }])
    ] };
    const macMenu = { label: app.getName(), submenu: [
      { role: 'about' }, checkUpdates, preferences, { type: 'separator' }, { role: 'services' }, { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }
    ] };
    const presentationMenu = { label: 'Presentation', submenu: [
      { id: 'take-preview', label: 'Send Preview Live', click: () => send({ type: 'take-preview' }) },
      { label: 'Return Live Cue to Preview', click: () => send({ type: 'return-preview' }) },
      { type: 'separator' },
      { label: 'Previous Slide', click: () => send({ type: 'previous-cue' }) },
      { label: 'Next Slide', click: () => send({ type: 'next-cue' }) },
      { label: 'Clear Live', click: () => send({ type: 'clear-output' }) },
      { type: 'separator' },
      { id: 'toggle-output', label: 'Toggle Live Displays', click: () => send({ type: 'toggle-output' }) },
      { id: 'search-scripture', label: 'Find Scripture', click: () => send({ type: 'search-scripture' }) }
    ] };
    const viewMenu = { label: 'View', submenu: [
      ...[['library', 'Library', 'showLibrary'], ['schedule', 'Schedule', 'showSchedule']].map(([panel, label, key]) => ({
        id: 'workspace-' + panel, type: 'checkbox', label, checked: store.getSettings()[key],
        click: () => { try { actions.toggleSidebar(panel); } catch (error) { send({ type: 'operator-error', message: error.message }); } }
      }))
    ] };
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [macMenu] : []), fileMenu, { role: 'editMenu' }, viewMenu, presentationMenu, { role: 'windowMenu' },
      { role: 'help', submenu: [{ id: 'help-guide', label: 'Ilumin8 Help', click: () => send({ type: 'show-guide' }) }] }
    ]));
    for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
      screen.on(event, () => {
        outputWindows.syncBounds();
        notify('displays', 'displays:read');
      });
    }
    createOperator();
    void stati.sync();
    void checkSongFolder();
    songFolderTimer = setInterval(() => { void checkSongFolder(); }, 20000);
    songFolderTimer.unref();
    app.on('activate', () => { if (!operator) createOperator(); });
  }).catch(error => { dialog.showErrorBox('Ilumin8 could not start', error.message); app.exit(1); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => { quitting = true; stati?.stopAutomaticSync(); clearInterval(songFolderTimer); clearInterval(statiTimer); void api?.stop(); });
}
