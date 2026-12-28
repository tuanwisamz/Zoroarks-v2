# AGENTS.md

Instructions for AI coding agents working on Zoroarks, a web app that converts and organizes documents and images inside the browser. It has no backend.

**Current state:** planning. The repository holds only documentation. Check that a file, folder or package exists before relying on it, and update this line once code is added.

The project was first planned as a Windows desktop app. That plan is dropped. Ignore Tauri, Rust, installers and Microsoft Office if you find them in the Git history.

## Read first

- [FEATURES.md](docs/FEATURES.md) decides **what** to build: the 19 features, the build order and what is not included.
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

1. Start with **Merge**. It sets up the file picker, job queue, progress and saving.
2. Reuse those shared parts in every later tool. Do not build a second version of them.
3. Work on one feature at a time, and keep changes small.
4. Write error messages that tell the user what went wrong and what to do next.
5. When a decision changes, update the document that records it in the same change.

## Known traps

- **No engine has been tested in this project yet.** ARCHITECTURE.md is based on research. Prove an engine on real files before building a screen around it.
- **Do not use `output: 'export'`.** It ignores custom headers, and LibreOffice needs two of them.
- **Load engine files by URL.** Do not let the Next.js bundler process them.
- **Engines run only in the browser.** Next.js also runs client components while building, so never load an engine at the top of a file.
- **Drawing a photo to a canvas drops its hidden data and color profile.** Handle both on purpose.
- **Crop** hides content without deleting it. Never describe it as removing content.
- **RAW, CR3 and HEIC** are input only. Keep HEIC code separate and removable.

## Done means

A feature is done when it passes every item in the checklist in [FEATURES.md](docs/FEATURES.md#when-is-a-feature-done). For the image converter, also check the HEIC rules in ARCHITECTURE.md. In your report, say what you tested, in which browser, and what you did not test. Leave the "compared by eye" item for the author to confirm.

## From Author
- Dont use any paid sources/engines. Explore free alternative yet give outstanding quality
- Local host only, no hosting. Do not deploy the app or add hosting settings
- Computers only, no phones or tablets
- React and Next.js, frontend only, no backend
