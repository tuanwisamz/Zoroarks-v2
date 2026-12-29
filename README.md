# Zoroarks

A web app for converting and organizing PDFs, Office documents and photos. It runs on your own computer, inside your browser. Your files are never uploaded.

> **Status: all 18 tools work.** They were tested on Windows, in Chrome, Edge and Firefox.

## Why Zoroarks

- **Private.** All work happens in your browser. No uploads, no tracking, no account.
- **Local.** You run it on your own computer. Once it is set up, it needs no internet.
- **Safe for your files.** Your originals are never changed.
- **Free and open source.** No paid version.

## Features

| Group | Tools |
|---|---|
| Convert to PDF | Word (DOC, DOCX), PowerPoint (PPT, PPTX), Excel (XLS, XLSX) |
| Convert from PDF | Word, PowerPoint, Excel, Markdown |
| Images | Convert CR3, other RAW, HEIC, PNG and JPG files to PNG or JPG |
| Organize PDFs | Merge, split, remove pages, extract pages, reorder pages, rotate, crop |
| Optimize PDFs | Compress, repair |
| Edit PDFs | Add page numbers |

## Start the app

You need [Node.js](https://nodejs.org) 22.12 or newer, and Chrome, Edge or Firefox.

1. Download this repository and open a terminal in its folder.
2. Set it up. This step needs the internet:

   ```text
   npm install
   npm run build
   ```

3. Start it:

   ```text
   npm start
   ```

4. Open http://127.0.0.1:3000 in your browser.

Press Ctrl+C in the terminal to stop it. Next time, only steps 3 and 4 are needed.

## Good to know

- **Computers only.** Phones and tablets are not supported.
- **There is no public website.** You run Zoroarks yourself.
- **Very large files may fail.** A browser tab can use only a limited amount of memory.
- **Office to PDF needs a lot of memory.** It runs a full copy of LibreOffice, about 240 MB on disk and 1 to 2 GB of memory while it works. You do not need Microsoft Office.
- **Fonts that are not free are replaced** when you turn Office files into PDFs, and Zoroarks tells you which ones. In Chrome and Edge you can tick "Use fonts from this computer" to keep the original look. Chinese, Japanese, Korean, Thai and most Indian letters need this.
- **Complex files will not convert perfectly.** Compare the result with your original before you use it. When you convert from PDF, Zoroarks tells you which pages were difficult.
- **Charts, drawings and formulas become pictures** when you turn a PDF into a Word file.
- **Scanned PDFs do not convert to editable text.** They contain pictures of text, not real text, and Zoroarks does not read text from pictures. It tells you before it starts.
- **Locked files need their password.** Zoroarks will ask for it and never save it. The new file will not be password-protected. DOC, PPT and XLS files with a password cannot be opened. Save them without one in Microsoft Office first.
- **Converted photos keep their hidden data** by default, including location. You can choose to remove it.
- **RAW photos look as the camera made them.** Zoroarks uses the full-size picture that many cameras store inside the RAW file. If there is none, it develops the photo itself, so the colors can differ a little from the camera's own.
- **Repair cannot bring back what is gone.** It saves every page that is still in the damaged file.
- **Cropping hides content, it does not delete it.** Do not use it to remove private information.

## For developers

Zoroarks is built with React and Next.js and has no backend. The conversion engines are WebAssembly programs that run in the browser.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app and updates it as you change the code |
| `npm run typecheck` and `npm run lint` | Check the code |
| `npm test` | Tests the engines, job queue and file handling |
| `npm run test:browser` | Tests the finished build in Chromium, Edge and Firefox. Run `npm run build` first |

The browser tests need Microsoft Edge, and Playwright's own browsers: `npx playwright install chromium firefox`.

- [FEATURES.md](docs/FEATURES.md): the full feature list and build order
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): engines, design rules, known risks and research
- [DESIGN.md](docs/DESIGN.md): how the app looks and behaves
- [AGENTS.md](AGENTS.md): rules for AI coding agents

## License

Zoroarks is free and open source under the [GNU AGPL-3.0](LICENSE). You may use, change and share it. If you share a changed version, or let others use it over a network, you must offer them its source code under the same license.

The engines it uses keep their own licenses, listed in [ARCHITECTURE.md](docs/ARCHITECTURE.md#engines).
