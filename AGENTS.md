# AGENTS.md

Instructions for AI coding agents working on Zoroarks, a web app that converts and organizes documents and images inside the browser. It has no backend.

**Current state:** All 4 phases are built, and all 18 tools work. Check that a file, folder or package exists before relying on it.

The project was first planned as a Windows desktop app. That plan is dropped. Ignore Tauri, Rust, installers and Microsoft Office if you find them in the Git history.

## Read first

- [FEATURES.md](docs/FEATURES.md) decides **what** to build: the 18 features, the build order and what is not included.
- [ARCHITECTURE.md](docs/ARCHITECTURE.md) decides **how**: the stack, engines, job flow and risks.
- [DESIGN.md](docs/DESIGN.md) decides **how it looks**. If a part you need still says "To be decided", ask the author.

If these documents conflict with each other or with a request, ask. Do not pick one silently.

## Rules that must not be broken

**No backend**

- No API routes, Server Actions, middleware, database or server-side file handling. Next.js only serves the app's own files.
- No network requests except to the app's own address. No CDN, analytics, tracking or online fonts.
- User files never leave the browser.

**User files**

- Never change an original file. Offer results as downloads only.
- Check that a result opens before offering it to the user.
- Never save or log a PDF password, and never put it in a URL.
- Keep photo metadata unless the user chooses to remove it.

**Jobs**

- Run every engine in a Web Worker, never on the main thread.
- End the worker when its job finishes, fails or is cancelled. This is how memory is given back.
- Run one heavy job at a time.
- Every job shows progress and can be cancelled.
- One broken file must not stop other jobs or crash the page.

**Engines**

- Load an engine only when a tool needs it.
- Serve engine files from the app itself. Do not commit them to Git.
- Keep each engine behind its own small module, so it can be replaced.

**License**

- Zoroarks is under AGPL-3.0. Every dependency must be free and compatible with that license.

## When to ask

Work freely inside the current feature: code, tests, fixes, small refactors and matching doc updates.

Ask before you:

- add or replace a dependency or engine that ARCHITECTURE.md does not name
- change the architecture or folder layout
- add anything listed under "Not included" in FEATURES.md
- build a feature ahead of its phase
- do anything that affects licensing or privacy
- delete files you did not create

When asking, recommend one option and say why.

## How to work

1. Reuse the shared parts: `ToolScreen`, the file list, job queue, page grid, progress, messages and downloads. Do not build a second version of them.
2. Before you report, run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, then `npm run test:browser`, which tests the finished build. If tests time out here and there, check whether the computer is busy, and use fewer workers: `-- --workers=2`.
3. Work on one feature at a time, and keep changes small.
4. Write error messages that tell the user what went wrong and what to do next.
5. When a decision changes, update the document that records it in the same change.

## Known traps

- **LibreOffice opens damaged and wrong files without a word.** `engines/office/open.ts` looks inside the file first. Never skip it.
- **LibreOffice needs its six changes** in `scripts/patch-soffice.mjs`. Without the ones about threads it works in a quick test, then stops for good on a busy computer. After an update, start at least 6 at the same time, several times.
- **Use a new LibreOffice for each file,** and end the worker afterwards. Its own way to close hangs.
- **LibreOffice never asks for a password here.** `engines/office/unlock.ts` opens locked files.
- **LibreOffice looks for fonts once, at the start.** Fonts and the rules for replacing them must be written before that.
- **`soffice.wasm` and `soffice.data` in `public/engines/` are the same files as in `node_modules`** (hard links). Never change them there.
- **Restart `npm start` after `npm run build`.** An older server answers with errors.
- **Prove an engine on real files** before building a screen around it.
- **Do not go back to pdf2docx or PyMuPDF4LLM.** They lost text and table columns, and were many times slower. Our own code in `engines/pymupdf/python/` replaced them.
- **After changing a Python file, run `node scripts/copy-engines.mjs`.** The app and the tests use the copy in `public/engines/pymupdf/`.
- **Word breaks lines on its own.** One extra line pushes text to a new page. After any change in `layout.py` or `to_word.py`, open several results in Microsoft Word and compare the number of pages with the PDF.
- **One PDF page can be several sections in Word,** such as a wide title above two columns. Never count sections to count pages.
- **python-pptx and python-docx expect Pillow,** which is not loaded. `pil_stand_in.py` answers for it.
- **MuPDF loses links, comments, form fields and bookmarks when it copies pages between files.** Use qpdf, as `engines/pick-pages.ts` does.
- **MuPDF leaves the content of a deleted page inside the file.** Never use `deletePage` to remove pages. Save with `garbage=compact` when using `objstms`.
- **qpdf fails after several hundred runs in one worker.** Work in batches, each with a new qpdf.
- **Playwright's `expect()` is slow on a page with 1,500 previews.** While it waits, it blocks the page for seconds. Use the light `waitFor` in `heavy-pages.spec.ts`.
- **Do not use `output: 'export'`.** It ignores custom headers, and LibreOffice needs two of them.
- **Load engine files by URL.** Do not let the Next.js bundler process them.
- **Engines run only in the browser.** Next.js also runs client components while building, so never load an engine at the top of a file.
- **Drawing a photo to a canvas drops its hidden data and color profile.** `engines/photos/convert.ts` puts both back. Do not go around it.
- **MuPDF changes colors when it writes a JPG** from a picture with a color profile. Copy the plain numbers first, as `withoutProfile` in `shrink-pictures.ts` does.
- **LibRaw's script runs text as code,** which the security policy blocks. `scripts/patch-libraw.mjs` changes that while copying, and stops with an error when a new version of `libraw-wasm` no longer fits.
- **LibRaw reports the size of a photo after turning it upright,** but its camera picture is not turned.
- **`blobSource` returns 1 MB at most for one read.** To read a whole file, use the Blob itself.
- **Crop** hides content without deleting it. Never describe it as removing content.
- **RAW, CR3 and HEIC** are input only. Keep HEIC code separate and removable.

## Done means

A feature is done when it passes every item in the checklist in [FEATURES.md](docs/FEATURES.md#when-is-a-feature-done). For the image converter, also check the HEIC rules in ARCHITECTURE.md. In your report, say what you tested, in which browser, and what you did not test. Leave the "compared by eye" item for the author to confirm.

## From Author
- Dont use any paid sources/engines. Explore free alternative yet give outstanding quality
- Local host only, no hosting. Do not deploy the app or add hosting settings
- Computers only, no phones or tablets
- React and Next.js, frontend only, no backend

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
