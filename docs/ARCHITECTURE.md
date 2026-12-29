# Zoroarks: Architecture

A web app that converts and organizes documents and images inside the browser. It runs on the user's own computer at a `localhost` address. There is no backend, and files are never uploaded.

## Can this work without a backend?

**Yes.** Engines that normally run on a server now exist as WebAssembly, which lets a browser run them at close to normal speed. BentoPDF, an existing open source app, already does Word to PDF and PDF to Word this way.

| Features | Confidence | Main concern |
|---|---|---|
| Organize, page numbers, repair, compress | High | Very large files |
| Images | High | New cameras may need a newer LibRaw |
| PDF to Word, PowerPoint, Excel, Markdown | Medium | Quality on complex layouts. Word and Markdown passed an early test |
| Word, PowerPoint, Excel to PDF | High for simple files | Size, memory and missing fonts |

This is based on research from December 2026. **Only the tools of Phases 1 and 2 have been built and tested so far.** See [Merge](#merge-test-results), [Page tools](#page-tools-test-results), [Compress and repair](#compress-and-repair-test-results) and [Photos](#photos-test-results) for the results. The engines for Phases 3 and 4 passed an [early test](#phase-3-and-4-engines-early-test-results).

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
        +-- MuPDF.js ......... rotate, crop, page numbers, compress, repair, checking results
        +-- qpdf ............. merge, split, remove, extract, reorder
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
| Previews, rotate, crop, page numbers, compress, repair | MuPDF.js | `mupdf` | 10 MB | AGPL-3.0 |
| Split, remove, extract, reorder | qpdf picks the pages, then MuPDF.js cleans up and checks the result | `@neslinesli93/qpdf-wasm` | 1.3 MB | Apache-2.0, wrapper ISC |
| Merge | qpdf joins, then MuPDF.js restores bookmarks and checks the result | both | | |
| Read HEIC | libheif | `libheif-js` | 1.5 MB | LGPL-3.0 |
| Read CR3 and RAW | LibRaw | `libraw-wasm` | 1.5 MB | LGPL-2.1 (chosen over CDDL-1.0), wrapper ISC |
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
- The app must work without it. HEIC files then get a clear "not supported" message, and other image types still work. A browser test checks this.
- To build Zoroarks without HEIC, delete the `libheif` entry in `scripts/copy-engines.mjs`.
- HEIC uses patented video compression (HEVC). Reading only, and not hosting the app, lowers the risk but does not remove it.

## Folders

```text
app/              pages, one per tool
components/       shared interface parts
lib/              job queue, file checks, page previews, saving
workers/          Web Workers: pdf.worker.ts and photo.worker.ts run one job, preview.worker.ts draws pages
engines/          one small module per engine, plus the work that combines them
scripts/          engine copying, the LibRaw change, and starting Next.js on this computer only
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
| LibreOffice is about 240 MB and uses almost 2 GB of memory while it works | Build it last, load it only when needed, and show progress |
| LibreOffice's script runs text as code, which the security policy blocks | Change two places while copying, as for LibRaw. This worked in the early test |
| Office files that use fonts the engine lacks will look different | Include free look-alike fonts, and tell users |
| Large files can run out of memory | Warn early, one job at a time, show a clear message |
| The LibreOffice, PyMuPDF and qpdf packages are run by small teams | Lock the versions, and keep each engine replaceable |
| The browser build of PyMuPDF is older than the normal one, and its makers call browser support experimental | Test table finding and Markdown before building their screens |
| Firefox says the engines use an older WebAssembly feature for handling errors, which it may drop one day | Update the engines when their makers release new builds |
| pdf2docx is no longer maintained by its owner | Lock the version and fix bugs in our own copy |
| Complex PDF layouts will not convert perfectly | Test on real files and tell users when a page is difficult |
| Saving through the browser drops hidden photo data and color profiles | Solved: our own code reads both and puts them into the new file |
| LibRaw's script runs text as code, which the security policy blocks | `scripts/patch-libraw.mjs` changes two places while copying, and stops if a new version differs |
| A new camera may be unknown to LibRaw | Update `libraw-wasm`. Until then the photo gets a clear message |
| Engines open untrusted files | They run inside the browser's sandbox. Update engines that have security fixes |

## Merge: test results

Tested in December 2026 with generated PDFs, in Chromium, Edge and Firefox. Real documents have not been tried yet.

- **qpdf joins the files, not MuPDF.** When MuPDF copies pages to another file, links, comments, form fields and bookmarks are lost. qpdf keeps all of them except bookmarks and some links inside the document, which MuPDF then restores.
- **Form fields with the same name** in two files are renamed, so they stay separate. A second `name` becomes `name+1`.
- **Damaged files:** this build of qpdf cannot open a PDF with a broken index, but MuPDF can. MuPDF writes a clean copy first, and qpdf joins that.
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

## Compress and repair: test results

Tested in December 2026 in Chromium and Firefox, with generated PDFs and two real scans. The browser tests also run in Edge.

- **Compress makes pictures smaller, not text.** MuPDF.js has no ready function for this, so `engines/mupdf/shrink-pictures.ts` measures how large each picture is shown, then saves it with fewer dots:

  | Level | Dots per inch | JPG quality |
  |---|---|---|
  | Low | 200 | 85 |
  | Medium | 150 | 75 |
  | High | 100 | 55 |

- **Not touched:** black and white scans and stencils, because JPG would blur them. Pictures with print colors (CMYK) get fewer dots but are never saved as JPG, because some readers show those wrongly.
- **Less than 2% saved** counts as "cannot get smaller", and no file is offered. Scans that are already small hardly shrink: the two real ones lost 3% at medium and about 30% at high.
- **Repair uses MuPDF only.** qpdf was tried on the same damaged files and saved nothing that MuPDF could not. Repair tries three ways, each harder than the last: open the file as usual, search it for pages and write a new page list, and give it a new header and ending.
- **What repair cannot do:** find pages in a file that was cut off when its pages are packed into larger parts, as newer Word versions write them.
- **Not tested: signed PDFs.**

### Measured limits

On a computer with 16 GB of memory:

| Job | Chromium | Firefox |
|---|---|---|
| Compress 480 MB, 95 large photos | 39 seconds | 42 seconds |
| Compress 900 MB, 178 large photos | 73 seconds | Not tested |
| Compress 1,500 pages of text | under 1 second | under 1 second |
| Repair 430 MB, cut off at the end | 3 seconds | 2 seconds |
| Repair 810 MB, cut off at the end | 8 seconds | Not tested |

## Photos: test results

Tested in December 2026 in Chromium and Firefox with free sample photos: 11 RAW files (Canon CR3 and CR2, Nikon, Sony, Fujifilm, and DNG from Apple, Google, Samsung and Xiaomi phones) and 6 HEIC files, 4 of them from iPhones. The browser tests also run in Edge.

- **The camera's own picture comes first.** The three CR3 files tested hold it in full size. It counts as full size from 90% of the sensor's width and height. Otherwise LibRaw develops the raw data, which takes 1 to 3 seconds, and about 14 seconds for Fujifilm's X-Trans sensors.
- **Colors:** the numbers of each dot stay as they are, and the new file gets the original color profile. Phones and cameras that only name their colors (Display P3, Adobe RGB) get a profile that we write ourselves. Print and grey profiles do not fit the new file, so the browser changes those colors.
- **Hidden data:** our own code in `engines/photos/` moves Exif and XMP to the new file. Notes of the camera maker in RAW files are left behind, because they point to places in the old file.
- **JPG to JPG and PNG to PNG** are not saved a second time, so nothing is lost. A JPG that has to be turned is the only exception.
- **A photo with its end missing:** Firefox shows the part that arrived, and the user gets a warning. Chrome and Edge refuse it.
- **A DNG from an unofficial camera app** came out purple, because the app wrote wrong color settings into it. The DNG files of Apple, Google and Samsung were right.
- **Not tested:** HDR and Live Photos from new iPhones, and RAW files of cameras that are not listed here.

### Measured limits

60 photos, 40% of them HEIC and 60% RAW, took 58 seconds in Chromium. After 20 jobs in a row, the page used no more memory than after 5.

## Phase 3 and 4 engines: early test results

Tested in December 2026 in Chromium, Edge and Firefox, **outside the app**. The tools themselves are not built yet. Only seven files were used: one Word, one PowerPoint and one Excel file going to PDF, and three PDFs going to Word. The results were opened in Microsoft Word, and the new PDFs were compared with the ones Microsoft Office makes.

| | PDF to Word | Office to PDF |
|---|---|---|
| Verdict | **Yes, with limits** | **Yes, with limits** |
| Start | 3 to 5 seconds | 1 to 2 seconds |
| Start and one file | 4 to 8 seconds | 2 to 4 seconds |
| Most memory used (Edge) | 1.1 GB | 1.9 GB |
| Works with the app's security policy | Yes, unchanged | Only after changing two places in `soffice.js` |

**PDF to Word**

- Text can be edited, a simple table stays a real table, and the page count and layout stay the same.
- Bullets turned into empty boxes, and a line under the title was lost. Fix the bullets when building the tool.
- Headings look right, but Word sees them as normal text.
- A scan becomes a Word file with only pictures.
- Markdown works too, but in the test table one shaded row was crossed out, and the heading above it became part of the table.

**Office to PDF**

- The Word file came out almost the same as from Microsoft Word. The slides kept their layout.
- Missing fonts are the main difference. Lato was replaced and lost its bold, and so did bold Calibri. The Excel file took 6 pages instead of 5. Add free fonts such as Carlito Bold and Lato.
- **Use a fresh engine for each file.** That worked 24 times out of 24. One engine used for several files got stuck once.
- The package's own `destroy()` hangs, so end the worker instead.
- `soffice.js` runs text as code in two places, as LibRaw does. Change them while copying, as `scripts/patch-libraw.mjs` does.

**Not tested:** complex PDFs with columns or merged table cells, locked Office files, macros, wide sheets, very large files, and PDF to PowerPoint and Excel.

## Test these first

Each is a small experiment, best done before building the screens that depend on it.

1. PDF to PowerPoint and PDF to Excel, with our own code
2. PDF to Word on PDFs with columns and difficult tables

## Sources

- BentoPDF: https://github.com/alam00000/bentopdf
- MuPDF.js: https://www.npmjs.com/package/mupdf
- PyMuPDF in the browser: https://pymupdf.readthedocs.io/en/latest/pyodide.html
- PyMuPDF browser package: https://www.npmjs.com/package/@bentopdf/pymupdf-wasm
- LibreOffice browser package: https://www.npmjs.com/package/@matbee/libreoffice-converter
- libheif-js: https://www.npmjs.com/package/libheif-js
- libraw-wasm: https://github.com/ybouane/libraw-wasm
- Next.js static export limits: https://nextjs.org/docs/app/guides/static-exports
- pdf2docx status: https://github.com/ArtifexSoftware/pdf2docx
