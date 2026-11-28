import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform === 'darwin') {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const build = join(root, 'build');
  const includes = [
    resolve(dirname(realpathSync(process.execPath)), '../include/node'),
    '/opt/homebrew/include/node',
    '/usr/local/include/node'
  ].find(candidate => existsSync(join(candidate, 'node_api.h')));
  if (!includes) throw new Error('Install Node.js with its Node-API headers to build the macOS toolbar.');
  const sdkVersion = execFileSync('xcrun', ['--sdk', 'macosx', '--show-sdk-version'], { encoding: 'utf8' }).trim();
  if (Number(sdkVersion.split('.')[0]) < 26) {
    console.warn('The macOS SDK is older than 26. This build will use the standard toolbar.');
  }
  mkdirSync(build, { recursive: true });
  const scratch = mkdtempSync(join(tmpdir(), 'ilumin8-swiftui-'));
  const swiftSettings = join(build, 'macos-settings.dylib');
  try {
    const sdk = execFileSync('xcrun', ['--sdk', 'macosx', '--show-sdk-path'], { encoding: 'utf8' }).trim();
    const libraries = ['arm64', 'x86_64'].map(arch => {
      const library = join(scratch, arch + '.dylib');
      execFileSync('xcrun', [
        '--sdk', 'macosx', 'swiftc', '-sdk', sdk, '-target', arch + '-apple-macosx12.0', '-swift-version', '6',
        // Apple’s macOS 27 tools ship the Swift 5.6 compatibility archive without an Intel slice.
        ...(arch === 'x86_64' && Number(sdkVersion.split('.')[0]) >= 27 ? ['-runtime-compatibility-version', 'none'] : []),
        '-emit-library', '-parse-as-library', '-module-name', 'Ilumin8Settings', '-O',
        ...(Number(sdkVersion.split('.')[0]) >= 26 ? ['-DILUMIN8_LIQUID_GLASS'] : []),
        '-Xlinker', '-install_name', '-Xlinker', '@loader_path/macos-settings.dylib',
        join(root, 'native', 'settings', 'SettingsSearchField.swift'),
        join(root, 'native', 'settings', 'SettingsSidebar.swift'),
        join(root, 'native', 'settings', 'SettingsControls.swift'),
        '-o', library
      ], { stdio: 'inherit' });
      return library;
    });
    execFileSync('xcrun', ['lipo', '-create', ...libraries, '-output', swiftSettings], { stdio: 'inherit' });
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', swiftSettings], { stdio: 'inherit' });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  execFileSync('xcrun', [
    '--sdk', 'macosx', 'clang', '-arch', 'arm64', '-arch', 'x86_64',
    '-mmacosx-version-min=12.0', '-DNAPI_VERSION=8', '-fobjc-arc', '-fvisibility=hidden',
    '-bundle', '-undefined', 'dynamic_lookup', '-framework', 'AppKit', '-framework', 'QuartzCore',
    ...(process.argv.includes('--test') ? ['-DILUMIN8_NATIVE_TEST'] : []),
    '-I', includes, join(root, 'native', 'macos-glass.m'),
    '-o', join(build, 'macos-glass.node')
  ], { stdio: 'inherit' });
}
