import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build, Arch, Platform } from 'electron-builder';

const platform = process.platform === 'darwin' ? Platform.MAC : process.platform === 'win32' ? Platform.WINDOWS : null;
const architectures = process.argv[2] ? [process.argv[2]] : ['x64', 'arm64'];
const owner = process.env.ILUMIN8_GITHUB_OWNER ?? '';
const repo = process.env.ILUMIN8_GITHUB_REPO ?? '';

if (!platform || architectures.some(arch => !['arm64', 'x64'].includes(arch)) || process.argv.length > 3) {
  throw new Error('Run package:release on the target Mac or Windows computer. Optionally pass arm64 or x64.');
}
if (!/^[a-z0-9][a-z0-9-]*$/i.test(owner) || !/^[a-z0-9][a-z0-9._-]*$/i.test(repo)) {
  throw new Error('Set ILUMIN8_GITHUB_OWNER and ILUMIN8_GITHUB_REPO to the public GitHub Releases repository.');
}

const project = new URL('../package.json', import.meta.url);
const { build: projectBuild } = JSON.parse(await readFile(project, 'utf8'));
const output = process.env.ILUMIN8_RELEASE_OUTPUT ? resolve(process.env.ILUMIN8_RELEASE_OUTPUT) :
  await mkdtemp(join(tmpdir(), 'ilumin8-signed-release-'));
const mac = platform === Platform.MAC;

await build({
  targets: platform.createTarget(mac ? ['dmg', 'zip'] : ['nsis'], ...architectures.map(arch => Arch[arch])),
  config: {
    ...projectBuild,
    directories: { ...projectBuild.directories, output },
    publish: { provider: 'github', owner, repo, releaseType: 'release' },
    forceCodeSigning: true,
    mac: { ...projectBuild.mac, hardenedRuntime: true, notarize: true },
    win: { ...projectBuild.win, verifyUpdateCodeSignature: true }
  },
  publish: 'never'
});

console.log('Signed release artifacts and update metadata are in ' + output);
