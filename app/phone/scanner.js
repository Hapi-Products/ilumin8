'use strict';

const scanAssets = '/remote/scanner/';
const maximumScanPixels = 1800;

function songScanCanvas(source, area) {
  const [x, y, width, height] = area;
  if (!width || !height) throw new Error('Choose a photo with visible lyrics.');
  const scale = Math.min(1, maximumScanPixels / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// Same cleanup as Stați. Retain line breaks and trim short, detached page ornaments.
function cleanSongScan(text) {
  return text.split('\n').map(line => {
    const parts = line.trim().split(/[ \t]{3,}/);
    while (parts.length > 1 && parts[0].replace(/\s/g, '').length <= 3 && parts.slice(1).join(' ').length >= 15) parts.shift();
    while (parts.length > 1 && parts.at(-1).replace(/\s/g, '').length <= 3 && parts.slice(0, -1).join(' ').length >= 15) parts.pop();
    return parts.join(' ');
  }).join('\n').trim();
}

function withOcrTimeout(operation, milliseconds) {
  let timer;
  return Promise.race([
    operation,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Reading the scan took too long. Try a smaller or sharper photo.')), milliseconds);
    })
  ]).finally(() => clearTimeout(timer));
}

async function startSongWorker(tesseract, root) {
  let finished = false;
  const startup = new Promise((resolve, reject) => {
    void tesseract.createWorker(['ron', 'eng'], 1, {
      workerPath: new URL('worker.min.js', root).href,
      corePath: new URL('core', root).href,
      langPath: new URL('lang', root).href,
      workerBlobURL: false,
      cacheMethod: 'none',
      errorHandler: error => reject(new Error(String(error)))
    }).then(worker => {
      if (finished) void worker.terminate();
      else resolve(worker);
    }, reject);
  });
  try { return await withOcrTimeout(startup, 25000); }
  catch (error) { finished = true; throw error; }
}

async function recognizeSongPages(pages) {
  const { default: tesseract } = await import(scanAssets + 'tesseract.esm.min.js');
  const root = new URL(scanAssets, location.origin);
  const worker = await startSongWorker(tesseract, root);
  try {
    await worker.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300' });
    let needsReview = false;
    const lyrics = [];
    for await (const canvas of pages) {
      const { data } = await withOcrTimeout(worker.recognize(canvas), 20000);
      const text = cleanSongScan(data.text);
      lyrics.push(text);
      needsReview ||= !text || data.confidence < 85;
      canvas.width = canvas.height = 0;
    }
    const text = lyrics.filter(Boolean).join('\n\n').slice(0, 18000);
    if (!/\p{L}{2}/u.test(text)) throw new Error('No lyrics were readable. Hold the phone steady and try a brighter photo.');
    return { text, needsReview };
  } finally {
    await worker.terminate();
  }
}

async function* pdfSongPages(file) {
  const pdfjs = await import(scanAssets + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = scanAssets + 'pdf.worker.min.mjs';
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    wasmUrl: scanAssets + 'pdf-wasm/', disableFontFace: true,
    isEvalSupported: false, enableXfa: false, maxImageSize: 16_000_000
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > 8) throw new Error('Choose a scan with up to eight pages.');
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const frame = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: maximumScanPixels / Math.max(frame.width, frame.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
      page.cleanup();
      yield canvas;
    }
  } finally {
    await task.destroy();
  }
}

async function readSongScan(file) {
  if (file.size > 12_000_000) throw new Error('Choose a photo or PDF under 12 MB.');
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return recognizeSongPages(pdfSongPages(file));
  const url = URL.createObjectURL(file);
  let canvas;
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    canvas = songScanCanvas(image, [0, 0, image.naturalWidth, image.naturalHeight]);
  } catch {
    throw new Error('Couldn’t read this photo. Try a JPEG, PNG, or scanned PDF.');
  } finally {
    URL.revokeObjectURL(url);
  }
  return recognizeSongPages([canvas]);
}
