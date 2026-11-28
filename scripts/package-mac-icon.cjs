const { execFileSync } = require('node:child_process');
const { copyFileSync, existsSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

function assetCompiler() {
  const defaultLookup = ['/usr/bin/xcrun', ['--find', 'actool']];
  for (const developerDirectory of [
    process.env.DEVELOPER_DIR,
    '/Applications/Xcode.app/Contents/Developer',
    '/Applications/Xcode-beta.app/Contents/Developer'
  ]) {
    const env = developerDirectory ? { ...process.env, DEVELOPER_DIR: developerDirectory } : process.env;
    try {
      return execFileSync(...defaultLookup, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    } catch {}
  }
  throw new Error('Packaging the macOS icon requires Xcode 26 or later. Set DEVELOPER_DIR to the Xcode developer directory.');
}

function readString(plist, key) {
  return execFileSync('/usr/bin/plutil', ['-extract', key, 'raw', '-expect', 'string', '-o', '-', plist], { encoding: 'utf8' }).trim();
}

module.exports = function packageMacIcon({ appOutDir, electronPlatformName, packager }) {
  if (electronPlatformName !== 'darwin' && electronPlatformName !== 'mas') return;
  const contents = join(appOutDir, packager.appInfo.productFilename + '.app', 'Contents');
  const plist = join(contents, 'Info.plist');
  const resources = join(contents, 'Resources');
  const catalog = join(resources, 'Assets.car');
  if (existsSync(catalog)) throw new Error('The app already has an asset catalog. Compile the icon with that catalog.');

  const staging = mkdtempSync(join(tmpdir(), 'ilumin8-mac-icon-'));
  const iconInfo = join(staging, 'icon-info.plist');
  try {
    execFileSync(assetCompiler(), [
      '--platform', 'macosx', '--target-device', 'mac',
      '--minimum-deployment-target', readString(plist, 'LSMinimumSystemVersion'),
      '--app-icon', 'Ilumin8', '--compile', staging, '--output-partial-info-plist', iconInfo,
      join(__dirname, '..', 'native', 'Ilumin8.icon')
    ], { stdio: 'inherit' });

    copyFileSync(join(staging, 'Assets.car'), catalog);
    const legacyIcon = readString(iconInfo, 'CFBundleIconFile');
    copyFileSync(join(staging, legacyIcon + '.icns'), join(resources, legacyIcon + '.icns'));
    for (const key of ['CFBundleIconFile', 'CFBundleIconName']) {
      execFileSync('/usr/bin/plutil', ['-replace', key, '-string', readString(iconInfo, key), plist]);
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
};
