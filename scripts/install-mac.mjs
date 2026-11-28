import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, rmdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';

const applications = '/Applications';
const destination = join(applications, 'Ilumin8.app');
const lock = join(applications, '.ilumin8-install-lock');
const bundleId = 'com.ciani01.hapi.ilumin8';
const backupDirectory = join(homedir(), 'Library', 'Application Support', 'Ilumin8 Install Backups');

function run(command, args) {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function bundleDirectory(path) {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (info && !info.isDirectory()) throw new Error('Expected an application bundle directory at ' + path);
  return info;
}

function verifyBundle(path) {
  if (!bundleDirectory(path)) throw new Error('Application bundle is missing at ' + path);
  const plist = join(path, 'Contents', 'Info.plist');
  const readKey = key => run('/usr/bin/plutil', ['-extract', key, 'raw', '-expect', 'string', '-o', '-', plist]);
  if (readKey('CFBundleIdentifier') !== bundleId) throw new Error('The bundle at ' + path + ' is not Ilumin8.');
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', path]);
  return readKey('CFBundleVersion');
}

function compareBuilds(first, second) {
  const numeric = /^\d+(?:\.\d+)*$/;
  if (!numeric.test(first) || !numeric.test(second)) return 0;
  const firstParts = first.split('.').map(BigInt);
  const secondParts = second.split('.').map(BigInt);
  for (let index = 0; index < Math.max(firstParts.length, secondParts.length); index++) {
    const a = firstParts[index] ?? 0n;
    const b = secondParts[index] ?? 0n;
    if (a !== b) return a < b ? -1 : 1;
  }
  return 0;
}

function requireStopped() {
  const commands = run('/bin/ps', ['-axww', '-o', 'comm=']).split('\n').map(line => line.trim());
  const roots = [destination, '/System/Volumes/Data' + destination];
  if (commands.some(command => roots.some(path => command.startsWith(path + '/')))) {
    throw new Error('Quit the installed Ilumin8 app before refreshing it.');
  }
}

function copyVerified(from, to, expectedBuild) {
  run('/usr/bin/ditto', [from, to]);
  if (verifyBundle(to) !== expectedBuild) throw new Error('The build changed while copying ' + from);
}

function backupInstalled(build) {
  mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = mkdtempSync(join(backupDirectory, stamp + '-'));
  const backup = join(directory, 'Ilumin8.app');
  try {
    copyVerified(destination, backup, build);
    return backup;
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

function install(sourcePath) {
  if (process.platform !== 'darwin') throw new Error('Run this installer on macOS.');
  const source = realpathSync(sourcePath);
  if (extname(source) !== '.app' || source === destination) {
    throw new Error('Pass a separately built Ilumin8 .app bundle.');
  }
  const build = verifyBundle(source);
  try {
    mkdirSync(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Another Ilumin8 install may be in progress. Check ' + lock);
    throw error;
  }

  let staging;
  let preserveStaging = false;
  try {
    requireStopped();
    const previous = bundleDirectory(destination);
    const previousBuild = previous && verifyBundle(destination);
    if (previousBuild && compareBuilds(build, previousBuild) < 0) {
      throw new Error('Build ' + build + ' is older than installed build ' + previousBuild + '.');
    }
    staging = mkdtempSync(join(applications, '.ilumin8-install-'));
    const candidate = join(staging, 'Ilumin8.app');
    const displaced = join(staging, 'Previous Ilumin8.app');
    copyVerified(source, candidate, build);
    const backup = previous && backupInstalled(previousBuild);
    const current = bundleDirectory(destination);
    if (current?.ino !== previous?.ino || current?.dev !== previous?.dev) {
      throw new Error('The installed bundle changed during staging. Run the installer again.');
    }
    requireStopped();

    if (previous) renameSync(destination, displaced);
    let promoted = false;
    try {
      renameSync(candidate, destination);
      promoted = true;
      if (verifyBundle(destination) !== build) throw new Error('Installed build does not match the staged build.');
    } catch (error) {
      try {
        if (promoted) renameSync(destination, candidate);
        if (previous) renameSync(displaced, destination);
      } catch (rollbackError) {
        preserveStaging = true;
        throw new AggregateError([error, rollbackError], 'Install and rollback failed. Preserved files at ' + staging + (backup ? ' and ' + backup : ''));
      }
      throw error;
    }
    console.log('Installed Ilumin8 build ' + build + ' at ' + destination);
    if (backup) console.log('Previous build preserved at ' + backup);
  } finally {
    try {
      if (staging && !preserveStaging) rmSync(staging, { recursive: true, force: true });
    } finally {
      rmdirSync(lock);
    }
  }
}

const [source, extra] = process.argv.slice(2);
if (!source || extra) {
  console.error('Usage: node scripts/install-mac.mjs /path/to/Ilumin8.app');
  process.exitCode = 1;
} else {
  try {
    install(source);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
