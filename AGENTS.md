# AGENTS.md

Instructions for AI coding agents working on Zoroarks Desktop, an offline Windows app that converts and organizes documents and images.

**Current state:** planning. The repository holds only documentation. Check that a file, folder or tool exists before relying on it, and update this line once code is added.

## Read first

- [FEATURES.md](FEATURES.md) decides **what** to build: the 19 features, the build order and what is not included.
- [ARCHITECTURE.md](ARCHITECTURE.md) decides **how**: the stack, engines, job flow, risks and licenses.

If these documents conflict with each other or with a request, ask. Do not pick one silently.

## Where code goes

| Folder | Owns | Must not |
|---|---|---|
| `src/` | React interface: input, options, progress, errors | Process files |
| `src-tauri/` | Rust core: file checks, job queue, progress, cancelling, installer settings | Do heavy conversion work in the app process |
| `worker/` | Python worker: conversions, images, OCR. One file per tool | Need a Python install on the user's PC |
| `engines/` | qpdf, PDFium, Tesseract, LibreOffice | |
| `tests/` | Sample files and quality checks | Contain private documents |

Use the engine that ARCHITECTURE.md names for each job.

## Rules that must not be broken

**Privacy**

- The app makes no network calls: no uploads, tracking, update checks or runtime downloads.

**User files**

- Never overwrite or change an original file.
- Write results to a temporary file, check that it opens, then move it to the output folder.
- Delete temporary files after each job and at startup.

**Jobs**

- Run each job in a separate process, and close that process when the job ends.
- Every job reports progress, can be cancelled and has a time limit.
- One broken file must not stop other jobs or crash the app.
- Run at most 2 heavy jobs at once by default.

**Memory**

- Pass file paths between parts, never whole files.
- Work page by page or in small groups where the engine allows it.
- Load previews only for pages on screen.

**Microsoft Office**

- Run it hidden, with macros disabled.

## When to ask

Work freely inside the current feature: code, tests, fixes, small refactors and matching doc updates.

Ask before you:

- add, replace or upgrade a dependency or engine
- change the architecture or folder layout
- add anything listed under "Not included" in FEATURES.md
- build a feature ahead of its phase
- do anything that affects licensing
- delete files you did not create

When asking, recommend one option and say why.

## How to work

1. Start with **Merge**. It sets up the file picker, job queue, progress bar and saving.
2. Reuse those shared parts in every later tool. Do not build a second version of them.
3. Work on one feature at a time, and keep changes small.
4. Write error messages that tell the user what went wrong and what to do next.
5. When a decision changes, update the document that records it in the same change.

## Known traps

- **Windows is untested.** Earlier checks ran on Linux with small files. Do not treat them as proof.
- **pdf2docx is no longer maintained by its owner.** Keep its version locked and fix bugs in our own copy.
- **PDF to Excel** can produce empty columns, so it needs a clean-up step.
- **OCR without Ghostscript** worked on Linux, but is unconfirmed on Windows.
- **Scanned PDFs** have no real text. Detect them and offer OCR before converting.
- **Crop** hides content without deleting it. Never describe it as removing content.
- **RAW and CR3** are input only.

## Done means

A feature is done when it passes every item in the "When is a feature done?" checklist in [FEATURES.md](FEATURES.md#when-is-a-feature-done). In your report, say what you tested, on which system, and what you did not test.

## From Author
- Dont use any paid sources/engines. Explore free alternative yet give outstanding quality
