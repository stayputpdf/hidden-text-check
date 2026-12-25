#!/usr/bin/env node
// hidden-check <file.pdf> [--max-pages N] [--pretty]
// Prints JSON. Exit code: 0 = nothing hidden found, 1 = hidden text found,
// 2 = error (including pages that could not be checked and no hidden text on the rest).
import { scanFile } from '../node.mjs';

const args = process.argv.slice(2);
const files = [], o = { pretty: false, maxPages: undefined };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--pretty') o.pretty = true;
  else if (a === '--max-pages') o.maxPages = Number(args[++i]) || undefined;
  else if (a === '-h' || a === '--help') {
    console.log('Usage: hidden-check <file.pdf> [more.pdf ...] [--max-pages N] [--pretty]\n' +
      'Finds text in a PDF that a reader can\'t see but software and AI can read.\n' +
      'Prints JSON. Exit code 0 = nothing found, 1 = hidden text found, 2 = error.');
    process.exit(0);
  } else files.push(a);
}
if (!files.length) { console.error('Usage: hidden-check <file.pdf> [--max-pages N] [--pretty]'); process.exit(2); }

let found = false, failed = false;
const out = [];
for (const f of files) {
  try {
    const r = await scanFile(f, { maxPages: o.maxPages });
    if (r.findings.length) found = true;
    else if (r.failed.length) failed = true; // some pages couldn't be checked: don't call the file clean
    out.push({ file: f, ...r });
  } catch (e) {
    failed = true;
    out.push({ file: f, error: String(e && e.message || e) });
  }
}
const res = out.length === 1 ? out[0] : out;
console.log(o.pretty ? JSON.stringify(res, null, 2) : JSON.stringify(res));
process.exit(failed ? 2 : found ? 1 : 0);
