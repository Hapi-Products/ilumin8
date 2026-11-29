#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Ilumin8ApiError, Ilumin8Client } from './dist/sdk/index.js';

const onWindows = process.platform === 'win32';
const controls = new Map([
  ['take', 'take-preview'], ['next', 'next'], ['previous', 'previous'], ['next-part', 'next-part'],
  ['previous-part', 'previous-part'], ['black', 'black'], ['logo', 'logo'], ['payment', 'payment'],
  ['resume', 'resume'], ['clear', 'clear']
]);
const help = [
  'ilumin8-control pair <Ilumin8 API address>',
  'ilumin8-control status',
  'ilumin8-control jump <slide number>',
  'ilumin8-control launchers <output folder>',
  'ilumin8-control ' + [...controls.keys()].join(' | ')
].join('\n');

function stateDirectory() {
  const custom = process.env.ILUMIN8_CONTROL_STATE_DIR;
  if (custom && !isAbsolute(custom)) throw new Error('Use an absolute path for ILUMIN8_CONTROL_STATE_DIR.');
  const local = onWindows ? (process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'))
    : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support')
    : (process.env.XDG_CONFIG_HOME || join(homedir(), '.config'));
  return custom || join(local, 'Ilumin8 Control');
}

async function readCode() {
  if (process.stdin.isTTY) process.stderr.write('Paste the one-time pairing code: ');
  const reader = createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    for await (const line of reader) {
      const code = line.trim();
      if (/^[A-Za-z0-9_-]{32}$/.test(code)) return code;
      break;
    }
  } finally { reader.close(); }
  throw new Error('Enter the pairing code from Ilumin8 Settings.');
}

async function savePairing(directory, pairing) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, randomUUID() + '.tmp');
  await writeFile(temporary, JSON.stringify(pairing) + '\n', { flag: 'wx', mode: 0o600 });
  try { await rename(temporary, join(directory, 'pairing.json')); }
  finally { await rm(temporary, { force: true }); }
}

async function pairedClient() {
  const file = join(stateDirectory(), 'pairing.json');
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.size > 4096 || (!onWindows && (info.mode & 0o077) !== 0)) {
      throw new Error('The pairing file must be private to your account.');
    }
    const { address, token } = JSON.parse(await readFile(file, 'utf8'));
    if (typeof address !== 'string' || typeof token !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(token)) {
      throw new Error('The local pairing file is invalid. Pair Ilumin8 again.');
    }
    return new Ilumin8Client(address, token);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Pair Ilumin8 first with ilumin8-control pair.');
    throw error;
  }
}

function launcherText(action) {
  const location = fileURLToPath(import.meta.url);
  if (onWindows) {
    const quoted = path => '"' + path.replaceAll('%', '%%') + '"';
    return ['@echo off', 'setlocal DisableDelayedExpansion', 'chcp 65001 >nul',
      quoted(process.execPath) + ' ' + quoted(location) + ' ' + action, ''].join('\r\n');
  }
  const quoted = path => "'" + path.replaceAll("'", "'\\''") + "'";
  return '#!/bin/sh\nexec ' + quoted(process.execPath) + ' ' + quoted(location) + ' ' + action + '\n';
}

async function makeLaunchers(output) {
  const directory = resolve(output);
  await mkdir(directory, { recursive: true });
  let created = 0;
  for (const action of controls.keys()) {
    try {
      await writeFile(join(directory, action + (onWindows ? '.cmd' : '.sh')), launcherText(action), { flag: 'wx', mode: 0o755 });
      created++;
    } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  console.log(`Created ${created} launchers in ${directory}.`);
}

async function run([command, argument, ...extra]) {
  const takesArgument = ['pair', 'jump', 'launchers'].includes(command);
  if (!command || command === '--help' || command === 'help') { console.log(help); return; }
  if (extra.length || takesArgument !== !!argument || (!takesArgument && command !== 'status' && !controls.has(command))) {
    throw new Error('Use ilumin8-control --help for the available commands.');
  }
  if (command === 'launchers') { await makeLaunchers(argument); return; }
  if (command === 'pair') {
    const client = new Ilumin8Client(argument);
    const pairing = await client.pair(await readCode());
    await savePairing(stateDirectory(), { address: client.url.href, token: pairing.token });
    console.log(`Paired ${pairing.device.name}.`);
    return;
  }
  const client = await pairedClient();
  if (command === 'status') {
    const { mode, live } = await client.status();
    console.log(JSON.stringify({ mode, ...(live && { title: live.title, slide: live.index + 1, total: live.slides.length }) }));
    return;
  }
  if (command === 'jump') {
    if (!/^\d{1,3}$/.test(argument) || Number(argument) < 1 || Number(argument) > 250) throw new Error('Enter a slide number from 1 to 250.');
    await client.control('jump', Number(argument) - 1);
    return;
  }
  await client.control(controls.get(command));
}

try { await run(process.argv.slice(2)); }
catch (error) {
  if (error instanceof Ilumin8ApiError) console.error(error.message);
  else if (error instanceof TypeError && error.message === 'fetch failed') console.error('Could not connect to Ilumin8. Check its API address, network access, and certificate trust.');
  else console.error(error.message);
  process.exitCode = 1;
}
