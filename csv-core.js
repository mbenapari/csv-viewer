/* Pure CSV helpers. Every value stays a string: no type inference, ever. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CsvCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function stripBom(text) {
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  }

  function parseCSV(text, delimiter) {
    delimiter = delimiter || ',';
    text = stripBom(text);
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    const n = text.length;
    let i = 0;
    while (i < n) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQuotes = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"' && field === '') { inQuotes = true; i++; continue; }
      if (c === delimiter) { row.push(field); field = ''; i++; continue; }
      if (c === '\r' || c === '\n') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row);
        row = []; field = ''; i++; continue;
      }
      field += c; i++;
    }
    if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
    return rows;
  }

  function detectDelimiter(text) {
    const sample = stripBom(text).slice(0, 20000);
    const candidates = [',', ';', '\t', '|'];
    let best = ',';
    let bestScore = -1;
    for (const d of candidates) {
      const rows = parseCSV(sample, d).slice(0, 20);
      if (rows.length === 0) continue;
      const width = rows[0].length;
      if (width < 2) continue;
      const consistent = rows.filter((r) => r.length === width).length;
      const score = consistent * width;
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return best;
  }

  function normalize(rows) {
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    return rows.map((r) => {
      if (r.length === width) return r;
      const copy = r.slice();
      while (copy.length < width) copy.push('');
      return copy;
    });
  }

  function escapeField(value, delimiter) {
    const s = value == null ? '' : String(value);
    if (s.indexOf(delimiter) !== -1 || /["\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function serializeCSV(rows, opts) {
    opts = opts || {};
    const delimiter = opts.delimiter || ',';
    const eol = opts.eol || '\r\n';
    const body = rows
      .map((r) => r.map((v) => escapeField(v, delimiter)).join(delimiter))
      .join(eol);
    return (opts.bom ? '﻿' : '') + body + (rows.length ? eol : '');
  }

  function compareNatural(a, b) {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  }

  /* Returns row indices (>= start) matching the query in any cell, optionally sorted by a column. */
  function buildView(rows, start, query, sort) {
    const q = (query || '').toLowerCase();
    let idx = [];
    for (let i = start; i < rows.length; i++) {
      if (!q) { idx.push(i); continue; }
      const r = rows[i];
      for (let c = 0; c < r.length; c++) {
        if (r[c].toLowerCase().indexOf(q) !== -1) { idx.push(i); break; }
      }
    }
    if (sort && sort.col != null) {
      const dir = sort.dir === 'desc' ? -1 : 1;
      idx.sort((a, b) => dir * compareNatural(rows[a][sort.col] || '', rows[b][sort.col] || '') || a - b);
    }
    return idx;
  }

  /* ---- Spreadsheet-style selection, clipboard and undo ----
     A selection is {ar, ac, fr, fc}: anchor (active cell) and focus, in view coordinates
     (row = position in the view array, col = column index). */

  function normRange(sel) {
    return {
      r0: Math.min(sel.ar, sel.fr), r1: Math.max(sel.ar, sel.fr),
      c0: Math.min(sel.ac, sel.fc), c1: Math.max(sel.ac, sel.fc),
    };
  }

  /* Clipboard text from Excel/Sheets is TSV. A plain value with no tab or newline is one cell, taken literally. */
  function parseClipboard(text) {
    if (!text) return [];
    if (!/[\t\r\n]/.test(text)) return [[text]];
    return parseCSV(text, '\t');
  }

  function rangeToTSV(rows, view, rg) {
    const out = [];
    for (let v = rg.r0; v <= rg.r1; v++) out.push(rows[view[v]].slice(rg.c0, rg.c1 + 1));
    return serializeCSV(out, { delimiter: '\t', eol: '\r\n' });
  }

  function widthOf(rows) { return rows.length ? rows[0].length : 0; }

  function setCell(rows, rec, ri, c, val) {
    const old = rows[ri][c];
    if (old === val) return;
    rows[ri][c] = val;
    rec.cells.push([ri, c, old]);
  }

  /* Pastes a grid at the top-left of the range, replacing cells. A single value fills the whole range.
     Grows rows/columns as needed. Mutates rows and view; returns an undo record and the pasted range. */
  function pasteGrid(rows, view, rg, grid) {
    const rec = { cells: [], addedRows: 0, oldWidth: widthOf(rows) };
    if (!grid.length) return { rec, range: rg };
    let h = grid.length;
    let w = grid.reduce((m, r) => Math.max(m, r.length), 0);
    const single = h === 1 && w === 1;
    if (single) { h = rg.r1 - rg.r0 + 1; w = rg.c1 - rg.c0 + 1; }
    const width = Math.max(rec.oldWidth, rg.c0 + w);
    if (width > rec.oldWidth) for (const r of rows) while (r.length < width) r.push('');
    for (let i = 0; i < h; i++) {
      const v = rg.r0 + i;
      if (v >= view.length) {
        rows.push(new Array(width).fill(''));
        view.push(rows.length - 1);
        rec.addedRows++;
      }
      const ri = view[v];
      for (let j = 0; j < w; j++) {
        const val = single ? grid[0][0] : (grid[i][j] !== undefined ? grid[i][j] : '');
        setCell(rows, rec, ri, rg.c0 + j, val);
      }
    }
    return { rec, range: { r0: rg.r0, r1: rg.r0 + h - 1, c0: rg.c0, c1: rg.c0 + w - 1 } };
  }

  function clearRange(rows, view, rg) {
    const rec = { cells: [] };
    for (let v = rg.r0; v <= rg.r1; v++) {
      for (let c = rg.c0; c <= rg.c1; c++) setCell(rows, rec, view[v], c, '');
    }
    return rec;
  }

  /* Reverts one undo record. Records must be undone in reverse order of creation. */
  function applyUndo(rows, rec) {
    for (let k = rec.cells.length - 1; k >= 0; k--) {
      const [ri, c, old] = rec.cells[k];
      rows[ri][c] = old;
    }
    if (rec.addedRows) rows.splice(rows.length - rec.addedRows, rec.addedRows);
    if (rec.oldWidth != null) for (const r of rows) if (r.length > rec.oldWidth) r.length = rec.oldWidth;
    if (rec.deleted) rows.splice(rec.deleted.ri, 0, rec.deleted.row);
  }

  /* Width (px) that fits the widest value. `measure` returns a string's rendered width.
     Newlines are shown as spaces in the grid, so they are measured that way. */
  function autoFitWidth(values, measure, opts) {
    opts = opts || {};
    const pad = opts.padding != null ? opts.padding : 20;
    const min = opts.min != null ? opts.min : 40;
    const max = opts.max != null ? opts.max : 1000;
    let w = 0;
    for (const v of values) {
      if (!v) continue;
      const m = measure(String(v).replace(/[\r\n]+/g, ' '));
      if (m > w) w = m;
    }
    return Math.round(Math.min(max, Math.max(min, w + pad)));
  }

  /* Whole-column selection from column a to column b (any order), spanning every row in the view.
     Returns null when the view is empty, since there is nothing to select. */
  function columnSel(a, b, rowCount) {
    if (!rowCount) return null;
    return { ar: 0, ac: a, fr: rowCount - 1, fc: b };
  }

  /* True when the selection covers every row in the view, i.e. whole columns are selected. */
  function isWholeColumns(sel, rowCount) {
    if (!sel || !rowCount) return false;
    const rg = normRange(sel);
    return rg.r0 === 0 && rg.r1 === rowCount - 1;
  }

  /* Columns to auto-fit when column c's edge is double-clicked. Like Excel: if c is inside a whole-column
     selection, every selected column is fitted; otherwise only c. */
  function fitTargets(sel, rowCount, c) {
    if (isWholeColumns(sel, rowCount)) {
      const rg = normRange(sel);
      if (c >= rg.c0 && c <= rg.c1) {
        const out = [];
        for (let i = rg.c0; i <= rg.c1; i++) out.push(i);
        return out;
      }
    }
    return [c];
  }

  /* ---- Session snapshot: what is kept so a page refresh doesn't lose the open file and its edits.
     Rows are stored in fixed-size chunks so an edit only rewrites the chunk(s) it touched, not the whole file.
     The original file text (`raw`, needed to re-read with another delimiter) is stored once per load. ---- */
  const SNAPSHOT_VERSION = 2;
  const CHUNK_ROWS = 2000;
  const DELIMS = [',', ';', '\t', '|'];

  const chunkCount = (rowCount, size) => Math.ceil(rowCount / (size || CHUNK_ROWS));

  /* Small record describing the session; the rows live in separate chunk records. */
  function makeMeta(st, rowCount, size) {
    size = size || CHUNK_ROWS;
    return {
      v: SNAPSHOT_VERSION, name: st.name, delimiter: st.delimiter, hasHeader: st.hasHeader, sort: st.sort,
      colW: st.colW, bom: st.bom, dirty: st.dirty, savedAt: st.savedAt,
      rowCount, chunkSize: size, chunks: chunkCount(rowCount, size),
    };
  }

  /* Validates stored meta. Returns a clean copy, or null if missing, from another version, or malformed. */
  function readMeta(m) {
    if (!m || typeof m !== 'object' || m.v !== SNAPSHOT_VERSION) return null;
    if (typeof m.name !== 'string' || DELIMS.indexOf(m.delimiter) === -1) return null;
    if (!Number.isInteger(m.rowCount) || m.rowCount < 0) return null;
    if (!Number.isInteger(m.chunkSize) || m.chunkSize < 1) return null;
    if (m.chunks !== chunkCount(m.rowCount, m.chunkSize)) return null;
    return {
      name: m.name, delimiter: m.delimiter, hasHeader: m.hasHeader !== false,
      sort: m.sort && Number.isInteger(m.sort.col) && m.sort.col >= 0
        ? { col: m.sort.col, dir: m.sort.dir === 'desc' ? 'desc' : 'asc' } : { col: null, dir: 'asc' },
      colW: Array.isArray(m.colW) && m.colW.every((x) => typeof x === 'number' && x > 0) ? m.colW : [],
      bom: m.bom !== false, dirty: !!m.dirty, savedAt: typeof m.savedAt === 'number' ? m.savedAt : 0,
      rowCount: m.rowCount, chunkSize: m.chunkSize, chunks: m.chunks,
    };
  }

  /* Rows belonging to chunk i (a slice; the row arrays are shared, not copied). */
  function chunkSlice(rows, i, size) {
    size = size || CHUNK_ROWS;
    return rows.slice(i * size, (i + 1) * size);
  }

  /* Rebuilds rows from stored chunks. Returns null if anything is missing or inconsistent,
     so a damaged backup is ignored instead of restoring a corrupted file. */
  function assembleRows(meta, chunks) {
    if (!Array.isArray(chunks) || chunks.length !== meta.chunks) return null;
    const rows = [];
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      if (!Array.isArray(ch)) return null;
      const expect = Math.min(meta.chunkSize, meta.rowCount - i * meta.chunkSize);
      if (ch.length !== expect) return null;
      for (const r of ch) { if (!Array.isArray(r)) return null; rows.push(r); }
    }
    const w = widthOf(rows);
    if (!rows.every((r) => r.length === w)) return null;
    if (meta.colW.length !== w) meta.colW = [];
    if (meta.sort.col != null && meta.sort.col >= w) meta.sort = { col: null, dir: 'asc' };
    return rows;
  }

  /* Which chunks an undo record dirtied, after it was applied ('do') or reverted ('undo').
     `len` is the row count after the change; `widthChanged` whether the column count changed.
     Returns {all, from, set}: rewrite every chunk if `all`, every chunk >= `from`, and each chunk in `set`. */
  function dirtyChunks(rec, dir, len, widthChanged, size) {
    size = size || CHUNK_ROWS;
    const out = { all: !!widthChanged, from: Infinity, set: new Set() };
    if (out.all) return out;
    for (const cell of rec.cells || []) out.set.add(Math.floor(cell[0] / size));
    if (rec.addedRows) {
      const firstChanged = dir === 'do' ? len - rec.addedRows : len;
      out.from = Math.min(out.from, Math.floor(firstChanged / size));
    }
    if (rec.deleted) out.from = Math.min(out.from, Math.floor(rec.deleted.ri / size));
    return out;
  }

  /* Widths to draw, given the stored column widths, the row-number column width and the visible width.
     If the columns are narrower than the page, the last column stretches so the grid fills the page.
     If they are wider, widths are unchanged and the grid scrolls sideways. Stored widths are never changed. */
  function displayWidths(colW, rnW, avail) {
    const out = colW.slice();
    if (!out.length) return out;
    const total = rnW + out.reduce((a, b) => a + b, 0);
    if (avail > total) out[out.length - 1] += avail - total;
    return out;
  }

  return {
    displayWidths,
    CHUNK_ROWS, makeMeta, readMeta, chunkSlice, assembleRows, dirtyChunks,
    autoFitWidth, columnSel, isWholeColumns, fitTargets,
    parseCSV, detectDelimiter, normalize, serializeCSV, escapeField, compareNatural, buildView, stripBom,
    normRange, parseClipboard, rangeToTSV, pasteGrid, clearRange, applyUndo,
  };
});
