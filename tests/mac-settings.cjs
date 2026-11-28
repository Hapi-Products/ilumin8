const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { _electron } = require('playwright');

async function macSettings() {
  if (process.platform !== 'darwin') return;
  const workspace = mkdtempSync(join(tmpdir(), 'ilumin8-settings-'));
  let electron;
  try {
    const environment = { ...process.env, ILUMIN8_TEST_DATA: workspace, ILUMIN8_TEST_SETTINGS_FALLBACK: '0' };
    electron = await _electron.launch({ args: ['.'], env: environment, timeout: 25000 });
    const operator = await electron.firstWindow();
    await operator.locator('.workspace').waitFor();
    const opened = electron.waitForEvent('window');
    await electron.evaluate(({ BrowserWindow, Menu }) => {
      const menuItem = Menu.getApplicationMenu().getMenuItemById('preferences');
      menuItem.click(menuItem, BrowserWindow.getAllWindows()[0], {});
    });
    const preferences = await opened;
    await preferences.waitForURL(/#settings\//);
    await preferences.getByRole('dialog', { name: 'Settings', exact: true }).waitFor();
    assert.equal(await operator.getByRole('dialog', { name: 'Settings', exact: true }).count(), 0);

    async function selectSettings(section) {
      const selected = await electron.evaluate(async ({ BrowserWindow }, { addon, section }) => {
        const native = process.getBuiltinModule('node:module').createRequire(addon)(addon);
        const preferences = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('#settings/'));
        for (let attempt = 0; attempt < 60; attempt++) {
          if (native.testSelectSettingsSidebar(preferences.getNativeWindowHandle(), section)) return true;
          await new Promise(resolve => setTimeout(resolve, 40));
        }
        return false;
      }, { addon: resolve('build/macos-glass.node'), section });
      assert.equal(selected, true, 'SwiftUI navigation did not attach to the native Settings window');
    }

    const automatic = preferences.getByRole('radio', { name: 'Automatic', exact: true });
    async function expectAccent(page, expected) {
      await page.waitForFunction(value => getComputedStyle(document.documentElement)
        .getPropertyValue('--interface-accent').trim() === value, expected, { timeout: 6500 });
    }
    async function fakeSystemAccent(rgba) {
      await electron.evaluate(({ systemPreferences, nativeTheme }, color) => {
        systemPreferences.getAccentColor = () => color;
        nativeTheme.emit('updated');
      }, rgba);
    }

    assert.equal(await automatic.isChecked(), true);
    await fakeSystemAccent('338855ff');
    await Promise.all([expectAccent(preferences, '#338855'), expectAccent(operator, '#338855')]);
    assert.equal(await automatic.locator('..').locator('span').evaluate(swatch => getComputedStyle(swatch).backgroundColor), 'rgb(51, 136, 85)');

    await preferences.getByRole('radio', { name: 'Purple', exact: true }).click();
    await Promise.all([expectAccent(preferences, '#7955c7'), expectAccent(operator, '#7955c7')]);
    await fakeSystemAccent('cc7734ff');
    await preferences.waitForFunction(async () => (await window.ilumin8.call('bootstrap')).value.systemAccent === '#cc7734');
    await Promise.all([expectAccent(preferences, '#7955c7'), expectAccent(operator, '#7955c7')]);
    assert.equal(await preferences.evaluate(async () => (await window.ilumin8.call('bootstrap')).value.settings.accentColor), '#7955c7');

    await automatic.click();
    await Promise.all([expectAccent(preferences, '#cc7734'), expectAccent(operator, '#cc7734')]);
    assert.equal(await preferences.evaluate(async () => (await window.ilumin8.call('bootstrap')).value.settings.accentColor), '');
    await selectSettings('appearance:accent');
    await preferences.getByRole('radiogroup', { name: 'Accent color' }).and(preferences.locator('[data-search-highlight]')).waitFor();
    const osMajor = await electron.evaluate(() => Number(process.getSystemVersion().split('.')[0]));
    if (osMajor >= 26) {
      await preferences.locator('button[aria-label="Choose logo"][data-native-settings-control]').waitFor();
    }

    await selectSettings('features');
    const online = preferences.getByRole('switch', { name: 'Search Resurse Creștine' });
    await online.click();
    await preferences.getByRole('switch', { name: 'Search Resurse Creștine', checked: false }).waitFor();
    await operator.getByRole('button', { name: 'Search Resurse Creștine' }).waitFor({ state: 'hidden' });
    await selectSettings('appearance');
    const highlight = preferences.getByRole('switch', { name: 'Highlight song section labels' });
    const highlightColor = preferences.getByLabel('Song section highlight color');
    await highlightColor.fill('#4169e1');
    await preferences.waitForFunction(async () => (await window.ilumin8.call('bootstrap')).value.settings.songSectionColor === '#4169e1');
    await highlight.click();
    await highlightColor.waitFor({ state: 'hidden' });

    await selectSettings('profiles');
    await preferences.getByRole('button', { name: 'Create profile', exact: true }).click();
    await preferences.getByRole('textbox', { name: 'Profile name', exact: true }).fill('Settings test profile');
    await preferences.waitForFunction(() => document.querySelector('.font-field select')?.options.length > 30);
    await preferences.getByRole('button', { name: 'Save', exact: true }).click();
    await preferences.getByText('Profile saved.').waitFor();
    await preferences.getByRole('button', { name: 'Delete profile', exact: true }).click();
    await preferences.getByRole('button', { name: 'Confirm delete', exact: true }).click();
    await preferences.waitForFunction(async () => {
      const { value } = await window.ilumin8.call('bootstrap');
      return !value.profiles.some(profile => profile.name === 'Settings test profile');
    });

    await selectSettings('shortcuts');
    await preferences.getByRole('region', { name: 'Phone clicker' }).waitFor();
    await preferences.getByRole('switch', { name: 'Enable shortcuts', exact: true }).click();
    const changeNext = preferences.getByRole('button', { name: 'Change shortcut · Next live slide', exact: true });
    await changeNext.getByText('→', { exact: true }).waitFor();
    await changeNext.click();
    await changeNext.press('Escape');
    await preferences.waitForFunction(async () => (await window.ilumin8.call('bootstrap')).value.settings.keyBindings.liveNext === null);
    await changeNext.getByText('None', { exact: true }).waitFor();
    assert.equal(await preferences.getByRole('dialog', { name: 'Settings', exact: true }).isVisible(), true);

    await preferences.evaluate(() => window.ilumin8.call('closePreferences'));
    await preferences.getByRole('dialog', { name: 'Settings', exact: true }).waitFor({ state: 'hidden' });
    await operator.evaluate(() => window.ilumin8.call('presentation', {
      action: 'take', payload: { title: 'Shortcut test', index: 0, slides: [{ label: 'First', text: 'First' }, { label: 'Second', text: 'Second' }] }
    }));
    await operator.locator('.live-panel .slide-row[aria-current="true"]').getByText('First', { exact: true }).first().waitFor();
    await operator.keyboard.press('ArrowRight');
    assert.equal(await operator.evaluate(async () => (await window.ilumin8.call('bootstrap')).value.presentation.live.index), 0);
    await operator.evaluate(() => window.ilumin8.call('openPreferences', 'shortcuts'));
    await changeNext.click();
    await changeNext.press('Shift+KeyJ');
    await preferences.waitForFunction(async () => (await window.ilumin8.call('bootstrap')).value.settings.keyBindings.liveNext === 'Shift+KeyJ');
    await changeNext.getByText('⇧J', { exact: true }).waitFor();
    await preferences.evaluate(() => window.ilumin8.call('closePreferences'));
    await preferences.getByRole('dialog', { name: 'Settings', exact: true }).waitFor({ state: 'hidden' });
    await operator.keyboard.press('Shift+KeyJ');
    await operator.waitForFunction(async () => (await window.ilumin8.call('bootstrap')).value.presentation.live.index === 1);
    await operator.evaluate(() => window.ilumin8.call('openPreferences', 'shortcuts'));
    await changeNext.click();
    await changeNext.press('Escape');
    await preferences.waitForFunction(async () => (await window.ilumin8.call('bootstrap')).value.settings.keyBindings.liveNext === null);
    await preferences.getByRole('button', { name: 'Reset shortcuts', exact: true }).click();
    await preferences.waitForFunction(async () => Object.keys((await window.ilumin8.call('bootstrap')).value.settings.keyBindings).length === 0);
    await changeNext.getByText('→', { exact: true }).waitFor();
    await preferences.evaluate(() => window.ilumin8.call('closePreferences'));
    await preferences.getByRole('dialog', { name: 'Settings', exact: true }).waitFor({ state: 'hidden' });
    await electron.evaluate(({ BrowserWindow, Menu }) => {
      const operator = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/index.html'));
      const item = Menu.getApplicationMenu().getMenuItemById('phone-remote');
      item.click(item, operator, {});
    });
    await preferences.getByRole('region', { name: 'Phone clicker' }).waitFor();
    assert.equal(electron.windows().filter(window => window.url().includes('#settings/')).length, 1);
    console.log('Native Settings passed sidebar, Liquid Glass, accent, system fonts, profile deletion, and keyboard capture checks.');
  } finally {
    if (electron) await electron.close();
    rmSync(workspace, { recursive: true, force: true });
  }
}

macSettings().catch(error => { console.error(error); process.exitCode = 1; });
