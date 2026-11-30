const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./csv-core.js');

test('keeps leading zeros, long numbers, dates and sci-notation as exact text', () => {
  const rows = C.parseCSV('id,phone,card,d,x\n00123,0244123456,1234567890123456789,3/4,1E5\n');
  assert.deepEqual(rows[1], ['00123', '0244123456', '1234567890123456789', '3/4', '1E5']);
});

test('handles quoted fields, escaped quotes and embedded newlines', () => {
  const rows = C.parseCSV('a,b\n"x, y","he said ""hi"""\n"line1\nline2",z\n');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'he said "hi"'], ['line1\nline2', 'z']]);
});

test('handles CRLF, CR and a missing final newline', () => {
  assert.deepEqual(C.parseCSV('a,b\r\n1,2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(C.parseCSV('a,b\r1,2\r'), [['a', 'b'], ['1', '2']]);
});

test('strips a UTF-8 BOM', () => {
  assert.deepEqual(C.parseCSV('﻿a,b\n1,2\n')[0], ['a', 'b']);
});

test('keeps empty fields and trailing delimiters', () => {
  assert.deepEqual(C.parseCSV('a,,c\n,,\n'), [['a', '', 'c'], ['', '', '']]);
});

test('detects delimiters', () => {
  assert.equal(C.detectDelimiter('a;b;c\n1;2;3\n'), ';');
  assert.equal(C.detectDelimiter('a\tb\n1\t2\n'), '\t');
  assert.equal(C.detectDelimiter('a|b|c\n1|2|3\n'), '|');
  assert.equal(C.detectDelimiter('a,b,c\n1,2,3\n'), ',');
  assert.equal(C.detectDelimiter('single\nvalue\n'), ',');
});

test('normalize pads ragged rows', () => {
  assert.deepEqual(C.normalize([['a', 'b', 'c'], ['1']]), [['a', 'b', 'c'], ['1', '', '']]);
});

test('serialize quotes only when needed and supports BOM', () => {
  const out = C.serializeCSV([['a', 'b,c', 'd"e', 'f\ng']], { eol: '\n', bom: true });
  assert.equal(out, '﻿a,"b,c","d""e","f\ng"\n');
});

test('round trip preserves every value exactly', () => {
  const rows = [['id', 'note'], ['00123', 'a, "b"\nc'], ['', ' spaced ']];
  const back = C.parseCSV(C.serializeCSV(rows, { delimiter: ';' }), ';');
  assert.deepEqual(back, rows);
});

test('buildView filters case-insensitively across all cells, skipping the header', () => {
  const rows = [['n', 'v'], ['Apple', '1'], ['pear', '2'], ['grape', 'APPLE']];
  assert.deepEqual(C.buildView(rows, 1, 'apple'), [1, 3]);
  assert.deepEqual(C.buildView(rows, 1, ''), [1, 2, 3]);
});

test('normRange orders anchor and focus', () => {
  assert.deepEqual(C.normRange({ ar: 5, ac: 3, fr: 1, fc: 0 }), { r0: 1, r1: 5, c0: 0, c1: 3 });
});

test('parseClipboard: single values are literal, multi-cell text is TSV', () => {
  assert.deepEqual(C.parseClipboard(''), []);
  assert.deepEqual(C.parseClipboard('"quoted, 00123'), [['"quoted, 00123']]);
  assert.deepEqual(C.parseClipboard('a\tb\r\n1\t2\r\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(C.parseClipboard('x\r\n'), [['x']]);
  assert.deepEqual(C.parseClipboard('"multi\nline"\tz\n'), [['multi\nline', 'z']]);
});

test('rangeToTSV copies the selected block in view order', () => {
  const rows = [['h1', 'h2', 'h3'], ['a', 'b', 'c'], ['d', 'e\tf', 'g']];
  const view = [2, 1];
  assert.equal(C.rangeToTSV(rows, view, { r0: 0, r1: 1, c0: 1, c1: 2 }), '"e\tf"\tg\r\nb\tc\r\n');
});

test('pasteGrid replaces cells and round-trips through undo', () => {
  const rows = [['h1', 'h2'], ['a', 'b'], ['c', 'd']];
  const view = [1, 2];
  const { rec, range } = C.pasteGrid(rows, view, { r0: 0, r1: 0, c0: 0, c1: 0 }, [['x', 'y'], ['00123', '']]);
  assert.deepEqual(rows, [['h1', 'h2'], ['x', 'y'], ['00123', '']]);
  assert.deepEqual(range, { r0: 0, r1: 1, c0: 0, c1: 1 });
  C.applyUndo(rows, rec);
  assert.deepEqual(rows, [['h1', 'h2'], ['a', 'b'], ['c', 'd']]);
});

test('pasteGrid grows rows and columns when pasting past the edge, undo shrinks back', () => {
  const rows = [['h1', 'h2'], ['a', 'b']];
  const view = [1];
  const { rec, range } = C.pasteGrid(rows, view, { r0: 0, r1: 0, c0: 1, c1: 1 }, [['1', '2'], ['3']]);
  assert.deepEqual(rows, [['h1', 'h2', ''], ['a', '1', '2'], ['', '3', '']]);
  assert.deepEqual(view, [1, 2]);
  assert.deepEqual(range, { r0: 0, r1: 1, c0: 1, c1: 2 });
  C.applyUndo(rows, rec);
  assert.deepEqual(rows, [['h1', 'h2'], ['a', 'b']]);
});

test('pasteGrid fills the whole selection with a single value', () => {
  const rows = [['a', 'b'], ['c', 'd']];
  const { range } = C.pasteGrid(rows, [0, 1], { r0: 0, r1: 1, c0: 0, c1: 1 }, [['z']]);
  assert.deepEqual(rows, [['z', 'z'], ['z', 'z']]);
  assert.deepEqual(range, { r0: 0, r1: 1, c0: 0, c1: 1 });
});

test('clearRange empties the block and undo restores it', () => {
  const rows = [['a', 'b', 'c'], ['d', 'e', 'f']];
  const rec = C.clearRange(rows, [0, 1], { r0: 0, r1: 1, c0: 1, c1: 2 });
  assert.deepEqual(rows, [['a', '', ''], ['d', '', '']]);
  assert.equal(rec.cells.length, 4);
  C.applyUndo(rows, rec);
  assert.deepEqual(rows, [['a', 'b', 'c'], ['d', 'e', 'f']]);
});

test('applyUndo restores a deleted row and removes an added row', () => {
  const rows = [['a'], ['c']];
  C.applyUndo(rows, { cells: [], deleted: { ri: 1, row: ['b'] } });
  assert.deepEqual(rows, [['a'], ['b'], ['c']]);
  rows.push(['']);
  C.applyUndo(rows, { cells: [], addedRows: 1 });
  assert.deepEqual(rows, [['a'], ['b'], ['c']]);
});

test('autoFitWidth fits the widest value plus padding, within min/max', () => {
  const measure = (s) => s.length * 10;
  assert.equal(C.autoFitWidth(['a', 'abcd', 'ab'], measure), 60);
  assert.equal(C.autoFitWidth(['', ''], measure), 40);
  assert.equal(C.autoFitWidth(['x'.repeat(500)], measure), 1000);
  assert.equal(C.autoFitWidth(['ab'], measure, { padding: 0, min: 0 }), 20);
  assert.equal(C.autoFitWidth(['ab\r\ncd'], measure, { padding: 0, min: 0 }), 50);
});

test('buildView sorts naturally without altering data, stable on ties', () => {
  const rows = [['n'], ['item10'], ['item2'], ['item2'], ['item1']];
  assert.deepEqual(C.buildView(rows, 1, '', { col: 0, dir: 'asc' }), [4, 2, 3, 1]);
  assert.deepEqual(C.buildView(rows, 1, '', { col: 0, dir: 'desc' }), [1, 2, 3, 4]);
  assert.equal(rows[1][0], 'item10');
});

test('columnSel selects whole columns across every view row, in either direction', () => {
  assert.deepEqual(C.columnSel(2, 2, 5), { ar: 0, ac: 2, fr: 4, fc: 2 });
  assert.deepEqual(C.normRange(C.columnSel(3, 1, 5)), { r0: 0, r1: 4, c0: 1, c1: 3 });
  assert.equal(C.columnSel(0, 1, 0), null);
});

test('isWholeColumns is true only when every view row is covered', () => {
  assert.equal(C.isWholeColumns(C.columnSel(0, 1, 5), 5), true);
  assert.equal(C.isWholeColumns({ ar: 4, ac: 1, fr: 0, fc: 1 }, 5), true);
  assert.equal(C.isWholeColumns({ ar: 1, ac: 0, fr: 4, fc: 0 }, 5), false);
  assert.equal(C.isWholeColumns(null, 5), false);
  assert.equal(C.isWholeColumns(C.columnSel(0, 0, 5), 0), false);
});

test('fitTargets fits every selected column when the edge belongs to a whole-column selection', () => {
  const sel = C.columnSel(3, 1, 5);
  assert.deepEqual(C.fitTargets(sel, 5, 2), [1, 2, 3]);
  assert.deepEqual(C.fitTargets(sel, 5, 0), [0]);
  assert.deepEqual(C.fitTargets({ ar: 0, ac: 1, fr: 2, fc: 3 }, 5, 2), [2]);
  assert.deepEqual(C.fitTargets(null, 5, 4), [4]);
});

const META_ST = { name: 'a.csv', delimiter: ';', hasHeader: true, sort: { col: 1, dir: 'desc' },
  colW: [80, 120], bom: false, dirty: true, savedAt: 5 };

test('session meta round-trips settings and records the chunk layout', () => {
  const meta = C.makeMeta({ ...META_ST, rows: [['x']], undo: [1], sel: {} }, 5, 2);
  assert.equal(meta.chunks, 3);
  assert.equal(meta.rows, undefined);
  assert.equal(meta.undo, undefined);
  assert.deepEqual(C.readMeta(JSON.parse(JSON.stringify(meta))), {
    ...META_ST, rowCount: 5, chunkSize: 2, chunks: 3,
  });
});

test('readMeta rejects missing, foreign-version and malformed meta', () => {
  const good = C.makeMeta(META_ST, 5, 2);
  assert.notEqual(C.readMeta(good), null);
  assert.equal(C.readMeta(undefined), null);
  assert.equal(C.readMeta({ ...good, v: 1 }), null);
  assert.equal(C.readMeta({ ...good, delimiter: 'x' }), null);
  assert.equal(C.readMeta({ ...good, rowCount: -1 }), null);
  assert.equal(C.readMeta({ ...good, chunks: 2 }), null);
});

test('rows split into chunks reassemble exactly; damaged chunks are rejected', () => {
  const rows = [['h', 'i'], ['00123', 'a'], ['2', 'b'], ['3', 'c'], ['4', 'd']];
  const meta = C.readMeta(C.makeMeta(META_ST, rows.length, 2));
  const chunks = [0, 1, 2].map((i) => C.chunkSlice(rows, i, 2));
  assert.deepEqual(chunks.map((c) => c.length), [2, 2, 1]);
  assert.deepEqual(C.assembleRows(meta, chunks), rows);
  assert.equal(C.assembleRows(meta, chunks.slice(0, 2)), null);
  assert.equal(C.assembleRows(meta, [chunks[0], chunks[1], []]), null);
  assert.equal(C.assembleRows(meta, [chunks[0], chunks[1], [['x']]]), null);
});

test('assembleRows drops stale column widths and an out-of-range sort', () => {
  const meta = C.readMeta(C.makeMeta({ ...META_ST, colW: [1, 2, 3], sort: { col: 5, dir: 'asc' } }, 1, 2));
  assert.deepEqual(C.assembleRows(meta, [[['a', 'b']]]), [['a', 'b']]);
  assert.deepEqual(meta.colW, []);
  assert.deepEqual(meta.sort, { col: null, dir: 'asc' });
});

test('dirtyChunks marks only the chunks a change touched', () => {
  const d = C.dirtyChunks({ cells: [[1, 0, 'x'], [7, 1, 'y'], [3, 0, 'z']] }, 'do', 10, false, 4);
  assert.deepEqual({ all: d.all, from: d.from, set: [...d.set].sort() }, { all: false, from: Infinity, set: [0, 1] });
  // Two rows appended at the end of 10 rows (now 10): rows 8+ changed -> chunk 2 onward.
  assert.equal(C.dirtyChunks({ cells: [], addedRows: 2 }, 'do', 10, false, 4).from, 2);
  // Undoing that append (now 8 rows): chunk 2 onward is stale.
  assert.equal(C.dirtyChunks({ cells: [], addedRows: 2 }, 'undo', 8, false, 4).from, 2);
  // Deleting or restoring row 5 shifts every row after it.
  assert.equal(C.dirtyChunks({ cells: [], deleted: { ri: 5, row: [] } }, 'do', 9, false, 4).from, 1);
  assert.equal(C.dirtyChunks({ cells: [] }, 'do', 9, true, 4).all, true);
});

test('displayWidths stretches the last column to fill the page, never shrinks, never mutates', () => {
  const colW = [100, 150, 120];
  assert.deepEqual(C.displayWidths(colW, 56, 1000), [100, 150, 694]);
  assert.deepEqual(C.displayWidths(colW, 56, 300), [100, 150, 120]);
  assert.deepEqual(C.displayWidths(colW, 56, 426), [100, 150, 120]);
  assert.deepEqual(C.displayWidths([], 56, 1000), []);
  assert.deepEqual(colW, [100, 150, 120]);
});
