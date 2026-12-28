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

This is based on research from December 2026. **Only the Phase 1 tools have been built and tested so far.** See [Merge](#merge-test-results) and [Page tools](#page-tools-test-results) for the results.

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
        +-- MuPDF.js ......... rotate, crop, page numbers, compress, checking results
        +-- qpdf ............. merge, split, remove, extract, reorder, repair
        +-- Tesseract.js ..... OCR
        +-- libheif, LibRaw .. photos
        +-- Pyodide .......... PDF to Word, PowerPoint, Excel, Markdown
        +-- LibreOffice ...... Word, PowerPoint, Excel to PDF

Preview worker: MuPDF.js draws the pages on screen. It closes when a job starts, so the job gets the memory
```

## App stack

| Part | Choice | Why |
|---|---|---|
| Framework | Next.js 16 with the App Router | Chosen by the author |
| Interface | React 19 | Chosen by the author |
| Language | TypeScript | Next.js default, catches mistakes early |
| Styling | Plain CSS: CSS Modules, plus `app/tokens.css` for every color, size and space in [DESIGN.md](DESIGN.md) | No extra package |
| Drag to reorder files | dnd-kit (`@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`), MIT | Works with mouse and keyboard |
| Drag to reorder pages | Our own code in `components/ReorderGrid.tsx` | dnd-kit is too slow for hundreds of pages |
| Fonts | `@fontsource/federo`, `@fontsource/glacial-indifference`, Open Font License | Shipped with the app, never loaded from the internet |
| Heavy work | Web Workers + WebAssembly | Keeps the page responsive |
| Browsers | Current Chrome, Edge and Firefox on computers | Safari is untested |
| Checks | ESLint, Vitest, Playwright, axe | Code rules, engine tests, browser tests, accessibility |

Keep TypeScript on 6.0.x until `eslint-config-next` supports a newer version.

## Engines

Sizes are before compression.

| Job | Engine | npm package | Size | License |
|---|---|---|---|---|
| Previews, rotate, crop, page numbers, compress | MuPDF.js | `mupdf` | 10 MB | AGPL-3.0 |
| Split, remove, extract, reorder | qpdf picks the pages, then MuPDF.js cleans up and checks the result | both | | |
| Merge | qpdf joins, then MuPDF.js restores bookmarks and checks the result | both | | |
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
6. The user downloads the result. Several results are packed into one ZIP, inside a worker. The browser picks the folder and renames duplicates.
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
- Never keep a finished file in React state or in a job that has ended. React holds on to old state, and with it the whole file. Keep it in one ref and empty that ref.
- Warn before starting a very large file. Set the limits by testing.

## Rules for HEIC

- Keep all HEIC code in its own module. No other tool may use libheif directly.
- The app must work without it. HEIC files then get a clear "not supported" message, and other image types still work. Test this before the image converter counts as done.
- HEIC uses patented video compression (HEVC). Reading only, and not hosting the app, lowers the risk but does not remove it.

## Folders

```text
app/              pages, one per tool
components/       shared interface parts
lib/              job queue, file checks, page previews, saving
workers/          Web Workers: pdf.worker.ts runs one job, preview.worker.ts draws pages
engines/          one small module per engine, plus the work that combines them
scripts/          engine copying, and starting Next.js on this computer only
licenses/         license texts that an engine's package leaves out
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
| Firefox says the engines use an older WebAssembly feature for handling errors, which it may drop one day | Update the engines when their makers release new builds |
| pdf2docx is no longer maintained by its owner | Lock the version and fix bugs in our own copy |
| Complex PDF layouts will not convert perfectly | Test on real files and tell users when a page is difficult |
| Saving through the browser drops hidden photo data and color profiles | Copy the data across, and convert colors properly |
| Engines open untrusted files | They run inside the browser's sandbox. Update engines that have security fixes |

## Merge: test results

Tested in December 2026 with generated PDFs, in Chromium, Edge and Firefox. Real documents have not been tried yet.

- **qpdf joins the files, not MuPDF.** When MuPDF copies pages to another file, links, comments, form fields and bookmarks are lost. qpdf keeps all of them except bookmarks and some links inside the document, which MuPDF then restores.
- **Form fields with the same name** in two files are renamed, so they stay separate. A second `name` becomes `name+1`.
- **Damaged files:** this build of qpdf cannot open a PDF with a broken index, but MuPDF can. MuPDF writes a clean copy first, and qpdf joins that. Expect the same in the Repair tool.
- **Not tested: signed PDFs.** A digital signature covers one exact file, so it cannot stay valid after any merge.

### Measured limits

On a computer with 16 GB of memory:

| Merge | Chromium | Firefox |
|---|---|---|
| 12 files, 7,200 pages, small | 1.4 seconds | 2.0 seconds |
| 2 scans of 500 MB | 19 seconds | 19 seconds |
| 2 scans of 500 MB, with bookmarks | 19 seconds | 23 seconds |
| 2 scans of 900 MB | 42 seconds | Not tested |
| 2 scans of 900 MB, with bookmarks | 37 seconds, but the bookmarks are lost and the user is told | Not tested |

A merge needs about 3 to 4 times the size of the new file in memory. The app therefore asks before opening a file above 500 MB, and warns when the files of one job add up to more than 1 GB. Both numbers are in `lib/files/limits.ts`.

## Page tools: test results

This covers split, remove, extract, reorder, rotate, crop and page numbers. Tested in December 2026 with generated PDFs, in Chromium, Edge and Firefox. Real documents have not been tried yet.

- **qpdf removes pages, not MuPDF.** After MuPDF deletes a page, its text and form values are still inside the file, where others can find them. MuPDF also loses all form fields when it reorders pages. qpdf really leaves the pages out and keeps the forms.
- **MuPDF then cleans up.** It takes out bookmarks, links, named places and reading tags that point to missing pages, because they can still hold text from those pages.
- **Saving:** with `objstms`, MuPDF also needs `garbage=compact`. Plain `garbage` writes unused parts back into the file, including removed text.
- **Long splits:** qpdf does not give back all its memory and fails after several hundred runs. So a split works in batches of 50 files, each with a fresh qpdf.
- **Turned and cropped pages:** crop frames and page numbers follow the page as it looks on screen, not as it is stored.
- **Page numbers** cover plain digits in one built-in font.
- **Not tested: signed PDFs.** As with Merge, a signature cannot stay valid after a change.

### Measured limits

On a computer with 16 GB of memory, for a scan with 5 MB per page:

| Job | Chromium | Firefox |
|---|---|---|
| Remove 1 page, 500 MB | 9 seconds | 8 seconds |
| Rotate or crop, 500 MB | 4 seconds (rotate) | 3 seconds (crop) |
| Split into 10 files, 500 MB | 20 seconds, ZIP 6 seconds | 22 seconds, ZIP 3 seconds |
| Remove 1 page, 900 MB | 33 seconds | Not tested |
| Rotate, 900 MB | 16 seconds | Not tested |
| Split into 18 files, 900 MB | 60 seconds, ZIP 9 seconds | Not tested |

Files above 900 MB were not tried. A PDF with 1,500 pages opens in under a second, and only the pages near the screen are drawn.

## Test these first

Each is a small experiment, best done before building the screens that depend on it.

1. PDF to Word on real, complex files
2. LibreOffice starting in Chrome, Edge and Firefox, with time and memory measured
3. A 500-page PDF through compress. The Phase 1 tools are done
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
