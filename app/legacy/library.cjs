'use strict';
const { opendir, realpath, lstat } = require('node:fs/promises');
const { join, basename, extname, relative, dirname } = require('node:path');
const { validateItem } = require('../core.cjs');
const { parseSongFile, parseSongText, readSongFile } = require('../song-import.cjs');
const { rtfPlain } = require('./rtf-text.cjs');
const { songLanguage } = require('./song-language.js');

const presentations = ['.pro','.pro6','.pptx'];
const supported = new Set([...presentations,'.txt','.json','.rtf','.pdf','.png','.jpg','.jpeg']);
let Presentation;
function proSlides(bytes) {
  Presentation ??= require('protobufjs/light').Root.fromJSON(require('./propresenter-schema.json')).lookupType('rv.data.Presentation');
  const doc = Presentation.decode(bytes);
  const slides = [];
  let songEnding;
  for (const cue of doc.cues) {
    const words = [];
    let label, ending;
    for (const action of cue.actions) {
      label ||= action.label?.text;
      for (const {element} of action.slide?.presentation?.baseSlide?.elements ?? []) {
        const data = element?.text?.rtfData;
        if (!data?.length) continue;
        const text = rtfPlain(Buffer.from(data).toString('latin1'));
        if (element.name === 'Song ending') ending = text;
        else if (text) words.push(text);
      }
    }
    if (words.length) {
      slides.push({label:label?.trim() || 'Verse',text:words.join('\n')});
      songEnding = ending || undefined;
    }
  }
  return {title:doc.name,slides,songEnding};
}

async function convert(file, language) {
  const ext = extname(file).toLowerCase();
  const bytes = await readSongFile(file,{noSymlinks:true, presentation:presentations.includes(ext)});
  if (!bytes) throw new Error('File is too large.');
  let data;
  const title = basename(file,extname(file));
  if (ext === '.pro') data = proSlides(bytes);
  else if (ext === '.pro6') {
    const xml = bytes.toString('utf8');
    const slides = [...xml.matchAll(/<NSString[^>]*rvXMLIvarName="RTFData"[^>]*>([^<]+)<\/NSString>/g)]
      .map(match=>rtfPlain(Buffer.from(match[1],'base64').toString('latin1'))).filter(Boolean)
      .map((text,i)=>({label:'Verse '+(i+1),text}));
    data = {slides};
  } else if (ext === '.pptx') {
    const value = await require('./pptx-lyrics.cjs').readPptxLyrics(file,{simpleSongOnly:true,sourceBytes:bytes});
    if (!value) throw new Error('Review this PowerPoint layout manually.');
    data = {slides:value.slides.map(({section,text})=>({label:section,text})),songEnding:({ron:'Amin',eng:'Amen'})[value.language]};
  } else if (ext === '.txt' || ext === '.rtf') {
    const text = ext === '.rtf' ? rtfPlain(bytes.toString('latin1')) : new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    data = parseSongText(text,title,language,{splitStanzas:true});
  } else {
    const {songs,draft} = await parseSongFile(file,bytes,language);
    return draft ? [draft] : songs;
  }
  if (!data.slides.length) throw new Error('No editable lyrics.');
  const text = data.slides.map(s=>s.text).join('\n');
  return [validateItem({...data,title:data.title||title,kind:'song',language:songLanguage(text)==='ron'?'ro':'en'})];
}

// A one-time, read-only import. The watched inbox can move incompatible files
// and must never be attached to the operator's original song collection.
async function scanLibrary(folder, language, checkActive = ()=>{}) {
  const root = await realpath(folder);
  if (dirname(root) === root) throw new Error('Choose a dedicated song library folder.');
  const songs = new Map(), problems = [];
  let scanned = 0, bytes = 0, recognized = 0;
  async function visit(dir, depth) {
    if (depth > 16 || await realpath(dir) !== dir) throw new Error('Check nested folders in the selected library.');
    for await (const entry of await opendir(dir)) {
      checkActive();
      if (entry.isSymbolicLink() || entry.name.startsWith('.') || entry.name === 'Stați Service Copies') continue;
      const file = join(dir,entry.name);
      if (entry.isDirectory()) { await visit(file,depth+1); continue; }
      if (!entry.isFile()) continue;
      if (++scanned > 20000) throw new Error('Choose a smaller folder with up to 20,000 files.');
      const ext = extname(file).toLowerCase();
      if (!supported.has(ext) || /\.ilumin8-song\.json$/i.test(entry.name)) {
        problems.push(relative(root,file)+' — unsupported file');
        continue;
      }
      let items;
      try {
        if (!(await lstat(file)).isFile() || await realpath(file) !== file) throw new Error('File moved.');
        items = await convert(file,language);
      } catch(error) {
        problems.push(relative(root,file)+' — '+(error.issues?.[0]?.message ?? error.message).slice(0,160));
        continue;
      }
      if (['.pdf','.jpg','.jpeg','.png'].includes(ext)) recognized++;
      for (const item of items) {
        bytes += Buffer.byteLength(JSON.stringify(item));
        if (songs.size >= 10000 || bytes > 64*1024*1024) throw new Error('Choose smaller groups of songs to convert.');
        songs.set(songs.size,item);
      }
    }
  }
  await visit(root,0);
  checkActive();
  return {songs, schedules:[], skipped:problems.length, problems, recognized};
}

module.exports = {scanLibrary,convert};
