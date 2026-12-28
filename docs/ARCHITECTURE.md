# Zoroarks Desktop: Architecture

An offline Windows app for converting and organizing documents and images. There is no backend. Files never leave the user's PC.

## Goals

1. **Clean output.** Conversion quality comes first, including complex and large files.
2. **Low memory, reasonable speed.**
3. **Fully offline.** Installing and using the app needs no internet.
4. **Free and open source.** No paid version and no paid engines.

## How it fits together

```text
User interface (React)
        |
Rust core (Tauri): checks files, runs the job queue, reports progress
        |
        +-- qpdf ............. page-level PDF work
        +-- PDFium ........... page previews
        +-- Python worker .... conversions, images, OCR
        |       +-- PyMuPDF, pdf2docx, python-pptx, openpyxl
        |       +-- rawpy, pi-heif, Pillow
        |       +-- OCRmyPDF + Tesseract
        +-- LibreOffice, or the user's own Microsoft Office if they choose it
```

The Python worker is packaged with the app, so users do not install Python. Most of its heavy work runs inside C and C++ libraries.

## App stack

| Part | Choice | Why |
|---|---|---|
| App framework | Tauri 2 | Small app, Rust core |
| Core language | Rust | Fast, low memory |
| Interface | React + TypeScript + Tailwind CSS | Large community, easy to style |
| Build tool | Vite | Works well with Tauri |
| Worker | Python, packaged with PyInstaller (one-folder mode) | Best free PDF conversion libraries |
| Installer | NSIS `setup.exe` | Built into Tauri |
| Target | Windows 10 and 11, 64-bit | |

## Engines

| Job | Engine | License |
|---|---|---|
| Merge, split, remove, extract, reorder, rotate | qpdf | Apache-2.0 |
| Page previews | PDFium | BSD-3-Clause / Apache-2.0 |
| Crop, page numbers, compress | PyMuPDF | AGPL-3.0 |
| Repair | qpdf, then PyMuPDF if that fails | Apache-2.0 / AGPL-3.0 |
| Word, PowerPoint, Excel to PDF (default) | LibreOffice | MPL-2.0 |
| Same, if the user turns it on | Microsoft Office, only if already installed | User's own copy |
| PDF to Word | pdf2docx | MIT, but it needs PyMuPDF. Its docs still say AGPL-3.0, so check the locked version |
| PDF to PowerPoint | PyMuPDF + python-pptx (our own code) | AGPL-3.0 / MIT |
| PDF to Excel | PyMuPDF table finder + openpyxl | AGPL-3.0 / MIT |
| PDF to Markdown | PyMuPDF 2.x (PyMuPDF4LLM is now built in) | AGPL-3.0 |
| Read CR3 and RAW | rawpy (LibRaw) | MIT / LGPL-2.1 or CDDL-1.0 |
| Read HEIC (input only) | pi-heif (libheif, libde265) | BSD-3-Clause / LGPL-3.0 |
| Read and write PNG and JPG | Pillow | MIT-CMU |
| OCR (English) | OCRmyPDF 17.1 or later + pypdfium2 + Tesseract | MPL-2.0 / BSD-3-Clause or Apache-2.0 / Apache-2.0 |

## Project license: AGPL-3.0

PyMuPDF is free under AGPL-3.0, so Zoroarks uses **AGPL-3.0** too. The full text is in the `LICENSE` file. In practice:

- Publish the full source code of every version you release.
- Include the license texts of all engines in the app.
- Zoroarks is free of charge. Anyone may use, change and share it under the same license.
- The project stays open source. A closed-source version would need a paid PyMuPDF license.

This is a plain summary, not legal advice.

## How one job runs

1. The user drops in files and picks options.
2. The Rust core checks each file's type, password and size, and the free disk space. If a PDF is locked, the app asks for its password.
3. The job enters the queue.
4. A separate process does the work and reports progress.
5. The result is written to a temporary file and checked that it opens.
6. The finished file moves to the output folder. If the name is taken, a number is added, such as `report (1).pdf`.

## Rules for memory and speed

- Work page by page, or in small groups of pages, where the engine allows it.
- Pass file paths between parts, never whole files.
- Run at most 2 heavy jobs at once by default.
- Close each worker process when its job ends, so memory is returned to Windows.
- Load previews only for pages on screen.

## Rules for HEIC

- Keep all HEIC code in its own file in `worker/`. No other tool may import pi-heif directly.
- The app must build and run without pi-heif. HEIC files then get a clear "not supported" message, and other image types still work.
- If the patent position becomes a problem, use Windows' own HEIC support instead, or drop HEIC.

## Rules for safety

- Never overwrite the original file or any other existing file.
- Use a PDF password for that job only. Never save it, log it or put it on a command line.
- Warn the user that the output of a locked PDF is not password-protected.
- One broken file must not stop the other jobs or crash the app.
- Every job can be cancelled and has a time limit.
- Run LibreOffice and Microsoft Office hidden, with macros disabled.
- Delete temporary files after each job and at startup.
- No tracking and no uploads.

## Suggested folders

```text
zoroarks-desktop/
  src/            React interface
  src-tauri/      Rust core, job queue, installer settings
  worker/         Python worker, one file per tool
  engines/        qpdf, PDFium, Tesseract, LibreOffice
  tests/          sample files and quality checks
  docs/           ARCHITECTURE.md, FEATURES.md
  README.md, AGENTS.md, LICENSE
```

## Known risks

| Risk | Plan |
|---|---|
| pdf2docx is no longer maintained by its owner | Lock the version, keep our own copy, and fix bugs ourselves |
| Complex PDF layouts will not convert perfectly | Test on real files and tell users when a page is difficult |
| LibreOffice adds several hundred MB | Accept it. It is the default engine, so it must ship with the app |
| Older PCs may lack WebView2 | Use Tauri's `offlineInstaller` option (adds about 127 MB) |
| HEIC uses patented video compression (HEVC) | Input only, with no encoder in the app. This lowers the risk but does not remove it, so check the position on reading HEIC before release. Keep HEIC a separate, removable part (see below) |
| Engines open untrusted files, and the app never checks for updates | Before each release, update engines that have security fixes. Show the version and release date in the app, and tell users to check the download page |
| No code signing certificate | Windows may show an "unknown publisher" warning |

## What has been tested

A quick test on Linux with small sample files worked for these: merge, rotate, crop, page numbers, Word to PDF, PDF to Word, PDF to Markdown, table finding, HEIC reading (with pillow-heif, not yet pi-heif), and OCR.

- OCR worked without Ghostscript when saving a normal PDF. OCRmyPDF 17.1 and later no longer require it if pypdfium2 is installed. Confirm this on Windows.
- The table finder added empty columns in one test, so PDF to Excel needs a clean-up step.

**Still to test:** everything on Windows, LibreOffice and Microsoft Office export, PDF to PowerPoint, real RAW photos, and large or complex files.

## Sources

- Tauri Windows installer: https://v2.tauri.app/distribute/windows-installer/
- Tauri external programs: https://v2.tauri.app/develop/sidecar/
- pdf2docx status: https://github.com/ArtifexSoftware/pdf2docx
- PyMuPDF: https://github.com/pymupdf/pymupdf
- LibRaw: https://github.com/LibRaw/LibRaw
- libheif: https://github.com/strukturag/libheif
- pi-heif: https://pypi.org/project/pi-heif/
- OCRmyPDF: https://github.com/ocrmypdf/OCRmyPDF
- OCRmyPDF 17 release notes: https://ocrmypdf.readthedocs.io/en/stable/releasenotes/version17.html
