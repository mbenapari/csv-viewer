# Plain CSV

A browser-based CSV viewer and editor that keeps every cell as plain text. Values like `00123`, `0244123456`, `3/4` or `1E5` are never converted to numbers or dates, which Excel often does. Files are read locally and nothing is uploaded.

## Running

Open `index.html` in a browser. There is no build step and nothing to install.

## Features

- **Open** a file with *Open file*, by dropping it on the page, or by pasting CSV text (Ctrl/Cmd+V).
- **Delimiter** is detected automatically (comma, semicolon, tab or pipe) and can be changed from the toolbar.
- **First row is header** toggles whether row 1 is used as column names.
- **Search** filters to rows where any cell contains the text (case-insensitive).
- **Sort** with the **⇅** button on a column header. Click it again to reverse the order. Sorting changes only how rows are shown; the data itself is never reordered.
- **Edit** cells like a spreadsheet, **add rows**, and delete a row with the **×** that appears next to its row number when you hover over the row.
- **Download CSV** saves your edits, with an optional UTF-8 BOM so Excel opens the file with the right encoding.
- **Close** closes the file and forgets the backup copy kept in this browser.

## Surviving a refresh

The open file and your edits are backed up automatically in this browser (IndexedDB), about half a second after each change. Rows are stored in chunks of 2,000, so an edit rewrites only the chunk it touched. The full file is written once, when it is opened. If you refresh or close the tab by mistake, reopening the page brings back the file with your edits, column widths, sort, header and delimiter settings.

- The backup stays on this device and in this browser only. Nothing is uploaded.
- It is not a substitute for **Download CSV**. Clearing site data, a private window, or switching browsers loses it.
- Undo history, the search text and the current selection are not restored.
- Only one file is kept. Opening another file replaces the backup, after a confirmation if the current file has unsaved edits.
- If the browser refuses to store the backup (for example, storage is full), a message says so and the page warns before you leave with unsaved edits.

## Selecting

| Action | Result |
| --- | --- |
| Click a cell, then drag or shift-click | Select a block of cells |
| Click a row number, then drag or shift-click | Select whole rows |
| Click a column header | Select that whole column |
| Shift-click or drag across column headers | Select several whole columns |
| Ctrl/Cmd+A | Select everything |

A whole-column selection covers every row currently shown. While a search is active, that means only the matching rows. If the search matches nothing, clicking a header selects nothing.

## Column widths

- When the columns don't fill the page, the last column stretches to the right edge so there's no blank space. Its saved width doesn't change, so it shrinks back when you add columns or widen others.
- When there are more columns than fit, the grid scrolls sideways.

- Drag a column's right edge to resize it.
- Double-click a column's right edge to fit the column to its widest value. The fit checks every row, not only the rows on screen.
- **Fit several columns at once:** select whole columns, then double-click the edge of any selected column. Every selected column is fitted, as in Excel. If the column you double-click is not part of a whole-column selection, only that column is fitted.

## Keyboard

| Key | Action |
| --- | --- |
| Arrows | Move; with Shift, extend the selection; with Ctrl/Cmd, jump to the edge |
| Enter / Shift+Enter | Move down / up (commits an edit) |
| Tab / Shift+Tab | Move right / left (commits an edit) |
| Home / End | Jump to the first / last column |
| Page Up / Page Down | Move up / down by one screen |
| Typing | Replace the cell's contents |
| F2 or double-click | Edit the cell in place |
| Alt+Enter (while editing) | Insert a line break in the cell |
| Escape (while editing) | Cancel the edit |
| Delete | Clear the selected cells |
| Backspace | Clear the cell and start editing it |
| Ctrl/Cmd+C, X, V | Copy, cut and paste as tab-separated text, compatible with Excel and Google Sheets |
| Ctrl/Cmd+Z | Undo |

Pasting a single value into a multi-cell selection fills every selected cell. Pasting past the last row or column adds the rows or columns needed.

## Project layout

- `index.html`: the UI (grid rendering, mouse and keyboard handling).
- `csv-core.js`: pure helpers for parsing, serializing, filtering and sorting, selection ranges, clipboard handling, undo, auto-fit and session snapshots. It works in the browser and in Node.
- `csv-core.test.js`: tests for `csv-core.js`.

## Tests

```sh
node --test csv-core.test.js
```

Requires Node 18 or later. There are no dependencies.

## Changelog

### 2026-11-30: Grid fills the page width

- With few columns, the last column stretches so the grid spans the full page instead of leaving blank space on the right. With many columns, the grid scrolls sideways as before.
- Resizing the window re-fits the grid.
- Added `displayWidths` to `csv-core.js`, with tests.

### 2026-11-30: Faster backups for large files

- The backup now saves only the 2,000-row chunks that changed, instead of rewriting the whole file after every edit. In a test with 50,000 rows, an edit saved in 4 ms compared with about 585 ms for the full file.
- Deleting a row rewrites the chunks from that row onward, because later rows shift up. Changing the number of columns (for example, pasting past the last column) rewrites every chunk.
- Backups from the previous version are discarded once, on upgrade.
- Replaced `makeSnapshot`/`readSnapshot` with `makeMeta`, `readMeta`, `chunkSlice`, `assembleRows` and `dirtyChunks` in `csv-core.js`, with tests.

### 2026-11-30: Refresh no longer loses your work

- The open file and its edits are backed up in the browser and restored automatically after a refresh.
- Added a **Close** button to close the file and clear the backup.
- Opening a new file over one with unsaved edits now asks for confirmation.
- The "leave page?" warning now appears only when the backup could not be saved.
- Added `makeSnapshot` and `readSnapshot` to `csv-core.js`, with tests.

### 2026-11-30: Whole-column selection and multi-column auto-fit

- Clicking a column header now selects the whole column. Shift-click or drag across headers to select several columns.
- Double-clicking a column edge fits every selected column when that column is part of a whole-column selection.
- **Changed:** sorting has moved from clicking the header to the **⇅** button inside the header, because a header click now selects the column.
- Added `columnSel`, `isWholeColumns` and `fitTargets` to `csv-core.js`, with tests.
