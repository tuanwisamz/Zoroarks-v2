# Zoroarks Desktop: Architecture

An offline Windows app for converting and organizing documents and images. There is no backend. Files never leave the user's PC.

## Goals

1. **Clean output.** Conversion quality comes first, including complex and large files.
2. **Low memory, reasonable speed.**
3. **Fully offline.** Installing and using the app needs no internet.
4. **Free and open source.**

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
        |       +-- rawpy, pillow-heif, Pillow
        |       +-- OCRmyPDF + Tesseract
        +-- Microsoft Office, or LibreOffice if Office is missing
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
| Word, PowerPoint, Excel to PDF | Microsoft Office if installed | User's own copy |
| Same, without Office | LibreOffice | MPL-2.0 |
| PDF to Word | pdf2docx | MIT, but it needs PyMuPDF |
| PDF to PowerPoint | PyMuPDF + python-pptx (our own code) | AGPL-3.0 / MIT |
| PDF to Excel | PyMuPDF table finder + openpyxl | AGPL-3.0 / MIT |
| PDF to Markdown | PyMuPDF 2.x (PyMuPDF4LLM is now built in) | AGPL-3.0 |
| Read CR3 and RAW | rawpy (LibRaw) | MIT / LGPL-2.1 or CDDL-1.0 |
| Read and write HEIC | pillow-heif (libheif, x265) | BSD-3-Clause / LGPL-3.0 / GPL-2.0+ |
| Read and write PNG and JPG | Pillow | MIT-CMU |
| OCR (English) | OCRmyPDF + Tesseract | MPL-2.0 / Apache-2.0 |

## Project license: AGPL-3.0

PyMuPDF is free under AGPL-3.0, so Zoroarks should use **AGPL-3.0** too. In practice:

- Publish the full source code of every version you release.
- Include the license texts of all engines in the app.
- You can still charge money, but buyers also get the source code and may share it.
- A closed-source version would need a paid PyMuPDF license.

This is a plain summary, not legal advice.

## How one job runs

1. The user drops in files and picks options.
2. The Rust core checks each file's type, password and size, and the free disk space.
3. The job enters the queue.
4. A separate process does the work and reports progress.
5. The result is written to a temporary file and checked that it opens.
6. The finished file moves to the output folder.

## Rules for memory and speed

- Work page by page, or in small groups of pages, where the engine allows it.
- Pass file paths between parts, never whole files.
- Run at most 2 heavy jobs at once by default.
- Close each worker process when its job ends, so memory is returned to Windows.
- Load previews only for pages on screen.

## Rules for safety

- Never overwrite the original file.
- One broken file must not stop the other jobs or crash the app.
- Every job can be cancelled and has a time limit.
- Run Microsoft Office hidden, with macros disabled.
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
```

## Known risks

| Risk | Plan |
|---|---|
| pdf2docx is no longer maintained by its owner | Lock the version, keep our own copy, and fix bugs ourselves |
| Complex PDF layouts will not convert perfectly | Test on real files and tell users when a page is difficult |
| LibreOffice adds several hundred MB | Accept it, or offer a smaller installer without it |
| Older PCs may lack WebView2 | Use Tauri's `offlineInstaller` option (adds about 127 MB) |
| HEIC uses patented video compression | Check the patent position before release |
| No code signing certificate | Windows may show an "unknown publisher" warning |

## What has been tested

A quick test on Linux with small sample files worked for these: merge, rotate, crop, page numbers, Word to PDF, PDF to Word, PDF to Markdown, table finding, HEIC read and write, and OCR.

- OCR worked without Ghostscript when saving a normal PDF. The OCRmyPDF page still lists Ghostscript as required, so check this again on Windows.
- The table finder added empty columns in one test, so PDF to Excel needs a clean-up step.

**Still to test:** everything on Windows, Microsoft Office export, PDF to PowerPoint, real RAW photos, and large or complex files.

## Sources

- Tauri Windows installer: https://v2.tauri.app/distribute/windows-installer/
- Tauri external programs: https://v2.tauri.app/develop/sidecar/
- pdf2docx status: https://github.com/ArtifexSoftware/pdf2docx
- PyMuPDF: https://github.com/pymupdf/pymupdf
- LibRaw: https://github.com/LibRaw/LibRaw
- libheif: https://github.com/strukturag/libheif
- OCRmyPDF: https://github.com/ocrmypdf/OCRmyPDF
