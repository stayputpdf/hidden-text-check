# Security

## Reporting a problem

Please report security problems privately to **support@stayputpdf.com** with the subject "Security", not in a public issue. Include a PDF or a way to make one if you can. We will reply within 7 days.

What counts: a PDF that crashes or hangs the engine, makes it use unbounded memory, or hides text from it in a way not listed in [DETECTS.md](DETECTS.md). New ways to hide text are welcome as normal issues too, if they are not sensitive.

## What the engine does with your file

Nothing leaves the machine it runs on. The engine reads the PDF with pdf.js, draws pages in memory and returns findings. It makes no network requests and keeps nothing.

## Running it on untrusted files

PDFs are complex and pdf.js is a large parser. On a server, treat it like any parser of untrusted input: run it with a time limit and a memory limit, use `maxPages`, and keep pdf.js up to date. The Node entry turns off pdf.js's `eval` path (`isEvalSupported: false`).
