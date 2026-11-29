const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, rmSync, existsSync, readdirSync, writeFileSync } = require('node:fs');
const { tmpdir, release, networkInterfaces } = require('node:os');
const { join, resolve } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { execFileSync } = require('node:child_process');
const { createServer } = require('node:net');
const { _electron } = require('playwright');
const { Store } = require('../app/core.cjs');
const { SongFolder } = require('../app/song-folder.cjs');

async function chooseFile(electron, path) {
  await electron.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
  }, path);
}
function translation(path, name, book, text) {
  const db = new DatabaseSync(path);
  try {
    db.exec('CREATE TABLE configuration (title, description, copyrights, booknames); CREATE TABLE words (wordId INTEGER PRIMARY KEY, word, bookNum, chNum, verseNum);');
    db.prepare('INSERT INTO configuration VALUES (?, ?, ?, ?)').run(name, 'Synthetic fixture', 'Test license', book);
    db.prepare('INSERT INTO words VALUES (1, ?, 1, 1, 1)').run(text);
    const verse = db.prepare('INSERT INTO words VALUES (?, ?, 1, 1, ?)');
    for (let index = 2; index <= 25; index++) verse.run(index, 'Context verse ' + index + '.', index);
  } finally { db.close(); }
}
async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}
function scannedPdf(image, width, height) {
  const drawing = Buffer.from('q ' + width + ' 0 0 ' + height + ' 0 0 cm /Scan Do Q');
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + width + ' ' + height + '] /Resources << /XObject << /Scan 4 0 R >> >> /Contents 5 0 R >>'),
    Buffer.concat([Buffer.from('<< /Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + image.length + ' >>\nstream\n'), image, Buffer.from('\nendstream')]),
    Buffer.concat([Buffer.from('<< /Length ' + drawing.length + ' >>\nstream\n'), drawing, Buffer.from('\nendstream')])
  ];
  const chunks = [Buffer.from('%PDF-1.4\n')];
  const offsets = ['0000000000 65535 f \n'];
  let cursor = chunks[0].length;
  for (const [index, object] of objects.entries()) {
    offsets.push(String(cursor).padStart(10, '0') + ' 00000 n \n');
    const chunk = Buffer.concat([Buffer.from((index + 1) + ' 0 obj\n'), object, Buffer.from('\nendobj\n')]);
    chunks.push(chunk);
    cursor += chunk.length;
  }
  chunks.push(Buffer.from('xref\n0 6\n' + offsets.join('') + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + cursor + '\n%%EOF\n'));
  return Buffer.concat(chunks);
}

async function verifyPhoneClicker(electron, page, settings, temp, screenshots) {
  const host = Object.values(networkInterfaces()).flat().find(address => !address.internal && address.family === 'IPv4')?.address;
  if (!host) return;
  try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); } catch { return; }
  const key = join(temp, 'remote-key.pem');
  const certificate = join(temp, 'remote-certificate.pem');
  const config = join(temp, 'remote-openssl.conf');
  writeFileSync(config, [
    '[req]', 'prompt=no', 'distinguished_name=subject', 'x509_extensions=extensions',
    '[subject]', 'CN=' + host, '[extensions]', 'subjectAltName=IP:' + host
  ].join('\n'));
  execFileSync('openssl', ['req', '-x509', '-nodes', '-newkey', 'rsa:2048', '-keyout', key, '-out', certificate, '-days', '1', '-config', config], { stdio: 'ignore' });

  await settings.getByRole('button', { name: 'Stop API', exact: true }).click();
  await settings.getByText('API off', { exact: true }).waitFor();
  await settings.getByLabel('API access', { exact: true }).selectOption('network');
  await settings.getByLabel('Port', { exact: true }).fill(String(await availablePort()));
  await settings.getByLabel('Network interface IP address').fill(host);
  await chooseFile(electron, certificate);
  await settings.getByRole('button', { name: 'Choose TLS certificate' }).click();
  await chooseFile(electron, key);
  await settings.getByRole('button', { name: 'Choose TLS key' }).click();
  await settings.getByRole('button', { name: 'Start API', exact: true }).click();
  await settings.getByText('API running', { exact: true }).waitFor();

  await page.evaluate(() => window.ilumin8.call('presentation', {
    action: 'take', payload: { title: 'Phone clicker test', index: 0, slides: [
      { id: 'phone-first', label: 'Verse 1', text: 'First cue for the phone' },
      { id: 'phone-next', label: 'Verse 2', text: 'Second cue for the phone' }
    ] }
  }));
  await settings.getByRole('button', { name: 'Controls', exact: true }).click();
  const remote = settings.getByRole('region', { name: 'Phone clicker' });
  await remote.getByLabel('Allow the next phone to add songs to the active schedule').check();
  await remote.getByRole('button', { name: 'Create pairing QR code' }).click();
  const qr = remote.getByRole('img', { name: 'Phone pairing QR code' });
  await qr.waitFor();
  await qr.evaluate(img => img.decode());
  await remote.getByRole('button', { name: 'Copy pairing link' }).click();
  await remote.getByText('Pairing link copied.', { exact: true }).waitFor();
  const url = await electron.evaluate(({ clipboard }) => clipboard.readText());
  assert.equal(new URL(url).hostname, host);
  assert.equal(new URL(url).protocol, 'https:');
  assert.match(new URL(url).hash, /^#[0-9a-f]{48}$/);

  const nextWindow = electron.waitForEvent('window');
  await electron.evaluate(({ BrowserWindow }, { url, host }) => {
    const phone = new BrowserWindow({
      show: false, width: 390, height: 844,
      webPreferences: { sandbox: true, contextIsolation: true, partition: 'ilumin8-phone-test' }
    });
    phone.webContents.session.setCertificateVerifyProc((request, callback) => callback(request.hostname === host ? 0 : -3));
    void phone.loadURL(url);
  }, { url, host });
  const phone = await nextWindow;
  try {
    phone.setDefaultTimeout(7500);
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.getByText('Waiting for approval', { exact: true }).waitFor();
    assert.equal(await phone.getByText('First cue for the phone', { exact: true }).count(), 0);
    await remote.getByText('This phone can add songs to the active schedule.', { exact: true }).waitFor();
    assert.equal(await phone.getByRole('button', { name: 'Songs', exact: true }).count(), 0);
    await remote.getByRole('button', { name: 'Approve phone', exact: true }).click();
    await phone.getByText('First cue for the phone', { exact: true }).waitFor();
    await phone.getByText('Second cue for the phone', { exact: true }).waitFor();
    await remote.getByText('1 phone connected', { exact: true }).waitFor();
    await qr.waitFor({ state: 'hidden' });
    assert.equal(new URL(phone.url()).hash, '');
    await phone.screenshot({ path: join(screenshots, 'phone-clicker.png'), animations: 'disabled' });
    await phone.keyboard.press('PageDown');
    await page.getByRole('region', { name: 'Live', exact: true }).locator('.canvas-wrap').getByText('Second cue for the phone', { exact: true }).waitFor();
    await phone.locator('button[aria-label="Previous"]:enabled').waitFor();
    await phone.keyboard.press('PageUp');
    await page.getByRole('region', { name: 'Live', exact: true }).locator('.canvas-wrap').getByText('First cue for the phone', { exact: true }).waitFor();
    await page.evaluate(() => window.ilumin8.call('presentation', {
      action: 'take', payload: { title: 'Follow along test', kind: 'song', index: 0, slides: [
        ...Array.from({ length: 2 }, () => ({ id: 'follow', label: 'Verse 1', text: 'Line one\nLine two\nLine three\nLine four\nLine five' })),
        { id: 'ending', label: 'Ending', text: 'Distinct ending' }
      ] }
    }));
    const phoneLines = phone.locator('#current .active-lyric');
    const phoneRepeat = phone.locator('#current .cue-repeat');
    await phoneLines.filter({ hasText: /^Line two$/ }).waitFor();
    assert.deepEqual(await phoneLines.allTextContents(), ['Line one', 'Line two']);
    await phoneRepeat.filter({ hasText: /^×2 · 1\/2$/ }).waitFor();
    await phone.locator('#next').getByText('Distinct ending', { exact: true }).waitFor();
    await phone.keyboard.press('PageDown');
    await phoneLines.filter({ hasText: /^Line four$/ }).waitFor();
    assert.deepEqual(await phoneLines.allTextContents(), ['Line three', 'Line four']);
    await phone.keyboard.press('PageDown');
    await phoneLines.filter({ hasText: /^Line five$/ }).waitFor();
    assert.deepEqual(await phoneLines.allTextContents(), ['Line five']);
    await phone.keyboard.press('PageDown');
    await phoneRepeat.filter({ hasText: /^×2 · 2\/2$/ }).waitFor();
    await phoneLines.filter({ hasText: /^Line two$/ }).waitFor();
    await phone.keyboard.press('PageDown');
    await phoneLines.filter({ hasText: /^Line four$/ }).waitFor();
    await phone.keyboard.press('PageDown');
    await phoneLines.filter({ hasText: /^Line five$/ }).waitFor();
    await phone.getByRole('button', { name: 'Songs', exact: true }).click();
    await phone.getByRole('searchbox', { name: 'Find songs' }).fill('Doxology');
    await phone.getByRole('button', { name: 'Add Doxology', exact: true }).click();
    await phone.getByText(/^(Added to|Already in) /).waitFor();
    await phone.getByRole('searchbox', { name: 'Find songs' }).fill('Photo Hymn');
    await phone.getByRole('button', { name: 'Add song', exact: true }).click();
    await phone.getByRole('textbox', { name: 'Song title' }).fill('Photo Hymn');
    const image = await phone.evaluate(() => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 920, height: 410 });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'black';
      ctx.font = '42px Arial';
      ctx.fillText('A song for the morning', 75, 130);
      ctx.fillText('Cântare de laudă pentru Domnul', 75, 215);
      return { png: canvas.toDataURL('image/png').split(',')[1], jpeg: canvas.toDataURL('image/jpeg', .9).split(',')[1] };
    });
    await phone.locator('#song-photo').setInputFiles({
      name: 'song.png', mimeType: 'image/png', buffer: Buffer.from(image.png, 'base64')
    });
    await phone.waitForFunction(() => document.querySelector('#song-lyrics').value.includes('Cântare de laudă pentru Domnul'), null, { timeout: 30000 });
    const captured = phone.getByRole('textbox', { name: 'Lyrics' });
    await captured.fill('');
    await phone.locator('#song-photo').setInputFiles({
      name: 'scan.pdf', mimeType: 'application/pdf', buffer: scannedPdf(Buffer.from(image.jpeg, 'base64'), 920, 410)
    });
    await phone.waitForFunction(() => document.querySelector('#song-lyrics').value.includes('A song for the morning'), null, { timeout: 30000 });
    await phone.screenshot({ path: join(screenshots, 'phone-song-review.png'), animations: 'disabled' });
    await phone.getByRole('button', { name: 'Save and add' }).click();
    await phone.getByText(/^Added to /).waitFor();
    await page.locator('.schedule').getByRole('button', { name: 'Photo Hymn' }).waitFor();
    await page.getByRole('region', { name: 'Live', exact: true }).locator('.slide-list .active-lyric').filter({ hasText: /^Line five$/ }).waitFor();
    await remote.getByRole('button', { name: 'Disconnect phones and cancel pairing' }).click();
    await remote.getByText('No phones connected', { exact: true }).waitFor();
    await phone.locator('button[aria-label="Next"]:disabled').waitFor({ state: 'attached' });
  } finally {
    await phone.close();
  }
  await settings.getByRole('button', { name: 'Integrations', exact: true }).click();
  await settings.getByRole('button', { name: 'Stop API', exact: true }).click();
  await settings.getByRole('button', { name: 'Controls', exact: true }).click();
  await remote.getByRole('button', { name: 'Start local connection' }).waitFor();
}
async function presentationToolbar(electron, page, id) {
  if (id === 'take-preview') {
    await page.getByRole('region', { name: 'Preview', exact: true }).getByRole('button', { name: 'Go Live', exact: true }).click();
    return;
  }
  if (!await page.locator('.native-glass').count()) {
    await page.getByRole('button', { name: /(?:Enable|Disable) live displays/, exact: true }).click();
    return;
  }
  await electron.evaluate(({ BrowserWindow, Menu }, id) => {
    const window = BrowserWindow.getAllWindows().find(value => value.webContents.getURL().endsWith('/index.html'));
    const item = Menu.getApplicationMenu().getMenuItemById(id);
    item.click(item, window, {});
  }, id);
}
async function openOperatorPanel(electron, page, name) {
  if ((name === 'Library' || name === 'Schedule') && await page.locator('.native-glass').count()) {
    await electron.evaluate(({ BrowserWindow }, { addon, item }) => {
      const native = process.getBuiltinModule('node:module').createRequire(addon)(addon);
      const window = BrowserWindow.getAllWindows().find(value => value.webContents.getURL().endsWith('/index.html'));
      native.testClick(window.getNativeWindowHandle(), item);
    }, { addon: resolve('build/macos-glass.node'), item: name.toLowerCase() });
    return;
  }
  const menuItemId = { Library: 'workspace-library', Schedule: 'workspace-schedule', Help: 'help-guide',
    'Import media': 'import-media', 'Import songs': 'import-songs',
    'Move library above schedule': 'library-position-above', 'Move library below schedule': 'library-position-below' }[name];
  if (menuItemId) {
    await electron.evaluate(({ BrowserWindow, Menu }, id) => {
      const window = BrowserWindow.getAllWindows().find(value => value.webContents.getURL().endsWith('/index.html'));
      const item = Menu.getApplicationMenu().getMenuItemById(id);
      item.click(item, window, {});
    }, menuItemId);
    return;
  }
  const native = await page.locator('.native-glass').count();
  if (!native) {
    await page.getByRole('button', { name, exact: true }).click();
    return;
  }
  const id = { Wallpapers: 'wallpapers', Settings: 'preferences', 'Audience output': 'audience-output', 'Payment slide': 'payment' }[name];
  await electron.evaluate(({ Menu, BrowserWindow }, paths) => {
    const native = process.getBuiltinModule('node:module').createRequire(paths.addon)(paths.addon);
    const window = BrowserWindow.getAllWindows().find(value => value.webContents.getURL().endsWith('/index.html'));
    if (native.testClick) native.testClick(window.getNativeWindowHandle(),
      ['wallpapers', 'payment'].includes(paths.id) ? paths.id : paths.id === 'audience-output');
    else {
      const item = Menu.getApplicationMenu().getMenuItemById(paths.id);
      item.click(item, window, {});
    }
  }, { id, addon: resolve('build/macos-glass.node') });
}
async function clickLibraryToolbar(electron, popup, item, native) {
  const label = item === 'dock' ? 'Dock Library' : 'New song';
  if (!native) {
    await popup.getByRole('button', { name: label }).click();
    return;
  }
  await popup.locator('body[data-native-toolbar]').waitFor();
  assert.equal(await popup.getByRole('button', { name: label }).count(), 0);
  const window = await electron.browserWindow(popup);
  const pressed = await window.evaluate((value, { addon, item }) => {
    const glass = process.getBuiltinModule('node:module').createRequire(addon)(addon);
    return glass.testLibraryToolbar?.(value.getNativeWindowHandle(), item);
  }, { addon: resolve('build/macos-glass.node'), item });
  assert.equal(pressed, label, 'The native glass toolbar control is present and labeled');
}

async function verifyLibraryDrop(electron, popup) {
  const window = await electron.browserWindow(popup);
  assert(await window.evaluate(value => {
    const contents = value.getBounds();
    const parent = value.getParentWindow().getBounds();
    // A move after returning to the workspace must cancel the tentative dock.
    const outside = { ...contents, x: parent.x - contents.width - 10 };
    const inside = { ...contents, x: parent.x + 8, y: parent.y + 8 };
    for (const bounds of [outside, inside, outside]) {
      value.setBounds(bounds);
      value.emit('moved');
      if (value.isDestroyed()) return false;
    }
    return true;
  }), 'An in-progress drag must leave the floating window alive');
  await new Promise(resolve => setTimeout(resolve, 180));
  await popup.getByRole('textbox', { name: 'Search songs' }).waitFor();
  const closed = popup.waitForEvent('close');
  await window.evaluate(value => {
    const parent = value.getParentWindow().getBounds();
    value.setPosition(parent.x + 8, parent.y + 8);
    value.emit('moved');
  });
  await closed;
}

async function settingsWindow(electron, operator) {
  if (!['darwin', 'win32'].includes(process.platform)) return operator;
  for (let attempt = 0; attempt < 60; attempt++) {
    const preferences = electron.windows().find(page => page.url().includes('#settings/'));
    if (preferences) return preferences;
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  throw new Error('The Settings window did not open.');
}
async function closeSettings(settings) {
  if (!['darwin', 'win32'].includes(process.platform)) {
    await settings.getByRole('button', { name: 'Close', exact: true }).click();
    return;
  }
  await settings.evaluate(() => window.ilumin8.call('closePreferences'));
  await settings.waitFor({ state: 'hidden' });
}
async function expectNativeGlass(electron, expected) {
  const actual = await electron.evaluate(async ({ BrowserWindow }, { addon, expected }) => {
    const native = process.getBuiltinModule('node:module').createRequire(addon)(addon);
    const window = BrowserWindow.getAllWindows().find(value => value.webContents.getURL().endsWith('/index.html'));
    const expectedKey = JSON.stringify(expected);
    let kinds = [];
    for (let attempt = 0; attempt < 60; attempt++) {
      kinds = native.testWorkspaceGlass(window.getNativeWindowHandle()).sort();
      if (kinds.some(kind => kind.startsWith('control:')) && JSON.stringify(kinds.filter(kind => !kind.startsWith('control:'))) === expectedKey) return kinds;
      await new Promise(resolve => setTimeout(resolve, 70));
    }
    return kinds;
  }, { addon: resolve('build/macos-glass.node'), expected: expected.toSorted() });
  assert.deepEqual(actual.filter(kind => !kind.startsWith('control:')), expected.toSorted());
  assert(actual.some(kind => kind.startsWith('control:')), 'Expected native glass action buttons');
}
async function workspace() {
  const temp = mkdtempSync(join(tmpdir(), 'ilumin8-e2e-'));
  const screenshots = resolve('test-results');
  mkdirSync(screenshots, { recursive: true });
  const variables = { ...process.env, ILUMIN8_TEST_DATA: temp, ILUMIN8_TEST_SETTINGS_FALLBACK: '1' };
  let electron, page;
  try {
    electron = await _electron.launch({ args: ['.'], env: variables, timeout: 25000 });
    page = await electron.firstWindow();
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('.workspace').waitFor();
    let availableGlass = false;
    assert.equal(await page.locator('.app > footer').count(), 0, 'The workspace has no bottom bar');
    const nativePanes = ['backdrop', 'schedule', 'library', 'preview', 'live'];
    if (process.platform === 'darwin' && Number(release().split('.')[0]) >= 25) {
      const sdk = execFileSync('xcrun', ['--sdk', 'macosx', '--show-sdk-version'], { encoding: 'utf8' }).trim();
      const native = await page.evaluate(async () => (await window.ilumin8.call('bootstrap')).value.nativeGlass);
      assert.equal(native, Number(sdk.split('.')[0]) >= 26, 'Native toolbar should match SDK support');
      const workspace = await page.evaluate(async () => (await window.ilumin8.call('bootstrap')).value.workspaceGlass);
      assert.equal(workspace, native, 'Native glass should cover the operator workspace');
      availableGlass = workspace;
      if (availableGlass) await expectNativeGlass(electron, nativePanes);

    }
    const darkAppearance = await electron.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors);
    await page.emulateMedia({ colorScheme: darkAppearance ? 'light' : 'dark' });
    await page.locator(`html[data-appearance="${darkAppearance ? 'dark' : 'light'}"]`).waitFor();
    await page.emulateMedia({ colorScheme: null });
    const preview = page.getByRole('region', { name: 'Preview', exact: true });
    const live = page.getByRole('region', { name: 'Live', exact: true });
    const schedule = page.locator('.schedule');
    const songLive = page.locator('.app-header .brand').getByRole('img', { name: 'Song live' });
    async function expectSongLive(active) {
      if (await page.locator('.native-glass').count()) {
        const state = await electron.evaluate(({ BrowserWindow, systemPreferences }, addon) => {
          const native = process.getBuiltinModule('node:module').createRequire(addon)(addon);
          const window = BrowserWindow.getAllWindows().find(value => value.webContents.getURL().endsWith('/index.html'));
          return { indicator: native.testSongLive(window.getNativeWindowHandle()),
            reduceMotion: systemPreferences.getAnimationSettings().prefersReducedMotion };
        }, resolve('build/macos-glass.node'));
        assert.equal(state.indicator, active ? (state.reduceMotion ? 1 : 2) : 0);
      } else {
        await songLive.waitFor({ state: active ? 'visible' : 'hidden' });
        if (active) {
          assert.equal(await songLive.evaluate(node => getComputedStyle(node).animationDuration), '2s');
          await page.emulateMedia({ reducedMotion: 'reduce' });
          assert.equal(await songLive.evaluate(node => getComputedStyle(node).animationName), 'none');
          await page.emulateMedia({ reducedMotion: null });
        }
      }
    }
    await preview.getByRole('heading', { name: 'Amazing Grace' }).waitFor();
    if (process.platform === 'darwin') {
      assert.equal(await preview.locator('.deck-label').innerText(), 'Preview');
      await live.getByRole('heading', { name: 'Live', exact: true }).waitFor();
      if (await page.locator('.workspace-glass').count()) {
        await page.locator('#content-library .tabs[data-mac-glass-control="group"]').waitFor();
      }
    }
    assert.equal(await preview.getByRole('button', { name: 'Go Live', exact: true }).isEnabled(), true);
    assert.equal(await page.locator('.app-header').getByRole('button', { name: 'Go Live', exact: true }).count(), 0);
    await expectSongLive(false);
    if (process.platform === 'darwin') {
      const beginDrag = await page.evaluateHandle(() => {
        const observed = { changes: 0, stop: window.ilumin8.on(event => {
          if (event.type === 'displays') observed.changes++;
        }) };
        return observed;
      });
      await electron.evaluate(({ BrowserWindow }) => {
        const operator = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/index.html'));
        for (let step = 0; step < 12; step++) operator.emit('move');
        operator.emit('moved');
      });
      // Use the IPC response to drain messages sent by the main process during the simulated drag.
      await page.evaluate(() => window.ilumin8.call('bootstrap'));
      assert.equal(await beginDrag.evaluate(observed => { observed.stop(); return observed.changes; }), 0,
        'Moving within the same display should leave presentation display state alone');
      await beginDrag.dispose();
    }
    const libraryPanel = page.locator('#content-library');
    if (process.platform === 'darwin') {
      const switcher = libraryPanel.getByRole('group', { name: 'Content library' });
      const songs = switcher.getByRole('button', { name: 'Songs' });
      const media = switcher.getByRole('button', { name: 'Media' });
      await songs.waitFor();
      const start = await songs.boundingBox();
      const target = await media.boundingBox();
      await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
      await page.mouse.down();
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 });
      const track = switcher.locator('xpath=self::*[@data-dragging]');
      await track.waitFor();
      const position = await track.evaluate(node => Number(node.style.getPropertyValue('--segment-position')));
      assert(position > 1.5);
      assert.equal(await songs.getAttribute('aria-pressed'), 'true');
      await page.mouse.up();
      await media.and(switcher.locator('[aria-pressed="true"]')).waitFor();
      await libraryPanel.getByRole('textbox', { name: 'Search media' }).waitFor();
      await songs.click();
      await songs.and(switcher.locator('[aria-pressed="true"]')).waitFor();
    }
    const workspacePanels = page.locator('.sidebar');
    const desk = page.locator('.presentation-workspace');
    const shownWidth = (await desk.boundingBox()).width;
    const songSearch = libraryPanel.getByRole('textbox', { name: 'Search songs' });
    const titleMatch = await page.evaluate(async () => (await window.ilumin8.call('saveItem', {
      title: 'Sweet the sound', kind: 'song', slides: [{ label: 'Verse', text: 'A song with different lyrics.' }]
    })).value);
    await songSearch.fill('sweet the sound');
    await libraryPanel.getByRole('button', { name: 'Sweet the sound', exact: true }).waitFor();
    assert.equal(await libraryPanel.locator('.library-row .row-main').first().getAttribute('aria-label'), 'Amazing Grace');
    await page.evaluate(id => window.ilumin8.call('deleteItem', id), titleMatch.id);
    await songSearch.fill('Amazing');
    await openOperatorPanel(electron, page, 'Library');
    await libraryPanel.waitFor({ state: 'hidden' });
    await schedule.waitFor();
    await openOperatorPanel(electron, page, 'Schedule');
    await workspacePanels.waitFor({ state: 'hidden' });
    assert((await desk.boundingBox()).width > shownWidth + 200, 'Both hidden panels free the sidebar width');
    if (availableGlass) await expectNativeGlass(electron, nativePanes.filter(kind => !['schedule', 'library'].includes(kind)));
    await openOperatorPanel(electron, page, 'Library');
    await libraryPanel.waitFor();
    await schedule.waitFor({ state: 'hidden' });
    assert.equal(await songSearch.inputValue(), 'Amazing');
    const popupAdded = electron.waitForEvent('window', { timeout: 6500 });
    await libraryPanel.getByRole('button', { name: 'Pop out Library' }).click();
    const libraryPopup = await popupAdded;
    const detachedSearch = libraryPopup.getByRole('textbox', { name: 'Search songs' });
    await detachedSearch.waitFor({ timeout: 6500 });
    assert.equal(await detachedSearch.inputValue(), 'Amazing');
    if (availableGlass) {
      const popup = await electron.browserWindow(libraryPopup);
      const expectVisibility = async visible => {
        assert(await popup.evaluate(async (window, visible) => {
          for (let attempt = 0; attempt < 40 && window.isVisible() !== visible; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 20));
          }
          return window.isVisible() === visible;
        }, visible));
      };
      await clickLibraryToolbar(electron, libraryPopup, 'new', true);
      const editor = page.getByRole('dialog', { name: 'New song' });
      await editor.waitFor();
      assert.equal(await (await electron.browserWindow(page)).evaluate(window => window.isFocused()), true);
      await expectVisibility(false);
      await editor.getByRole('button', { name: 'Cancel' }).click();
      await expectVisibility(true);
      await libraryPopup.getByRole('button', { name: 'Edit item · Amazing Grace' }).click();
      const editExisting = page.getByRole('dialog', { name: 'Edit item' });
      await editExisting.waitFor();
      await expectVisibility(false);
      await editExisting.getByRole('button', { name: 'Cancel' }).click();
      await expectVisibility(true);
      assert.equal(await detachedSearch.inputValue(), 'Amazing');
    }
    await detachedSearch.fill('Grace');
    await clickLibraryToolbar(electron, libraryPopup, 'dock', availableGlass);
    await libraryPanel.waitFor();
    assert.equal(await songSearch.inputValue(), 'Grace');
    await songSearch.clear();
    await openOperatorPanel(electron, page, 'Schedule');
    await schedule.waitFor();

    await openOperatorPanel(electron, page, 'Move library above schedule');
    await page.waitForFunction(() => document.querySelector('.library-dock').getBoundingClientRect().top <
      document.querySelector('.schedule').getBoundingClientRect().top);
    await openOperatorPanel(electron, page, 'Move library below schedule');
    await page.waitForFunction(() => document.querySelector('.library-dock').getBoundingClientRect().top >
      document.querySelector('.schedule').getBoundingClientRect().top);

    const songsWindow = electron.waitForEvent('window', { timeout: 6500 });
    await libraryPanel.getByRole('button', { name: 'Pop out Library' }).click();
    const songsPopup = await songsWindow;
    await songsPopup.getByRole('textbox', { name: 'Search songs' }).fill('Grace');
    assert.equal(await libraryPanel.getByRole('button', { name: 'Songs', exact: true }).count(), 0);
    const detachedScriptureTab = process.platform === 'darwin' ? 'Scripture' : 'Bible';
    await libraryPanel.getByRole('button', { name: detachedScriptureTab, exact: true }).click();
    const scriptureWindow = electron.waitForEvent('window', { timeout: 6500 });
    await libraryPanel.getByRole('button', { name: 'Pop out Library' }).click();
    const scripturePopup = await scriptureWindow;
    await scripturePopup.getByRole('heading', { name: detachedScriptureTab, exact: true }).waitFor();
    await songsPopup.getByRole('textbox', { name: 'Search songs' }).waitFor();
    await clickLibraryToolbar(electron, scripturePopup, 'dock', availableGlass);
    await libraryPanel.getByRole('button', { name: detachedScriptureTab, exact: true }).waitFor();
    if (process.platform === 'darwin') await verifyLibraryDrop(electron, songsPopup);
    else await clickLibraryToolbar(electron, songsPopup, 'dock', availableGlass);
    await libraryPanel.getByRole('button', { name: 'Songs', exact: true }).click();
    assert.equal(await songSearch.inputValue(), 'Grace');
    await songSearch.clear();
    await page.waitForFunction(width => Math.abs(document.querySelector('.presentation-workspace').getBoundingClientRect().width - width) < 1, shownWidth);
    await preview.getByRole('heading', { name: 'Amazing Grace' }).waitFor();
    if (availableGlass) await expectNativeGlass(electron, nativePanes);
    if (process.platform === 'darwin') {
      await page.locator('[data-native-symbol="plus"]').first().waitFor();
      assert.equal(await page.locator('[data-native-symbol="music.note"]').count(), 0);
      const previewCanvas = await preview.locator('.canvas-wrap').boundingBox();
      const liveCanvas = await live.locator('.canvas-wrap').boundingBox();
      assert(Math.abs(previewCanvas.y - liveCanvas.y) <= 1, 'Preview and Live monitors should align');
      assert(Math.abs(previewCanvas.width - liveCanvas.width) <= 1, 'Preview and Live monitors should match in size');
      if (availableGlass) {
        for (const group of ['.step-buttons', '.visibility-buttons']) {
          await live.locator(group + '[data-mac-glass-control="group"]').waitFor();
          assert.equal(await live.locator(group + ' button[data-mac-glass-control]').count(), 0);
        }
        assert.equal(await page.locator('.row-actions [data-mac-glass-control]').count(), 0);
      }
    }
    if (['darwin', 'win32'].includes(process.platform)) {
      const secondCue = preview.getByRole('button', { name: /Preview slide 2/ });
      assert.equal(await secondCue.getByText('The hour I first believed!', { exact: false }).count(), 1);
      assert.equal(await secondCue.evaluate(node => document.getElementById(node.getAttribute('aria-describedby')).innerText.includes('The hour I first believed!')), true);
      for (const region of [preview, live]) {
        const cues = await region.locator('.slide-list').boundingBox();
        const monitor = await region.locator('.canvas-wrap').boundingBox();
        assert(monitor && cues && monitor.y >= cues.y + cues.height, 'The monitor stays below the cue list');
      }
    }
    if (process.platform === 'win32') {
      await page.locator('html[data-platform="windows"]').waitFor();
      const goLive = page.getByRole('button', { name: 'Go Live', exact: true });
      assert.equal((await goLive.innerText()).trim(), 'Go Live');
      await goLive.locator('[data-windows-symbol]').waitFor();
      await page.emulateMedia({ forcedColors: 'active' });
      assert.equal(await goLive.evaluate(node => getComputedStyle(node).borderTopStyle), 'solid');
      assert.equal(await goLive.evaluate(node => getComputedStyle(node).borderTopColor === getComputedStyle(node).backgroundColor), false);
      await page.emulateMedia({ forcedColors: null });
    }
    await page.screenshot({ path: join(screenshots, 'workspace-system.png') });

    const search = page.getByRole('textbox', { name: 'Search songs' });
    await search.fill('Doxology');
    const doxology = page.locator('.library-row').filter({ hasText: 'Doxology' });
    await doxology.waitFor();
    await doxology.dispatchEvent('wheel', { bubbles: true, cancelable: true, deltaX: 8, deltaY: 64 });
    assert.equal(await doxology.getAttribute('data-swipe-action'), null);
    await doxology.dispatchEvent('wheel', { bubbles: true, cancelable: true, deltaX: 64 });
    await doxology.getByRole('button', { name: 'Delete Doxology', exact: true }).click();
    const confirmDelete = page.getByRole('dialog', { name: 'Delete from library', exact: true });
    await confirmDelete.getByRole('button', { name: 'Cancel', exact: true }).click();
    await confirmDelete.waitFor({ state: 'hidden' });
    await doxology.dispatchEvent('wheel', { bubbles: true, cancelable: true, deltaX: -64 });
    await doxology.getByRole('button', { name: 'Add Doxology to schedule', exact: true }).waitFor();
    await preview.getByRole('heading', { name: 'Amazing Grace' }).click();
    const addDoxology = doxology.getByRole('button', { name: 'Add to schedule · Doxology' });
    if (['darwin', 'win32'].includes(process.platform)) {
      const rowActions = doxology.locator('.row-actions');
      const expectOpacity = async expected => {
        const actions = await rowActions.elementHandle();
        await page.waitForFunction(([node, opacity]) => getComputedStyle(node).opacity === opacity, [actions, expected]);
      };
      const rowMain = doxology.locator('.row-main');
      await preview.getByRole('heading', { name: 'Amazing Grace' }).hover();
      await expectOpacity('0');
      const before = await rowMain.boundingBox();
      await rowMain.hover();
      await expectOpacity('1');
      assert.deepEqual(await rowMain.boundingBox(), before);
      await preview.getByRole('heading', { name: 'Amazing Grace' }).hover();
      await rowMain.focus();
      await page.keyboard.press('Tab');
      await expectOpacity('1');
      await page.keyboard.press('Tab');
      assert.equal(await addDoxology.evaluate(button => button === document.activeElement), true);
      await page.keyboard.press('Enter');
    } else {
      await addDoxology.click();
    }
    await schedule.getByRole('button', { name: /Doxology/ }).nth(1).waitFor();
    assert.equal(await schedule.getByRole('button', { name: /Doxology/ }).count(), 2);
    await preview.getByRole('heading', { name: 'Doxology' }).waitFor();
    await presentationToolbar(electron, page, 'take-preview');
    await live.getByText(/Praise God, from whom/).first().waitFor();
    await expectSongLive(true);
    assert.equal(await page.locator('.live-dot, .output-indicator, .slide-row > .status-dot').count(), 0);
    await live.getByRole('button', { name: 'Black', exact: true }).click();
    await live.locator('.canvas-wrap[data-mode="black"]').waitFor();
    await expectSongLive(false);
    await live.getByRole('button', { name: 'Black', exact: true }).click();
    await live.locator('.canvas-wrap[data-mode="slide"]').waitFor();
    await expectSongLive(true);
    await live.getByRole('button', { name: 'Logo', exact: true }).click();
    await live.locator('.canvas-wrap[data-mode="logo"]').waitFor();
    await expectSongLive(false);
    await live.getByRole('button', { name: 'Logo', exact: true }).click();
    await live.locator('.canvas-wrap[data-mode="slide"]').waitFor();
    await preview.getByRole('heading', { name: process.platform === 'darwin' ? 'Preview' : 'No cue queued', exact: true }).waitFor();
    await live.getByRole('button', { name: 'Return Live to Preview', exact: true }).click();
    await preview.getByRole('heading', { name: 'Doxology', exact: true }).waitFor();
    await live.getByText('No slides live', { exact: true }).waitFor();
    await expectSongLive(false);
    await presentationToolbar(electron, page, 'take-preview');
    await live.getByRole('heading', { name: 'Doxology', exact: true }).waitFor();
    const scheduledDoxology = schedule.locator('.schedule-row').filter({ hasText: 'Doxology' }).last();
    await scheduledDoxology.dispatchEvent('wheel', { bubbles: true, cancelable: true, deltaX: 64 });
    await scheduledDoxology.getByRole('button', { name: 'Remove Doxology from schedule' }).click();
    await live.getByRole('heading', { name: 'Doxology' }).waitFor();
    await schedule.getByRole('button', { name: /Amazing Grace/ }).click();
    await preview.getByRole('button', { name: /Preview slide 2/ }).click();
    await preview.locator('.canvas-wrap .slide-words').getByText(/grace that taught/).waitFor();
    await live.getByRole('heading', { name: 'Doxology' }).waitFor();
    await search.fill('Does not match a song');
    await search.press('Enter');
    await page.getByText('No matching items.').waitFor();
    await preview.getByRole('heading', { name: 'Amazing Grace' }).waitFor();

    await schedule.getByRole('button', { name: /Amazing Grace/ }).click();
    const amazingRow = schedule.locator('.schedule-row').filter({ hasText: 'Amazing Grace' });
    await amazingRow.dispatchEvent('wheel', { bubbles: true, cancelable: true, deltaX: -64 });
    await amazingRow.getByRole('button', { name: 'Edit Amazing Grace', exact: true }).click();
    const scheduledEditor = page.getByRole('dialog', { name: 'Edit item', exact: true });
    await scheduledEditor.getByLabel('Lyrics or slide text').fill('Updated for this service only.');
    await scheduledEditor.getByRole('button', { name: 'Save', exact: true }).click();
    await scheduledEditor.waitFor({ state: 'hidden' });
    await preview.getByText('Updated for this service only.', { exact: true }).first().waitFor();
    await search.fill('Amazing Grace');
    await page.locator('.library').getByRole('button', { name: 'Amazing Grace', exact: true }).click();
    await preview.getByText(/How sweet the sound/).first().waitFor();
    await live.getByRole('heading', { name: 'Doxology' }).waitFor();

    await page.getByRole('button', { name: 'New song' }).click();
    const editor = page.getByRole('dialog', { name: 'New song', exact: true });
    await editor.getByLabel('Title', { exact: true }).fill('Cântare de test');
    const quickLyrics = editor.getByLabel('Whole song lyrics');
    assert.equal(await quickLyrics.inputValue(), '');
    await editor.getByRole('button', { name: 'Edit individual slides' }).click();
    await editor.getByLabel('Language', { exact: true }).fill('ro');
    await editor.getByLabel('Lyrics or slide text').fill('Bucurie pentru toți.');
    await editor.getByRole('button', { name: 'Chorus', exact: true }).click();
    await editor.getByLabel('Lyrics or slide text').fill('Refren de test.');
    await editor.getByText('Presentation order', { exact: true }).click();
    await editor.getByRole('combobox', { name: 'Section', exact: true }).selectOption({ label: 'Chorus 1' });
    await editor.getByRole('button', { name: 'Add to order' }).click();
    await editor.getByRole('button', { name: 'Add to order' }).click();
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await editor.waitFor({ state: 'hidden' });
    await search.fill('cantare');
    await page.getByRole('button', { name: /Cântare de test/ }).first().waitFor();
    await page.locator('.library').getByRole('button', { name: 'Cântare de test', exact: true }).click();
    await preview.getByText('Refren de test.', { exact: true }).first().waitFor();
    assert.equal(await preview.getByRole('button', { name: /Preview slide [12]/ }).count(), 1);
    await preview.getByRole('button', { name: /Preview slide 1.*Repeat 1 of 2/ }).waitFor();
    assert.equal(await page.evaluate(async () => (await window.ilumin8.call('bootstrap')).value.presentation.preview.slides.length), 2);

    await electron.evaluate(() => {
      const request = globalThis.fetch;
      globalThis.fetch = (input, options) => {
        const url = new URL(input);
        if (url.hostname !== 'www.resursecrestine.ro') return request(input, options);
        if (url.pathname === '/web-api-search') return Promise.resolve(Response.json({ Results: [{
          id: '1234', title: 'Online song fixture', title_slug: 'online-song-fixture', author: 'Song writer', kind: 'text', slug: 'cantece'
        }] }));
        return Promise.resolve(new Response(`<song><title>Online song fixture</title><author>Song writer</author>
          <presentation>V1 C V2 C</presentation><lyrics>
[V1]
 First synthetic stanza
[C]
 Synthetic chorus
[V2]
 Second synthetic stanza
          </lyrics></song>`));
      };
    });
    await search.fill('Online song');
    const online = page.getByRole('region', { name: 'Resurse Creștine results', exact: true });
    await online.getByRole('button', { name: /Online song fixture/ }).click();
    const onlineEditor = page.getByRole('dialog', { name: 'Edit item', exact: true });
    const wholeLyrics = onlineEditor.getByRole('textbox', { name: /Whole song lyrics/ });
    assert.match(await wholeLyrics.inputValue(), /\[Chorus\]/);
    await wholeLyrics.fill((await wholeLyrics.inputValue()).replace('Synthetic chorus', 'Edited chorus'));
    await onlineEditor.getByRole('button', { name: 'Edit individual slides' }).click();
    await onlineEditor.getByRole('button', { name: 'Chorus', exact: true }).first().click();
    assert.equal(await onlineEditor.getByLabel('Lyrics or slide text').inputValue(), 'Edited chorus');
    await onlineEditor.getByText('CC BY-NC-SA 3.0', { exact: true }).waitFor();
    await onlineEditor.getByRole('button', { name: 'Save', exact: true }).click();
    await onlineEditor.waitFor({ state: 'hidden' });
    await search.fill('Online song fixture');
    await page.locator('.library').getByRole('button', { name: 'Online song fixture', exact: true }).click();
    const chorusCues = preview.getByRole('button', { name: /Preview slide [24] · Chorus/ });
    await chorusCues.last().click();
    assert.equal(await chorusCues.count(), 2);
    await preview.locator('.canvas-wrap').getByText('Edited chorus', { exact: true }).waitFor();
    await preview.locator('.canvas-wrap .slide-caption').getByText(/Song writer · Resurse Creștine/).waitFor();
    await chorusCues.last().locator('.song-section-label').waitFor();
    await live.getByRole('heading', { name: 'Doxology' }).waitFor();
    await live.locator('.song-section-label').first().waitFor();

    const setFeatures = settings => page.evaluate(settings => window.ilumin8.call('setSettings', settings), settings);
    assert.equal((await setFeatures({ resurseCrestine: false, songSectionHighlight: false })).ok, true);
    await online.waitFor({ state: 'hidden' });
    await chorusCues.last().locator('.song-section-label').waitFor({ state: 'hidden' });
    const denied = await page.evaluate(() => window.ilumin8.call('searchResurseSongs', 'Online song fixture'));
    assert.equal(denied.ok, false);
    await page.locator('.library').getByRole('button', { name: 'Online song fixture', exact: true }).waitFor();
    assert.equal((await setFeatures({ resurseCrestine: true, songSectionHighlight: true })).ok, true);
    await online.waitFor();
    await search.fill('cantare');

    const scheduleMenu = schedule.getByRole('button', { name: /^Service schedule · / });
    await scheduleMenu.waitFor();
    if (availableGlass) {
      await page.waitForFunction(() => document.querySelector('.schedule-dropdown[data-mac-glass-control]'));
    }
    const chooseScheduleMenu = async (id, checked) => {
      await electron.evaluate(({ Menu }, selection) => {
        const popup = Menu.prototype.popup;
        Menu.prototype.popup = function ({ window, callback }) {
          Menu.prototype.popup = popup;
          const item = this.getMenuItemById(selection.id);
          if (!item?.enabled || (selection.checked !== undefined && item.checked !== selection.checked)) {
            callback();
            throw new Error('Unexpected schedule menu item ' + selection.id);
          }
          item.click(item, window, {});
          callback();
        };
      }, { id, checked });
      await scheduleMenu.click();
    };
    const originalName = await scheduleMenu.textContent();
    const priorSettings = await page.evaluate(() => window.ilumin8.call('bootstrap'));
    const priorSchedules = await page.evaluate(profileId => window.ilumin8.call('schedules', profileId), priorSettings.value.settings.profileId);
    await chooseScheduleMenu('new');
    if (process.platform === 'darwin') {
      const submitted = await electron.evaluate(async ({ BrowserWindow }, addon) => {
        const native = process.getBuiltinModule('node:module').createRequire(addon)(addon);
        const window = BrowserWindow.getAllWindows()[0];
        for (let attempt = 0; attempt < 40; attempt++) {
          if (native.testScheduleSheet(window.getNativeWindowHandle(), 'Test Service')) return true;
          await new Promise(resolve => setTimeout(resolve, 60));
        }
        return false;
      }, resolve('build/macos-glass.node'));
      assert.equal(submitted, true);
    } else {
      await page.getByLabel('Schedule name').fill('Test Service');
      await page.getByRole('button', { name: 'Create', exact: true }).click();
    }
    await scheduleMenu.getByText('Test Service', { exact: true }).waitFor();
    const currentSettings = await page.evaluate(() => window.ilumin8.call('bootstrap'));
    const createdId = currentSettings.value.settings.scheduleId;
    const originalId = priorSchedules.value.find(value => value.name === originalName.trim()).id;
    await chooseScheduleMenu('schedule:' + originalId, false);
    await scheduleMenu.getByText(originalName.trim(), { exact: true }).waitFor();
    await chooseScheduleMenu('schedule:' + createdId, false);
    await scheduleMenu.getByText('Test Service', { exact: true }).waitFor();
    const newSong = page.locator('.library-row').filter({ hasText: 'Cântare de test' });
    await newSong.getByRole('button', { name: 'Add to schedule · Cântare de test' }).press('Enter');
    await schedule.getByRole('button', { name: /Cântare/ }).waitFor();
    const exported = join(temp, 'service.ilumin8.json');
    await electron.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, exported);
    await chooseScheduleMenu('export');
    await page.getByText('Schedule exported.', { exact: true }).waitFor();
    assert.equal(existsSync(exported), true);
    await chooseFile(electron, exported);
    await chooseScheduleMenu('import');
    await schedule.getByRole('button', { name: /Cântare/ }).waitFor();

    const en = process.env.ILUMIN8_TEST_KJV ?? join(temp, 'en.db');
    const ro = process.env.ILUMIN8_TEST_RO ?? join(temp, 'ro.db');
    if (!process.env.ILUMIN8_TEST_KJV) translation(en, 'English Test', 'Genesis', 'Test English scripture.');
    if (!process.env.ILUMIN8_TEST_RO) translation(ro, 'Romanian Test', 'Geneza', 'Scriptură în limba română.');
    await page.getByRole('button', { name: 'Media', exact: true }).click();
    const clip = join(temp, 'Test clip.webm');
    const media = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 48;
      const context = canvas.getContext('2d');
      const stream = canvas.captureStream(12);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
      const chunks = [];
      const stopped = new Promise(resolve => {
        recorder.ondataavailable = event => chunks.push(event.data);
        recorder.onstop = resolve;
      });
      recorder.start();
      let hue = 0;
      const timer = setInterval(() => {
        context.fillStyle = 'hsl(' + hue + ' 75% 40%)';
        hue += 15;
        context.fillRect(0, 0, 64, 48);
      }, 80);
      await new Promise(resolve => setTimeout(resolve, 850));
      clearInterval(timer);
      recorder.stop();
      await stopped;
      stream.getTracks().forEach(track => track.stop());
      return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
    });
    writeFileSync(clip, Buffer.from(media));
    await chooseFile(electron, clip);
    await openOperatorPanel(electron, page, 'Import media');
    const mediaTile = page.locator('.media-library-grid').getByRole('button', { name: 'Test clip', exact: true });
    const thumbnail = mediaTile.locator('video');
    await thumbnail.waitFor();
    assert.equal(await thumbnail.evaluate(video => video.muted && !video.autoplay), true);
    await mediaTile.click();
    await preview.getByRole('button', { name: 'Play video preview' }).click();
    await page.waitForFunction(() => document.querySelector('.preview-panel video')?.currentTime > 0);
    await preview.getByRole('button', { name: 'Pause video preview' }).click();
    assert.equal(await preview.locator('video').evaluate(video => video.paused), true);

    await openOperatorPanel(electron, page, 'Settings');
    const preferencesPage = await settingsWindow(electron, page);
    preferencesPage.setDefaultTimeout(6500);
    const settings = preferencesPage.getByRole('dialog', { name: 'Settings', exact: true });
    if (process.platform === 'win32') {
      assert.notEqual(preferencesPage, page);
      assert.equal(await electron.evaluate(({ BrowserWindow }) => {
        const preferences = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('#settings/'));
        return preferences?.getParentWindow()?.webContents.getURL().endsWith('/index.html');
      }), true);
      await settings.getByRole('searchbox', { name: 'Search settings' }).waitFor();
    }
    const settingsSearch = settings.getByRole('searchbox', { name: 'Search settings' });
    await settingsSearch.fill('Phone clicker');
    await settingsSearch.press('Enter');
    await settings.getByRole('region', { name: 'Phone clicker' }).and(settings.locator('[data-search-highlight]')).waitFor({ timeout: 2500 });
    await settingsSearch.fill('RESURSE CRESTINE');
    await settings.getByRole('button', { name: /Search Resurse Creștine.*Features/ }).click();
    await settings.getByRole('switch', { name: 'Search Resurse Creștine' }).waitFor();
    await settings.getByRole('button', { name: 'Service profiles', exact: true }).click();
    await settings.getByLabel('Service date and time', { exact: true }).fill('2026-11-12T13:20');
    await settings.getByRole('button', { name: 'Save service date' }).click();
    await page.locator('.schedule-name small').getByText('12 NOV 13:20', { exact: true }).waitFor();
    await settings.getByRole('button', { name: 'Clear service date' }).click();
    await page.locator('.schedule-name small').waitFor({ state: 'detached' });

    const imageBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAQAABQABdqM5GgAAAABJRU5ErkJggg==', 'base64');
    const paymentImage = join(temp, 'Payment.png');
    writeFileSync(paymentImage, imageBytes);
    await chooseFile(electron, paymentImage);
    await settings.getByRole('button', { name: 'Appearance & language', exact: true }).click();
    await settings.getByRole('button', { name: 'Choose payment image', exact: true }).click();
    await settings.getByRole('button', { name: 'Remove payment image', exact: true }).waitFor();
    await closeSettings(settings);
    const modeBeforePayment = await live.locator('.canvas-wrap').getAttribute('data-mode');
    await openOperatorPanel(electron, page, 'Payment slide');
    await live.getByAltText('Payment', { exact: true }).waitFor();
    await openOperatorPanel(electron, page, 'Payment slide');
    await live.getByAltText('Payment', { exact: true }).waitFor({ state: 'detached' });
    assert.equal(await live.locator('.canvas-wrap').getAttribute('data-mode'), modeBeforePayment);
    await openOperatorPanel(electron, page, 'Settings');
    await settings.getByRole('button', { name: 'Backgrounds', exact: true }).click();
    const wallpaperFolder = join(temp, 'workspace', 'Wallpapers');
    mkdirSync(wallpaperFolder, { recursive: true });
    writeFileSync(join(wallpaperFolder, 'Auto wallpaper.png'), imageBytes);
    await settings.getByRole('button', { name: 'Auto wallpaper', exact: true }).waitFor();
    const backgroundSample = settings.getByRole('figure', { name: 'Slide preview', exact: true });
    await backgroundSample.getByText('Sample slide text', { exact: true }).waitFor();
    await chooseFile(electron, clip);
    await settings.getByRole('button', { name: 'Import wallpapers…' }).click();
    const wallpaper = settings.getByRole('button', { name: 'Test clip', exact: true });
    await wallpaper.click();
    await settings.getByRole('button', { name: 'Test clip', exact: true, pressed: true }).waitFor();
    const sampleVideo = backgroundSample.locator('video.slide-background');
    await sampleVideo.waitFor();
    assert.equal(await sampleVideo.evaluate(video => video.muted && video.loop), true);
    await closeSettings(settings);
    const previewBackground = preview.locator('video.slide-background');
    await previewBackground.waitFor();
    assert.equal(await previewBackground.evaluate(video => video.muted && video.loop), true);
    await presentationToolbar(electron, page, 'take-preview');
    await live.locator('video.slide-background').waitFor();
    await openOperatorPanel(electron, page, 'Wallpapers');
    const wallpapers = page.getByRole('dialog', { name: 'Wallpapers', exact: true });
    await wallpapers.getByRole('button', { name: 'Test clip', exact: true, pressed: true }).waitFor();
    await wallpapers.getByRole('button', { name: 'Black background', exact: true }).click();
    await wallpapers.getByRole('button', { name: 'Black background', exact: true, pressed: true }).waitFor();
    await live.locator('video.slide-background').waitFor({ state: 'detached' });
    await wallpapers.getByRole('button', { name: 'Test clip', exact: true }).click();
    await live.locator('video.slide-background').waitFor();
    await wallpapers.getByRole('button', { name: 'Black background', exact: true }).click();
    await wallpapers.getByRole('button', { name: 'Black background', exact: true, pressed: true }).waitFor();
    await wallpapers.getByRole('button', { name: 'Close', exact: true }).click();
    await live.locator('video.slide-background').waitFor({ state: 'detached' });

    await openOperatorPanel(electron, page, 'Library');
    await libraryPanel.waitFor({ state: 'hidden' });
    await electron.evaluate(({ BrowserWindow, Menu }) => {
      const operator = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/index.html'));
      const findScripture = Menu.getApplicationMenu().getMenuItemById('search-scripture');
      findScripture.click(findScripture, operator, {});
    });
    await libraryPanel.waitFor();
    await page.getByText('No Bible translations yet.').waitFor();
    assert.equal(await page.locator('.library').getByRole('button', { name: 'Import translation' }).count(), 0);
    await openOperatorPanel(electron, page, 'Settings');
    await settings.getByRole('button', { name: 'Bibles', exact: true }).click();
    if (availableGlass) await expectNativeGlass(electron, nativePanes.filter(kind => kind !== 'preview'));

    const importBible = async (path, language, position) => {
      await chooseFile(electron, path);
      await settings.getByRole('button', { name: 'Import translation', exact: true }).click();
      await settings.getByLabel('Language', { exact: true }).fill(language);
      await settings.getByRole('checkbox', { name: /I have permission/ }).check();
      await settings.getByRole('button', { name: 'Choose translation file', exact: true }).click();
      await settings.getByRole('combobox', { name: 'Primary Bible', exact: true }).locator('option').nth(position).waitFor({ state: 'attached' });
    };
    await importBible(en, 'en', 0);
    await importBible(ro, 'ro', 1);
    const bibleChoices = await settings.getByRole('combobox', { name: 'Primary Bible', exact: true }).locator('option').all();
    const [englishId, romanianId] = await Promise.all(bibleChoices.map(option => option.getAttribute('value')));
    const bibleState = () => page.evaluate(async () => (await window.ilumin8.call('bootstrap')).value);
    const beforeBibleEdits = await bibleState();
    await settings.getByRole('combobox', { name: 'Primary Bible', exact: true }).selectOption(romanianId);
    await settings.getByRole('combobox', { name: 'Second translation', exact: true }).selectOption(englishId);
    const bibleSample = settings.getByRole('figure', { name: 'Slide preview', exact: true });
    await bibleSample.locator('.slide-words').nth(1).waitFor();
    assert.deepEqual((await bibleState()).profiles, beforeBibleEdits.profiles);
    const savePair = settings.getByRole('button', { name: 'Save Bible selection', exact: true });
    await savePair.click();
    await savePair.waitFor({ state: 'detached' });
    const savedProfile = (await bibleState()).profiles.find(profile => profile.id === beforeBibleEdits.settings.profileId);
    assert.deepEqual([savedProfile.translation, savedProfile.secondary], [romanianId, englishId]);

    const appearance = settings.getByRole('button', { name: /^Verse appearance · / }).nth(1);
    await appearance.click();
    const translationEditor = appearance.locator('xpath=ancestor::section');
    const saveLook = translationEditor.getByRole('button', { name: 'Save translation appearance', exact: true });
    assert.equal(await saveLook.count(), 0);
    if (process.platform === 'darwin') {
      const colorControl = translationEditor.getByRole('button', { name: /Slide text color$/ });
      await colorControl.click();
      const selectedColor = await electron.evaluate(async ({ BrowserWindow }, { path, color }) => {
        const native = process.getBuiltinModule('node:module').createRequire(path)(path);
        const window = BrowserWindow.getAllWindows().find(value => value.webContents.getURL().includes('#settings/'));
        for (let attempt = 0; attempt < 30; attempt++) {
          if (native.testBibleColorSheet(window.getNativeWindowHandle(), color)) return true;
          await new Promise(resolve => setTimeout(resolve, 40));
        }
        return false;
      }, { path: resolve('build/macos-glass.node'), color: '#eeaa77' });
      assert.equal(selectedColor, true);
      await saveLook.waitFor();
    }
    await translationEditor.getByRole('checkbox', { name: 'Italic', exact: true }).check();
    const sampleText = bibleSample.locator('.slide-words');
    await sampleText.waitFor();
    assert.equal(await sampleText.evaluate(element => getComputedStyle(element).fontStyle), 'italic');
    assert.notEqual((await bibleState()).translations.find(bible => bible.id === romanianId).italic, true);
    await saveLook.click();
    await saveLook.waitFor({ state: 'detached' });
    assert.equal((await bibleState()).translations.find(bible => bible.id === romanianId).italic, true);
    if (process.platform === 'darwin') assert.equal((await bibleState()).translations.find(bible => bible.id === romanianId).textColor, '#eeaa77');
    assert.deepEqual((await bibleState()).presentation, beforeBibleEdits.presentation);
    await closeSettings(settings);
    if (availableGlass) await expectNativeGlass(electron, nativePanes.filter(kind => kind !== 'preview'));

    const bibleSearch = page.getByRole('textbox', { name: 'Search Bible references' });
    const scriptureTab = page.getByRole('button', { name: process.platform === 'darwin' ? 'Scripture' : 'Bible', exact: true });
    const bibleLibrary = page.locator('.bible-library');
    const presentation = () => page.evaluate(async () => (await window.ilumin8.call('bootstrap')).value.presentation);
    const original = await presentation();
    await bibleSearch.fill('gen 1');
    await bibleSearch.press('Enter');
    await live.getByRole('heading', { name: 'Geneza (Genesis) 1', exact: true }).waitFor();
    assert.deepEqual((await presentation()).live, original.live);
    await bibleLibrary.getByRole('combobox', { name: 'Verse number', exact: true }).selectOption('1');
    await live.locator('[data-scripture-focus]').getByText('01', { exact: true }).waitFor();
    assert.deepEqual((await presentation()).live, original.live);
    await openOperatorPanel(electron, page, 'Settings');
    await settings.getByRole('button', { name: 'Bibles', exact: true }).click();
    const picker = settings.getByRole('combobox', { name: 'Scripture picker', exact: true });
    assert.equal(await picker.inputValue(), 'dropdowns');
    await picker.selectOption('columns');
    await closeSettings(settings);
    for (const name of ['Book', 'Chapter', 'Verse number']) {
      await bibleLibrary.getByRole('listbox', { name, exact: true }).waitFor();
    }
    const verseList = bibleLibrary.getByRole('listbox', { name: 'Verse number', exact: true });
    assert.equal(await verseList.inputValue(), '1');
    await verseList.selectOption('2');
    await live.locator('[data-scripture-focus]').getByText('02', { exact: true }).waitFor();
    assert.deepEqual((await presentation()).live, original.live);
    await bibleLibrary.getByRole('group', { name: 'Recent Bible references' }).getByRole('button', { name: 'Geneza 1:2', exact: true }).waitFor();
    const pickerTops = await bibleLibrary.getByRole('listbox').evaluateAll(fields => fields.map(field => field.getBoundingClientRect().top));
    assert(Math.max(...pickerTops) - Math.min(...pickerTops) < 1, 'The three scripture columns should align.');
    await page.screenshot({ path: join(screenshots, 'workspace-scripture.png'), animations: 'disabled' });
    await openOperatorPanel(electron, page, 'Settings');
    await settings.getByRole('button', { name: 'Bibles', exact: true }).click();
    await picker.selectOption('dropdowns');
    const verseDropdown = bibleLibrary.getByRole('combobox', { name: 'Verse number', exact: true });
    await verseDropdown.waitFor();
    assert.equal(await verseDropdown.inputValue(), '2');
    await picker.selectOption('columns');
    await closeSettings(settings);
    assert.equal(await page.locator('.library').getByLabel('Second translation').count(), 0);
    assert.equal(await page.locator('.library .verse-results').count(), 0);
    await bibleSearch.fill('Context verse');
    await bibleSearch.press('Enter');
    await page.getByText('Enter a Bible reference, such as Genesis 1:1.', { exact: true }).waitFor({ timeout: 3000 });
    assert.deepEqual((await presentation()).live, original.live);
    if (!process.env.ILUMIN8_TEST_RO) {
      const recent = page.getByRole('group', { name: 'Recent Bible references' });
      const centeredVerse = async (label, selector = '[aria-current="true"]') => {
        await page.waitForFunction(({ label, selector }) => {
          const row = document.querySelector('.live-panel .slide-list ' + selector);
          if (row?.getAttribute('aria-label') !== label) return false;
          const child = row.getBoundingClientRect();
          const list = row.closest('.slide-list').getBoundingClientRect();
          return Math.abs(child.top + child.height / 2 - list.top - list.height / 2) <= 4;
        }, { label, selector }, { timeout: 3500 });
      };
      await bibleSearch.fill('Genesis 1:12');
      await centeredVerse('Geneza 1:12', '[data-scripture-focus]');
      await recent.getByRole('button', { name: 'Geneza 1:12', exact: true }).waitFor();
      assert.deepEqual((await presentation()).live, original.live);
      await live.getByRole('button', { name: 'Add to schedule · Geneza (Genesis) 1:12', exact: true }).click();
      await schedule.getByRole('button', { name: 'Geneza (Genesis) 1:12', exact: true }).waitFor();
      assert.deepEqual((await presentation()).live, original.live);
      await live.getByRole('button', { name: 'Geneza 1:12', exact: true }).click();
      await live.locator('.canvas-wrap .slide-heading').filter({ hasText: /^Geneza \(Genesis\) 1:12$/ }).waitFor();
      await centeredVerse('Geneza 1:12');
      const next = live.getByRole('button', { name: 'Next', exact: true });
      for (let verse = 13; verse <= 17; verse++) {
        await next.click();
        await centeredVerse('Geneza 1:' + verse);
        assert.equal((await presentation()).live.index, verse - 1);
      }
      await recent.getByRole('button').first().and(recent.getByRole('button', { name: 'Geneza 1:17' })).waitFor();
      assert.deepEqual(await recent.getByRole('button').allTextContents(), [17, 16, 15, 14, 13].map(verse => 'Geneza 1:' + verse));
      const beforeRecall = (await presentation()).live;
      await page.getByRole('button', { name: 'Songs', exact: true }).click();
      await scriptureTab.click();
      await recent.getByRole('button', { name: 'Geneza 1:13', exact: true }).click();
      await centeredVerse('Geneza 1:13', '[data-scripture-focus]');
      assert.deepEqual((await presentation()).live, beforeRecall);

      await bibleSearch.fill('Gen 1:3-40');
      await page.getByText('No matching verses.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Add passage to schedule', exact: true }).count(), 0);
      assert.deepEqual((await presentation()).live, beforeRecall);
      await bibleSearch.fill('Gen 1:3-5');
      await centeredVerse('Geneza 1:3', '[data-scripture-focus]');
      assert.equal(await live.locator('.slide-row').count(), 3);
      await page.getByRole('button', { name: 'Add passage to schedule', exact: true }).click();
      const passage = schedule.getByRole('button', { name: 'Geneza (Genesis) 1:3-5', exact: true });
      await passage.click();
      await passage.and(schedule.locator('[aria-current="true"]')).waitFor();
      await live.getByRole('region', { name: 'Preview', exact: true }).getByText('Geneza (Genesis) 1:3-5', { exact: true }).waitFor();
      await presentationToolbar(electron, page, 'take-preview');
      await live.getByRole('region', { name: 'Preview', exact: true }).waitFor({ state: 'hidden' });
      await live.locator('.canvas-wrap .slide-heading').getByText('Geneza (Genesis) 1:3', { exact: true }).waitFor();
      assert.equal(await live.locator('.slide-row').count(), 3);
      const onAir = (await presentation()).live;
      assert.equal(onAir.index, 0);
      assert.deepEqual(onAir.slides.map(slide => slide.label), [3, 4, 5].map(verse => 'Geneza 1:' + verse));
      const liveVerse = live.locator('.slide-row[aria-current="true"]');
      assert.equal(await liveVerse.locator('.scripture-verse-number').innerText(), '03');
      assert.equal(await liveVerse.locator('strong').count(), 0);
      assert.match(await liveVerse.getAttribute('aria-label'), /Geneza 1:3/);
      await next.click();
      await live.locator('.canvas-wrap .slide-heading').getByText('Geneza (Genesis) 1:4', { exact: true }).waitFor();
      await next.click();
      await live.locator('.canvas-wrap .slide-heading').getByText('Geneza (Genesis) 1:5', { exact: true }).waitFor();
      assert.equal(await next.isDisabled(), true);
      await page.evaluate(preview => window.ilumin8.call('presentation', { action: 'preview', payload: preview }), original.preview);
    }
    await bibleSearch.fill('Gen 1 1');
    await bibleSearch.press('Enter');
    await live.locator('.canvas-wrap .slide-heading').filter({ hasText: /^Geneza \(Genesis\) 1:1$/ }).waitFor();
    await expectSongLive(false);
    const bibleLines = await live.locator('.canvas-wrap .bilingual .slide-words').all();
    assert.equal(bibleLines.length, 2);
    const [topText, bottomText] = await Promise.all(bibleLines.map(verse => verse.boundingBox()));
    assert(topText.y < bottomText.y);

    await electron.evaluate(({ BrowserWindow, screen }) => {
      // Mock display coordinates can be clamped onto the real monitor by the OS.
      // Keep those outputs offscreen so their always-on-top windows cannot cover Settings.
      const showInactive = BrowserWindow.prototype.showInactive;
      BrowserWindow.prototype.showInactive = function () {
        if (!/#(audience|stream|stage|identify-display)$/.test(this.webContents.getURL())) showInactive.call(this);
      };
      const real = screen.getAllDisplays.bind(screen);
      const origin = screen.getPrimaryDisplay();
      const targets = ['Test Projector', 'Test Stream', 'Test Stage'].map((label, index) => ({
        ...origin, label, id: 27001 + index, bounds: { x: origin.bounds.width * (1 + index), y: 0, width: 960, height: 540 }
      }));
      screen.getAllDisplays = () => [...real(), ...targets];
      screen.emit('display-added');
    });
    await openOperatorPanel(electron, page, 'Audience output');
    await settings.getByRole('combobox', { name: 'Test Projector display role' }).selectOption({ label: 'Audience' });
    await settings.getByRole('combobox', { name: 'Test Stream display role' }).selectOption({ label: 'Online' });
    await settings.getByRole('combobox', { name: 'Test Stage display role' }).selectOption({ label: 'Stage' });
    const identifyStage = settings.getByRole('button', { name: 'Identify · Test Stage', exact: true });
    const identificationOpened = electron.waitForEvent('window');
    await identifyStage.click();
    const identification = await identificationOpened;
    await identification.waitForURL(/#identify-display$/);
    await identification.getByRole('heading', { name: 'Stage', exact: true }).waitFor();
    await identification.getByText('Test Stage', { exact: true }).waitFor();
    assert.equal(await identification.evaluate(() => Boolean(window.audience || window.ilumin8)), false);
    await identification.waitForEvent('close', { timeout: 5500 });
    await settings.getByRole('button', { name: 'Save setup', exact: true }).click();
    await settings.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Save setup' && button.disabled));
    assert.equal(electron.windows().filter(window => /#(?:audience|stream|stage)$/.test(window.url())).length, 0);
    await closeSettings(settings);
    await presentationToolbar(electron, page, 'toggle-output');
    const audience = await electron.waitForEvent('window', { predicate: target => target.url().endsWith('#audience'), timeout: 4000 })
      .catch(() => electron.windows().find(window => window.url().endsWith('#audience')));
    await audience.locator('.bilingual').waitFor();
    const stream = electron.windows().find(window => window.url().endsWith('#stream'));
    await stream.locator('.output-lower-third .bilingual').waitFor();
    const stage = electron.windows().find(window => window.url().endsWith('#stage'));
    await openOperatorPanel(electron, page, 'Audience output');
    assert.equal(await identifyStage.isDisabled(), true);
    await closeSettings(settings);
    const outputBackgrounds = [audience, stream].map(window => window.locator('.stage').first().locator('video.slide-background'));
    await openOperatorPanel(electron, page, 'Wallpapers');
    await wallpapers.getByRole('button', { name: 'Test clip', exact: true }).click();
    await Promise.all(outputBackgrounds.map(video => video.waitFor()));
    await wallpapers.getByRole('button', { name: 'Black background', exact: true }).click();
    await Promise.all(outputBackgrounds.map(video => video.waitFor({ state: 'detached' })));
    await wallpapers.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(await audience.locator('.bilingual .slide-words').count(), 2);

    await page.getByRole('button', { name: 'Songs', exact: true }).click();
    await schedule.getByRole('button', { name: /Cântare de test/ }).first().click();
    await preview.getByRole('heading', { name: 'Cântare de test', exact: true }).waitFor();
    await openOperatorPanel(electron, page, 'Settings');
    await settings.getByRole('button', { name: 'Appearance & language', exact: true }).click();
    const songEffects = settings.getByRole('group', { name: 'Song text effects' });
    const scriptureEffects = settings.getByRole('group', { name: 'Scripture text effects' });
    await songEffects.getByRole('switch', { name: 'Text shadow', checked: false }).click();
    await songEffects.getByRole('switch', { name: 'Text shadow', checked: true }).waitFor();
    await scriptureEffects.getByRole('switch', { name: 'Text outline', checked: false }).click();
    await scriptureEffects.getByRole('switch', { name: 'Text outline', checked: true }).waitFor();
    await closeSettings(settings);

    const previewLyric = preview.locator('.canvas-wrap .text-shadow .slide-words').first();
    await previewLyric.waitFor();
    assert.deepEqual(await previewLyric.evaluate(node => {
      const style = getComputedStyle(node);
      return [style.textShadow !== 'none', style.webkitTextStrokeWidth];
    }), [true, '0px']);
    const scriptureLyrics = [
      live.locator('.canvas-wrap'), audience, stream, stage.locator('.stage-monitor-cue').first()
    ].map(region => region.locator('.text-outline .bilingual .slide-words'));
    for (const lyrics of scriptureLyrics) {
      await lyrics.last().waitFor({ timeout: 6500 });
      assert.equal(await lyrics.count(), 2);
      assert.deepEqual(await lyrics.evaluateAll(nodes => nodes.map(node => {
        const style = getComputedStyle(node);
        return [style.textShadow, parseFloat(style.webkitTextStrokeWidth) > 0, style.paintOrder.startsWith('stroke')];
      })), [['none', true, true], ['none', true, true]]);
    }
    const takeDeck = async deck => page.evaluate(payload => window.ilumin8.call('presentation', { action: 'take', payload }), deck);
    const liveBible = await page.evaluate(async () => (await window.ilumin8.call('bootstrap')).value.presentation.live);
    const lyricCue = { id: 'five-lyrics', label: 'Verse 1', text: 'One\nTwo\nThree\nFour\nFive' };
    const repeatDeck = { title: 'Five lyric lines', kind: 'song', index: 0, slides: [
      lyricCue, lyricCue, { label: 'Closing', text: 'A distinct cue' }
    ] };
    const queuedSong = await page.evaluate(async payload => {
      const pending = (await window.ilumin8.call('bootstrap')).value.presentation.preview;
      await window.ilumin8.call('presentation', { action: 'preview', payload });
      return pending;
    }, repeatDeck);
    await preview.locator('.cue-repeat').filter({ hasText: /^×2 · 1\/2$/ }).waitFor();
    assert.equal(await preview.locator('.slide-row').count(), 2);
    await presentationToolbar(electron, page, 'take-preview');
    const streamLyrics = stream.locator('.slide-words');
    const operatorLines = live.locator('.slide-list .active-lyric');
    const stageLines = stage.locator('.stage-monitor-cue .active-lyric');
    await live.locator('.cue-repeat').filter({ hasText: /^×2 · 1\/2$/ }).waitFor();
    assert.equal(await live.locator('.slide-row').count(), 2);
    await stage.locator('.stage-monitor-repeat').filter({ hasText: /^×2 · 1\/2$/ }).waitFor();
    await stage.locator('.stage-monitor-cue').last().getByText('A distinct cue', { exact: true }).waitFor();
    await stream.locator('.slide-words').filter({ hasText: 'One Two' }).waitFor();
    assert.equal(await streamLyrics.textContent(), 'One\nTwo');
    await operatorLines.filter({ hasText: /^Two$/ }).waitFor();
    assert.deepEqual(await operatorLines.allTextContents(), ['One', 'Two']);
    await stageLines.last().waitFor();
    assert.deepEqual(await stageLines.allTextContents(), ['One', 'Two']);
    await live.getByRole('button', { name: 'Next', exact: true }).click();
    await stream.locator('.slide-words').filter({ hasText: 'Three Four' }).waitFor();
    assert.equal(await streamLyrics.textContent(), 'Three\nFour');
    await operatorLines.filter({ hasText: /^Four$/ }).waitFor();
    assert.deepEqual(await operatorLines.allTextContents(), ['Three', 'Four']);
    await live.getByRole('button', { name: 'Next', exact: true }).click();
    await stream.locator('.slide-words').filter({ hasText: /^Five$/ }).waitFor();
    assert.equal(await streamLyrics.textContent(), 'Five');
    await operatorLines.filter({ hasText: /^Five$/ }).waitFor();
    assert.deepEqual(await operatorLines.allTextContents(), ['Five']);
    await live.getByRole('button', { name: 'Next', exact: true }).click();
    await live.locator('.cue-repeat').filter({ hasText: /^×2 · 2\/2$/ }).waitFor();
    await stage.locator('.stage-monitor-repeat').filter({ hasText: /^×2 · 2\/2$/ }).waitFor();
    await operatorLines.filter({ hasText: /^Two$/ }).waitFor();
    assert.deepEqual(await operatorLines.allTextContents(), ['One', 'Two']);
    await live.getByRole('button', { name: 'Previous', exact: true }).click();
    await operatorLines.filter({ hasText: /^Five$/ }).waitFor();
    await live.locator('.cue-repeat').filter({ hasText: /^×2 · 1\/2$/ }).waitFor();
    assert.equal(await stream.locator('.cue-repeat, .stage-monitor-repeat').count(), 0);
    await page.evaluate(payload => window.ilumin8.call('presentation', { action: 'preview', payload }), queuedSong);
    await takeDeck(liveBible);
    await audience.locator('.bilingual').waitFor();
    await openOperatorPanel(electron, page, 'Audience output');
    await stage.getByRole('heading', { name: 'Current', exact: true }).waitFor();
    await stage.getByRole('heading', { name: 'Up next', exact: true }).waitFor();
    await settings.getByText('Stage options', { exact: true }).click();
    await settings.getByRole('spinbutton', { name: 'Timer duration (minutes)' }).fill('2');
    await settings.getByRole('button', { name: 'Start timer', exact: true }).click();
    await stage.getByText(/1:5\d|2:00/).waitFor();
    assert.equal(await audience.getByRole('button').count(), 0);
    await audience.screenshot({ path: join(screenshots, 'audience.png'), animations: 'disabled' });
    await page.evaluate(() => window.ilumin8.call('presentation', { action: 'preview', payload: null }));
    await closeSettings(settings);
    await page.getByRole('button', { name: process.platform === 'darwin' ? 'Scripture' : 'Bible', exact: true }).click();
    assert.equal(await audience.locator('.bilingual .slide-words').count(), 2);
    await Promise.all([
      ...[audience, stream, stage].map(window => window.waitForEvent('close', { timeout: 6500 })),
      bibleSearch.press('Escape')
    ]);
    await openOperatorPanel(electron, page, 'Settings');

    await settings.getByRole('button', { name: 'Appearance & language', exact: true }).click();
    const dark = settings.getByRole('radio', { name: 'Dark', exact: true });
    if (await dark.count()) await dark.evaluate(input => input.click());
    else await settings.getByRole('combobox', { name: 'Appearance', exact: true }).selectOption('dark');
    await page.locator('html[data-appearance="dark"]').waitFor();
    await closeSettings(settings);
    await page.getByRole('button', { name: 'Songs', exact: true }).click();
    await schedule.getByRole('button', { name: /Cântare/ }).click();
    await preview.getByRole('heading', { name: 'Cântare de test', exact: true }).waitFor();
    await page.screenshot({ path: join(screenshots, 'workspace-dark.png'), animations: 'disabled' });
    await live.getByRole('button', { name: 'Black', exact: true }).click();
    await live.locator('.canvas-wrap[data-mode="black"]').waitFor();
    await live.getByRole('button', { name: 'Black', exact: true }).click();
    await live.locator('.bilingual').waitFor();
    await live.getByRole('button', { name: 'Logo', exact: true }).click();
    await live.getByRole('img', { name: 'Logo' }).waitFor();
    await live.getByRole('button', { name: 'Clear', exact: true }).click();
    await live.getByText('No slides live', { exact: true }).waitFor();
    assert.equal(await live.getByRole('button', { name: 'Clear', exact: true }).isDisabled(), true);

    await openOperatorPanel(electron, page, 'Help');
    const guide = page.getByRole('dialog', { name: 'Ilumin8 Help' });
    await guide.getByText(/Clear removes the current presentation/).waitFor();
    await guide.getByRole('button', { name: 'Keyboard and clicker' }).click();
    await guide.getByRole('button', { name: 'Open settings' }).click();
    assert.equal(await settings.getByRole('switch', { name: 'Enable shortcuts' }).isChecked(), false);
    await settings.getByText('Enable presentation remote', { exact: true }).click();
    await settings.getByRole('switch', { name: 'Enable presentation remote', checked: true }).waitFor();
    await settings.getByRole('button', { name: 'Updates', exact: true }).click();
    await settings.getByRole('button', { name: 'Check for updates', exact: true }).click();
    await settings.getByText(/Automatic updates are available in signed builds/).waitFor();
    await closeSettings(settings);
    await presentationToolbar(electron, page, 'take-preview');
    const repeatedCue = live.locator('.slide-list .slide-row[aria-current="true"] .cue-repeat');
    await repeatedCue.filter({ hasText: /^×2 · 1\/2$/ }).waitFor();
    await page.keyboard.press('PageDown');
    await repeatedCue.filter({ hasText: /^×2 · 2\/2$/ }).waitFor();
    await page.keyboard.press('PageUp');
    await repeatedCue.filter({ hasText: /^×2 · 1\/2$/ }).waitFor();
    await live.getByRole('button', { name: 'Clear', exact: true }).click();

    await openOperatorPanel(electron, page, 'Settings');
    await settings.getByRole('button', { name: 'Service profiles', exact: true }).click();
    const profiles = settings.getByRole('combobox', { name: 'Service profiles' });
    assert.deepEqual(await profiles.locator('option').allTextContents(), ['Sunday Morning', 'Sunday Evening']);
    await settings.getByRole('button', { name: 'Libraries', exact: true }).click();
    const shared = settings.getByRole('region', { name: 'Shared song library' });
    const drive = join(temp, 'synced-drive');
    mkdirSync(drive);
    await chooseFile(electron, drive);
    await shared.getByRole('combobox', { name: 'Sync folder' }).selectOption('choose');
    await shared.getByRole('button', { name: 'Connect song folder' }).click();
    await shared.getByRole('button', { name: 'Open song folder' }).waitFor();
    const folder = join(drive, 'Ilumin8', 'Songs');
    assert(readdirSync(folder).some(name => name.startsWith('Cantare-de-test--')));
    const replica = new Store(join(temp, 'replica.sqlite'));
    try {
      const connector = new SongFolder(replica);
      await connector.attach(folder);
      replica.saveItem({ kind: 'song', title: 'Song from a second device', slides: [{ label: 'Verse 1', text: 'Shared lyric.' }] });
      assert.equal((await connector.refresh()).pending, 0);
    } finally { replica.db.close(); }
    await shared.getByRole('button', { name: 'Check for changes' }).click();
    await closeSettings(settings);
    await page.getByRole('button', { name: 'Songs', exact: true }).click();
    await search.fill('Song from a second device');
    await page.locator('.library').getByRole('button', { name: 'Song from a second device', exact: true }).click();
    await preview.getByRole('heading', { name: 'Song from a second device' }).waitFor();
    await live.getByText('No slides live', { exact: true }).waitFor();

    await openOperatorPanel(electron, page, 'Settings');
    await settings.getByRole('button', { name: 'Libraries', exact: true }).click();
    await shared.getByRole('button', { name: 'Disconnect', exact: true }).click();
    await shared.getByRole('combobox', { name: 'Sync folder' }).waitFor();
    assert(readdirSync(folder).some(name => name.startsWith('Song-from-a-second-device--')));
    const disconnected = await page.evaluate(async () => (await window.ilumin8.call('songFolderStatus')).value);
    assert.equal(disconnected.connected, null);
    assert.equal(disconnected.folder, null);
    assert.equal((await page.evaluate(async () => (await window.ilumin8.call('items', { query: 'Song from a second device', kind: 'song' })).value)).length, 1);

    await settings.getByRole('button', { name: 'Integrations', exact: true }).click();
    const apiDisclosure = settings.locator('details.api-disclosure');
    if (!(await apiDisclosure.evaluate(details => details.open))) await apiDisclosure.locator('summary').click();
    await settings.getByLabel('API access', { exact: true }).selectOption('local');
    const port = await availablePort();
    const address = 'http://127.0.0.1:' + port;
    await settings.getByLabel('Port', { exact: true }).fill(String(port));
    await settings.getByRole('button', { name: 'Start API', exact: true }).click();
    await settings.getByText('API running', { exact: true }).waitFor();
    await settings.getByLabel('Device name').fill('Native test');
    await settings.getByRole('button', { name: 'Create pairing code' }).click();
    const code = await settings.locator('.pairing-code code').innerText();
    const pair = await fetch(address + '/v1/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    assert.equal(pair.status, 201);
    const { token } = await pair.json();
    assert.equal((await fetch(address + '/v1/status', { headers: { Authorization: 'Bearer ' + token } })).status, 200);
    await settings.getByRole('button', { name: 'Revoke', exact: true }).click();
    assert.equal((await fetch(address + '/v1/status', { headers: { Authorization: 'Bearer ' + token } })).status, 401);
    await verifyPhoneClicker(electron, page, settings, temp, screenshots);
    await settings.getByRole('button', { name: 'Backup & restore', exact: true }).click();
    await chooseFile(electron, temp);
    await settings.getByRole('button', { name: 'Create backup', exact: true }).click();
    await settings.getByText(/Backup created/).waitFor();
    const backup = join(temp, readdirSync(temp).find(name => name.startsWith('Ilumin8 Backup ')));
    assert.equal(existsSync(join(backup, 'workspace.sqlite')), true);
    const backupDatabase = new DatabaseSync(join(backup, 'workspace.sqlite'), { readOnly: true });
    try {
      const assets = backupDatabase.prepare('SELECT value FROM media').all().map(row => JSON.parse(row.value));
      assert.deepEqual(assets.map(asset => asset.name).sort(), ['Auto wallpaper.png', 'Payment.png', 'Test clip.webm', 'Test clip.webm']);
      assert.deepEqual(readdirSync(join(backup, 'media')).sort(), assets.map(asset => asset.id + asset.extension).sort());
    } finally {
      backupDatabase.close();
    }
    assert.deepEqual(errors, []);

    // Let Ilumin8 write the new workspace pointer and quit, then attach to a fresh process.
    await chooseFile(electron, backup);
    await electron.evaluate(({ app, dialog }) => {
      app.relaunch = () => {};
      dialog.showMessageBox = async () => ({ response: 1 });
    });
    const appClosed = electron.waitForEvent('close', { timeout: 7000 });
    await settings.getByRole('button', { name: 'Restore workspace' }).click().catch(error => { if (!page.isClosed()) throw error; });
    await appClosed;
    electron = undefined;
    assert.equal(existsSync(join(temp, 'active-workspace')), true);
    assert.equal(existsSync(join(temp, 'workspace', 'workspace.sqlite')), true);
    electron = await _electron.launch({ args: ['.'], env: variables, timeout: 25000 });
    page = await electron.firstWindow();
    page.setDefaultTimeout(6500);
    await page.locator('.schedule').getByRole('button', { name: /Cântare/ }).waitFor();
    await page.getByRole('button', { name: process.platform === 'darwin' ? 'Scripture' : 'Bible', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search Bible references' }).waitFor();
    await page.locator('.bible-library').getByRole('listbox', { name: 'Book', exact: true }).waitFor();
    assert.equal(await page.getByRole('group', { name: 'Recent Bible references' }).count(), 0);
    await openOperatorPanel(electron, page, 'Settings');
    const restoredSettings = await settingsWindow(electron, page);
    await restoredSettings.getByRole('button', { name: 'Integrations', exact: true }).click();
    await restoredSettings.getByText('Developer API', { exact: true }).click();
    await restoredSettings.getByText('API off', { exact: true }).waitFor();
    console.log('Native desktop workflows passed.');
  } catch (error) {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: join(screenshots, 'failure.png') }).catch(() => {});
      console.error((await page.locator('[role="alert"]').allTextContents()).join(' | '));
    }
    throw error;
  } finally {
    if (electron) await electron.close();
    rmSync(temp, { recursive: true, force: true });
  }
}
workspace().catch(error => { console.error(error); process.exitCode = 1; });
