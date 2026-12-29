# Zoroarks: Feature List

18 features, all running inside the browser. See [ARCHITECTURE.md](ARCHITECTURE.md) for how they work.

## Convert to PDF

| # | Feature | Input | Notes |
|---|---|---|---|
| 1 | Word to PDF | DOC, DOCX | Keeps the layout as close to the original as possible. Says which fonts were replaced |
| 2 | PowerPoint to PDF | PPT, PPTX | One slide becomes one page. Hidden slides are left out |
| 3 | Excel to PDF | XLS, XLSX | Wide sheets fit on the page, print as in Excel, or get one large page each |

In Chrome and Edge, these three tools can use the fonts of the computer, but only after the user chooses that. Files with a password are opened, except the ones locked in the old formats (DOC, PPT, XLS). Those need to be saved without a password in Microsoft Office first.

## Convert from PDF

| # | Feature | Output | Notes |
|---|---|---|---|
| 4 | PDF to Word | DOCX | Keeps text, images and tables editable where possible |
| 5 | PDF to PowerPoint | PPTX | One page becomes one slide |
| 6 | PDF to Excel | XLSX | Extracts tables, each on its own sheet or all on one |
| 7 | PDF to Markdown | MD | Keeps headings, lists and tables. Leaves out pictures |

Scanned PDFs contain no real text. The app detects this and says so first. Word and PowerPoint files can then only hold pictures of the pages. Excel and Markdown need text, so they refuse a scan. When a scanner program already put invisible words into the PDF, those words are used.

## Images

| # | Feature | Input | Output |
|---|---|---|---|
| 8 | Image converter | CR3, other RAW, HEIC, PNG, JPG | PNG, JPG |

CR3 and RAW are input only, because they hold the camera's original sensor data. HEIC is input only, because its compression is patented.

Hidden photo data (date, camera, location) is kept by default. A checkbox removes it.

Photo quality rules:

- Save as JPG by default. PNG files are much larger.
- Apply the photo's rotation once, then reset its orientation tag, so it is never turned twice.
- Colors must match the original, even when hidden photo data is removed.
- Use the full-size picture that many cameras store inside a RAW file. Develop the raw data only when there is none.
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

## Edit

| # | Feature | What it does |
|---|---|---|
| 18 | Page numbers | Add numbers, with position, size and starting number |

## Every tool should have

**Adding files**

- Drag and drop, and a button to pick files. The home page takes files too, and the tool that opens next receives them
- Several files at once, shown in a clear list where files can be removed. Remove, extract, reorder and crop open one PDF at a time, because they work on its pages. Rotate takes several only when it turns whole files
- A password prompt for locked files, with a warning that the output is not password-protected
- A warning before starting a file that is likely too large for the browser

**While it runs**

- A progress bar and a cancel button
- A warning before closing or reloading the tab, because that stops the job
- Clear error messages, shown next to the file they belong to

**Saving**

- A download button. Several results download together as one ZIP
- Clear file names, based on the original name and the tool used
- Original files left unchanged

## Build order

| Phase | What gets built | Difficulty |
|---|---|---|
| 1 | Organize tools and page numbers (9 to 15, 18) | Easy |
| 2 | Images, compress and repair (8, 16, 17) | Medium |
| 3 | PDF to Word, PowerPoint, Excel and Markdown (4 to 7) | Hard |
| 4 | Word, PowerPoint and Excel to PDF (1 to 3) | Hard |

Start with **Merge**. It creates the parts every other tool reuses: adding files, progress, cancelling and downloading.

Finish and check one phase before starting the next.

## When is a feature done?

- [ ] Works on small, large (500+ pages) and complex files
- [ ] A file that is too large gives a clear message instead of a crashed tab
- [ ] Handles damaged files without crashing
- [ ] Asks for the password of a locked file, and handles a wrong one or a cancel
- [ ] Word, PowerPoint and Excel files open correctly in Microsoft Office and LibreOffice
- [ ] PDFs open correctly in a browser and a PDF reader
- [ ] Output has been compared with the original by eye
- [ ] The page stays responsive while a job runs
- [ ] Running many jobs in a row does not slow the tab down
- [ ] Works in current Chrome, Edge and Firefox on a computer
- [ ] Works with the internet turned off, with no requests to other addresses

Extra checks for the image converter:

- [ ] Real iPhone HEIC photos open: portrait, landscape, HDR and Live Photo
- [ ] Real CR3 files open
- [ ] Rotation and colors match the original
- [ ] Hidden photo data is kept by default, and gone when the user removes it

## Not included

- **Convert:** saving as HEIC, images to PDF, HTML to PDF, PDF to images, PDF/A
- **Edit:** edit PDF, watermark, forms
- **Security and review:** protect, unlock (as its own tool), sign, redact, compare
- **Other:** OCR (reading text from scanned pages), AI summary, translate, scan to PDF, workflows
- **Platforms:** phones, tablets, public hosting, user accounts
