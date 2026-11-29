const { copyFile, mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { dirname, join, sep } = require('node:path');
const { Worker, parentPort, workerData } = require('node:worker_threads');

async function recognizeSongFile(bytes, extension) {
  const modelDirectory = await mkdtemp(join(tmpdir(), 'ilumin8-ocr-'));
  const done = new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { bytes, extension, modelDirectory }, stderr: true, stdout: true });
    worker.stderr.resume();
    worker.stdout.resume();
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new Error('Reading the scan took too long. Try a smaller or sharper scan.'));
    }, 90_000);
    worker.once('message', result => {
      clearTimeout(timer);
      void worker.terminate();
      if (result.error) reject(new Error(result.error));
      else resolve(result.text);
    });
    worker.once('error', error => { clearTimeout(timer); reject(error); });
    worker.once('exit', () => { clearTimeout(timer); reject(new Error('Could not open the song scanner.')); });
  });
  try { return await done; }
  finally { await rm(modelDirectory, { recursive: true, force: true }); }
}

async function recognize(bytes, extension, modelDirectory) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  let engine;
  async function readImage(canvas) {
    if (!engine) {
      const langs = ['ron', 'eng'];
      await Promise.all(langs.map(code => {
        const directory = dirname(require.resolve('@tesseract.js-data/' + code));
        return copyFile(join(directory, '4.0.0_best_int', code + '.traineddata.gz'), join(modelDirectory, code + '.traineddata.gz'));
      }));
      const { createWorker } = require('tesseract.js');
      engine = await new Promise((resolve, reject) => {
        createWorker(langs, 1, { langPath: modelDirectory, cacheMethod: 'none', errorHandler: error => reject(new Error(String(error))) }).then(resolve, reject);
      });
      await engine.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300' });
    }
    const { data } = await engine.recognize(canvas.toBuffer('image/png'));
    return data.text;
  }

  try {
    if (extension === 'pdf') return await readPdf(bytes, createCanvas, readImage);
    const image = await loadImage(Buffer.from(bytes));
    if (!image.width || !image.height) throw new Error('Choose a JPEG or PNG with visible lyrics.');
    const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
    const canvas = createCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await readImage(canvas);
  } finally { await engine?.terminate(); }
}

async function readPdf(bytes, createCanvas, readImage) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const root = dirname(require.resolve('pdfjs-dist/package.json'));
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false, maxImageSize: 16_000_000,
    standardFontDataUrl: join(root, 'standard_fonts') + sep, wasmUrl: join(root, 'wasm') + sep });
  try {
    const doc = await task.promise;
    if (doc.numPages > 8) throw new Error('Choose a scan with up to eight pages.');
    const pages = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      const embedded = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
      if (/\p{L}{2}/u.test(embedded)) pages.push(embedded);
      else {
        const frame = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 1800 / Math.max(frame.width, frame.height) });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
        pages.push(await readImage(canvas));
      }
      page.cleanup();
    }
    return pages.filter(Boolean).join('\n\n');
  } finally { await task.destroy(); }
}

if (parentPort) {
  void recognize(workerData.bytes, workerData.extension, workerData.modelDirectory).then(
    text => parentPort.postMessage({ text }),
    error => parentPort.postMessage({ error: error.message || 'Could not read this lyrics scan.' })
  );
}

module.exports = { recognizeSongFile };
