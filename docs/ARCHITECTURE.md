# Zoroarks: Architecture

A web app that converts and organizes documents and images inside the browser. It runs on the user's own computer at a `localhost` address. There is no backend, and files are never uploaded.

## Can this work without a backend?

**Yes.** Engines that normally run on a server now exist as WebAssembly, which lets a browser run them at close to normal speed. BentoPDF, an existing open source app, already does Word to PDF and PDF to Word this way.

| Features | Confidence | Main concern |
|---|---|---|
| Organize, page numbers, repair, compress | High | Very large files |
| Images | High for PNG, JPG and HEIC. Medium for CR3 | Keeping hidden photo data and colors |
| OCR | High | Slow on long documents |
| PDF to Word, PowerPoint, Excel, Markdown | Medium | Quality on complex layouts |
| Word, PowerPoint, Excel to PDF | Medium | Size, start time and missing fonts |

This is based on research from December 2026. **Nothing has been tested in this project yet.**

## Goals

1. **Clean output.** Conversion quality comes first.
2. **Private.** Files stay in the browser.
3. **Works offline** once it is set up.
4. **Free and open source.** No paid engines.

## How it fits together

```text
Next.js on localhost: only serves the app's own files
        |
Browser tab (React): file picker, options, previews, progress, saving
        |
Job queue: checks files, runs one heavy job at a time
        |
Web Workers: one per job, closed when the job ends
        +-- MuPDF.js ......... previews, organize, compress, page numbers
        +-- qpdf ............. repair
        +-- Tesseract.js ..... OCR
        +-- libheif, LibRaw .. photos
        +-- Pyodide .......... PDF to Word, PowerPoint, Excel, Markdown
        +-- LibreOffice ...... Word, PowerPoint, Excel to PDF
```

## App stack

| Part | Choice | Why |
|---|---|---|
| Framework | Next.js 16 with the App Router | Chosen by the author |
| Interface | React 19 | Chosen by the author |
| Language | TypeScript | Next.js default, catches mistakes early |
| Styling | To be decided with [DESIGN.md](DESIGN.md) | |
| Heavy work | Web Workers + WebAssembly | Keeps the page responsive |
| Browsers | Current Chrome, Edge and Firefox on computers | Safari is untested |

## Engines

Sizes are before compression.

| Job | Engine | npm package | Size | License |
|---|---|---|---|---|
| Previews, merge, split, remove, extract, reorder, rotate, crop, page numbers, compress | MuPDF.js | `mupdf` | 10 MB | AGPL-3.0 |
| Repair | qpdf, then MuPDF.js if that fails | `@neslinesli93/qpdf-wasm` | 1.3 MB | Apache-2.0, wrapper ISC |
| OCR (English) | Tesseract.js, on pages drawn by MuPDF.js | `tesseract.js` | 6 to 14 MB | Apache-2.0 |
| Read HEIC | libheif | `libheif-js` | 1.5 MB | LGPL-3.0 |
| Read CR3 and RAW | LibRaw | `libraw-wasm` | 1.5 MB | LGPL-2.1 or CDDL-1.0, wrapper ISC |
| Read and write PNG and JPG | The browser itself | none | 0 | |
| Pack several results into a ZIP | JSZip | `jszip` | under 1 MB | MIT |
| PDF to Word | PyMuPDF + pdf2docx on Pyodide | `@bentopdf/pymupdf-wasm` | 52 MB | AGPL-3.0 |
| PDF to PowerPoint | PyMuPDF + python-pptx (our own code) | same, plus python-pptx | same | AGPL-3.0 / MIT |
| PDF to Excel | PyMuPDF table finder + openpyxl | same, plus openpyxl | same | AGPL-3.0 / MIT |
| PDF to Markdown | PyMuPDF + PyMuPDF4LLM | same, plus pymupdf4llm | same | AGPL-3.0 |
| Word, PowerPoint, Excel to PDF | LibreOffice | `@matbee/libreoffice-converter` | 236 MB | MPL-2.0 |

Pyodide runs Python inside the browser. Users do not install Python or LibreOffice.

## How one job runs

1. The user drops in files and picks options.
2. The app checks each file's type and size, and asks for a password if a PDF is locked.
3. The job enters the queue.
4. A new Web Worker loads the engine, does the work and reports progress.
5. The app checks that the result opens.
6. The user downloads the result. Several results are packed into one ZIP. The browser picks the folder and renames duplicates.
7. The worker is closed, so its memory is given back.

Cancelling a job closes its worker straight away.

## Rules for running locally

- **Listen on this computer only** (`127.0.0.1`). By default Next.js can also be reached by other devices on the same network.
- **Send two headers on every response:** `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. LibreOffice needs them. Set them in the Next.js config.
- **Do not use static export** (`output: 'export'`), because it does not support custom headers.
- **Copy engine files from their npm packages into `public/engines/`** during setup. Keep that folder out of Git.
- **Turn off Next.js telemetry**, which reports usage to its makers by default.
- **Keep fonts in the project.** Do not load them from the internet.

## Rules for memory

- Run one heavy job at a time. An engine can use about 4 GB at most, and the browser may stop it earlier.
- Work page by page where the engine allows it.
- Hand files to workers without copying them where possible.
- Draw previews only for pages on screen, and release them afterwards.
- Warn before starting a very large file. Set the limits by testing.

## Rules for HEIC

- Keep all HEIC code in its own module. No other tool may use libheif directly.
- The app must work without it. HEIC files then get a clear "not supported" message, and other image types still work. Test this before the image converter counts as done.
- HEIC uses patented video compression (HEVC). Reading only, and not hosting the app, lowers the risk but does not remove it.

## Folders

```text
app/              pages, one per tool
components/       shared interface parts
lib/              job queue, file checks, saving
workers/          Web Workers, one per tool
engines/          one small module per engine
public/engines/   engine files copied during setup, not in Git
tests/            quality checks
docs/             ARCHITECTURE.md, DESIGN.md, FEATURES.md
README.md, AGENTS.md, LICENSE
```

## License: AGPL-3.0

MuPDF and PyMuPDF are free under AGPL-3.0, so Zoroarks uses it too. The full text is in the `LICENSE` file.

- Zoroarks is free of charge. Anyone may use, change and share it under the same license.
- Anyone who shares a changed version, or runs it for others over a network, must offer its source code.
- Keep the license texts of all engines with the app.

This is a plain summary, not legal advice.

## Known risks

| Risk | Plan |
|---|---|
| LibreOffice is about 240 MB and slow to start | Build it last, load it only when needed, and show progress |
| Office files that use fonts the engine lacks will look different | Include free look-alike fonts, and tell users |
| Large files can run out of memory | Warn early, one job at a time, show a clear message |
| The LibreOffice, PyMuPDF and qpdf packages are run by small teams | Lock the versions, and keep each engine replaceable |
| The browser build of PyMuPDF is older than the normal one, and its makers call browser support experimental | Test table finding and Markdown before building their screens |
| pdf2docx is no longer maintained by its owner | Lock the version and fix bugs in our own copy |
| Complex PDF layouts will not convert perfectly | Test on real files and tell users when a page is difficult |
| Saving through the browser drops hidden photo data and color profiles | Copy the data across, and convert colors properly |
| Engines open untrusted files | They run inside the browser's sandbox. Update engines that have security fixes |

## Test these first

Each is a small experiment, best done before building the screens that depend on it.

1. PDF to Word on real, complex files
2. LibreOffice starting in Chrome, Edge and Firefox, with time and memory measured
3. A 500-page PDF through merge and compress
4. Real CR3 and iPhone HEIC photos
5. An OCR result that is searchable and looks unchanged

## Sources

- BentoPDF: https://github.com/alam00000/bentopdf
- MuPDF.js: https://www.npmjs.com/package/mupdf
- PyMuPDF in the browser: https://pymupdf.readthedocs.io/en/latest/pyodide.html
- PyMuPDF browser package: https://www.npmjs.com/package/@bentopdf/pymupdf-wasm
- LibreOffice browser package: https://www.npmjs.com/package/@matbee/libreoffice-converter
- Tesseract.js: https://github.com/naptha/tesseract.js
- libheif-js: https://www.npmjs.com/package/libheif-js
- libraw-wasm: https://github.com/ybouane/libraw-wasm
- Next.js static export limits: https://nextjs.org/docs/app/guides/static-exports
- pdf2docx status: https://github.com/ArtifexSoftware/pdf2docx
