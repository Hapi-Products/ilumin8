'use strict';
const { createHash } = require('node:crypto');
const { crc32 } = require('node:zlib');
const { z } = require('zod');
const { validateItem } = require('./core.cjs');
const limit = 32 * 1024 * 1024;
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const line = z.string().trim().min(1).max(200);
const song = z.strictObject({
  id: hash, title: line, tags: z.string().max(350), language: z.enum(['eng','ron','unknown']),
  songEnding: z.string().max(100).optional(),
  slides: z.array(z.strictObject({ label: line, text: z.string().max(18000) })).min(1).max(150)
});
const schedule = z.strictObject({
  name: line, startsAt: z.iso.datetime(),
  entries: z.array(z.strictObject({ songId: hash, order: z.array(z.int().min(1).max(150)).max(250) })).max(150)
});
const manifest = z.strictObject({
  format: z.literal('stati-ilumin8'), version: z.literal(1),
  songs: z.array(song).min(1).max(10000), schedules: z.array(schedule).max(1000), skipped: z.int().nonnegative()
});

async function readTransfer(bytes) {
  const invalid = () => new Error('Choose a valid Stați transfer ZIP created for Ilumin8.');
  if (!Buffer.isBuffer(bytes) || bytes.length > limit + 65536 || bytes.length < 22 ||
      bytes.readUInt32LE(bytes.length-22) !== 0x06054b50 || bytes.readUInt16LE(bytes.length-12) !== 1) throw invalid();
  // Never extract paths to disk. Limit actual output independently of ZIP metadata.
  const { files } = await require('unzipper').Open.buffer(bytes);
  const [file] = files;
  if (files.length !== 1 || file.path !== 'stati-ilumin8.json' || file.type !== 'File' ||
      file.flags & 1 || file.uncompressedSize > limit || ![0,8].includes(file.compressionMethod)) throw invalid();
  let size = 0;
  const chunks = [];
  for await (const chunk of file.stream()) {
    size += chunk.length;
    if (size > file.uncompressedSize) throw invalid();
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks);
  if (size !== file.uncompressedSize || crc32(data) !== file.crc32) throw invalid();
  const value = manifest.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data)));
  const songs = new Map();
  for (const {id, language, ...item} of value.songs) {
    if (songs.has(id)) throw invalid();
    songs.set(id, validateItem({...item, kind:'song', language:{eng:'en',ron:'ro',unknown:'und'}[language]}));
  }
  let expanded = 0;
  const sizes = new Map([...songs].map(([key,item])=>[key,Buffer.byteLength(JSON.stringify(item))]));
  for (const plan of value.schedules) {
    for (const {songId,order} of plan.entries) {
      const item = songs.get(songId);
      if (!item || order.some(index=>index>item.slides.length)) throw invalid();
      expanded += sizes.get(songId) + order.length*40;
      if (expanded > 64*1024*1024) throw new Error('The combined service schedules are too large.');
    }
  }
  return {songs, schedules:value.schedules, skipped:value.skipped};
}

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function songKey(item) {
  const positions = new Map(item.slides.map((slide,index)=>[slide.id,index]));
  return digest([item.title.normalize('NFC'),item.language,item.author,item.tags,item.songEnding,item.source,
    item.slides.map(({id,...slide})=>slide), item.order.map(id=>positions.get(id))]);
}
function scheduleKey(plan) {
  return digest([plan.name,plan.startsAt,plan.entries.map(({item})=>songKey(item))]);
}

function importTransfer(store, transfer, profileId) {
  const saved = [], schedules = [];
  const existing = new Map(store.records("SELECT value FROM items WHERE kind='song'").map(item=>[songKey(item),item]));
  const current = new Set(store.schedules(profileId).map(scheduleKey));
  const items = new Map();
  store.transaction(()=>{
    for (const [key,song] of transfer.songs) {
      const fingerprint = songKey(song);
      let item = existing.get(fingerprint);
      if (!item) {
        // Assign fresh library IDs. A transfer can never replace a local edit by ID.
        item = store.saveItem({...song, id:undefined});
        existing.set(fingerprint,item);
        saved.push(item);
      }
      items.set(key,item);
    }
    for (const {name,startsAt,entries} of transfer.schedules) {
      const plan = {name,startsAt,profileId,entries:entries.map(({songId,order})=>{
        const item = items.get(songId);
        return {item:order.length ? {...item,order:order.map(i=>item.slides[i-1].id)} : item};
      })};
      const key = scheduleKey(plan);
      if (current.has(key)) continue;
      schedules.push(store.saveSchedule(plan));
      current.add(key);
    }
  });
  return {saved, schedules, duplicates:transfer.songs.size-saved.length};
}

module.exports = { readTransfer, importTransfer, maxArchiveBytes:limit+65536 };
