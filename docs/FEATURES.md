# Zoroarks Desktop: Feature List

19 features, all offline. See `ARCHITECTURE.md` for the engines behind them.

## Convert to PDF

| # | Feature | Input | Notes |
|---|---|---|---|
| 1 | Word to PDF | DOC, DOCX | Uses LibreOffice. Users who have Microsoft Office can switch to it in settings |
| 2 | PowerPoint to PDF | PPT, PPTX | Same |
| 3 | Excel to PDF | XLS, XLSX | Same. Wide sheets need a "fit to page" option |

## Convert from PDF

| # | Feature | Output | Notes |
|---|---|---|---|
| 4 | PDF to Word | DOCX | Keeps text, images and tables editable where possible |
| 5 | PDF to PowerPoint | PPTX | One page becomes one slide |
| 6 | PDF to Excel | XLSX | Extracts tables |
| 7 | PDF to Markdown | MD | Keeps headings, lists and tables |

Scanned PDFs contain no real text. The app should detect this and offer OCR first.

## Images

| # | Feature | Input | Output |
|---|---|---|---|
| 8 | Image converter | CR3, other RAW, HEIC, PNG, JPG | PNG, JPG |

CR3 and RAW are input only, because they hold the camera's original sensor data. HEIC is input only, because its compression is patented.

Hidden photo data (date, camera, location) is kept by default. A checkbox removes it.

Photo quality rules:

- Save as JPG by default. PNG files are much larger.
- Apply the photo's rotation once, then reset its orientation tag, so it is never turned twice.
- Keep the color profile, even when hidden photo data is removed.
- Tell users that HDR photos may look flatter, and that Live Photos become still images.

## Organize

| # | Feature | What it does |
|---|---|---|
| 9 | Merge | Join several PDFs in a chosen order |
| 10 | Split | Split by page range, or every few pages |
| 11 | Remove pages | Delete chosen pages |
| 12 | Extract pages | Save chosen pages as a new PDF |
| 13 | Reorder pages | Drag pages into a new order |
| 14 | Rotate | Turn chosen pages or the whole file |
| 15 | Crop | Trim margins. Cropped content is hidden, not deleted |

## Optimize

| # | Feature | What it does |
|---|---|---|
| 16 | Compress | Make the file smaller, with low, medium and high levels |
| 17 | Repair | Recover what it can from a damaged PDF |
| 18 | OCR | Make scanned PDFs searchable (English) |

## Edit

| # | Feature | What it does |
|---|---|---|
| 19 | Page numbers | Add numbers, with position, size and starting number |

## Every tool should have

- Drag and drop
- Several files at once
- Progress bar and cancel button
- Choice of output folder
- Clear error messages
- Original files left unchanged
- No existing file overwritten: if a name is taken, a number is added
- A password prompt for locked PDFs, with a warning that the output is not password-protected

## Build order

| Phase | Features | Difficulty |
|---|---|---|
| 1 | 9 to 15, and 19 | Easy |
| 2 | 1 to 3, 8, and 16 to 18 | Medium |
| 3 | 4 to 7 | Hard |

Start with **Merge**. It sets up the file picker, job queue, progress bar and saving, which every other tool reuses.

Phase 1 also needs the packaged Python worker, because Crop and Page numbers use PyMuPDF. Set it up after the qpdf tools work.

## When is a feature done?

- [ ] Works on small, large (500+ pages) and complex files
- [ ] Handles damaged files without crashing
- [ ] Asks for the password of a locked PDF, and handles a wrong one or a cancel
- [ ] Output opens in Microsoft Office or a normal PDF reader
- [ ] Output has been compared with the original by eye
- [ ] Memory use stays steady on large files
- [ ] Works with the internet turned off

Extra checks for the image converter:

- [ ] Real iPhone HEIC photos open: portrait, landscape, HDR and Live Photo
- [ ] Rotation and colors match the original
- [ ] Hidden photo data is kept by default, and gone when the user removes it
- [ ] Other image types still work when pi-heif is left out

## Not included

- **Convert:** saving as HEIC, images to PDF, HTML to PDF, PDF to images, PDF/A
- **Edit:** edit PDF, watermark, forms
- **Security and review:** protect, unlock (as its own tool), sign, redact, compare
- **Other:** AI summary, translate, scan to PDF, workflows
