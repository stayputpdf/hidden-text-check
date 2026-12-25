// Node entry: scan a PDF file or bytes on this machine. Nothing is uploaded anywhere.
//   import { scanFile } from '@stayputpdf/hidden-text-check/node';
//   const res = await scanFile('contract.pdf');   // or a Uint8Array
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const engine = require('./src/hidden-check.js');

let pdfjs = null, assets = null;
async function load() {
  if (pdfjs) return;
  pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const root = dirname(require.resolve('pdfjs-dist/package.json'));
  // Without the standard fonts and character maps pdf.js can't draw some text, and the engine would
  // take text that wasn't drawn for invisible text. So they are always passed.
  assets = {
    standardFontDataUrl: join(root, 'standard_fonts') + '/',
    cMapUrl: join(root, 'cmaps') + '/',
    cMapPacked: true
  };
}

/**
 * @param {string|Uint8Array} input  path to a PDF, or its bytes
 * @param {{maxPages?: number, password?: string, onProgress?: (done:number,total:number)=>void, signal?: AbortSignal}} [opts]
 * @returns {Promise<{pages:number,total:number,truncated:boolean,findings:Array,summary:string}>}
 */
export async function scanFile(input, opts = {}) {
  await load();
  const data = typeof input === 'string' ? new Uint8Array(await readFile(input)) : new Uint8Array(input);
  const doc = await pdfjs.getDocument({ data, password: opts.password, isEvalSupported: false, verbosity: 0, ...assets }).promise;
  try {
    const res = await engine.scan(doc, {
      maxPages: opts.maxPages, onProgress: opts.onProgress, signal: opts.signal,
      // pdf.js's own canvas (the same library it draws with in Node)
      createCanvas: (w, h) => doc.canvasFactory.create(w, h).canvas
    });
    return { ...res, summary: engine.summary(res) };
  } finally {
    await doc.destroy();
  }
}

export const KINDS = engine.KINDS;
