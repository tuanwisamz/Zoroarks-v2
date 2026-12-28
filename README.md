# Zoroarks Desktop

A Windows app for converting and organizing PDFs, Office documents and photos. It works fully offline, and your files never leave your PC.

> **Status: planning.** The design is written, but the app is not built yet. There is nothing to download so far.

## Why Zoroarks

- **Private.** No uploads, no tracking, no account.
- **Offline.** Installing and using the app needs no internet.
- **Safe for your files.** Your originals are never overwritten.
- **Free and open source.** No paid version.

## Planned features

| Group | Tools |
|---|---|
| Convert to PDF | Word, PowerPoint, Excel |
| Convert from PDF | Word, PowerPoint, Excel, Markdown |
| Images | Convert CR3, other RAW, HEIC, PNG and JPG files to PNG or JPG |
| Organize PDFs | Merge, split, remove pages, extract pages, reorder pages, rotate, crop |
| Optimize PDFs | Compress, repair, OCR (makes scanned pages searchable) |
| Edit PDFs | Add page numbers |

Every tool is planned to support drag and drop, several files at once, a progress bar, a cancel button and your choice of output folder.

## Good to know

- **Windows only.** Zoroarks is designed for 64-bit Windows 10 and 11.
- **You don't need Microsoft Office.** Zoroarks will include LibreOffice to turn Office files into PDFs. If you have Microsoft Office, you can choose to use it instead.
- **Complex PDFs will not convert perfectly.** Check the result when a page has an unusual layout.
- **Scanned PDFs need OCR first.** They contain pictures of text, not real text. OCR will support English only.
- **Locked PDFs need their password.** Zoroarks will ask for it and never save it. The new file will not be password-protected.
- **Converted photos keep their hidden data** by default, including location. You can choose to remove it.
- **There are no automatic updates.** The app never goes online, so check for new versions yourself.
- **Cropping hides content, it does not delete it.** Do not use it to remove private information.

## For developers

The interface uses React, TypeScript and Tailwind CSS. A Rust core built on Tauri 2 checks files and runs the job queue. Separate processes, including a packaged Python worker, do the conversions.

Features will be built in three phases:

1. Organize tools and page numbers, starting with Merge
2. Office to PDF, images, compress, repair and OCR
3. PDF to Word, PowerPoint, Excel and Markdown

Where to look next:

- [FEATURES.md](docs/FEATURES.md): the full feature list, and what is left out on purpose
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): engines, design rules and known risks
- [AGENTS.md](AGENTS.md): rules for AI coding agents

## License

Zoroarks is free and open source under the [GNU AGPL-3.0](LICENSE). You may use, change and share it. If you share a changed version, you must share its source code under the same license.

The engines it uses keep their own licenses, listed in [ARCHITECTURE.md](docs/ARCHITECTURE.md#engines).
