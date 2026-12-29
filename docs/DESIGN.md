# Zoroarks: Design

How the app looks and behaves.

Items listed under "Must include" come from [FEATURES.md](FEATURES.md), so every design needs a place for them.

## Look and feel

- **Style in a few words:** Deep green and gold, or black and white in dark mode. Thin art deco lines, calm and easy to use
- **Apps or sites to take inspiration from:** The "Green Elegant Star Line" presentation for color, line drawings and the star. Squoosh for behavior: one task on screen, done in the browser
- **Things to avoid:**
  - Christmas or church images and words
  - The presentation's script font, all-capitals labels and paper texture
  - Grids of identical rounded cards, gradients and soft grey shadows
  - Any likeness of the Pokémon Zoroark
- **Logo:** A letter Z drawn in double lines, like the title letters in the presentation. Draw it as an original SVG, not from a font file. Gold in light mode, white in dark mode. Below 24 px, use a solid Z, gold on green in both modes. In the header, the name "Zoroarks" sits beside it in Federo

**The one bold element:** the eight-point star with rays, used only in the drop area. Everything around it stays plain.

## Colors

| Use | Light mode | Dark mode |
|---|---|---|
| Background | `#2F4632` | `#000000` |
| Panel | `#263A29` | `#1A1A1A` |
| Text | `#F3EBDC` | `#FFFFFF` |
| Secondary text | `#C9D3C4` | `#BDBDBD` |
| Page titles | `#D6BA8E` | `#FFFFFF` |
| Main action | `#D6BA8E` with `#1D3022` text | `#FFFFFF` with `#000000` text |
| Line drawings | `#D6BA8E` | `#FFFFFF` |
| Field and button borders | `#8FA78F` | `#8C8C8C` |
| Success | `#9FE0B0` | `#7FE09A` |
| Warning | `#FFB066` | `#FFB054` |
| Error | `#FFB3A8` | `#FF8F85` |

- **Light mode** is deep green and gold, and opens the first time.
- **Dark mode** is black, white and grey. Only success, warning and error messages have a color.
- **Switching:** a switch in the header, labeled "Dark mode". The choice is remembered on that computer.
- PDF page previews always keep their real colors.

## Text

| Use | Font | Size | Weight |
|---|---|---|---|
| Page title | Federo | 40 px, line height 48 px | 400 |
| Section title | Glacial Indifference | 22 px, line height 28 px | 700 |
| Body | Glacial Indifference | 17 px, line height 26 px | 400 |
| Button | Glacial Indifference | 17 px, line height 24 px | 700 |
| Large button, only for adding the first files | Glacial Indifference | 22 px, line height 28 px | 700 |
| Small text | Glacial Indifference | 15 px, line height 22 px | 400 |

- Use sentence case everywhere. Keep paragraphs under 75 characters per line.
- Use Federo only for page titles and the name in the header.
- Use `system-ui` as the fallback, because file names may contain Arabic, Chinese, Tamil or other letters these fonts lack.
- Turn on `tabular-nums` for file sizes, page counts and percentages.

Fonts must be free to share, because they ship with the app. Include the Open Font License text for both.

## Spacing and shape

- **Spacing steps:** 4, 8, 12, 16, 24, 32, 48 and 72 px
- **Corner roundness:** 4 px for buttons and fields, 8 px for panels, 0 for page previews because paper has square corners
- **Borders and shadows:** 1 px borders on fields and secondary buttons. Panels stand out by color. Only a page or file being dragged has a shadow. In dark mode it also has a thin border-colored outline, because a shadow cannot be seen on black
- **Smallest window width to support:** 960 px. Below that, the options panel moves under the files, so zooming in never hides anything

## Screens

### Home

**Must include:** a place to drop or choose files, all 18 tools in their groups, and a short note that files stay on the computer.

**Layout:** Up to 1200 px wide. The title and drop area are centered, the list of tools is left-aligned.

- **Header:** logo and name on the left, theme switch on the right.
- **Top:** the title "Choose a tool", then "Your files stay on this computer."
- **Drop area:** the same as on a tool page, with "Choose files", because it takes PDFs and photos. After files are added, it shrinks to a slim bar above a panel that says "Now choose a tool below", with the first three file names and "Remove all". The tool that opens next takes the files.
- **Tools:** one wide row per group. The group name is on the left. Its tools are on the right in up to three columns, each with a line icon, a name and a short description.
- **Dividers:** a thin line between groups. All 18 tools are visible without opening a menu.

### Tool page

**Must include:** drop area with a button to pick files, file list with remove and reorder, the tool's options, and a start button.

**Layout:** One centered drop area at first. Once there are files: files on the left, a 320 px options panel on the right.

- **Empty:** the title and one sentence are centered above a frame up to 800 px wide. In the frame: the star, a large "Choose PDF files" button, 72 px high, and "or drop them here". No options yet. The image converter says "Choose photos". No buttons for Google Drive or Dropbox, because files never leave the computer.
- **With files:** the drop area shrinks to a slim bar above the list, with an "Add files" button.
- **File row:** drag handle, name, page count, size, "Move up", "Move down" and "Remove". Long names are shortened in the middle so the file ending stays visible.
- **Options panel:** the start button stays visible at the bottom. It names the action, such as "Merge PDFs", never "Submit".

### Page view

Used by remove, extract, reorder, rotate and crop.

**Must include:** page previews, selecting pages, and dragging pages into order.

**Layout:** A page grid on the left and the same 320 px options panel on the right.

- **Open file:** in tools that open one PDF at a time, the slim bar shows the file's name, page count and size, with "Open another PDF".
- **Toolbar:** stays at the top with "Select all", "Clear selection" and the number of pages selected.
- **Previews:** about 160 px wide, with the page number below.
- **Selected page:** a 3 px main action outline and a check mark in the corner. Hold Shift to choose several in a row.
- **Reorder:** each page has a move handle. A thick line shows where the page will land. For long PDFs, the options panel also takes a page and its new position as numbers. "Original order" starts over.
- **Remove:** pages chosen for removal are dimmed and labeled "Will be removed", with a cross in place of the check mark.
- **Crop:** one large page with a crop frame, and the other pages in a strip on the left. The options panel shows how much each side loses, as a percentage, and "Reset frame".

### Page numbers

- **Position:** a small drawing of a page with six places to choose from. The chosen place shows the first number.
- **Size:** small, medium or large (9, 12 or 16 pt). **First number:** a field. With several files, each one starts at this number.

### Image converter

- **File row:** shows the kind of photo, such as "CR3" or "HEIC", in place of the page count.
- **File type:** JPG (chosen at first) or PNG, with one sentence about the difference.
- **Remove hidden photo data:** a checkbox, off at first, with one sentence that names the date, camera and place.
- **HEIC photos in the list:** one more sentence says that Live Photos become still photos and bright areas can look flatter.

### Compress and repair

- **Compress:** low, medium (chosen at first) or high, with one sentence about the chosen level. The size now is shown above. Each finished file says how much smaller it is than the original.
- **Word, PowerPoint and Excel to PDF:** a checkbox, "Use fonts from this computer", unticked at first. In Firefox, one sentence takes its place, because Firefox cannot do this. Excel also has three choices for wide sheets, with one sentence about the chosen one. Each finished file names the fonts that were replaced, and warns about letters that could not be drawn.
- **Repair:** no options. A file that cannot be read shows "Damaged" in its row and can still be started, because that is what this tool is for. Each finished file says what was found: no damage, how many pages came back, or how many came back empty.

### Progress and results

**Must include:** progress for each file, a cancel button, download buttons for one file or all as a ZIP, and errors shown next to the file they belong to.

**Layout:** Replaces the file list in the same place, so files keep their order.

- **Working:** each row shows a thin progress line, a percentage and a status in words. When an engine cannot say how far it is, the seconds that have passed take the place of the percentage. "Cancel" takes the start button's place.
- **Done:** each finished row shows a check mark, the new size and "Download".
- **All done:** "Download all as ZIP" becomes the main action when there are two or more files. "Start again" sits beside it as a secondary button.
- **Failed:** the error appears inside that file's row. The other files continue and can still be downloaded.

## Messages

Every message has an icon and words. Messages about one file appear inside its row.

| Moment | Must say | Look |
|---|---|---|
| Locked file | Ask for the password. The new file will not be protected | In the file's row: lock icon, password field with a show button, and "Unlock". The protection note sits below the field in normal text |
| Scanned PDF | This file has no real text, so the result will hold pictures of the pages. Continue or cancel | In the file's row: warning icon, with "Continue" and "Cancel". Tools that need text show an error instead |
| File may be too large | It may fail in the browser. Continue or cancel | In the file's row: warning icon and file size, with "Continue" and "Cancel" |
| Engine loading | What is loading, and its progress | In the options panel, above the start button: the name of what is loading, a progress line and a percentage |
| Conversion failed | What went wrong and what to do next | In the file's row: error icon, the cause in bold, the next step in normal text, and "Try again" |
| Closing the tab during a job | The job will stop | Shown by the browser, cannot be styled |
| Crop | Hidden content is not deleted | In the options panel, always visible above the start button: info icon and normal text. It cannot be dismissed |
| Phone or tablet | Zoroarks works on computers only | Full page: logo, title and one sentence. Shown by device type, not window width, so a small or zoomed computer window still works |

## Accessibility

- Everything works with the keyboard, including reordering.
- Text is easy to read against its background.
- Color is never the only way to show meaning.
- Moving effects respect the "reduce motion" setting.
- Text has a contrast of at least 4.5 to 1. Borders of fields and buttons have at least 3 to 1.
- Keyboard focus shows as a 2 px outline in the text color, with a 2 px gap.
- To move a page, focus its move handle and press Space. Move with the arrow keys, press Space to drop, or Escape to cancel.
- Crop frame handles move with the arrow keys.
- Screen readers announce new positions, finished files and errors.
- Buttons and handles are at least 40 by 40 px.

## Movement

- **Star:** when files are dragged over the drop area, its rays grow outward over 250 ms. They shrink back if the files leave.
- **Reordering files:** the other files slide aside over 150 ms. Pages stay in place, and only the thick line moves, because sliding hundreds of pages is slow.
- **Progress lines:** move only when real progress is made.
- **Everything else:** changes instantly. Nothing animates on page load or while scrolling.
- **Reduce motion on:** the rays appear at full length and items move without sliding.
