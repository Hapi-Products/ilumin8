const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const JSZip = require('jszip');
const {Store} = require('../app/core.cjs');
const {readTransfer,importTransfer} = require('../app/stati-transfer.cjs');
const {scanLibrary} = require('../app/legacy/library.cjs');
const id = 'a'.repeat(64);
function archive(order=[2,1,2]) {
  return new JSZip().file('stati-ilumin8.json',JSON.stringify({
    format:'stati-ilumin8',version:1,skipped:0,
    songs:[{id,title:'Cântare',language:'ron',tags:'Cor',songEnding:'Amin!',
      slides:[{label:'Strofă',text:'Prima strofă'},{label:'Refren',text:'Împreună'}]}],
    schedules:[{name:'Duminică',startsAt:'2026-12-14T01:00:00.000Z',entries:[{songId:id,order}]}]
  })).generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}

test('Ilumin8 accepts a Stați ZIP once, preserving arrangements, language and local edits',async t=>{
  const store = new Store(':memory:');
  t.after(()=>store.close());
  const profileId = store.getSettings().profileId;
  const bytes = await archive();
  const {saved,schedules} = importTransfer(store,await readTransfer(bytes),profileId);
  assert.equal(saved.length,1);
  assert.equal(saved[0].language,'ro');
  assert.equal(saved[0].songEnding,'Amin!');
  assert.equal(saved[0].tags,'Cor');
  const [one,two]=saved[0].slides;
  assert.deepEqual(schedules[0].entries[0].item.order,[two.id,one.id,two.id]);
  assert.equal(schedules[0].startsAt,'2026-12-14T01:00:00.000Z');
  assert.deepEqual(importTransfer(store,await readTransfer(bytes),profileId),{saved:[],schedules:[],duplicates:1});
  store.saveItem({...saved[0],title:'Edited locally'});
  importTransfer(store,await readTransfer(bytes),profileId);
  assert.equal(store.items('Edited locally','song')[0].id,saved[0].id);
});

test('invalid ZIP, invalid references and database errors cannot leave a partial library',async t=>{
  const store = new Store(':memory:');
  t.after(()=>store.close());
  await assert.rejects(readTransfer(Buffer.from('not zip')));
  await assert.rejects(readTransfer(await archive([3])));
  await assert.rejects(readTransfer(await new JSZip().file('../wrong.json','{}').generateAsync({type:'nodebuffer'})));
  const transfer=await readTransfer(await archive());
  assert.throws(()=>importTransfer(store,transfer,'invalid-profile'));
  assert.equal(store.items('Cântare','song').length,0);
});

test('folder conversion reads nested lyrics, skips broken files and links, and preserves originals',async t=>{
  const root=await fs.mkdtemp(join(tmpdir(),'ilumin8-library-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  await fs.mkdir(join(root,'Choir'));
  const lyrics='Verse 1:\nBună ziua\n\nRefren:\nÎmpreună';
  await fs.writeFile(join(root,'Choir','Test.txt'),lyrics);
  await fs.writeFile(join(root,'Copy.pro6'),'<NSString rvXMLIvarName="RTFData">'+Buffer.from('{\\rtf1 Hello}').toString('base64')+'</NSString>');
  await fs.writeFile(join(root,'broken.pro'),Buffer.from([255]));
  await fs.writeFile(join(root,'file.ppt'),'original');
  if (process.platform!=='win32') await fs.symlink(join(root,'Choir','Test.txt'),join(root,'link.txt'));
  const result=await scanLibrary(root,'en');
  assert.equal(result.songs.size,2);
  assert.equal(result.skipped,2);
  const converted=[...result.songs.values()].find(s=>s.title==='Test');
  assert.equal(converted.language,'ro');
  assert.deepEqual(converted.slides.map(s=>s.text),['Bună ziua','Împreună']);
  assert.equal(await fs.readFile(join(root,'Choir','Test.txt'),'utf8'),lyrics);
  assert.equal(await fs.readFile(join(root,'file.ppt'),'utf8'),'original');
});
