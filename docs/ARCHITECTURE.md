# Zoroarks: Architecture

A web app that converts and organizes documents and images inside the browser. It runs on the user's own computer at a `localhost` address. There is no backend, and files are never uploaded.

## Can this work without a backend?

**Yes.** Engines that normally run on a server now exist as WebAssembly, which lets a browser run them at close to normal speed. BentoPDF, an existing open source app, already does Word to PDF and PDF to Word this way.

| Features | Confidence | Main concern |
|---|---|---|
| Organize, page numbers, repair, compress | High | Very large files |
| Images | High | New cameras may need a newer LibRaw |
| PDF to Word, PowerPoint, Excel, Markdown | High for most files | Complex layouts and tables without lines |
| Word, PowerPoint, Excel to PDF | High for most files | Fonts that are not free, and memory |

This is based on research from December 2026. **All 18 tools have been built and tested.** See [Merge](#merge-test-results), [Page tools](#page-tools-test-results), [Compress and repair](#compress-and-repair-test-results), [Photos](#photos-test-results), [PDF to Office and Markdown](#pdf-to-office-and-markdown-test-results) and [Office to PDF](#office-to-pdf-test-results) for the results.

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
| PDF to Word, PowerPoint, Excel, Markdown | PyMuPDF reads the PDF, on Pyodide. Our own code in `engines/pymupdf/python/` does the rest | `@bentopdf/pymupdf-wasm` | 31 MB | PyMuPDF AGPL-3.0, Pyodide MPL-2.0, Python PSF |
| Write Word files | python-docx, lxml, typing_extensions | same | in the 31 MB | MIT, BSD-3-Clause, PSF |
| Write PowerPoint files | python-pptx | none, see below | 0.5 MB | MIT |
| Write Excel files | openpyxl, et_xmlfile | none, see below | 0.3 MB | MIT |
| Word, PowerPoint, Excel to PDF | LibreOffice, started by our own code in `engines/libreoffice/`. MuPDF.js checks the result | `@matbee/libreoffice-converter` | 236 MB | MPL-2.0 |
| Free fonts for Office files | Lato, Open Sans, Roboto, Montserrat, Poppins, Gelasio | `@expo-google-fonts/*`, one package for each | 13 MB | Open Font License |

Pyodide runs Python inside the browser. Users do not install Python or LibreOffice.

python-pptx, openpyxl and et_xmlfile are in no npm package. `scripts/python-wheels.mjs` downloads them once from the official Python package index during `npm install`, and checks that each file is exactly the expected one. They are kept in `node_modules/.cache/zoroarks`. The app itself downloads nothing.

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
workers/          Web Workers: pdf.worker.ts, photo.worker.ts, python.worker.ts and office.worker.ts run one job, preview.worker.ts draws pages
engines/          one small module per engine, plus the work that combines them. engines/pymupdf/python/ holds our Python code
scripts/          engine copying, the Python packages, the changes to LibRaw and LibreOffice, and starting Next.js on this computer only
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
| LibreOffice is about 240 MB and uses 1 to 2 GB of memory while it works | It loads only when a file is converted. The copy in `public/engines/` shares its space on disk with the package |
| LibreOffice's script runs text as code, and could stop for good on a busy computer | `scripts/patch-soffice.mjs` makes six changes while copying, and stops if a new version differs |
| Office files that use fonts the engine lacks will look different | Free look-alike fonts, a message that names every replaced font, and the choice to use the fonts of the computer |
| Large files can run out of memory | Warn early, one job at a time, show a clear message |
| The LibreOffice, PyMuPDF and qpdf packages are run by small teams | Lock the versions, and keep each engine replaceable |
| The browser build of PyMuPDF is older than the normal one, and its makers call browser support experimental | The unit tests start the same files as the app, so an update that breaks something shows up |
| Firefox says the engines use an older WebAssembly feature for handling errors, which it may drop one day | Update the engines when their makers release new builds |
| Complex PDF layouts will not convert perfectly | A page that cannot become normal text keeps its look with text boxes, and the user is told which pages |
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

## PDF to Office and Markdown: test results

Tested in December 2026 with 12 real PDFs (reports, scientific papers in two columns, tax forms, wide tables, coursework, slides) and with generated ones. The results were opened in Microsoft Word, PowerPoint and Excel, and compared with the PDFs by eye. The browser tests run in Chromium, Edge and Firefox. **Not opened in LibreOffice yet**, because it is not installed on the test computer.

**We write our own Word and Markdown files.** The plan was to use pdf2docx and PyMuPDF4LLM. Both were tried first:

- pdf2docx lost text and table columns, added pages, and needed up to 20 times as long, even after repairs. It also needs OpenCV and NumPy, another 23 MB.
- PyMuPDF4LLM crossed out shaded table rows and mixed headings into tables.

`layout.py` now reads a page into headings, paragraphs, columns, lists, tables and pictures. `to_word.py` and `to_markdown.py` write that down. `tables.py` finds tables, for Excel too.

**PDF to Word**

- In every test file, each page of the PDF became exactly one page in Word.
- Headings appear in Word's navigation pane. Links, highlighted text, columns and table borders are kept.
- Charts, drawings and formulas become pictures.
- **A page that is too complex** for normal text keeps its look: its text goes into boxes at a fixed place, above a picture of the artwork. This happened on 28 of the 134 pages in the test files, mostly tax forms and pages full of charts.
- A page whose letters have no meaning in the PDF becomes a picture.

**PDF to PowerPoint**

- Text, pictures and simple shapes can be edited. Artwork that is too complex becomes one picture behind the text.
- All slides of a file share one size. Pages of another size are made larger or smaller to fit.

**PDF to Excel**

- Tables with and without lines are found. A table that goes on over several pages becomes one sheet.
- Numbers, percentages and amounts of money become real values. Dates stay text, because 12/10 can mean October or December. So do codes such as 007.

**PDF to Markdown**

- Page numbers and lines that repeat on every page are left out, and so are pictures.

**Scans**

- The app looks for scans before the work starts. Word and PowerPoint ask first, because they can only show pictures. Excel and Markdown refuse a scan.
- If a scanner program already read the page and put invisible words behind it, Word, Excel and Markdown use those words. The user is told to check them.

**Not tested:** text from right to left, Chinese, Japanese or Korean text, and text written from top to bottom.

### Measured limits

On a laptop with 16 GB of memory. The first three jobs were measured with both browsers working at the same time, the others with one browser at a time:

| Job | Chromium | Firefox |
|---|---|---|
| 575 mixed pages, 24 MB, to PowerPoint | 4 minutes, 0.9 GB | 5 minutes, 0.9 GB |
| 575 mixed pages, 24 MB, to Excel | 56 seconds, 0.6 GB | 71 seconds, 0.6 GB |
| 575 mixed pages, 24 MB, to Markdown | 2 minutes, 0.6 GB | 3 minutes, 1.1 GB |
| 575 mixed pages, 24 MB, to Word | 9 minutes, 0.9 GB (slow laptop, see below) | 11 minutes, 0.7 GB (slow laptop, see below) |
| 95 large photos, 395 MB, to Word | 108 seconds, 1.7 GB | 112 seconds, 2.1 GB |
| 95 large photos, 395 MB, to PowerPoint | 66 seconds, 1.7 GB | 70 seconds, 2.1 GB |

- A small file takes 4 to 6 seconds, mostly to start Python. A page then takes about half a second.
- **A hot laptop slows itself down.** The Word times above were measured in that state, when the Excel job took 128 instead of 56 seconds. Expect about half on a cool one.
- After 12 files in a row, the browser used no more memory than after the first few.
- Before the memory was reduced, two browsers with the 395 MB file crashed when they worked at the same time. On a computer with less memory, one may be enough. Close other programs for files this large.
- **MuPDF unpacks every picture to find its number.** `placed_pictures` in `pictures.py` avoids that for large ones.

## Office to PDF: test results

Tested in December 2026 in Chromium, Edge and Firefox, with real files, files made by Microsoft Office for the tests, and generated ones. Several results were compared with the PDFs that Microsoft Office makes from the same files.

**How it works**

1. Our own code in `engines/office/` looks inside the file first: is it whole, locked, and of the right kind? Which fonts does it use? LibreOffice does not tell. It opens damaged files without a word, and makes a PDF from almost anything, even program code.
2. A new LibreOffice starts for each file, with the fonts that file needs.
3. MuPDF.js opens the new PDF. It counts the pages, and looks for letters that became empty boxes.

**Fonts**

- LibreOffice brings free fonts that are exactly as wide as Arial, Times New Roman, Courier New, Calibri and Cambria. Gelasio does the same for Georgia.
- Every other font that is not free gets the closest free one, chosen by comparing the width of a sentence. The list is in `engines/libreoffice/fonts.ts`. The user is told which fonts were replaced.
- **Use fonts from this computer:** in Chrome and Edge, the user can lend their own fonts. It is off at first, the browser asks as well, and only the fonts that the file uses are read. They never leave the browser. Firefox cannot do this.
- No font for Chinese, Japanese, Korean, Thai or most Indian scripts is included, because they are large. Without the fonts of the computer these letters become empty boxes, and the user is told on which pages.

**Word**

- A document with other line breaks than in Word can end a page at another line. This happens mostly when a font was replaced.

**PowerPoint**

- One slide becomes one page. Hidden slides are left out, as in PowerPoint, and the user is told how many.

**Excel**

- **Fit all columns on the page** (chosen at first) changes only sheets that are too wide. They get turned sideways and smaller. Sheets whose author already made them fit are left alone.
- **Same as Excel prints it** changes nothing. **Each sheet on one page** makes the page as large as the sheet.
- For XLSX, our own code sets this in a copy of the file before LibreOffice opens it. Short dates and the paper size follow the region of the browser, as they do in Excel.

**Locked files**

- LibreOffice asks for passwords in a way that does not work here, so our own code opens files locked by Office 2007 and newer.
- **Files locked in the old formats (DOC, XLS, PPT) cannot be opened.** The user is asked to save them without a password in Microsoft Office first. For XLS, this shows only after the start, because workbooks with a protected structure look the same from outside.

**The start of LibreOffice**

- Its helper threads cannot read files themselves. One of them looked through all fonts by asking the main thread 65,000 times, which took minutes on a busy computer or never ended. `scripts/patch-soffice.mjs` makes it wait, so the main thread does it alone. Before, 6 of 7 engines that started together got stuck. Afterwards, 28 out of 28 worked.
- LibreOffice does not say how far it is, so the app shows the seconds that have passed.

**Not tested:** macros (they never run), files from LibreOffice itself, text from top to bottom, macOS and Linux, and files locked by a real Office 2007. Files locked in the same way were made for the tests.

### Measured limits

On a laptop with 16 GB of memory:

| Job | Chromium | Edge | Firefox |
|---|---|---|---|
| 5 pages of Word | 4 seconds | 5 seconds | 9 seconds, 2.2 GB |
| 1 slide | 3 seconds | 4 seconds | 7 seconds |
| 583 pages of Word | 18 seconds, 1.0 GB | 20 seconds | 33 seconds |
| 20,000 rows of Excel, almost 400 pages | 10 seconds, 1.1 GB | 13 seconds | 16 seconds |

The memory is that of the whole browser. Edge, and the large files in Firefox, were timed only.

## Sources

- BentoPDF: https://github.com/alam00000/bentopdf
- MuPDF.js: https://www.npmjs.com/package/mupdf
- PyMuPDF in the browser: https://pymupdf.readthedocs.io/en/latest/pyodide.html
- PyMuPDF browser package: https://www.npmjs.com/package/@bentopdf/pymupdf-wasm
- LibreOffice browser package: https://www.npmjs.com/package/@matbee/libreoffice-converter
- libheif-js: https://www.npmjs.com/package/libheif-js
- libraw-wasm: https://github.com/ybouane/libraw-wasm
- Next.js static export limits: https://nextjs.org/docs/app/guides/static-exports
- python-docx: https://github.com/python-openxml/python-docx
- python-pptx: https://github.com/scanny/python-pptx
- openpyxl: https://foss.heptapod.net/openpyxl/openpyxl
