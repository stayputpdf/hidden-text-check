/*
 * SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
 * Required Notice: Copyright (c) 2026 Gulmira Iskendirova (StayPutPDF, https://stayputpdf.com)
 * Free for noncommercial use. Use by a business needs a commercial license: see COMMERCIAL.md.
 */
/* StayPutPDF — Hidden Text Check engine (https://github.com/stayputpdf/hidden-text-check).
   Finds text a reader can't see but software and AI can read. Runs on this device with pdf.js
   (works with the workspace's pdf.js 3.11 and the recipient page's 5.7).

   SPHidden.scan(pdfDocumentProxy, { onProgress(done, total), maxPages, signal, createCanvas(w, h) }) →
     { pages, total, truncated, findings: [{ page, kind, text, rects:[{x,y,w,h}] }], failed: [{ page, error }] }
   rects are fractions of the page (0..1), so they can be drawn over a page at any size.
   kinds: invisible · tiny · offpage · layer · note
   In a browser it draws pages on a <canvas>; elsewhere (Node) pass opts.createCanvas(w, h). */
(function () {
  'use strict';
  const KINDS = {
    invisible: 'Invisible text',
    tiny: 'Tiny text',
    offpage: 'Outside the page',
    layer: 'Hidden layer',
    note: 'Hidden note'
  };
  const TINY_PT = 1.5;        // font height on the page, in points
  const MAX_PX = 4e6;         // render budget per page
  const INK_DIFF = 20;        // a pixel this far from the box background counts as ink (faint but readable text still counts)
  const MIN_CHARS = 3;        // shorter findings are noise (stray dots, spaces)

  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const letters = s => (String(s).match(/[\p{L}\p{N}]/gu) || []).length;
  const distinct = s => new Set(String(s).toLowerCase().match(/[\p{L}\p{N}]/gu) || []).size;

  function groupVisible(occ, id) {
    if (!occ || id == null) return true;
    try {
      const g = occ.getGroup ? occ.getGroup(id) : null;
      if (g && typeof g.visible === 'boolean') return g.visible;
    } catch (e) {}
    return true;
  }

  // Is there anything drawn inside the box? (white-on-white, transparent and "invisible" text leave no ink)
  function hasInk(img, W, x0, y0, x1, y1) {
    const d = img.data;
    const counts = new Map();
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4);
      counts.set(k, (counts.get(k) || 0) + 1); n++;
    }
    if (!n) return true;
    let best = 0, bk = 0;
    counts.forEach((c, k) => { if (c > best) { best = c; bk = k; } });
    // background = average colour of the most common bucket
    let br = 0, bg = 0, bb = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      if (((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4)) === bk) { br += d[i]; bg += d[i + 1]; bb += d[i + 2]; }
    }
    br /= best; bg /= best; bb /= best;
    let ink = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      if (Math.max(Math.abs(d[i] - br), Math.abs(d[i + 1] - bg), Math.abs(d[i + 2] - bb)) > INK_DIFF) ink++;
    }
    return ink >= Math.max(3, n * 0.004);
  }

  // A canvas to draw the page on: the caller's (Node), else the browser's.
  function makeCanvas(W, H, opts) {
    if (opts && typeof opts.createCanvas === 'function') return opts.createCanvas(W, H);
    if (typeof document !== 'undefined' && document.createElement) {
      const c = document.createElement('canvas'); c.width = W; c.height = H; return c;
    }
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(W, H);
    throw new Error('no-canvas: pass opts.createCanvas(width, height)');
  }

  async function scanPage(pdf, num, occ, opts) {
    const page = await pdf.getPage(num);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2, Math.sqrt(MAX_PX / Math.max(1, base.width * base.height)));
    const vp = page.getViewport({ scale });
    const W = Math.max(1, Math.ceil(vp.width)), H = Math.max(1, Math.ceil(vp.height));
    const canvas = makeCanvas(W, H, opts);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    const rp = { canvasContext: ctx, canvas, viewport: vp };
    if (occ) rp.optionalContentConfigPromise = Promise.resolve(occ);
    await page.render(rp).promise;
    const img = ctx.getImageData(0, 0, W, H);
    try { canvas.width = canvas.height = 0; } catch (e) {}

    const tc = await page.getTextContent({ includeMarkedContent: true });
    const stack = [];
    const out = [];
    let last = null;
    const push = (kind, str, eol, r) => {
      const prev = last && last.rects[last.rects.length - 1];
      // same kind and close by → the same place; a gap of more than ~1.5 lines starts a new one
      const near = prev && Math.abs((r.y + r.h / 2) - (prev.y + prev.h / 2)) <= Math.max(r.h, prev.h) * 1.6;
      if (last && last.kind === kind && near) {
        last.text += (last.eol ? '\n' : (/\s$/.test(last.text) || /^\s/.test(str) ? '' : ' ')) + str;
        last.rects.push(r);
      } else {
        last = { page: num, kind, text: str, rects: [r] };
        out.push(last);
      }
      last.eol = !!eol;
    };
    for (const it of tc.items) {
      // optional content (layers): false = switched off, 'oc' = a layer pdf.js couldn't name
      if (it.type === 'beginMarkedContentProps') { stack.push(it.tag === 'OC' ? (it.id == null ? 'oc' : groupVisible(occ, it.id)) : true); continue; }
      if (it.type === 'beginMarkedContent') { stack.push(true); continue; }
      if (it.type === 'endMarkedContent') { stack.pop(); continue; }
      if (typeof it.str !== 'string') continue;
      if (!it.str.trim()) { if (last && it.hasEOL) last.eol = true; continue; }
      const t = it.transform;
      const fh = Math.hypot(t[2], t[3]) || it.height || 0;
      const dirLen = Math.hypot(t[0], t[1]) || 1;
      const ux = t[0] / dirLen, uy = t[1] / dirLen;
      const vx = fh ? t[2] / fh : 0, vy = fh ? t[3] / fh : 1;
      const w = it.width || it.str.length * fh * 0.5;
      const lo = -0.2 * fh, hi = 0.8 * fh;
      const m = vp.transform;
      const pts = [[0, lo], [w, lo], [w, hi], [0, hi]].map(([a, b]) => apply(m, t[4] + ux * a + vx * b, t[5] + uy * a + vy * b));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const rect = { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: (y1 - y0) / H };
      let kind = null;
      if (x1 <= 0 || y1 <= 0 || x0 >= W || y0 >= H) kind = 'offpage';
      else if (stack.some(v => !v)) kind = 'layer';
      else if (fh > 0 && fh < TINY_PT) kind = 'tiny';
      else {
        // shrink a little so neighbouring glyphs don't count, then clamp to the page
        const px = Math.min(2, (x1 - x0) * 0.05), py = Math.min(2, (y1 - y0) * 0.1);
        const cx0 = Math.max(0, Math.floor(x0 + px)), cx1 = Math.min(W, Math.ceil(x1 - px));
        const cy0 = Math.max(0, Math.floor(y0 + py)), cy1 = Math.min(H, Math.ceil(y1 - py));
        if ((cx1 - cx0) * (cy1 - cy0) >= 6 && !hasInk(img, W, cx0, cy0, cx1, cy1)) kind = 'invisible';
      }
      if (kind === 'invisible' && stack.includes('oc')) kind = 'layer';
      if (kind) push(kind, it.str, it.hasEOL, rect);
      else last = null;
    }

    // annotations marked Hidden / NoView that carry text
    try {
      const annots = await page.getAnnotations();
      for (const a of annots) {
        const f = a.annotationFlags || 0;
        if (!(f & 2) && !(f & 32)) continue;
        if (a.subtype === 'Popup') continue;
        const txt = (a.contentsObj && a.contentsObj.str) || (typeof a.contents === 'string' ? a.contents : '') ||
          (typeof a.fieldValue === 'string' ? a.fieldValue : '') || (a.richText && a.richText.str) || '';
        if (!txt.trim() || !a.rect) continue;
        const r = vp.convertToViewportRectangle(a.rect);
        const x0 = Math.min(r[0], r[2]), y0 = Math.min(r[1], r[3]);
        out.push({ page: num, kind: 'note', text: txt, rects: [{ x: x0 / W, y: y0 / H, w: Math.abs(r[2] - r[0]) / W, h: Math.abs(r[3] - r[1]) / H }] });
      }
    } catch (e) {}

    if (page.cleanup) page.cleanup();
    return out.filter(f => letters(f.text) >= MIN_CHARS && distinct(f.text) >= 2).map(f => ({ page: f.page, kind: f.kind, text: f.text.trim().slice(0, 4000), rects: f.rects }));
  }

  async function scan(pdf, opts) {
    opts = opts || {};
    const total = pdf.numPages;
    const n = Math.min(total, opts.maxPages || total);
    let occ = null;
    try { occ = await pdf.getOptionalContentConfig(); } catch (e) {}
    const findings = [], failed = [];
    for (let p = 1; p <= n; p++) {
      if (opts.signal && opts.signal.aborted) break;
      // a page that couldn't be checked is reported, never counted as clean
      try { findings.push(...await scanPage(pdf, p, occ, opts)); } catch (e) { failed.push({ page: p, error: String(e && e.message || e) }); }
      if (opts.onProgress) opts.onProgress(p, n, findings);
    }
    return { pages: n, total, truncated: n < total, findings, failed };
  }

  function summary(res) {
    const f = res.findings, bad = (res.failed || []).length;
    const note = bad ? ' (' + bad + ' page' + (bad === 1 ? '' : 's') + ' could not be checked)' : '';
    if (!f.length) return (bad ? 'No hidden text found on the pages checked' : 'No hidden text found') + note;
    const pages = new Set(f.map(x => x.page)).size;
    return 'Found hidden text in ' + f.length + ' place' + (f.length === 1 ? '' : 's') + ' on ' + pages + ' page' + (pages === 1 ? '' : 's') + note;
  }

  const api = { scan, summary, KINDS };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.SPHidden = api;
})();
