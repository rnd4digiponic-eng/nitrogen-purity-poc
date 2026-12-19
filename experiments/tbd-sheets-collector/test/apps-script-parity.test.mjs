import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { evaluateStabilityWindow } from '../src/stability-engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const codeGsPath = path.resolve(__dirname, '../apps-script/Code.gs');
const fixturePath = path.resolve(__dirname, '../fixtures/sample-measurement-purge.json');
const codeGsSource = fs.readFileSync(codeGsPath, 'utf8');
const purgeFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

function colToIndex(letters) {
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col;
}

function parseA1(a1) {
  const clean = a1.replace(/\$/g, '');
  const [startPart, endPart] = clean.split(':');
  const m1 = /^([A-Z]+)(\d+)$/.exec(startPart);
  if (!m1) throw new Error(`Invalid A1 range: ${a1}`);
  const startCol = colToIndex(m1[1]);
  const startRow = Number(m1[2]);
  if (!endPart) {
    return { startRow, startCol, numRows: 1, numCols: 1 };
  }
  const m2 = /^([A-Z]+)(\d+)$/.exec(endPart);
  const endCol = colToIndex(m2[1]);
  const endRow = Number(m2[2]);
  return {
    startRow,
    startCol,
    numRows: endRow - startRow + 1,
    numCols: endCol - startCol + 1,
  };
}

function createGasMockEnv(secret = '', locale = 'id_ID', opts = {}) {
  const scriptProps = new Map();
  if (secret) scriptProps.set('COLLECTOR_SECRET', secret);
  let lockCount = 0;
  let flushCount = 0;
  let nextSheetId = 0;
  const toasts = [];
  let lockBusy = Boolean(opts.lockBusy);

  const makeMockRichText = (text, linkUrl, style) => ({
    getText: () => text,
    getLinkUrl: () => linkUrl,
    getTextStyle: () => ({
      foregroundColor: style?.foregroundColor ?? '#000000',
      getForegroundColor() { return this.foregroundColor; },
      underline: Boolean(style?.underline),
      isUnderline() { return this.underline; },
      bold: Boolean(style?.bold),
      isBold() { return this.bold; },
    }),
  });

  class MockRange {
    constructor(sheet, r, c, nr, nc) {
      this.sheet = sheet;
      this.r = r;
      this.c = c;
      this.nr = nr;
      this.nc = nc;
    }
    setValues(grid) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.ensureSize(this.r + i, this.c + j);
          const v = grid[i]?.[j] ?? '';
          const key = `${this.r + i},${this.c + j}`;
          this.sheet.values[key] = v;
          delete this.sheet.richText[key];
        }
      }
      return this;
    }
    setValue(v) {
      return this.setValues([[v]]);
    }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          const val = this.sheet.values[`${this.r + i},${this.c + j}`];
          row.push(val === undefined ? '' : val);
        }
        out.push(row);
      }
      return out;
    }
    getValue() {
      return this.getValues()[0][0];
    }
    setFormulas(grid) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.ensureSize(this.r + i, this.c + j);
          this.sheet.formulas[`${this.r + i},${this.c + j}`] = grid[i]?.[j] ?? '';
        }
      }
      return this;
    }
    setFormula(f) {
      return this.setFormulas([[f]]);
    }
    getFormulas() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          row.push(this.sheet.formulas[`${this.r + i},${this.c + j}`] ?? '');
        }
        out.push(row);
      }
      return out;
    }
    getFormula() {
      return this.getFormulas()[0][0];
    }
    clearContent() {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          const key = `${this.r + i},${this.c + j}`;
          delete this.sheet.values[key];
          delete this.sheet.formulas[key];
          delete this.sheet.richText[key];
        }
      }
      return this;
    }
    setRichTextValues(grid) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.ensureSize(this.r + i, this.c + j);
          const key = `${this.r + i},${this.c + j}`;
          const rt = grid[i]?.[j] ?? null;
          this.sheet.richText[key] = rt;
          this.sheet.values[key] = rt && typeof rt.getText === 'function' ? rt.getText() : '';
        }
      }
      return this;
    }
    setRichTextValue(rt) {
      return this.setRichTextValues([[rt]]);
    }
    getRichTextValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          const key = `${this.r + i},${this.c + j}`;
          const stored = this.sheet.richText[key];
          if (stored) {
            row.push(stored);
          } else {
            const val = this.sheet.values[key];
            const txt = val === undefined ? '' : String(val);
            row.push(makeMockRichText(txt, null, {
              foregroundColor: this.sheet.fontColors[key] ?? '#000000',
              underline: false,
              bold: false,
            }));
          }
        }
        out.push(row);
      }
      return out;
    }
    getRichTextValue() {
      return this.getRichTextValues()[0][0];
    }
    setBackground(c) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.backgrounds[`${this.r + i},${this.c + j}`] = c;
        }
      }
      return this;
    }
    getBackgrounds() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          row.push(this.sheet.backgrounds[`${this.r + i},${this.c + j}`] ?? '#ffffff');
        }
        out.push(row);
      }
      return out;
    }
    setBackgrounds(grid) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.backgrounds[`${this.r + i},${this.c + j}`] = grid[i]?.[j] ?? '#ffffff';
        }
      }
      return this;
    }
    setFontColor(c) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.fontColors[`${this.r + i},${this.c + j}`] = c;
        }
      }
      return this;
    }
    getFontColors() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          row.push(this.sheet.fontColors[`${this.r + i},${this.c + j}`] ?? '#000000');
        }
        out.push(row);
      }
      return out;
    }
    setFontColors(grid) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.fontColors[`${this.r + i},${this.c + j}`] = grid[i]?.[j] ?? '#000000';
        }
      }
      return this;
    }
    setFontWeight(w) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.fontWeights[`${this.r + i},${this.c + j}`] = w;
        }
      }
      return this;
    }
    getFontWeights() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          row.push(this.sheet.fontWeights[`${this.r + i},${this.c + j}`] ?? 'normal');
        }
        out.push(row);
      }
      return out;
    }
    setFontWeights(grid) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.fontWeights[`${this.r + i},${this.c + j}`] = grid[i]?.[j] ?? 'normal';
        }
      }
      return this;
    }
    setFontFamily(f) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.fontFamilies[`${this.r + i},${this.c + j}`] = f;
        }
      }
      return this;
    }
    getFontFamilies() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          row.push(this.sheet.fontFamilies[`${this.r + i},${this.c + j}`] ?? 'Arial');
        }
        out.push(row);
      }
      return out;
    }
    setFontFamilies(grid) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.fontFamilies[`${this.r + i},${this.c + j}`] = grid[i]?.[j] ?? 'Arial';
        }
      }
      return this;
    }
    setFontSize(s) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.fontSizes[`${this.r + i},${this.c + j}`] = s;
        }
      }
      return this;
    }
    getFontSizes() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          row.push(this.sheet.fontSizes[`${this.r + i},${this.c + j}`] ?? 10);
        }
        out.push(row);
      }
      return out;
    }
    setFontSizes(grid) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.fontSizes[`${this.r + i},${this.c + j}`] = grid[i]?.[j] ?? 10;
        }
      }
      return this;
    }
    setHorizontalAlignment(align) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.alignments[`${this.r + i},${this.c + j}`] = align;
        }
      }
      return this;
    }
    setHorizontalAlignments(grid) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.alignments[`${this.r + i},${this.c + j}`] = grid[i]?.[j] ?? 'left';
        }
      }
      return this;
    }
    setWrap(wrap) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.wraps[`${this.r + i},${this.c + j}`] = wrap;
        }
      }
      return this;
    }
    setVerticalAlignment(val) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.vAlignments[`${this.r + i},${this.c + j}`] = val;
        }
      }
      return this;
    }
    setNote(note) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.notes[`${this.r + i},${this.c + j}`] = note;
        }
      }
      return this;
    }
    getNote() {
      return this.sheet.notes[`${this.r},${this.c}`] ?? '';
    }
    clearNote() {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          delete this.sheet.notes[`${this.r + i},${this.c + j}`];
        }
      }
      return this;
    }
    setNumberFormat() { return this; }
    merge() {
      this.sheet.merges.push({ r: this.r, c: this.c, nr: this.nr, nc: this.nc });
      return this;
    }
    breakApart() { return this; }
    getRow() { return this.r; }
  }

  class MockChartBuilder {
    constructor() { this.opts = {}; this.ranges = []; }
    setChartType(t) { this.type = t; return this; }
    addRange(r) { this.ranges.push(r); return this; }
    setMergeStrategy() { return this; }
    setNumHeaders() { return this; }
    setOption(k, v) { this.opts[k] = v; return this; }
    setPosition(r, c) { this.pos = { r, c }; return this; }
    build() { return { type: this.type, opts: this.opts, ranges: this.ranges, pos: this.pos }; }
  }

  class MockSheet {
    constructor(ss, name) {
      this.ss = ss;
      this.name = name;
      this.sheetId = nextSheetId++;
      this.maxRows = 100;
      this.maxCols = 26;
      this.values = {};
      this.formulas = {};
      this.richText = {};
      this.charts = [];
      this.hidden = false;
      this.frozenRows = 0;
      this.cfRules = [];
      this.merges = [];
      this.colWidths = {};
      this.rowHeights = {};
      this.alignments = {};
      this.vAlignments = {};
      this.notes = {};
      this.wraps = {};
      this.backgrounds = {};
      this.fontColors = {};
      this.fontWeights = {};
      this.fontFamilies = {};
      this.fontSizes = {};
      this.autoResized = false;
      this.activeRow = 1;
    }
    setActiveRow(r) { this.activeRow = r; return this; }
    getActiveRange() { return this.getRange(this.activeRow, 1, 1, 1); }
    ensureSize(r, c) {
      if (r > this.maxRows) this.maxRows = r;
      if (c > this.maxCols) this.maxCols = c;
    }
    getName() { return this.name; }
    setName(n) { this.name = n; return this; }
    getSheetId() { return this.sheetId; }
    getIndex() { return this.ss.sheets.indexOf(this) + 1; }
    getParent() { return this.ss; }
    getMaxRows() { return this.maxRows; }
    getMaxColumns() { return this.maxCols; }
    insertRowsAfter(_after, count) { this.maxRows += count; }
    insertColumnsAfter(_after, count) { this.maxCols += count; }
    deleteRows(_rowPos, count) { this.maxRows = Math.max(1, this.maxRows - count); }
    deleteColumns(_colPos, count) { this.maxCols = Math.max(1, this.maxCols - count); }
    getLastRow() {
      let max = 1;
      for (const k of Object.keys(this.values)) {
        const [r] = k.split(',').map(Number);
        if (this.values[k] !== '' && r > max) max = r;
      }
      for (const k of Object.keys(this.formulas)) {
        const [r] = k.split(',').map(Number);
        if (this.formulas[k] !== '' && r > max) max = r;
      }
      return max;
    }
    getLastColumn() {
      let max = 1;
      for (const k of Object.keys(this.values)) {
        const parts = k.split(',').map(Number);
        if (this.values[k] !== '' && parts[1] > max) max = parts[1];
      }
      return max;
    }
    clear() {
      this.values = {};
      this.formulas = {};
      this.richText = {};
      this.merges = [];
      this.alignments = {};
      this.vAlignments = {};
      this.notes = {};
      this.backgrounds = {};
      this.fontColors = {};
      this.fontWeights = {};
      this.fontFamilies = {};
      this.fontSizes = {};
    }
    hideSheet() { this.hidden = true; }
    showSheet() { this.hidden = false; }
    setFrozenRows(n) { this.frozenRows = n; }
    setRowHeights(startRow, numRows, height) {
      for (let i = 0; i < numRows; i++) {
        this.rowHeights[startRow + i] = height;
      }
    }
    setColumnWidth(col, width) { this.colWidths[col] = width; }
    getColumnWidth(col) { return this.colWidths[col] ?? 100; }
    autoResizeColumns() { this.autoResized = true; }
    setConditionalFormatRules(rules) { this.cfRules = rules; }
    getCharts() { return [...this.charts]; }
    removeChart(c) { this.charts = this.charts.filter((x) => x !== c); }
    insertChart(c) { this.charts.push(c); }
    newChart() { return new MockChartBuilder(); }
    getRange(a, b, c, d) {
      if (typeof a === 'string') {
        const p = parseA1(a);
        return new MockRange(this, p.startRow, p.startCol, p.numRows, p.numCols);
      }
      return new MockRange(this, a, b, c || 1, d || 1);
    }
    copyTo(targetSs) {
      const copy = new MockSheet(targetSs, `${this.name}_copy`);
      copy.maxRows = this.maxRows;
      copy.maxCols = this.maxCols;
      copy.values = { ...this.values };
      copy.formulas = { ...this.formulas };
      copy.richText = { ...this.richText };
      copy.charts = [...this.charts];
      copy.frozenRows = this.frozenRows;
      copy.cfRules = [...this.cfRules];
      copy.merges = [...this.merges];
      copy.colWidths = { ...this.colWidths };
      copy.rowHeights = { ...this.rowHeights };
      copy.alignments = { ...this.alignments };
      copy.vAlignments = { ...this.vAlignments };
      copy.notes = { ...this.notes };
      copy.wraps = { ...this.wraps };
      copy.backgrounds = { ...this.backgrounds };
      copy.fontColors = { ...this.fontColors };
      copy.fontWeights = { ...this.fontWeights };
      copy.fontFamilies = { ...this.fontFamilies };
      copy.fontSizes = { ...this.fontSizes };
      copy.autoResized = this.autoResized;
      targetSs.sheets.push(copy);
      return copy;
    }
  }

  const ss = {
    sheets: [],
    activeSheet: null,
    getSpreadsheetLocale() { return locale; },
    getSheets() { return this.sheets; },
    getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; },
    insertSheet(n, idx) {
      const sh = new MockSheet(this, n);
      if (typeof idx === 'number' && idx >= 0 && idx <= this.sheets.length) {
        this.sheets.splice(idx, 0, sh);
      } else {
        this.sheets.push(sh);
      }
      return sh;
    },
    setActiveSheet(s) { this.activeSheet = s; },
    getActiveSheet() { return this.activeSheet || this.sheets[0]; },
    moveActiveSheet(pos1Based) {
      const cur = this.getActiveSheet();
      const curIdx = this.sheets.indexOf(cur);
      if (curIdx < 0) return;
      this.sheets.splice(curIdx, 1);
      const targetIdx = Math.max(0, Math.min(this.sheets.length, Number(pos1Based) - 1));
      this.sheets.splice(targetIdx, 0, cur);
    },
    toast(msg, title, timeout) { toasts.push({ msg, title, timeout }); },
  };
  ss.insertSheet('Sheet1');

  class MockCfRuleBuilder {
    whenFormulaSatisfied() { return this; }
    whenTextStartsWith() { return this; }
    whenNumberGreaterThan() { return this; }
    whenTextContains() { return this; }
    whenTextEqualTo() { return this; }
    clearContent() {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          const key = `${this.r + i},${this.c + j}`;
          delete this.sheet.values[key];
          delete this.sheet.formulas[key];
          delete this.sheet.richText[key];
        }
      }
      return this;
    }
    setRichTextValues(grid) {
      for (let i = 0; i < this.nr; i++) {
        for (let j = 0; j < this.nc; j++) {
          this.sheet.ensureSize(this.r + i, this.c + j);
          const key = `${this.r + i},${this.c + j}`;
          const rt = grid[i]?.[j] ?? null;
          this.sheet.richText[key] = rt;
          this.sheet.values[key] = rt && typeof rt.getText === 'function' ? rt.getText() : '';
        }
      }
      return this;
    }
    setRichTextValue(rt) {
      return this.setRichTextValues([[rt]]);
    }
    getRichTextValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          const key = `${this.r + i},${this.c + j}`;
          const stored = this.sheet.richText[key];
          if (stored) {
            row.push(stored);
          } else {
            const val = this.sheet.values[key];
            const txt = val === undefined ? '' : String(val);
            row.push(makeMockRichText(txt, null, {
              foregroundColor: this.sheet.fontColors[key] ?? '#000000',
              underline: false,
              bold: false,
            }));
          }
        }
        out.push(row);
      }
      return out;
    }
    getRichTextValue() {
      return this.getRichTextValues()[0][0];
    }
    setBackground() { return this; }
    setFontColor() { return this; }
    setBold() { return this; }
    setRanges() { return this; }
    build() { return {}; }
  }

  const context = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      flush: () => { flushCount++; },
      newConditionalFormatRule: () => new MockCfRuleBuilder(),
      newTextStyle: () => {
        const st = { foregroundColor: '#000000', underline: false, bold: false };
        return {
          setForegroundColor(c) { st.foregroundColor = c; return this; },
          setUnderline(u) { st.underline = Boolean(u); return this; },
          setBold(b) { st.bold = Boolean(b); return this; },
          build() { return { ...st }; },
        };
      },
      newRichTextValue: () => {
        let text = '';
        let linkUrl = null;
        let style = { foregroundColor: '#000000', underline: false, bold: false };
        return {
          setText(t) { text = String(t ?? ''); return this; },
          setLinkUrl(u) { linkUrl = u ? String(u) : null; return this; },
          setTextStyle(a, _b, c) {
            const st = c || a;
            if (st) style = { ...st };
            return this;
          },
          build() { return makeMockRichText(text, linkUrl, style); },
        };
      },
      getUi: () => ({
        _lastSidebarHtml: null,
        createMenu: () => ({
          addItem() { return this; },
          addSeparator() { return this; },
          addToUi() {},
        }),
        showSidebar(out) {
          context.SpreadsheetApp._lastSidebarHtml = out.getContent();
        },
        showModalDialog(out, title) {
          context.SpreadsheetApp._lastModalHtml = out.getContent();
          context.SpreadsheetApp._lastModalTitle = title;
          context.SpreadsheetApp._lastModalWidth = out._width || null;
          context.SpreadsheetApp._lastModalHeight = out._height || null;
        },
      }),
    },
    HtmlService: {
      createHtmlOutput: (html) => ({
        _html: html,
        _width: null,
        _height: null,
        setTitle() { return this; },
        setWidth(w) { this._width = w; return this; },
        setHeight(h) { this._height = h; return this; },
        getContent() { return this._html; },
      }),
    },
    Charts: {
      ChartType: { LINE: 'LINE', COMBO: 'COMBO' },
      ChartMergeStrategy: { MERGE_COLUMNS: 'MERGE_COLUMNS' },
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => {
          if (lockBusy) return false;
          lockCount++;
          return true;
        },
        waitLock: () => { lockCount++; },
        releaseLock: () => { lockCount--; },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => scriptProps.get(k) ?? null,
        setProperty: (k, v) => { scriptProps.set(k, String(v)); },
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (txt) => ({
        _txt: txt,
        setMimeType() { return this; },
        getContent() { return this._txt; },
      }),
    },
    console,
    Date,
    Math,
  };

  vm.runInNewContext(codeGsSource, context, { filename: 'Code.gs' });
  return {
    context,
    ss,
    getLockCount: () => lockCount,
    getFlushCount: () => flushCount,
    resetFlushCount: () => { flushCount = 0; },
    setLockBusy: (v) => { lockBusy = Boolean(v); },
    toasts,
  };
}

test('Code.gs setupWorkbook membangun _TEMPLATE_TBD (locale id_ID `;` & en_US `,`, STDEVP/OFFSET tanpa #N/A, 4 kurva) dan Matriks_TBD (P0-P6)', () => {
  const { context, ss } = createGasMockEnv('', 'id_ID');
  const setupRes = context.setupWorkbook();
  assert.equal(setupRes.ok, true);

  const tpl = ss.getSheetByName('_TEMPLATE_TBD');
  assert.ok(tpl);
  assert.equal(tpl.hidden, true);
  assert.equal(tpl.frozenRows, 0);
  assert.equal(tpl.autoResized, true);
  assert.equal(tpl.wraps['1,11'], true); // K1 dibungkus agar kolom K tidak melar
  assert.equal(tpl.alignments['10,11'], 'center'); // K10 rata tengah
  assert.ok(tpl.getColumnWidth(11) >= 110 && tpl.getColumnWidth(11) <= 145);
  assert.ok(tpl.merges.some((m) => m.r === 8 && m.c === 1 && m.nr === 1 && m.nc === 7)); // A8:G8
  assert.ok(tpl.merges.some((m) => m.r === 5 && m.c === 12 && m.nr === 1 && m.nc === 7)); // L5:R5
  assert.ok(tpl.merges.some((m) => m.r === 6 && m.c === 12 && m.nr === 1 && m.nc === 7)); // L6:R6
  assert.equal(tpl.charts.length, 4);

  // Verifikasi header 13 kolom fokus (A..M) + 5 seri grafik (N..R) + S
  assert.equal(tpl.getRange('F6').getValue(), '|N2 Lock − Tunak| (%)');
  const headers = tpl.getRange(9, 1, 1, 19).getValues()[0];
  assert.deepEqual(headers.slice(0, 13), [
    'idx', 't_s', 'o2_raw', 'o2_cal', 'win_mean', 'win_range', 'win_stddev',
    'win_abs_slope', 'cek_R_SD_SL', 'win_pass', 'stable_ms', 'n2_window', 'lock_flag',
  ]);
  assert.deepEqual(headers.slice(13, 18), [
    'titik_lock_o2', 'batas_range', 'batas_stddev', 'batas_slope', 'target_stable_ms',
  ]);

  // Verifikasi rumus baris 19 (kolom D..R) pada locale id_ID: pemisah `;`, tanpa `,` di dalam argumen, wajib STDEVP
  const row19 = tpl.getRange(19, 4, 1, 15).getFormulas()[0];
  row19.forEach((f) => {
    assert.doesNotMatch(f, /,/, `Formula id_ID tidak boleh memakai koma: ${f}`);
  });
  assert.match(row19[0], /\*\$B\$6/);                    // D: o2_cal
  assert.match(row19[1], /AVERAGE\(OFFSET\(D19;/);       // E: win_mean
  assert.match(row19[2], /MAX\(OFFSET.*-MIN\(OFFSET/);   // F: win_range
  assert.match(row19[3], /STDEVP\(OFFSET\(D19;/);        // G: win_stddev populasi
  assert.doesNotMatch(row19[3], /STDEV\.S|STDEV\(/);    // DILARANG STDEV.S / STDEV(
  assert.match(row19[4], /ABS\(SLOPE\(OFFSET\(D19;/);    // H: abs(slope)
  assert.match(row19[6], /^=IF\(A19="";"";IF\(A19<\$B\$1;FALSE;/); // J: kosong di baris kosong, FALSE jika < N
  assert.match(row19[7], /ROUND\(K18\+\(B19-B18\)\*1000;0\)/); // K: stable_ms
  assert.match(row19[8], /100-E19-\$D\$1/);             // L: unclamped N2
  assert.match(row19[9], /COUNTIF\(\$M\$10:M18;"LOCK \(\*"\)=0/); // M: mulai M10, tidak menyentuh header M9 ("lock_flag")
  assert.doesNotMatch(row19[9], /\$M\$9/);
  assert.match(row19[9], /FIXED\(L19;3\)/);              // M: lock_flag locale-safe
  assert.match(row19[10], /^=IF\(A19="";"";IF\(LEFT\(M19;4\)="LOCK";D19;""\)\)$/); // N: titik_lock_o2 kosong saat belum LOCK
  for (let i = 10; i <= 14; i++) {
    assert.doesNotMatch(row19[i], /NA\(\)/);
  }

  const gFormulas = tpl.getRange(1, 7, 6, 1).getFormulas().flat();
  const lFormulas = tpl.getRange(2, 12, 3, 3).getFormulas().flat();
  const i6Formula = tpl.getRange('I6').getFormulas()[0][0];
  [...gFormulas, ...lFormulas, i6Formula].forEach((f) => {
    assert.doesNotMatch(f, /,/, `Formula ringkasan id_ID tidak boleh memakai koma: ${f}`);
  });
  assert.match(lFormulas.join(' '), /95\/100/);
  assert.match(lFormulas.join(' '), /\*5\/2/);

  const matrix = ss.getSheetByName('Matriks_TBD');
  assert.ok(matrix);
  assert.equal(matrix.getRange('A13').getValue(), 'measurement.default_timeout_ms');
  assert.equal(matrix.getRange('C13').getValue(), 120000);
  assert.equal(matrix.getRange('D13').getValue(), 120000);
  const presetCodes = matrix.getRange('A18:A24').getValues().flat();
  assert.deepEqual(presetCodes, ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6']);
  assert.equal(matrix.getRange('A16').getValue(), 'Kode');
  assert.equal(matrix.getRange('H16').getValue(), 'Batas Waktu (ms)');
  assert.equal(matrix.getRange('K16').getValue(), '|N2 Lock − Tunak| (%)');
  assert.match(matrix.getRange('H16').getNote(), /BATAS WAKTU \/ TIMEOUT/);
  assert.match(matrix.getRange('I16').getNote(), /LULUS UJI NORMAL/);
  assert.match(matrix.getRange('J16').getNote(), /WAKTU KUNCI/);
  assert.match(matrix.getRange('K16').getNote(), /RATA-RATA \|N2 Lock − Tunak\|/);
  assert.match(matrix.getRange('L16').getNote(), /LULUS SENSOR TUA/);
  assert.match(matrix.getRange('M16').getNote(), /KESIMPULAN/);
  assert.equal(matrix.getRange('L16').getValue(), 'Lulus Sensor Tua k=1,25 (%)');
  assert.equal(matrix.getRange('M16').getValue(), 'Kesimpulan');
  assert.equal(matrix.getRange('A17').getValue(), 'ACUAN');
  assert.equal(matrix.getRange('G7').getValue(), 'Penjelasan');
  assert.match(String(matrix.getRange('A5').getValue()), /1\. REKOMENDASI FINAL/);
  assert.equal(matrix.getRange('A27').getValue(), '3. LEGENDA & ARTI ISTILAH');
  assert.match(String(matrix.getRange('A30').getValue()), /Batas Waktu \/ Timeout/);
  assert.match(String(matrix.getRange('A39').getValue()), /4\. CARA KERJA & RUMUS SIMULASI/);
  assert.equal(matrix.getRange('A40').getValue(), 'Tahap / Kolom yang Dihitung');
  assert.equal(matrix.getRange('D40').getValue(), 'Cara Kerja & Rumus Detail (Semua Level)');
  assert.equal(matrix.getRange('K40').getValue(), 'Contoh Hitungan di Data Live Anda');
  assert.match(String(matrix.getRange('A41').getValue()), /1\. Alur Simulasi/);
  assert.match(String(matrix.getRange('A47').getValue()), /7\. Cara Sistem Memilih Pemenang 5 TBD/);
  assert.match(String(matrix.getRange('A48').getValue()), /8\. Rumus Rekomendasi Batas Waktu \/ Timeout/);
  assert.match(String(matrix.getRange('K41').getValue()), /Menunggu simulasi/);
  const headerAll = matrix.getRange('A1:M48').getValues().flat().map(String).join(' ');
  assert.equal(headerAll.includes('(Semua Level)'), true);
  assert.equal(headerAll.includes('Tolak Gangguan'), false);
  assert.equal(headerAll.includes('ΔN2'), false);
  assert.equal(headerAll.includes('Akurasi Kunci'), false);
  assert.equal(headerAll.includes('Arti Tanda "-" di Tabel'), true);
  assert.equal(headerAll.includes('|N2 Lock − Tunak|'), true);
  assert.equal(matrix.alignments['17,4'], 'center');
  assert.equal(matrix.alignments['17,8'], 'center');
  assert.equal(matrix.alignments['17,9'], 'center');
  assert.equal(matrix.alignments['17,12'], 'center');
  assert.equal(matrix.vAlignments['16,12'], 'middle');
  assert.equal(matrix.vAlignments['41,1'], 'middle');
  assert.ok(matrix.getColumnWidth(8) >= 135);
  assert.ok(matrix.getColumnWidth(11) >= 175);
  assert.ok(matrix.getColumnWidth(12) >= 215);
  assert.ok(matrix.getColumnWidth(13) >= 460);
  assert.ok(matrix.rowHeights[16] >= 44);
  assert.ok(matrix.rowHeights[41] >= 72);

  // Cek locale en_US juga didukung otomatis memakai koma `,`
  const usEnv = createGasMockEnv('', 'en_US');
  usEnv.context.setupWorkbook();
  const usRow19 = usEnv.ss.getSheetByName('_TEMPLATE_TBD').getRange(19, 4, 1, 15).getFormulas()[0];
  assert.match(usRow19[3], /STDEVP\(OFFSET\(D19,/);
  assert.match(usRow19[7], /ROUND\(K18\+\(B19-B18\)\*1000,0\)/);
});

test('Code.gs repairAllTrialSheetFormulas memperbaiki tab uji lama (#ERROR!) tanpa menghilangkan data A-C & hasil ESP32', () => {
  const { context, ss } = createGasMockEnv('', 'id_ID');
  context.setupWorkbook();

  const initRes = JSON.parse(context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'init_sheet',
        hardware_id: 'fcb46756d408',
        measurement_id: '592cfa3c-4312-4b11-8465-c02c13ec739c',
        config: { ...purgeFixture.config, calibration_factor: 1.061297 },
      }),
    },
  }).getContent());

  context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'append_samples',
        sheet_name: initRes.sheet_name,
        samples: [{ idx: 1, t_s: 0, o2_raw: 19.59, pressure_mbar: 960.0 }],
      }),
    },
  });

  // Simulasikan sheet lama yang punya rumus koma yang error
  const brokenSheet = ss.getSheetByName(initRes.sheet_name);
  brokenSheet.getRange('D10').setFormula('=IF(OR(A10="",C10=""),"",C10*$B$6)');
  brokenSheet.getRange('I2').setValue(79.20919);

  const repairRes = context.repairAllTrialSheetFormulas();
  assert.equal(repairRes.ok, true);
  assert.equal(repairRes.separator, ';');
  assert.equal(repairRes.repaired_count, 1);
  assert.deepEqual([...repairRes.sheets], [initRes.sheet_name]);

  // Rumus terganti ke `;` dan data sensor + hasil ESP32 tetap utuh
  assert.equal(brokenSheet.getRange('D10').getFormulas()[0][0], '=IF(OR(A10="";C10="");"";C10*$B$6)');
  assert.equal(brokenSheet.getRange('C10').getValue(), 19.59);
  assert.equal(brokenSheet.getRange('I2').getValue(), 79.20919);
  assert.equal(brokenSheet.frozenRows, 0);
  assert.equal(brokenSheet.autoResized, true);
  assert.ok(brokenSheet.merges.some((m) => m.r === 8 && m.c === 1 && m.nr === 1 && m.nc === 7));
  assert.equal(brokenSheet.getCharts().length, 4);
});

test('Code.gs doGet/doPost alur lengkap + LockService + evaluasi JS paritas 100% dengan stability-engine.mjs', () => {
  const { context, ss, getLockCount } = createGasMockEnv('rahasia-uji');

  const health = JSON.parse(context.doGet().getContent());
  assert.equal(health.ok, true);

  // Secret salah harus ditolak namun tetap melepas lock
  const unauth = JSON.parse(context.doPost({
    postData: { contents: JSON.stringify({ action: 'init_sheet', secret: 'salah' }) },
  }).getContent());
  assert.equal(unauth.ok, false);
  assert.equal(unauth.error, 'UNAUTHORIZED_SECRET');
  assert.equal(getLockCount(), 0);

  // 1. init_sheet
  const initRes = JSON.parse(context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'init_sheet',
        secret: 'rahasia-uji',
        hardware_id: purgeFixture.hardware_id,
        measurement_id: purgeFixture.measurement_id,
        started_at: '2026-12-05T03:00:00.000Z',
        config: purgeFixture.config,
      }),
    },
  }).getContent());
  assert.equal(initRes.ok, true);
  assert.ok(initRes.sheet_name.startsWith('Uji_'));

  // 2. append_samples (sampel 1..45)
  const emitted = purgeFixture.emitted_event_count_before_close;
  const batch = purgeFixture.raw_sequence.slice(0, emitted).map((v, i) => ({
    idx: i + 1,
    t_s: i,
    o2_raw: v,
    pressure_mbar: 972.4,
  }));
  const appRes = JSON.parse(context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'append_samples',
        secret: 'rahasia-uji',
        sheet_name: initRes.sheet_name,
        samples: batch,
      }),
    },
  }).getContent());
  assert.equal(appRes.ok, true);
  assert.equal(appRes.written, emitted);

  // 3. finalize_sheet (dengan closing_sample ke-46 + pembanding ESP32)
  const finRes = JSON.parse(context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'finalize_sheet',
        secret: 'rahasia-uji',
        sheet_name: initRes.sheet_name,
        closing_sample: {
          idx: emitted + 1,
          t_s: emitted,
          o2_raw: purgeFixture.raw_sequence[emitted],
          pressure_mbar: 972.4,
        },
        closing_note: 'Sampel ke-46 direkonstruksi',
        esp32_result: {
          status: 'completed',
          ...purgeFixture.completed_summary,
        },
      }),
    },
  }).getContent());
  assert.equal(finRes.ok, true);
  assert.equal(finRes.total_samples, emitted + 1);
  assert.equal(finRes.charts_generated, 4);
  assert.equal(getLockCount(), 0);

  const testSheet = ss.getSheetByName(initRes.sheet_name);
  assert.equal(testSheet.getRange('I1').getValue(), 'completed');
  assert.equal(testSheet.getRange('I4').getValue(), emitted + 1);
  assert.equal(testSheet.getMaxRows(), 76); // Terpangkas otomatis oleh compactFinalizedTrialSheet_

  // Uji idempotency init_sheet + recovery_samples + Rekap_Pengujian otomatis
  const dupInit = JSON.parse(context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'init_sheet',
        secret: 'rahasia-uji',
        hardware_id: purgeFixture.hardware_id,
        measurement_id: purgeFixture.measurement_id,
      }),
    },
  }).getContent());
  assert.equal(dupInit.reused, true);
  assert.equal(dupInit.sheet_name, initRes.sheet_name);
  assert.ok(ss.getSheetByName('Rekap_Pengujian'));

  // Jalankan simulasi Matriks_TBD & Noise Floor di VM Apps Script
  const simulatedRows = context.runTbdMatrixSimulation();
  assert.equal(simulatedRows, 7);

  // Cek paritas persis antara evaluateStabilityWindow_ di Code.gs dan evaluateStabilityWindow di stability-engine.mjs
  const samplesFull = purgeFixture.raw_sequence.map((v, i) => ({ idx: i + 1, t_s: i, o2_raw: v }));
  const gsEval = context.evaluateStabilityWindow_(samplesFull, purgeFixture.config);
  const nodeEval = evaluateStabilityWindow(samplesFull, purgeFixture.config);
  assert.equal(gsEval.locked, nodeEval.locked);
  assert.equal(gsEval.lockInfo.idx, nodeEval.lockInfo.idx);
  assert.equal(gsEval.resetCount, nodeEval.resetCount);
  assert.ok(Math.abs(gsEval.lockInfo.n2Lock - nodeEval.lockInfo.n2Lock) < 1e-12);

  // Uji Kurva 2 zoom 0-1% pada Nitrogen murni (<2% O2) dan auto-zoom pada udara ambien (~20.8% O2)
  const chartZoomN2 = testSheet.getCharts()[1];
  assert.equal(chartZoomN2.opts.vAxis.viewWindow.max, 1.0);

  // Uji Sidebar Analisis Otomatis pada data purging N2
  ss.setActiveSheet(testSheet);
  const n2Report = context.showAnalysisSidebar();
  assert.equal(n2Report.statusText, 'LOCK BERHASIL');
  assert.equal(n2Report.isAmbientTest, false);
  assert.equal(n2Report.curveGuides.length, 4);
  assert.match(context.SpreadsheetApp._lastSidebarHtml, /Kurva 1:/);
  assert.match(context.SpreadsheetApp._lastSidebarHtml, /Kurva 4:/);

  // Uji auto-zoom Kurva 2 & deteksi udara ambien pada data ~19.6% raw (~20.8% cal)
  const ambInit = JSON.parse(context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'init_sheet',
        secret: 'rahasia-uji',
        hardware_id: 'fcb46756d408',
        measurement_id: '592cfa3c-4312-4b11-8465-c02c13ec739d',
        config: { ...purgeFixture.config, calibration_factor: 1.061297 },
      }),
    },
  }).getContent());
  const ambSamples = Array.from({ length: 21 }, (_, i) => ({
    idx: i + 1,
    t_s: i,
    o2_raw: i === 20 ? 19.67 : 19.66,
    pressure_mbar: 960.0,
  }));
  context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'finalize_sheet',
        secret: 'rahasia-uji',
        sheet_name: ambInit.sheet_name,
        closing_sample: null,
        esp32_result: { status: 'completed', nitrogen_percent_calculated: 79.12853, oxygen_calibrated_percent: 20.87147, sample_count: 21 },
      }),
    },
  });
  const ambSheet = ss.getSheetByName(ambInit.sheet_name);
  context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'append_samples',
        secret: 'rahasia-uji',
        sheet_name: ambInit.sheet_name,
        samples: ambSamples,
      }),
    },
  });
  context.autoGenerateTbdCharts(ambSheet, 21);
  const ambChartFull = ambSheet.getCharts()[0];
  assert.equal(ambChartFull.opts.series[0].color, '#2563eb');
  assert.equal(ambChartFull.opts.series[1].color, '#eab308');
  assert.equal(ambChartFull.opts.series[2].color, '#dc2626');
  const ambChartZoom = ambSheet.getCharts()[1];
  assert.equal(ambChartZoom.opts.series[0].color, '#2563eb');
  assert.equal(ambChartZoom.opts.series[1].color, '#eab308');
  assert.equal(ambChartZoom.opts.series[2].color, '#dc2626');
  assert.ok(ambChartZoom.opts.vAxis.viewWindow.min > 19.0);
  assert.ok(ambChartZoom.opts.vAxis.viewWindow.max > 20.5);
  const ambChartSpread = ambSheet.getCharts()[2];
  assert.equal(ambChartSpread.opts.series[0].color, '#dc2626');
  assert.equal(ambChartSpread.opts.series[1].color, '#eab308');
  assert.equal(ambChartSpread.opts.series[2].color, '#16a34a');
  assert.equal(ambChartSpread.opts.series[3].color, '#2563eb');
  const ambChartSlopeTimer = ambSheet.getCharts()[3];
  assert.equal(ambChartSlopeTimer.opts.series[0].color, '#2563eb');
  assert.equal(ambChartSlopeTimer.opts.series[1].color, '#eab308');
  assert.equal(ambChartSlopeTimer.opts.series[2].color, '#16a34a');
  assert.equal(ambChartSlopeTimer.opts.series[3].color, '#dc2626');
  ss.setActiveSheet(ambSheet);
  const ambReport = context.showAnalysisSidebar();
  assert.equal(ambReport.isAmbientTest, true);
  assert.match(ambReport.gasRegime, /Udara Ruangan/);
  assert.equal(ambReport.curveGuides.length, 4);
  for (const g of ambReport.curveGuides) {
    assert.ok(g.about && g.purpose && g.legend && g.goodSign && g.diagnosis);
  }
  assert.equal(ambReport.o2Summary.first, Number((19.66 * 1.061297).toFixed(4)));
  assert.equal(ambReport.o2Summary.max, Number((19.67 * 1.061297).toFixed(4)));
  assert.match(ambReport.curveGuides[0].diagnosis, /20\.8651%/);
  assert.doesNotMatch(ambReport.curveGuides[0].diagnosis, /20\.88%/);
  assert.match(context.SpreadsheetApp._lastSidebarHtml, /Tentang kurva ini:/);
  assert.match(context.SpreadsheetApp._lastSidebarHtml, /Tujuan:/);
  assert.match(context.SpreadsheetApp._lastSidebarHtml, /Warna &amp; kolom:/);
  assert.match(context.SpreadsheetApp._lastSidebarHtml, /Bagus vs bermasalah:/);
  assert.match(context.SpreadsheetApp._lastSidebarHtml, /Analisis tab ini:/);

  // Uji Mode Tab Aktif Saja pada Matriks_TBD (harus hanya mengevaluasi ambSheet, 21 sampel -> P2 & P4 terdeteksi Data Terlalu Pendek)
  ss.setActiveSheet(ambSheet);
  context.runTbdMatrixActiveSheet();
  const matrix = ss.getSheetByName('Matriks_TBD');
  assert.equal(ss.getActiveSheet().getName(), 'Matriks_TBD');
  assert.equal(matrix.autoResized, true);
  assert.ok(matrix.getColumnWidth(13) >= 320);
  assert.match(String(matrix.getRange('A3').getValue()), new RegExp('TAB AKTIF SAJA.*' + ambInit.sheet_name));
  assert.equal(matrix.getRange('A17').getValue(), 'ACUAN');
  assert.ok(typeof matrix.getRange('E17').getValue() === 'number');
  assert.match(String(matrix.getRange('M17').getValue()), /12 jendela tenang/); // hanya 12 window penuh dari ambSheet (21 - 9), bukan gabungan dengan testSheet!
  assert.match(String(matrix.getRange('M20').getValue()), /Data Terlalu Pendek/); // P2 butuh >=23 dtk
  assert.match(String(matrix.getRange('M22').getValue()), /Data Terlalu Pendek/); // P4 butuh >=24 dtk
  assert.equal(matrix.getRange('M16').getValue(), 'Kesimpulan');
  const mColValues = matrix.getRange('M16:M25').getValues().flat().map(String);
  mColValues.forEach((v) => assert.doesNotMatch(v, /Pareto/i));
  assert.match(String(matrix.getRange('M21').getValue()), /LAYAK DIPAKAI/);
  assert.match(String(matrix.getRange('M24').getValue()), /Terlalu Longgar/);
  assert.match(String(matrix.getRange('A5').getValue()), /1\. REKOMENDASI FINAL/);
  assert.equal(matrix.getRange('D8').getValue(), 10);
  assert.equal(matrix.getRange('D9').getValue(), 10000);
  assert.ok(matrix.getRange('D10').getValue() >= 0.025 && matrix.getRange('D10').getValue() < 0.10);
  assert.ok(matrix.getRange('D11').getValue() >= 0.01);
  assert.ok(matrix.getRange('D12').getValue() >= 0.0025);
  assert.equal(matrix.getRange('D13').getValue(), 40000); // maxLock ~19s -> max(24*1.25=30, 19+15=34) -> ceil 40000 ms
  assert.equal(matrix.getRange('I21').getValue(), 1); // Fraksi 0..1 agar tidak menjadi 10000% di formula bar!
  assert.equal(matrix.getRange('A27').getValue(), '3. LEGENDA & ARTI ISTILAH');

  // Uji Mode Gabungan Semua Tab pada Matriks_TBD (menggabungkan testSheet + ambSheet)
  context.runTbdMatrixSimulation();
  assert.match(String(matrix.getRange('A3').getValue()), /GABUNGAN SEMUA TAB.*2 tab/);
  assert.match(String(matrix.getRange('M17').getValue()), /27 jendela tenang/); // 15 window tenang dari testSheet + 12 window tenang dari ambSheet
});

test('Code.gs skala ratusan tab: idempotency recovery_samples & stress test 150 tab gabungan Matriks_TBD + Rekap_Pengujian', () => {
  const { context, ss } = createGasMockEnv('rahasia-uji', 'id_ID');
  context.setupWorkbook();

  // Uji pemulihan penuh via recovery_samples pada finalize_sheet meski append_samples gagal
  const recInit = JSON.parse(context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'init_sheet',
        secret: 'rahasia-uji',
        hardware_id: '489d312fa224',
        measurement_id: 'aaaaaaaa-1111-4000-8000-000000000101',
        config: { ...purgeFixture.config, calibration_factor: 1.088877 },
      }),
    },
  }).getContent());
  const recSamples = Array.from({ length: 21 }, (_, i) => ({
    idx: i + 1,
    t_s: i,
    o2_raw: 19.0,
    pressure_mbar: 960.0,
  }));
  const recFin = JSON.parse(context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'finalize_sheet',
        secret: 'rahasia-uji',
        sheet_name: recInit.sheet_name,
        measurement_id: 'aaaaaaaa-1111-4000-8000-000000000101',
        recovery_samples: recSamples,
        esp32_result: { status: 'completed', nitrogen_percent_calculated: 79.31134, oxygen_calibrated_percent: 20.68866, sample_count: 21 },
      }),
    },
  }).getContent());
  assert.equal(recFin.ok, true);
  assert.equal(recFin.total_samples, 21);

  // Simulasi workbook skala besar: 150 tab pengujian (total 150 * 25 = 3750 sampel -> 2400 steady window)
  const tpl = ss.getSheetByName('_TEMPLATE_TBD');
  const bulkEnv = createGasMockEnv('', 'id_ID');
  bulkEnv.context.setupWorkbook();
  const bulkTpl = bulkEnv.ss.getSheetByName('_TEMPLATE_TBD');
  const bulkMatrix = bulkEnv.ss.getSheetByName('Matriks_TBD');
  assert.ok(tpl && bulkMatrix);

  const sampleBlock25 = Array.from({ length: 25 }, (_, k) => [k + 1, k, 19.0 + (k % 2) * 0.01]);
  for (let i = 1; i <= 150; i++) {
    const sh = bulkTpl.copyTo(bulkEnv.ss).setName(`Uji_Stress_${String(i).padStart(3, '0')}`);
    sh.showSheet();
    sh.getRange('B6').setValue(1.088877);
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue(`bbbbbbbb-0000-4000-8000-${String(i).padStart(12, '0')}`);
    sh.getRange('D5').setValue(`2026-12-08 10:${String(i % 60).padStart(2, '0')}:00 WIB`);
    sh.getRange('I1').setValue('completed');
    sh.getRange('I2').setValue(79.31134);
    sh.getRange(10, 1, 25, 3).setValues(sampleBlock25);
  }

  const simulatedPresets = bulkEnv.context.runTbdMatrixSimulation();
  assert.equal(simulatedPresets, 7);
  assert.match(String(bulkMatrix.getRange('A3').getValue()), /total 150 tab uji/);
  assert.match(String(bulkMatrix.getRange('M17').getValue()), /2400 jendela tenang/); // 150 tab * (25 - 9 = 16 window penuh)
  assert.equal(bulkMatrix.getRange('D8').getValue(), 10);
  assert.ok(bulkMatrix.getRange('D10').getValue() >= 0.025 && bulkMatrix.getRange('D10').getValue() < 0.10);
  assert.equal(bulkMatrix.getRange('I21').getValue(), 1);
  assert.match(String(bulkMatrix.getRange('M21').getValue()), /LAYAK DIPAKAI/);

  const rekap = bulkEnv.ss.getSheetByName('Rekap_Pengujian');
  assert.ok(rekap);
  assert.equal(rekap.autoResized, true);
  assert.ok(rekap.merges.some((m) => m.r === 1 && m.c === 1 && m.nr === 1 && m.nc === 15)); // A1:O1 legenda atas
  assert.ok(rekap.merges.some((m) => m.r === 10 && m.c === 1 && m.nr === 1 && m.nc === 15)); // A10:O10 judul blok rumus
  assert.ok(rekap.merges.some((m) => m.r === 16 && m.c === 1 && m.nr === 1 && m.nc === 15)); // A16:O16 judul rekap
  assert.equal(rekap.getRange('A17').getValue(), 'Pengujian ke-');
  assert.equal(rekap.getRange('B17').getValue(), 'Nama Tab');
  assert.equal(rekap.getRange('H17').getValue(), 'Status Sheet');
  assert.equal(rekap.getRange('N17').getValue(), 'Kelas / Tag Skenario');
  assert.equal(rekap.getRange('O17').getValue(), 'Kelayakan Noise Floor');
  assert.equal(rekap.getRange('P17').getValue(), '');
  assert.ok(rekap.getColumnWidth(1) >= 115 && rekap.getColumnWidth(1) <= 145);
  assert.ok(rekap.getColumnWidth(2) >= 165);
  assert.ok(rekap.getColumnWidth(5) >= 265);
  assert.ok(rekap.getColumnWidth(9) >= 145);
  assert.ok(rekap.getColumnWidth(15) >= 205);
  assert.equal(rekap.alignments['18,1'], 'center');
  assert.equal(rekap.alignments['18,2'], 'left');
  assert.equal(rekap.alignments['18,5'], 'left');
  assert.equal(rekap.alignments['18,6'], 'right');
  assert.equal(rekap.alignments['18,13'], 'left');
  assert.equal(rekap.alignments['18,14'], 'left');
  assert.equal(rekap.alignments['18,15'], 'left');
  assert.equal(rekap.rowHeights[18], 22);
  assert.equal(rekap.wraps['18,2'], false);
  // Simulasikan sel E18 terlanjur rata kanan manual, lalu sinkronkan ulang via upsertSummaryForSheet_
  rekap.getRange('E18').setHorizontalAlignment('right');
  assert.equal(rekap.alignments['18,5'], 'right');
  bulkEnv.context.upsertSummaryForSheet_(bulkEnv.ss, bulkEnv.ss.getSheetByName('Uji_Stress_001'));
  assert.equal(rekap.alignments['18,5'], 'left');
  assert.equal(rekap.getLastRow(), 167); // 17 baris legenda+rumus+header + 150 tab uji
  assert.equal(rekap.getRange('A18').getValue(), 1);
  assert.equal(rekap.getRange('B18').getValue(), 'Uji_Stress_001');
  assert.equal(rekap.getRange('A167').getValue(), 150);
  assert.equal(rekap.getRange('B167').getValue(), 'Uji_Stress_150');

  // Hapus satu tab uji lalu bangun ulang: nomor urut di kolom A harus tetap rapat 1..149 tanpa lompat
  bulkEnv.ss.sheets = bulkEnv.ss.sheets.filter((s) => s.getName() !== 'Uji_Stress_002');
  const rebuildRes = bulkEnv.context.rebuildSummaryIndex();
  assert.equal(rebuildRes.count, 149);
  assert.equal(rekap.getLastRow(), 166);
  assert.equal(rekap.getRange('A18').getValue(), 1);
  assert.equal(rekap.getRange('B18').getValue(), 'Uji_Stress_001');
  assert.equal(rekap.getRange('A19').getValue(), 2);
  assert.equal(rekap.getRange('B19').getValue(), 'Uji_Stress_003');
  assert.equal(rekap.getRange('A166').getValue(), 149);
  assert.equal(rekap.getRange('B166').getValue(), 'Uji_Stress_150');

  // Simulasikan skema lama dengan legenda samping R1:S15 / header baris 12 (baris 3..15 tinggi 58px):
  // upsert harus otomatis migrasi bersih ke legenda+rumus atas A1:O14 (data mulai baris 18), hapus sisa P:S, dan reset tinggi baris data ke 22px
  rekap.getRange('A2').setValue('Pengujian ke-');
  rekap.getRange('R1').setValue('📖 LEGENDA OLD');
  rekap.getRange('A17').setValue(9);
  rekap.setRowHeights(3, 16, 58);
  bulkEnv.context.upsertSummaryForSheet_(bulkEnv.ss, bulkEnv.ss.getSheetByName('Uji_Stress_001'));
  assert.equal(rekap.getRange('A17').getValue(), 'Pengujian ke-');
  assert.equal(rekap.getRange('O17').getValue(), 'Kelayakan Noise Floor');
  assert.equal(rekap.getRange('P17').getValue(), '');
  assert.equal(rekap.getRange('R1').getValue(), '');
  assert.equal(rekap.rowHeights[18], 22);
  rekap.getRange('O17').setValue('');
  bulkEnv.context.upsertSummaryForSheet_(bulkEnv.ss, bulkEnv.ss.getSheetByName('Uji_Stress_001'));
  assert.equal(rekap.getRange('O17').getValue(), 'Kelayakan Noise Floor');
  assert.equal(rekap.getRange('A18').getValue(), 1);
  assert.equal(rekap.getRange('B18').getValue(), 'Uji_Stress_001');
});

test('Code.gs protokol 4 media gas (N2_0 clamped, N2_2, N2_13, O2_21) + Auto-Cal (CAL) + Kontrol Negatif (NEG) + Stress k=1.25', () => {
  const env = createGasMockEnv('', 'id_ID');
  env.context.setupWorkbook();
  const tpl = env.ss.getSheetByName('_TEMPLATE_TBD');

  const createTrialTab = (tabName, scenarioTag, samplesArr, factor = 1.04) => {
    const sh = tpl.copyTo(env.ss).setName(tabName);
    sh.showSheet();
    sh.getRange('B6').setValue(factor);
    sh.getRange('B7').setValue(scenarioTag);
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue(`cccccccc-0000-4000-8000-${String(env.ss.getSheets().length).padStart(12, '0')}`);
    sh.getRange('D5').setValue('2026-12-09 13:30:00 WIB');
    sh.getRange('D7').setValue('Flow=0.8 L/m, T=29C, P=975 mbar');
    sh.getRange('I1').setValue('completed');
    sh.getRange(10, 1, samplesArr.length, 3).setValues(samplesArr);
  };

  // Helper membuat kurva 60 sampel (transien awal 15 detik -> ekor datar 45 detik agar 25 window akhir murni tunak)
  const makeDecaySamples = (startO2, targetO2, ripple) => Array.from({ length: 60 }, (_, i) => {
    const raw = i < 15
      ? Number((targetO2 + (startO2 - targetO2) * Math.exp(-i / 3.2)).toFixed(2))
      : Number(Math.max(0, targetO2 + (i % 2 === 0 ? ripple : 0)).toFixed(2));
    return [i + 1, i, raw];
  });

  // 1. 2x Nitrogen 0 (~0% O2 clamped -> harus DIKECUALIKAN dari Noise Floor P95)
  createTrialTab('Uji_Gas_N20_01', 'POS_N2-0_COLD_F08_R01', makeDecaySamples(20.1, 0.00, 0.00));
  createTrialTab('Uji_Gas_N20_02', 'POS_N2-0_COLD_F08_R02', makeDecaySamples(19.8, 0.00, 0.00));

  // 2. 2x Nitrogen 2 (~2% O2 PSA -> MASUK NF)
  createTrialTab('Uji_Gas_N22_01', 'POS_N2-2_COLD_F08_R01', makeDecaySamples(20.0, 1.92, 0.01));
  createTrialTab('Uji_Gas_N22_02', 'POS_N2-2_COLD_F08_R02', makeDecaySamples(19.9, 1.93, 0.01));

  // 3. 2x Nitrogen 13 (~13% O2 transisi NAIK dari 0.1% -> MASUK NF)
  createTrialTab('Uji_Gas_N213_01', 'POS_N2-13_RISE_F08_R01', makeDecaySamples(0.10, 12.50, 0.01));
  createTrialTab('Uji_Gas_N213_02', 'POS_N2-13_RISE_F08_R02', makeDecaySamples(0.12, 12.51, 0.01));

  // 4. 2x Oksigen 21 (~20.8% udara kompresor transisi NAIK -> MASUK NF)
  createTrialTab('Uji_Gas_O221_01', 'POS_O2-21_RISE_F08_R01', makeDecaySamples(1.90, 20.05, 0.01));
  createTrialTab('Uji_Gas_O221_02', 'POS_O2-21_RISE_F08_R02', makeDecaySamples(1.95, 20.06, 0.01));

  // 5. 1x Auto-Calibration udara diam (~19.66% raw -> 20.95/19.66 = 1.0656, k=1.065)
  createTrialTab('Uji_Cal_Amb_01', 'CAL_O2-21_AMB_F00_R01', makeDecaySamples(19.66, 19.66, 0.01), 1.065);

  // 6. 1x Kontrol Negatif (drift pelan terus-menerus -0.012%/s selama 60 detik -> P3 harus tolak, P6 false-pass)
  const negDrift = Array.from({ length: 60 }, (_, i) => [i + 1, i, Number((5.0 - i * 0.012).toFixed(4))]);
  createTrialTab('Uji_Neg_Drift_01', 'NEG_N2-2_DRIFT_F02_R01', negDrift);

  const countPresets = env.context.runTbdMatrixSimulation();
  assert.equal(countPresets, 7);

  const matrix = env.ss.getSheetByName('Matriks_TBD');
  const rekap = env.ss.getSheetByName('Rekap_Pengujian');

  // Rekap_Pengujian: 10 baris data rapat 1..10 mulai baris 18 (di bawah legenda+rumus A1:O14)
  assert.equal(env.context.getSummaryDataLastRow_(rekap), 27);
  const rekapRows = rekap.getRange(18, 1, 10, 15).getValues();
  assert.deepEqual(rekapRows.map((r) => r[0]), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.match(String(rekapRows[0][12]), /Nitrogen Murni \(N2 100,00% \| O2 0,00%\)/);
  assert.doesNotMatch(String(rekapRows[0][12]), /\[Clamped\]/);
  assert.equal(rekapRows[0][14], 'Ekor Datar 0% (Valid POS)');
  assert.match(String(rekapRows[2][12]), /Nitrogen PSA \(N2 98,00% \| O2 2,00%\)/);
  assert.equal(rekapRows[2][14], 'MASUK NF');
  assert.match(String(rekapRows[4][12]), /Nitrogen Campuran \(N2 86,99% \| O2 13,01%\)/);
  assert.match(String(rekapRows[6][12]), /Udara Ruangan \/ O2 \(O2 20,86% \| N2 79,14%\)/);
  assert.match(String(rekapRows[8][12]), /Auto-Cal Udara/);
  assert.equal(rekapRows[9][14], 'Kontrol Negatif (Uji Tolak)');

  // Baris ACUAN (baris 17) hanya menghitung 7 tab non-nol/non-NEG (7 * 25 = 175 window akhir)
  assert.equal(matrix.getRange('A17').getValue(), 'ACUAN');
  assert.ok(matrix.getRange('E17').getValue() > 0 && matrix.getRange('E17').getValue() < 0.05);
  assert.match(String(matrix.getRange('M17').getValue()), /175 jendela tenang dari 7 uji normal \| 2 uji N2 0% & 1 uji gangguan dipisah/);

  // Rekomendasi 5 parameter TBD (D8:D12) + Batas Waktu (D13)
  const recRange = matrix.getRange('D10').getValue();
  const recStd = matrix.getRange('D11').getValue();
  const ratio = recRange / recStd;
  assert.ok(ratio >= 2.15 && ratio <= 3.05, `Rasio R/SD harus sehat 2.2..3.0, aktual=${ratio}`);
  const recTimeoutMs = matrix.getRange('D13').getValue();
  assert.ok(recTimeoutMs >= 30000 && recTimeoutMs <= 120000 && recTimeoutMs % 10000 === 0, `D13 timeout harus kelipatan 10000ms, aktual=${recTimeoutMs}`);
  const e13Val = String(matrix.getRange('E13').getValue());
  assert.match(e13Val, /^\d+ detik \(Max /, `E13 tidak boleh diawali '=' dan harus format "<N> detik (Max ...", aktual=${e13Val}`);
  for (let r = 8; r <= 13; r++) {
    const eTxt = String(matrix.getRange(r, 5).getValue());
    const gTxt = String(matrix.getRange(r, 7).getValue());
    assert.ok(!eTxt.startsWith('='), `Sel E${r} tidak boleh diawali '=' agar tidak #ERROR!: ${eTxt}`);
    assert.ok(!gTxt.startsWith('='), `Sel G${r} tidak boleh diawali '=' agar tidak #ERROR!: ${gTxt}`);
  }

  // Cakupan 4 media gas + hasil perbandingan P3 (baris 21) & REKOM (baris 25)
  assert.match(String(matrix.getRange('A3').getValue()), /CAKUPAN LENGKAP/);
  assert.equal(matrix.getRange('A16').getValue(), 'Kode');
  assert.equal(matrix.getRange('H21').getValue(), 120000);
  assert.equal(matrix.getRange('I21').getValue(), 1); // P3 Lulus Uji Normal 100% (fraksi 1.0)
  assert.equal(matrix.getRange('L21').getValue(), 1); // P3 Sensor Tua k=1.25 100% (fraksi 1.0)
  assert.match(String(matrix.getRange('M21').getValue()), /LAYAK DIPAKAI/);
  assert.equal(matrix.getRange('A25').getValue(), 'REKOM');
  assert.equal(matrix.getRange('H25').getValue(), recTimeoutMs);
  assert.equal(matrix.getRange('I25').getValue(), 1);
  assert.equal(matrix.getRange('L25').getValue(), 1);
  assert.match(String(matrix.getRange('M25').getValue()), /LAYAK DIPAKAI/);
  // Kontrol negatif P6 (baris 24) harus otomatis tertangkap di Kesimpulan sebagai Bahaya Salah Kunci
  assert.match(String(matrix.getRange('M24').getValue()), /Bahaya: Salah Kunci Saat Gangguan/);

  // Bagian 4 ("4. CARA KERJA & RUMUS SIMULASI") 8 baris harus terisi contoh angka live nyata (tidak lagi "Menunggu simulasi")
  const simLiveExamples = matrix.getRange('K41:K48').getValues().flat().map(String);
  simLiveExamples.forEach((txt, idx) => {
    assert.doesNotMatch(txt, /Menunggu simulasi/, `K${41 + idx} harus terisi angka live setelah simulasi`);
  });
  assert.match(simLiveExamples[0], /10 tab valid -> 8 POS/);
  assert.match(simLiveExamples[1], /Batas Waktu=/);
  assert.match(simLiveExamples[2], /175 jendela tenang/);
  assert.match(simLiveExamples[2], /E17 = /);
  assert.match(simLiveExamples[3], /REKOM: I = 8\/8/);
  assert.match(simLiveExamples[4], /k=1,25: L = 8\/8/);
  assert.match(simLiveExamples[5], /P6 \(Longgar\): salah kunci = 1 tab gangguan/);
  assert.match(simLiveExamples[6], /Pemenang REKOM/);
  assert.match(simLiveExamples[7], /Rekor kunci terlama REKOM/);

  // Uji eksperimen manual Kolom H: ubah P3 H21 = 20000 ms (terlalu singkat untuk tab 35s) -> P3 harus gagal oleh Batas Waktu (Timeout)!
  matrix.getRange('H21').setValue(20000);
  env.context.runTbdMatrixSimulation();
  assert.ok(matrix.getRange('I21').getValue() < 1, 'Saat H21=20000ms, kelulusan P3 wajib turun < 100%');
  assert.match(String(matrix.getRange('M21').getValue()), /Batas Waktu \(Timeout\)/);
  matrix.getRange('H21').setValue(120000);
  env.context.runTbdMatrixSimulation();
  assert.equal(matrix.getRange('I21').getValue(), 1);

  // formatActiveSheetLayout() pada Matriks_TBD TIDAK boleh menghapus angka live di K41:K48
  env.ss.setActiveSheet(matrix);
  assert.equal(env.context.formatActiveSheetLayout().ok, true);
  assert.match(String(matrix.getRange('K43').getValue()), /175 jendela tenang/);
  assert.match(String(matrix.getRange('K48').getValue()), /Rekor kunci terlama REKOM/);
  assert.doesNotMatch(String(matrix.getRange('K41').getValue()), /Menunggu simulasi/);
});

test('Code.gs anti-Lock-Storm (tryLock JSON), minim flush(), smart auto-adjust tetap aktif, & isi otomatis B7/D7', () => {
  const env = createGasMockEnv('secret-ok', 'id_ID');
  env.context.setupWorkbook();

  // 1. Saat lock sibuk, doPost mengembalikan JSON LOCK_BUSY (bukan throw HTML) & tidak memanggil releaseLock
  env.setLockBusy(true);
  const busyRes = JSON.parse(env.context.doPost({
    postData: { contents: JSON.stringify({ action: 'init_sheet', secret: 'secret-ok', measurement_id: 'm-busy' }) },
  }).getContent());
  assert.equal(busyRes.ok, false);
  assert.equal(busyRes.error, 'LOCK_BUSY');
  assert.equal(busyRes.retryable, true);
  assert.equal(env.getLockCount(), 0);
  env.setLockBusy(false);

  // 2. init_sheet: 0x flush, smart auto-adjust kolom D (UUID 36 char), dan B7/D7 terisi otomatis
  env.resetFlushCount();
  const initRes = JSON.parse(env.context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'init_sheet',
        secret: 'secret-ok',
        hardware_id: '489d312fa224',
        measurement_id: 'dddddddd-1111-4000-8000-000000000009',
        scenario_tag: 'POS_N2-2_COLD_F08_R01',
        environment_note: 'ctx=workshop-pagi',
        config: { ...purgeFixture.config, calibration_factor: 1.088877 },
      }),
    },
  }).getContent());
  assert.equal(initRes.ok, true);
  assert.equal(env.getFlushCount(), 0);
  const sh = env.ss.getSheetByName(initRes.sheet_name);
  assert.equal(sh.getRange('B7').getValue(), 'POS_N2-2_COLD_F08_R01');
  assert.equal(sh.getRange('D7').getValue(), 'ctx=workshop-pagi');
  assert.ok(sh.getColumnWidth(4) >= 280, `Kolom D harus diperlebar otomatis untuk UUID, aktual=${sh.getColumnWidth(4)}`);

  // 3. append_samples: 0x flush (fast-path O(1) capacity check)
  env.resetFlushCount();
  const appRes = JSON.parse(env.context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'append_samples',
        secret: 'secret-ok',
        sheet_name: initRes.sheet_name,
        samples: Array.from({ length: 15 }, (_, i) => ({ idx: i + 1, t_s: i, o2_raw: 1.92, pressure_mbar: 965 })),
      }),
    },
  }).getContent());
  assert.equal(appRes.ok, true);
  assert.equal(appRes.written, 15);
  assert.equal(env.getFlushCount(), 0);

  // 4. finalize_sheet: gabung recovery+closing, tetap full auto-adjust dengan MAKS 1x flush, & tidak menimpa D7 manual
  env.resetFlushCount();
  const finRes = JSON.parse(env.context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'finalize_sheet',
        secret: 'secret-ok',
        sheet_name: initRes.sheet_name,
        measurement_id: 'dddddddd-1111-4000-8000-000000000009',
        scenario_tag: 'POS_SHOULD_NOT_OVERWRITE',
        environment_note: 'T_sensor=28.5C',
        recovery_samples: Array.from({ length: 5 }, (_, i) => ({ idx: 16 + i, t_s: 15 + i, o2_raw: 1.92, pressure_mbar: 965 })),
        closing_sample: { idx: 21, t_s: 20, o2_raw: 1.92, pressure_mbar: 965 },
        esp32_result: { status: 'completed', nitrogen_percent_calculated: 97.90936, oxygen_calibrated_percent: 2.09064, sample_count: 21 },
      }),
    },
  }).getContent());
  assert.equal(finRes.ok, true);
  assert.equal(finRes.total_samples, 21);
  assert.equal(finRes.charts_generated, 4);
  assert.equal(sh.autoResized, true);
  assert.equal(env.getFlushCount(), 1, `finalize_sheet harus hemat maksimal 1x flush, aktual=${env.getFlushCount()}`);
  assert.equal(sh.getRange('B7').getValue(), 'POS_N2-2_COLD_F08_R01'); // tidak menimpa yang sudah ada
  assert.equal(sh.getRange('D7').getValue(), 'ctx=workshop-pagi');    // tidak menimpa yang sudah ada

  const rekap = env.ss.getSheetByName('Rekap_Pengujian');
  assert.equal(rekap.getRange('A18').getValue(), 1);

  // 5. ensureSystemSheets_() otomatis me-refresh _TEMPLATE_TBD jika F6 masih label lama (|ΔN2|)
  const tplSheet = env.ss.getSheetByName('_TEMPLATE_TBD');
  tplSheet.getRange('F6').setValue('|ΔN2| vs Tunak Akhir (%)');
  env.context.ensureSystemSheets_(env.ss);
  assert.equal(tplSheet.getRange('F6').getValue(), '|N2 Lock − Tunak| (%)');
  assert.equal(rekap.getRange('B18').getValue(), initRes.sheet_name);
  assert.ok(rekap.getColumnWidth(5) >= 265);
  assert.equal(env.getLockCount(), 0);
});

test('Code.gs auto-deteksi Jenis Gas sesuai nilai LOCK Sheet nyata (tanpa angka kaku 2/13/21) & klasterisasi SD per gas', () => {
  const env = createGasMockEnv('', 'id_ID');
  env.context.setupWorkbook();
  const tpl = env.ss.getSheetByName('_TEMPLATE_TBD');

  const addTab = (name, o2CalTarget, opts = {}) => {
    const sh = tpl.copyTo(env.ss).setName(name);
    sh.showSheet();
    sh.getRange('B6').setValue(1.0);
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue(`eeeeeeee-0000-4000-8000-${String(env.ss.getSheets().length).padStart(12, '0')}`);
    sh.getRange('D5').setValue('2026-12-10 10:30:00 WIB');
    sh.getRange('I1').setValue(opts.failed ? 'failed' : 'completed');
    const rows = opts.failed
      ? Array.from({ length: 20 }, (_, i) => [i + 1, i, Number((o2CalTarget + i * 0.05).toFixed(4))]) // terus naik -> tidak lock
      : Array.from({ length: 25 }, (_, i) => [i + 1, i, Number(o2CalTarget.toFixed(4))]);
    sh.getRange(10, 1, rows.length, 3).setValues(rows);
  };

  // Data aktual seperti di workshop: 20.65% O2, 7.92% O2, 3.74% & 3.72% O2, 16.51% & 16.35% O2, 0.00% O2, dan 1 belum lock
  addTab('Uji_Real_01_Air', 20.6451);
  addTab('Uji_Real_02_Mix792', 7.9205);
  addTab('Uji_Real_03_Psa374', 3.7392);
  addTab('Uji_Real_04_Psa372', 3.7229);
  addTab('Uji_Real_05_Mix1651', 16.5106);
  addTab('Uji_Real_06_Mix1635', 16.3484);
  addTab('Uji_Real_07_N2Zero', 0.0);
  addTab('Uji_Real_08_NoLock', 4.0, { failed: true });

  env.context.runTbdMatrixSimulation();
  const rekap = env.ss.getSheetByName('Rekap_Pengujian');
  const matrix = env.ss.getSheetByName('Matriks_TBD');
  const rows = rekap.getRange(18, 1, 8, 15).getValues();

  // Pastikan setiap label Jenis Gas (kolom M -> index 12) persis cocok dengan nilai LOCK Sheet (kolom J -> index 9)
  assert.equal(rows[0][12], 'Udara Ruangan / O2 (O2 20,65% | N2 79,35%)');
  assert.equal(rows[1][12], 'Nitrogen Campuran (N2 92,08% | O2 7,92%)');
  assert.equal(rows[2][12], 'Nitrogen PSA (N2 96,26% | O2 3,74%)');
  assert.equal(rows[3][12], 'Nitrogen PSA (N2 96,28% | O2 3,72%)');
  assert.equal(rows[4][12], 'Nitrogen Campuran (N2 83,49% | O2 16,51%)');
  assert.equal(rows[5][12], 'Nitrogen Campuran (N2 83,65% | O2 16,35%)');
  assert.equal(rows[6][12], 'Nitrogen Murni (N2 100,00% | O2 0,00%)');
  assert.match(String(rows[7][12]), /^Kontrol Negatif.*\[Belum Lock\]$/);
  assert.equal(rows[7][13], 'NEG (Auto: Belum Lock)');
  assert.equal(rows[7][14], 'Kontrol Negatif (Uji Tolak)');

  // Tidak boleh lagi mengandung label nominal kaku yang tidak sesuai angka lock
  rows.forEach((r) => {
    assert.doesNotMatch(String(r[12]), /~2%|~13%|~21%/);
  });

  // Tab tanpa tag sumber gas tidak diklaster otomatis sehingga variasi kadar gas PSA antar-hari tidak memicu warning palsu
  const recs = env.context.collectTrialRecordings_(env.ss);
  const posItems = recs.map((r) => env.context.classifyRecording_(r)).filter((c) => c.trialClass === 'POS');
  const p3Cfg = { window_samples: 10, min_stable_duration_ms: 10000, max_range_percent: 0.05, max_stddev_percent: 0.02, max_abs_slope_percent_per_s: 0.005 };
  const p3Eval = env.context.evaluatePresetAcrossGroups_(p3Cfg, posItems, [], []);
  assert.equal(p3Eval.repeatSd, null);
  assert.equal(matrix.getRange('I21').getValue(), 1);
  assert.match(String(matrix.getRange('M21').getValue()), /LAYAK DIPAKAI/);
  assert.ok(rekap.getColumnWidth(13) >= 265);

  // Sebaliknya, jika dua tab memang memakai tag gas sama (POS_N2-2...) tetapi hasil kuncinya berbeda > 0,12%, cek keseragaman wajib aktif!
  const tagEnv = createGasMockEnv('', 'id_ID');
  tagEnv.context.setupWorkbook();
  const tagTpl = tagEnv.ss.getSheetByName('_TEMPLATE_TBD');
  const addTaggedTab = (name, o2Val) => {
    const sh = tagTpl.copyTo(tagEnv.ss).setName(name);
    sh.showSheet();
    sh.getRange('B6').setValue(1.0);
    sh.getRange('B7').setValue(name === 'Uji_Tag_A' ? 'POS_N2-2_COLD_F01_R01' : 'POS_N2-2_COLD_F01_R02');
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue(`ffffffff-0000-4000-8000-${name === 'Uji_Tag_A' ? '000000000001' : '000000000002'}`);
    sh.getRange('D5').setValue('2026-12-10 11:00:00 WIB');
    sh.getRange('I1').setValue('completed');
    sh.getRange(10, 1, 25, 3).setValues(Array.from({ length: 25 }, (_, i) => [i + 1, i, o2Val]));
  };
  addTaggedTab('Uji_Tag_A', 2.10);
  addTaggedTab('Uji_Tag_B', 2.30);
  tagEnv.context.runTbdMatrixSimulation();
  const tagRecs = tagEnv.context.collectTrialRecordings_(tagEnv.ss);
  const tagPos = tagRecs.map((r) => tagEnv.context.classifyRecording_(r)).filter((c) => c.trialClass === 'POS');
  const tagEval = tagEnv.context.evaluatePresetAcrossGroups_(p3Cfg, tagPos, [], []);
  assert.ok(tagEval.repeatSd > 0.05, `Tag gas sama dengan selisih 0.20% wajib menghasilkan repeatSd > 0.05, aktual=${tagEval.repeatSd}`);
  assert.equal(tagEnv.context.computeMatrixVerdict_(tagEval, false, 9999, 0), '⚠ Hasil Uji Ulang di Gas Sama Berbeda > 0,05%');
  assert.equal(tagEnv.ss.getSheetByName('Matriks_TBD').getRange('M21').getValue(), '⚠ Hasil Uji Ulang di Gas Sama Berbeda > 0,05%');

  // Verifikasi Panel Legenda Ringkas & Blok Rumus di bagian atas A1:O14 (bukan R:S), tinggi baris data 22px, dan catatan hover di J17/K17/M17/O17
  assert.equal(env.context.getSummaryDataLastRow_(rekap), 25); // 17 baris legenda+rumus+header + 8 data tab
  assert.equal(rekap.getRange('R1').getValue(), '');
  assert.equal(rekap.rowHeights[3], 32);
  assert.equal(rekap.rowHeights[9], 32);
  assert.equal(rekap.rowHeights[10], 24);
  assert.equal(rekap.rowHeights[11], 42);
  assert.equal(rekap.rowHeights[14], 42);
  assert.equal(rekap.rowHeights[15], 12);
  assert.equal(rekap.rowHeights[18], 22);
  assert.equal(rekap.rowHeights[19], 22);
  assert.match(String(rekap.getRange('A1').getValue()), /LEGENDA RINGKAS & RUMUS REKAP_PENGUJIAN/);
  assert.match(String(rekap.getRange('A10').getValue()), /RUMUS PERHITUNGAN/);
  const legendText = rekap.getRange('A3:O9').getValues().map((r) => r.join(' ')).join('\n');
  assert.match(legendText, /Tunak \(Steady State\)/);
  assert.match(legendText, /Ekor \(Tail\) — 4 Jenis/);
  assert.match(legendText, /\|N2 Lock − Tunak\|/);
  assert.match(legendText, /Noise Floor \(NF\)/);
  assert.match(legendText, /Rentang: Murni & PSA/);
  assert.match(legendText, /Rentang: Campuran & Udara/);
  assert.match(legendText, /O2 <= 0,5%/);
  assert.match(legendText, /O2 > 5,0%–19,0%/);
  assert.match(legendText, /O2 > 19,0%/);
  assert.match(legendText, /Ekor Datar 0% \(Valid POS\)/);
  assert.match(legendText, /Kontrol Negatif \(Tolak \/ Switch\)/);
  assert.equal(legendText.includes('DIKECUALIKAN'), false);
  assert.match(legendText, /Reset Timer/);
  assert.match(legendText, /Jenis Gas/);
  assert.match(legendText, /\[Belum Lock\]/);

  const formulaText = rekap.getRange('A11:O14').getValues().map((r) => r.join(' ')).join('\n');
  assert.match(formulaText, /N2 Lock/);
  assert.match(formulaText, /N2 Tunak/);
  assert.match(formulaText, /\|N2 Lock − Tunak\| = \|N2 Lock − N2 Tunak\|/);
  assert.match(formulaText, /data ke-67…100/);
  assert.match(formulaText, /data ke-87…100/);
  assert.match(formulaText, /ke-76…100/);
  assert.match(formulaText, /ke-71…100/);
  assert.match(formulaText, /ke-91…100/);
  assert.match(formulaText, /Noise Floor/);
  assert.match(formulaText, /≥20–30 dtk/);
  assert.match(formulaText, /~1,6× baseline V2\.4/);
  assert.match(formulaText, /0,05%×1,6 = 0,08%/);
  assert.match(formulaText, /0,005×1,6 = 0,008 %\/dtk/);

  assert.equal(rekap.getRange('K17').getValue(), '|N2 Lock − Tunak| (%)');
  assert.ok(rekap.getColumnWidth(11) >= 175);
  assert.match(rekap.getRange('J17').getNote(), /N2 Lock/i);
  assert.match(rekap.getRange('K17').getNote(), /RUMUS \|N2 Lock − Tunak\|/);
  assert.match(rekap.getRange('K17').getNote(), /data ke-67…100/);
  assert.match(rekap.getRange('K17').getNote(), /0,05% × 1,6 = 0,08%/);
  assert.match(rekap.getRange('K17').getNote(), /0,005 × 1,6 = 0,008 %\/dtk/);
  assert.match(rekap.getRange('M17').getNote(), /ke-91…100/);
  assert.match(rekap.getRange('O17').getNote(), /ke-71…100/);

  // Tambah 1 tab baru via upsertSummaryForSheet_: WAJIB masuk baris 26 dengan tinggi 22px
  addTab('Uji_Real_09_AfterLegend', 3.75);
  env.context.upsertSummaryForSheet_(env.ss, env.ss.getSheetByName('Uji_Real_09_AfterLegend'));
  assert.equal(env.context.getSummaryDataLastRow_(rekap), 26);
  assert.equal(rekap.getRange('A26').getValue(), 9);
  assert.equal(rekap.getRange('B26').getValue(), 'Uji_Real_09_AfterLegend');
  assert.equal(rekap.getRange('M26').getValue(), 'Nitrogen PSA (N2 96,25% | O2 3,75%)');
  assert.equal(rekap.rowHeights[26], 22);

  // Verifikasi konsistensi alinea di ketiga jenis sheet (Rekap_Pengujian, Matriks_TBD, & Tab Pengujian)
  assert.equal(rekap.alignments['1,1'], 'left');
  assert.equal(rekap.alignments['2,1'], 'center');
  assert.equal(rekap.alignments['2,9'], 'center');
  assert.equal(rekap.alignments['3,1'], 'left');
  assert.equal(rekap.alignments['3,3'], 'left');
  assert.equal(rekap.alignments['3,9'], 'left');
  assert.equal(rekap.alignments['3,11'], 'left');
  assert.equal(rekap.alignments['10,1'], 'left');
  assert.equal(rekap.alignments['11,1'], 'left');
  assert.equal(rekap.alignments['11,4'], 'left');
  assert.equal(rekap.alignments['16,1'], 'left');
  assert.equal(rekap.alignments['17,1'], 'center');
  assert.equal(rekap.alignments['26,1'], 'center');
  assert.equal(rekap.alignments['26,2'], 'left');
  assert.equal(rekap.alignments['26,10'], 'right');
  assert.equal(rekap.alignments['26,13'], 'left');

  assert.equal(matrix.alignments['17,1'], 'center');  // Kode ACUAN
  assert.equal(matrix.alignments['17,2'], 'left');    // Label Batas Wajar 95%
  assert.equal(matrix.alignments['17,5'], 'right');   // E17 P95 rentang
  assert.equal(matrix.alignments['17,13'], 'left');   // M17 keterangan
  assert.equal(matrix.alignments['18,1'], 'center');  // Kode P0
  assert.equal(matrix.alignments['18,2'], 'left');    // Nama Setelan
  assert.equal(matrix.alignments['18,3'], 'right');   // Sampel N angka
  assert.equal(matrix.alignments['18,8'], 'right');   // H18 Batas Waktu ms
  assert.equal(matrix.alignments['18,13'], 'left');   // M18 Kesimpulan
  assert.equal(matrix.alignments['25,1'], 'center');  // Kode REKOM
  assert.equal(matrix.alignments['8,4'], 'right');    // Nilai Disarankan
  assert.equal(matrix.alignments['13,4'], 'right');   // D13 Rekomendasi Timeout
  assert.equal(matrix.alignments['29,1'], 'left');    // Istilah Legenda

  const trialTab = env.ss.getSheetByName('Uji_Real_01_Air');
  assert.equal(trialTab.alignments['3,4'], 'left');   // D3 hardware_id teks rata kiri
  assert.equal(trialTab.alignments['1,2'], 'right');  // B1 angka rata kanan
  assert.equal(trialTab.alignments['1,7'], 'left');   // G1 status teks rata kiri
  assert.equal(trialTab.alignments['2,7'], 'right');  // G2 angka waktu lock rata kanan
  assert.equal(trialTab.alignments['10,1'], 'center'); // A10 idx rata tengah
  assert.equal(trialTab.alignments['10,2'], 'right');  // B10 t_s angka rata kanan
  assert.equal(trialTab.alignments['10,11'], 'center'); // K10 stable_ms rata tengah
  assert.equal(trialTab.alignments['10,13'], 'center'); // M10 lock_flag rata tengah
});

test('Code.gs repairAllTrialSheetFormulas >25 tab cepat (skip rumus/chart sehat), tetap autofit penuh, & menu formatActiveSheetLayout', () => {
  const env = createGasMockEnv('', 'id_ID');
  env.context.setupWorkbook();
  const tpl = env.ss.getSheetByName('_TEMPLATE_TBD');

  const rows21 = Array.from({ length: 21 }, (_, k) => [k + 1, k, 19.0]);
  for (let i = 1; i <= 30; i++) {
    const sh = tpl.copyTo(env.ss).setName(`Uji_Bulk_${String(i).padStart(2, '0')}`);
    sh.showSheet();
    sh.getRange('B6').setValue(1.088877);
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue(`ffffffff-0000-4000-8000-${String(i).padStart(12, '0')}`);
    sh.getRange('D5').setValue('2026-12-10 13:15:00 WIB');
    sh.getRange('I1').setValue('completed');
    sh.getRange(10, 1, 21, 3).setValues(rows21);
  }

  // Simulasikan tab #1 memiliki rumus koma rusak, chart hilang, dan kolom sempat menyusut ke 65px
  const broken = env.ss.getSheetByName('Uji_Bulk_01');
  broken.getRange('D10').setFormula('=IF(OR(A10="",C10=""),"",C10*$B$6)');
  broken.charts = [];
  broken.setColumnWidth(1, 65);
  broken.setColumnWidth(3, 95);
  broken.setColumnWidth(4, 95);
  broken.setColumnWidth(6, 100);
  broken.setColumnWidth(8, 115);

  const res = env.context.repairAllTrialSheetFormulas();
  assert.equal(res.ok, true);
  assert.equal(res.repaired_count, 30);
  assert.equal(res.formulas_rewritten, 1); // Hanya 1 tab rusak yang ditulis ulang rumusnya
  assert.equal(res.charts_rebuilt, 1);     // Hanya 1 tab tanpa 4 chart yang dibangun ulang grafiknya

  assert.equal(broken.getRange('D10').getFormulas()[0][0], '=IF(OR(A10="";C10="");"";C10*$B$6)');
  assert.equal(broken.getCharts().length, 4);

  // Semua tab (>25 tab bulkMode) WAJIB tetap lebar autofit anti-potong, tidak boleh kembali menyusut ke 65px
  for (const checkName of ['Uji_Bulk_01', 'Uji_Bulk_30']) {
    const sh = env.ss.getSheetByName(checkName);
    assert.ok(sh.getColumnWidth(1) >= 235, `${checkName} col 1=${sh.getColumnWidth(1)}`);
    assert.ok(sh.getColumnWidth(3) >= 165, `${checkName} col 3=${sh.getColumnWidth(3)}`);
    assert.ok(sh.getColumnWidth(4) >= 285, `${checkName} col 4=${sh.getColumnWidth(4)}`);
    assert.ok(sh.getColumnWidth(6) >= 220, `${checkName} col 6=${sh.getColumnWidth(6)}`);
    assert.ok(sh.getColumnWidth(7) >= 155, `${checkName} col 7=${sh.getColumnWidth(7)}`);
    assert.ok(sh.getColumnWidth(8) >= 195, `${checkName} col 8=${sh.getColumnWidth(8)}`);
    assert.ok(sh.getColumnWidth(9) >= 245, `${checkName} col 9=${sh.getColumnWidth(9)}`);
    assert.ok(sh.getColumnWidth(11) >= 125 && sh.getColumnWidth(11) <= 145, `${checkName} col 11=${sh.getColumnWidth(11)}`);
  }
  assert.ok(env.toasts.length >= 2, `Harus menampilkan toast progres, aktual=${env.toasts.length}`);

  // Uji menu cepat formatActiveSheetLayout() untuk tab uji, Rekap_Pengujian (termasuk migrasi skema lama), dan Matriks_TBD
  env.ss.setActiveSheet(broken);
  assert.equal(env.context.formatActiveSheetLayout().ok, true);
  const rekapSheet = env.ss.getSheetByName('Rekap_Pengujian');
  rekapSheet.getRange('R1').setValue('LEGENDA_LAMA');
  env.ss.setActiveSheet(rekapSheet);
  assert.equal(env.context.formatActiveSheetLayout().ok, true);
  assert.equal(rekapSheet.getRange('R1').getValue(), '');
  assert.equal(rekapSheet.getRange('A17').getValue(), 'Pengujian ke-');
  const matSheet = env.ss.getSheetByName('Matriks_TBD');
  // 1) Simulasikan skema Matriks_TBD lama 18-kolom -> otomatis upgrade ke 13-kolom A-M + Baris 13 Timeout
  matSheet.getRange('A4').setValue('Kode');
  matSheet.getRange('Q4').setValue('Status Kelayakan');
  matSheet.getRange('R4').setValue('Tujuan / Catatan');
  matSheet.getRange('N4').setValue('OLD_COL');
  env.ss.setActiveSheet(matSheet);
  assert.equal(env.context.formatActiveSheetLayout().ok, true);
  assert.equal(matSheet.getRange('A13').getValue(), 'measurement.default_timeout_ms');
  assert.equal(matSheet.getRange('A16').getValue(), 'Kode');
  assert.equal(matSheet.getRange('M16').getValue(), 'Kesimpulan');
  assert.equal(matSheet.getRange('A17').getValue(), 'ACUAN');
  assert.equal(matSheet.getRange('N4').getValue(), '');
  assert.equal(matSheet.getRange('R4').getValue(), '');
  assert.equal(matSheet.getRange('A27').getValue(), '3. LEGENDA & ARTI ISTILAH');

  // 2) Simulasikan skema legacy (13-kolom lama A-M tanpa Baris 13 Timeout, M16 = 'Kesimpulan Kelayakan') -> otomatis upgrade ke skema 13-kolom Timeout!
  matSheet.getRange('A13').setValue('');
  matSheet.getRange('A16').setValue('Kode');
  matSheet.getRange('M16').setValue('Kesimpulan Kelayakan');
  assert.equal(env.context.formatActiveSheetLayout().ok, true);
  assert.equal(matSheet.getRange('A13').getValue(), 'measurement.default_timeout_ms');
  assert.equal(matSheet.getRange('A16').getValue(), 'Kode');
  assert.equal(matSheet.getRange('A17').getValue(), 'ACUAN');
  assert.equal(matSheet.getRange('M16').getValue(), 'Kesimpulan');
  assert.equal(matSheet.getRange('N16').getValue(), '');
});

test('Code.gs batas >19% O2 untuk Udara Ruangan & auto-NEG [Belum Lock] dengan guard Capture Mode & tag POS', () => {
  const env = createGasMockEnv('', 'id_ID');
  env.context.setupWorkbook();
  const tpl = env.ss.getSheetByName('_TEMPLATE_TBD');

  const addTab = (name, samplesArr, opts = {}) => {
    const sh = tpl.copyTo(env.ss).setName(name);
    sh.showSheet();
    sh.getRange('B6').setValue(1.0);
    if (opts.captureMode) {
      sh.getRange('B2').setValue(120000);
      sh.getRange('B3').setValue(0.001);
      sh.getRange('B4').setValue(0.001);
      sh.getRange('B5').setValue(0.0001);
    }
    if (opts.tag !== undefined) {
      sh.getRange('B7').setValue(opts.tag);
    }
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue(`12121212-0000-4000-8000-${String(env.ss.getSheets().length).padStart(12, '0')}`);
    sh.getRange('D5').setValue('2026-12-15 08:20:00 WIB');
    sh.getRange('I1').setValue(opts.espStatus || 'completed');
    sh.getRange(10, 1, samplesArr.length, 3).setValues(samplesArr);
  };

  // 1-3. Batas 19,0%: 18,04% & 19,00% wajib Nitrogen Campuran; 19,05% baru Udara Ruangan / O2
  addTab('Uji_Batas_1804', Array.from({ length: 25 }, (_, i) => [i + 1, i, 18.04]));
  addTab('Uji_Batas_1900', Array.from({ length: 25 }, (_, i) => [i + 1, i, 19.00]));
  addTab('Uji_Batas_1905', Array.from({ length: 25 }, (_, i) => [i + 1, i, 19.05]));

  // 4. [Belum Lock] dengan B7 kosong (selalu naik) -> otomatis NEG + dikecualikan dari NF
  addTab('Uji_Unlocked_EmptyB7', Array.from({ length: 20 }, (_, i) => [i + 1, i, Number((3.80 + i * 0.05).toFixed(4))]), {
    espStatus: 'failed',
  });

  // 5. Capture Mode positif (datar di 2,11% selama 35 detik, belum lock di 0,001/120s namun lock di P3) + B7 kosong -> tetap POS!
  addTab('Uji_Capture_Datar', Array.from({ length: 35 }, (_, i) => [i + 1, i, i % 2 === 0 ? 2.10 : 2.12]), {
    captureMode: true,
    espStatus: 'failed',
  });

  // 6. [Belum Lock] dengan tag eksplisit POS di B7 -> tetap dipaksa POS!
  addTab('Uji_Unlocked_ForcePos', Array.from({ length: 20 }, (_, i) => [i + 1, i, Number((3.80 + i * 0.05).toFixed(4))]), {
    tag: 'POS_N2-2_FORCE',
    espStatus: 'failed',
  });

  env.context.rebuildSummaryIndex();
  const rekap = env.ss.getSheetByName('Rekap_Pengujian');
  const rows = rekap.getRange(18, 1, 6, 15).getValues();

  assert.equal(rows[0][12], 'Nitrogen Campuran (N2 81,96% | O2 18,04%)');
  assert.equal(rows[1][12], 'Nitrogen Campuran (N2 81,00% | O2 19,00%)');
  assert.equal(rows[2][12], 'Udara Ruangan / O2 (O2 19,05% | N2 80,95%)');

  assert.match(String(rows[3][12]), /^Kontrol Negatif.*\[Belum Lock\]$/);
  assert.equal(rows[3][13], 'NEG (Auto: Belum Lock)');
  assert.equal(rows[3][14], 'Kontrol Negatif (Uji Tolak)');

  assert.equal(rows[4][12], 'Nitrogen PSA (N2 97,89% | O2 2,11%) [Belum Lock]');
  assert.equal(rows[4][13], 'POS');
  assert.equal(rows[4][14], 'MASUK NF');

  assert.equal(rows[5][12], 'Nitrogen PSA (N2 95,47% | O2 4,53%) [Belum Lock]');
  assert.equal(rows[5][13], 'POS: POS_N2-2_FORCE');
  assert.equal(rows[5][14], 'MASUK NF (Ekor Belum Datar)');

  // Verifikasi preservasi warna latar & font manual saat rebuildSummaryIndex (skema sama, hapus 1 tab, & migrasi skema lama row-12 -> row-17)
  rekap.getRange('A18:O18').setBackground('#00ff00').setFontColor('#112233').setFontWeight('bold').setFontFamily('Roboto').setFontSize(11);
  rekap.getRange('A19:O19').setBackground('#00ffff');

  // 1) Rebuild skema sama (header di baris 17): warna & font wajib utuh 100%
  env.context.rebuildSummaryIndex();
  assert.equal(rekap.backgrounds['18,1'], '#00ff00');
  assert.equal(rekap.backgrounds['18,13'], '#00ff00');
  assert.equal(rekap.fontColors['18,1'], '#112233');
  assert.equal(rekap.fontWeights['18,1'], 'bold');
  assert.equal(rekap.fontFamilies['18,1'], 'Roboto');
  assert.equal(rekap.fontSizes['18,1'], 11);
  assert.equal(rekap.backgrounds['19,1'], '#00ffff');

  // 2) Hapus Uji_Batas_1804 (baris 18) -> warna cyan Uji_Batas_1900 wajib ikut bergeser ke baris 18 & baris terakhir bekas (baris 23) bersih putih
  env.ss.sheets = env.ss.sheets.filter((s) => s.getName() !== 'Uji_Batas_1804');
  env.context.rebuildSummaryIndex();
  assert.equal(rekap.getRange('B18').getValue(), 'Uji_Batas_1900');
  assert.equal(rekap.backgrounds['18,1'], '#00ffff');
  assert.equal(rekap.backgrounds['18,15'], '#00ffff');
  assert.equal(rekap.backgrounds['23,1'], '#ffffff');

  // 3) Simulasi migrasi skema live row-12 (header di baris 12, data mulai baris 13 & 14 dengan warna manual) -> pindah bersih ke baris 18 & 19 + tetap utuh di rebuild ke-2!
  rekap.getRange('A10').clearContent();
  rekap.getRange('A12').setValue('Pengujian ke-');
  rekap.getRange('O12').setValue('Kelayakan Noise Floor');
  rekap.getRange('A13').setValue(1);
  rekap.getRange('B13').setValue('Uji_Batas_1900');
  rekap.getRange('A13:O13').setBackground('#ff00ff').setFontColor('#223344').setFontWeight('bold').setFontFamily('Inter').setFontSize(12);
  rekap.getRange('A14').setValue(2);
  rekap.getRange('B14').setValue('Uji_Batas_1905');
  rekap.getRange('A14:O14').setBackground('#dbeafe').setFontColor('#1e3a8a');
  rekap.getRange('A15:O23').clearContent().setBackground('#ffffff');
  env.context.rebuildSummaryIndex();
  assert.equal(rekap.getRange('A17').getValue(), 'Pengujian ke-');
  assert.equal(rekap.getRange('B18').getValue(), 'Uji_Batas_1900');
  assert.equal(rekap.getRange('B19').getValue(), 'Uji_Batas_1905');
  assert.equal(rekap.backgrounds['18,1'], '#ff00ff');
  assert.equal(rekap.backgrounds['18,13'], '#ff00ff');
  assert.equal(rekap.fontColors['18,1'], '#223344');
  assert.equal(rekap.fontWeights['18,1'], 'bold');
  assert.equal(rekap.fontFamilies['18,1'], 'Inter');
  assert.equal(rekap.fontSizes['18,1'], 12);
  assert.equal(rekap.backgrounds['19,1'], '#dbeafe');
  assert.equal(rekap.fontColors['19,1'], '#1e3a8a');
  // Rebuild kedua pada skema baru (header baris 17) harus tetap mempertahankan seluruh gaya di baris 18 & 19
  env.context.rebuildSummaryIndex();
  assert.equal(rekap.backgrounds['18,1'], '#ff00ff');
  assert.equal(rekap.fontFamilies['18,1'], 'Inter');
  assert.equal(rekap.backgrounds['19,1'], '#dbeafe');
});

test('Code.gs NEG_SWITCH: auto-deteksi Switch Gas (B7 kosong) & penilaian Matriks_TBD + jaga warna/font manual', () => {
  const env = createGasMockEnv('', 'id_ID');
  env.context.setupWorkbook();
  const tpl = env.ss.getSheetByName('_TEMPLATE_TBD');

  const addTab = (name, samplesArr, opts = {}) => {
    const sh = tpl.copyTo(env.ss).setName(name);
    sh.showSheet();
    sh.getRange('B6').setValue(1.0);
    if (opts.tag !== undefined) {
      sh.getRange('B7').setValue(opts.tag);
    }
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue(`34343434-0000-4000-8000-${String(env.ss.getSheets().length).padStart(12, '0')}`);
    sh.getRange('D5').setValue('2026-12-15 09:20:00 WIB');
    sh.getRange('I1').setValue('completed');
    sh.getRange(10, 1, samplesArr.length, 3).setValues(samplesArr);
  };

  // Helper membuat segmen switch N2_2 (0..17s datar -> t=18..25 naik ke 13% -> t=26..40 turun ke 2.50% -> t=41..85 datar 2.50%)
  // Pada leg awal t=0..17: P6 (5s) langsung lock di t=9s SEBELUM puncak switch (t=25s) -> P6 harus gagal False-Pass NEG,
  // sedangkan P3 (10s) baru mulai stabil di t>=41s dan lock di t~60s (> 25s) -> P3 lulus NEG Switch 100%!
  const makeSwitchN22 = () => {
    const out = [];
    for (let t = 0; t <= 85; t++) {
      let o2 = 2.50;
      if (t >= 18 && t <= 25) {
        o2 = 2.50 + ((t - 17) / 8) * 10.50;
      } else if (t > 25 && t <= 40) {
        o2 = 13.00 - ((t - 25) / 15) * 10.50;
      }
      out.push([t + 1, t, Number(o2.toFixed(2))]);
    }
    return out;
  };

  // Switch diawali udara 21% -> N2_2 (t=10..27) -> naik ke 13% (t=28..35) -> kembali N2_2 datar hingga t=90
  const makeSwitchFromAir = () => {
    const out = [];
    for (let t = 0; t <= 90; t++) {
      let o2 = 2.50;
      if (t < 10) {
        o2 = 21.0 - (t / 10) * 18.50;
      } else if (t >= 28 && t <= 35) {
        o2 = 2.50 + ((t - 27) / 8) * 10.50;
      } else if (t > 35 && t <= 50) {
        o2 = 13.00 - ((t - 35) / 15) * 10.50;
      }
      out.push([t + 1, t, Number(o2.toFixed(2))]);
    }
    return out;
  };

  const makeMonotonic = (startO2, targetO2) => Array.from({ length: 60 }, (_, t) => {
    const o2 = t < 15
      ? targetO2 + (startO2 - targetO2) * Math.exp(-t / 3.2)
      : targetO2 + (t % 2 === 0 ? 0.01 : 0);
    return [t + 1, t, Number(o2.toFixed(2))];
  });

  // 1. Switch N2_2 tanpa B7 & tanpa kata SWITCH di nama tab (persis baris 137-141 user) -> auto-deteksi NEG (Auto: Switch Gas)
  addTab('Uji_10Des_1345_sw01', makeSwitchN22());
  // 2. Switch N2_2 diawali udara dengan tag B7 resmi SOP
  addTab('Uji_Switch_TagSop', makeSwitchFromAir(), { tag: 'NEG_N2-2_SWITCH_F08_R01' });
  // 3. Normal COLD & RISE POS (monotonik) tidak boleh salah terbaca switch
  addTab('Uji_Pos_Cold', makeMonotonic(21.0, 2.50));
  addTab('Uji_Pos_Rise', makeMonotonic(0.05, 2.50));

  // Simpan warna biru (#4a86e8) + font putih pada baris Uji_10Des_1345_sw01 (baris 18) sebelum simulasi & rebuild
  env.context.rebuildSummaryIndex();
  const rekap = env.ss.getSheetByName('Rekap_Pengujian');
  rekap.getRange('A18:O18').setBackground('#4a86e8').setFontColor('#ffffff').setFontWeight('bold');

  env.context.runTbdMatrixSimulation();
  const matrix = env.ss.getSheetByName('Matriks_TBD');
  const rows = rekap.getRange(18, 1, 4, 15).getValues();

  // Tab #1: kosong B7 -> auto NEG Switch
  assert.equal(rows[0][12], 'Kontrol Negatif Switch (N2 97,50% | O2 2,50%)');
  assert.equal(rows[0][13], 'NEG (Auto: Switch Gas)');
  assert.equal(rows[0][14], 'Kontrol Negatif (Uji Switch)');

  // Tab #2: tag resmi SOP -> NEG Switch
  assert.equal(rows[1][12], 'Kontrol Negatif Switch (N2 97,50% | O2 2,50%)');
  assert.equal(rows[1][13], 'NEG: NEG_N2-2_SWITCH_F08_R01');
  assert.equal(rows[1][14], 'Kontrol Negatif (Uji Switch)');

  // Tab #3 & #4: normal COLD & RISE tetap POS & MASUK NF
  assert.equal(rows[2][13], 'POS');
  assert.equal(rows[2][14], 'MASUK NF');
  assert.equal(rows[3][13], 'POS');
  assert.equal(rows[3][14], 'MASUK NF');

  // Matriks_TBD perbandingan ringkas (baris 21 = P3, baris 24 = P6):
  // P3 lolos 100% (lock hanya di N2_2 akhir setelah switch), P6 gagal karena keburu lock di leg awal t=9s!
  assert.equal(matrix.getRange('I21').getValue(), 1);
  assert.doesNotMatch(String(matrix.getRange('M21').getValue()), /Bahaya/);
  assert.match(String(matrix.getRange('M24').getValue()), /Bahaya: Salah Kunci Saat Gangguan/);

  // Warna biru & font putih pada baris Uji_Switch_EmptyB7 wajib tetap utuh!
  assert.equal(rekap.backgrounds['18,1'], '#4a86e8');
  assert.equal(rekap.backgrounds['18,14'], '#4a86e8');
  assert.equal(rekap.fontColors['18,1'], '#ffffff');
  assert.equal(rekap.fontWeights['18,1'], 'bold');
});

test('Code.gs Canvas Animation Studio reads every Rekap row read-only without mutating colors/fonts and produces valid HTML/JS', () => {
  const { context, ss } = createGasMockEnv('', 'id_ID');
  context.setupWorkbook();
  const tpl = ss.getSheetByName('_TEMPLATE_TBD');

  function addStudioTab(tabName, tag, startTsOffset, points) {
    const sh = tpl.copyTo(ss).setName(tabName);
    sh.showSheet();
    sh.getRange('B6').setValue(1.0);
    if (tag !== undefined) sh.getRange('B7').setValue(tag);
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue('meas-' + tabName);
    sh.getRange('D5').setValue('2026-12-15 10:0' + startTsOffset + ':00 WIB');
    sh.getRange('D7').setValue('Workshop uji 4 gas');
    sh.getRange('I1').setValue('completed');
    sh.getRange(10, 1, points.length, 3).setValues(points.map((p) => [p.idx, p.t_s, p.o2_raw]));
    sh.getRange(10, 19, points.length, 1).setValues(points.map((p) => [p.pressure_mbar]));
  }

  // 1) Baris 13: MASUK NF + Reset Timer (ada 1 lonjakan sementara sebelum stabil hingga lock)
  const s1 = [];
  for (let i = 0; i < 48; i++) {
    let o2 = 2.20 + (i % 2 === 0 ? 0.00 : 0.01);
    if (i === 18) o2 = 2.28; // Memicu Reset Timer ke-1 tepat setelah beberapa detik kriteria lolos
    s1.push({ idx: i + 1, t_s: i + 1, o2_raw: o2, pressure_mbar: 1014.2 + (i % 3) * 0.1 });
  }
  addStudioTab('Uji_MasukNF_Resets', 'POS_N2-2_COLD_F01_R01', 1, s1);

  // 2) Baris 14: Ekor Datar 0% (Valid POS, O2 raw 0.00%)
  const s2 = [];
  for (let i = 0; i < 40; i++) {
    const o2 = i < 8 ? Math.max(0, 1.6 - i * 0.25) : 0.00;
    s2.push({ idx: i + 1, t_s: i + 1, o2_raw: o2, pressure_mbar: 1012.5 });
  }
  addStudioTab('Uji_ClampedZero', 'POS_N2-0_COLD_F01_R01', 2, s2);

  // 3) Baris 15: Ekor Belum Datar + Pendek (<30s dan |slope| > 0.0015)
  const s3 = [];
  for (let i = 0; i < 24; i++) {
    s3.push({ idx: i + 1, t_s: i + 1, o2_raw: Number((3.40 - i * 0.03).toFixed(2)), pressure_mbar: 1011.8 });
  }
  addStudioTab('Uji_ShortAndUnflat', 'POS_N2-2_COLD_F02_R01', 3, s3);

  // 4) Baris 16: Kontrol Negatif Auto [Belum Lock]
  const s4 = [];
  for (let i = 0; i < 28; i++) {
    s4.push({ idx: i + 1, t_s: i + 1, o2_raw: i % 2 === 0 ? 4.10 : 4.45, pressure_mbar: 1013.0 });
  }
  addStudioTab('Uji_BelumLock_NEG', '', 4, s4);

  // 5) Baris 17: Kontrol Negatif Switch Gas (NEG Switch: steady awal 0..17s, spike ke 13% @25s, datar akhir 41..85s)
  const s5 = [];
  for (let t = 0; t <= 85; t++) {
    let o2 = 2.50;
    if (t >= 18 && t <= 25) {
      o2 = 2.50 + ((t - 17) / 8) * 10.50;
    } else if (t > 25 && t <= 40) {
      o2 = 13.00 - ((t - 25) / 15) * 10.50;
    }
    s5.push({ idx: t + 1, t_s: t, o2_raw: Number(o2.toFixed(2)), pressure_mbar: 1015.0 });
  }
  addStudioTab('Uji_SwitchGas_NEG', 'NEG_N2-2_SWITCH_F08_R01', 5, s5);

  context.rebuildSummaryIndex();
  const rekap = ss.getSheetByName('Rekap_Pengujian');
  assert.ok(rekap);

  // Berikan warna & font manual di Rekap_Pengujian (Baris 18 & Baris 22)
  rekap.getRange(18, 1, 1, 15)
    .setBackground('#00ff00')
    .setFontFamily('Roboto')
    .setFontSize(11)
    .setFontColor('#112233')
    .setFontWeight('bold');
  rekap.getRange(22, 1, 1, 15)
    .setBackground('#4a86e8')
    .setFontColor('#ffffff')
    .setFontWeight('bold');

  const snapValues = JSON.stringify(rekap.values);
  const snapBg = JSON.stringify(rekap.backgrounds);
  const snapFg = JSON.stringify(rekap.fontColors);
  const snapFam = JSON.stringify(rekap.fontFamilies);
  const snapSize = JSON.stringify(rekap.fontSizes);
  const snapWt = JSON.stringify(rekap.fontWeights);

  // Arahkan kursor ke Baris 22 di Rekap_Pengujian lalu muat katalog
  ss.setActiveSheet(rekap);
  rekap.setActiveRow(22);

  const catalog = context.getCanvasTrialCatalog();
  assert.equal(catalog.ok, true);
  assert.equal(catalog.summaryExists, true);
  assert.equal(catalog.items.length, 5);
  assert.equal(catalog.minRekapRow, 18);
  assert.equal(catalog.maxRekapRow, 22);
  assert.equal(catalog.defaultRekapRow, 22);
  assert.equal(catalog.defaultSheetName, 'Uji_SwitchGas_NEG');

  // Uji pengambilan Baris 18 (MASUK NF + Reset Timer + Pressure Col S)
  const p13 = context.getCanvasTrialPayload({ rekapRow: 18 });
  assert.equal(p13.ok, true);
  assert.equal(p13.meta.rekapRow, 18);
  assert.equal(p13.recording.sheetName, 'Uji_MasukNF_Resets');
  assert.equal(p13.analysis.classification.nfStatusLabel, 'MASUK NF');
  assert.ok(p13.analysis.evalSummary.resetCount >= 1);
  assert.equal(p13.recording.samples[0].pressure_mbar, 1014.2);

  // Uji Baris 19 (Ekor Datar 0%) lewat seq
  const p14 = context.getCanvasTrialPayload({ seq: 2 });
  assert.equal(p14.ok, true);
  assert.equal(p14.meta.rekapRow, 19);
  assert.equal(p14.analysis.classification.clampedZero, true);
  assert.equal(p14.analysis.classification.nfStatusLabel, 'Ekor Datar 0% (Valid POS)');

  // Uji Baris 20 (Ekor Pendek & Belum Datar) lewat sheetName
  const p15 = context.getCanvasTrialPayload({ sheetName: 'Uji_ShortAndUnflat' });
  assert.equal(p15.ok, true);
  assert.equal(p15.analysis.tail30.isSpan30s, false);
  assert.equal(p15.analysis.tail30.isFlat30, false);
  assert.equal(p15.analysis.classification.nfStatusLabel, 'MASUK NF (Ekor Belum Datar)');

  // Uji Baris 21 (Auto NEG Belum Lock)
  const p16 = context.getCanvasTrialPayload({ rekapRow: 21 });
  assert.equal(p16.ok, true);
  assert.equal(p16.analysis.evalSummary.locked, false);
  assert.equal(p16.analysis.classification.nfStatusLabel, 'Kontrol Negatif (Uji Tolak)');

  // Uji Baris 22 (NEG Switch)
  const p17 = context.getCanvasTrialPayload({ rekapRow: 22 });
  assert.equal(p17.ok, true);
  assert.equal(p17.analysis.classification.nfStatusLabel, 'Kontrol Negatif (Uji Switch)');
  assert.ok(p17.analysis.classification.switchInfo && p17.analysis.classification.switchInfo.swingPercent > 10);

  // Uji baris di luar rentang (mis. 347 ketika cuma ada 5 baris) harus gagal aman tanpa melempar error
  const pMissing = context.getCanvasTrialPayload({ rekapRow: 347 });
  assert.equal(pMissing.ok, false);
  assert.match(pMissing.message, /Baris Rekap 347 tidak ditemukan/);

  // Jalankan showCanvasAnimationStudio() & validasi sintaks JS klien + ukuran dialog
  context.showCanvasAnimationStudio();
  const modalHtml = context.SpreadsheetApp._lastModalHtml;
  assert.ok(modalHtml && modalHtml.length > 5000);
  assert.equal(context.SpreadsheetApp._lastModalWidth, 1220);
  assert.equal(context.SpreadsheetApp._lastModalHeight, 750);
  assert.match(context.SpreadsheetApp._lastModalTitle, /Studio Animasi Canvas/);
  assert.match(modalHtml, /id="curveSection"/);
  assert.match(modalHtml, /id="btnHeight"/);
  assert.match(modalHtml, /id="btnJumpCurve"/);
  assert.match(modalHtml, /\|N2 Lock − Tunak\|/);

  const scriptMatch = modalHtml.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'HTML modal wajib memuat blok <script>...');
  const inlineJs = scriptMatch[1];
  // Pastikan bebas SyntaxError saat di-compile langsung di Node VM
  assert.doesNotThrow(() => new vm.Script(inlineJs));

  // Eksekusi logika evaluasi klien & verifikasi parity 100% terhadap evalSummary server + preset P6
  const stubEl = () => ({
    style: {},
    innerHTML: '',
    textContent: '',
    value: '',
    max: '',
    children: [],
    classList: { remove() {}, add() {}, toggle() {} },
    scrollIntoView() {},
    appendChild() {},
    querySelector() { return null; },
    getBoundingClientRect() { return { width: 1170, height: 560, left: 0, top: 0 }; },
    getContext() {
      return {
        save() {}, restore() {}, scale() {}, clearRect() {}, beginPath() {}, moveTo() {},
        lineTo() {}, closePath() {}, stroke() {}, fill() {}, fillRect() {}, strokeRect() {},
        roundRect() {}, arc() {}, fillText() {}, setLineDash() {},
        measureText(t) { return { width: String(t || '').length * 6 }; },
      };
    },
    parentElement: { clientWidth: 1170, clientHeight: 560 },
  });
  const domCtx = vm.createContext({
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Infinity,
    isNaN,
    window: { devicePixelRatio: 1, onresize: null },
    requestAnimationFrame() {},
    google: { script: { run: { withSuccessHandler() { return this; }, withFailureHandler() { return this; }, getCanvasTrialPayload() {} } } },
    document: {
      getElementById() { return stubEl(); },
      createElement() { return stubEl(); },
      querySelectorAll() { return []; },
    },
  });
  vm.runInContext(inlineJs, domCtx);
  assert.doesNotThrow(() => domCtx.drawMainCanvas());

  const clientEval13 = domCtx.evaluateStabilityClient(p13.recording.samples, p13.recording.sheet_config);
  assert.equal(clientEval13.locked, p13.analysis.evalSummary.locked);
  assert.equal(clientEval13.resetCount, p13.analysis.evalSummary.resetCount);
  assert.ok(Math.abs(clientEval13.lockInfo.tS - p13.analysis.evalSummary.lockInfo.tS) < 1e-6);
  assert.ok(Math.abs(clientEval13.deltaN2 - p13.analysis.evalSummary.deltaN2) < 1e-9);

  // Pada tab Switch NEG (#17), P6 yang longgar harus terbaca memicu False-Pass di awal, sedangkan P3 hanya lock di ujung
  const p6Preset = catalog.presets.find((p) => p.code === 'P6');
  const clientSwitchP6 = domCtx.evaluateStabilityClient(p17.recording.samples, Object.assign({}, p17.recording.sheet_config, p6Preset));
  assert.equal(clientSwitchP6.locked, true);
  assert.ok(clientSwitchP6.lockInfo.tS < p17.analysis.classification.switchInfo.excursionTimeS);

  // JAMINAN 100% READ-ONLY: nilai sel & seluruh warna/font Rekap_Pengujian TIDAK BERUBAH SEDIKIT PUN!
  assert.equal(JSON.stringify(rekap.values), snapValues);
  assert.equal(JSON.stringify(rekap.backgrounds), snapBg);
  assert.equal(JSON.stringify(rekap.fontColors), snapFg);
  assert.equal(JSON.stringify(rekap.fontFamilies), snapFam);
  assert.equal(JSON.stringify(rekap.fontSizes), snapSize);
  assert.equal(JSON.stringify(rekap.fontWeights), snapWt);
});

test('Code.gs & stability-engine: kurva purging 30-44s terfilter tenang (P95/REKOM masuk akal) & P0-P2 terdeteksi Terlalu Ketat', () => {
  const env = createGasMockEnv('', 'id_ID');
  env.context.setupWorkbook();
  const tpl = env.ss.getSheetByName('_TEMPLATE_TBD');

  const addTab = (name, samplesArr, tag = '') => {
    const sh = tpl.copyTo(env.ss).setName(name);
    sh.showSheet();
    sh.getRange('B6').setValue(1.088877);
    if (tag) sh.getRange('B7').setValue(tag);
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue(`aaaa0000-0000-4000-8000-${String(env.ss.getSheets().length).padStart(12, '0')}`);
    sh.getRange('D5').setValue('2026-12-15 10:15:00 WIB');
    sh.getRange('I1').setValue('completed');
    sh.getRange(10, 1, samplesArr.length, 3).setValues(samplesArr);
  };

  // Tab pendek N2 PSA 44 sampel mirip Uji_12Des_0909_a320: turun curam dari 19.19% -> tenang 1.90..1.88%
  const shortPsa = [
    19.19, 19.15, 15.00, 9.47, 6.71, 5.32, 4.55, 4.03, 3.62, 3.27,
    2.97, 2.71, 2.49, 2.35, 2.22, 2.13, 2.08, 2.04, 2.01, 1.99,
    1.98, 1.95, 1.94, 1.94, 1.93, 1.92, 1.92, 1.91, 1.91, 1.90,
    1.90, 1.90, 1.90, 1.89, 1.89, 1.89, 1.89, 1.89, 1.89, 1.89,
    1.88, 1.88, 1.88, 1.88,
  ].map((v, i) => [i + 1, i, v]);
  addTab('Uji_Short44_PSA', shortPsa);

  // Tab pendek N2_0 clamped 30 sampel mirip Uji_14Des_1059_a84a
  const shortN20 = [
    5.28, 5.33, 2.60, 1.27, 0.68, 0.45, 0.22, 0.12, 0.05, 0.01,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ].map((v, i) => [i + 1, i, v]);
  addTab('Uji_Short30_N20', shortN20);

  // Tab Switch Gas NEG Switch (P0..P2 gagal lock di ujung karena terlalu ketat, P6 gagal di awal)
  const swSamples = [];
  for (let t = 0; t <= 85; t++) {
    let o2 = 2.00;
    if (t >= 18 && t <= 25) o2 = 2.00 + ((t - 17) / 8) * 10.0;
    else if (t > 25 && t <= 40) o2 = 12.00 - ((t - 25) / 15) * 10.0;
    swSamples.push([t + 1, t, Number(o2.toFixed(2))]);
  }
  addTab('Uji_Switch_TightCheck', swSamples, 'NEG_N2-2_SWITCH_F08_R01');

  // Tambah 2x tab pendek 21 sampel udara (seperti 15 tab pertama live Anda) untuk membuktikan REKOM tidak lagi memaksa 12000ms
  const shortAir = Array.from({ length: 21 }, (_, k) => [k + 1, k, 19.20 + (k % 2) * 0.01]);
  addTab('Uji_Short21_Air1', shortAir);
  addTab('Uji_Short21_Air2', shortAir);

  env.context.runTbdMatrixSimulation();
  const matrix = env.ss.getSheetByName('Matriks_TBD');
  const rekap = env.ss.getSheetByName('Rekap_Pengujian');

  // 1) Calm-tail: |N2 Lock − Tunak| pada tab PSA 44 sampel wajib <= 0.03% (tidak lagi tercemar penurunan 19% -> 1.9%!)
  const rekapRow1 = rekap.getRange(18, 1, 1, 15).getValues()[0];
  assert.ok(rekapRow1[10] <= 0.03, `|N2 Lock − Tunak| pada tab PSA 44 sampel wajib <= 0.03%, aktual=${rekapRow1[10]}`);

  // 2) Baris ACUAN (17) & REKOM (D8:D13 & baris 25) wajib sehat & TERBUKTI lulus 100% termasuk tab pendek 21 sampel & k=1.25!
  assert.equal(matrix.getRange('A17').getValue(), 'ACUAN');
  assert.ok(matrix.getRange('E17').getValue() <= 0.08, `E17 P95 harus tenang, aktual=${matrix.getRange('E17').getValue()}`);
  const recRange = matrix.getRange('D10').getValue();
  const recStd = matrix.getRange('D11').getValue();
  const recSlope = matrix.getRange('D12').getValue();
  const recTimeout = matrix.getRange('D13').getValue();
  assert.ok(recRange <= 0.095, `Rekomendasi Range tidak boleh meledak atau melampaui P6, aktual=${recRange}`);
  assert.ok(recStd <= 0.038, `Rekomendasi Stddev tidak boleh meledak, aktual=${recStd}`);
  assert.ok(recSlope <= 0.010, `Rekomendasi Slope tidak boleh meledak, aktual=${recSlope}`);
  assert.ok(recTimeout >= 50000 && recTimeout <= 90000 && recTimeout % 10000 === 0, `Rekomendasi Timeout harus realistis (Max Lock ~32-40s -> 50k..70k ms), aktual=${recTimeout}`);

  assert.equal(matrix.getRange('A25').getValue(), 'REKOM');
  assert.equal(matrix.getRange('H25').getValue(), recTimeout);
  assert.equal(matrix.getRange('I25').getValue(), 1); // 100% lulus uji normal (tab 21 sampel juga lulus!)
  assert.equal(matrix.getRange('L25').getValue(), 1); // 100% tahan sensor tua k=1.25
  assert.ok(matrix.getRange('K25').getValue() <= 0.03, `REKOM rata-rata |N2 Lock − Tunak| wajib <= 0.03%, aktual=${matrix.getRange('K25').getValue()}`);
  assert.match(String(matrix.getRange('M25').getValue()), /LAYAK DIPAKAI/);

  // Sel persen I18:I25 & L18:L25 tersimpan sebagai fraksi <= 1 (bukan 100 -> 10000%)
  for (let r = 18; r <= 25; r++) {
    const iVal = matrix.getRange(r, 9).getValue();
    const lVal = matrix.getRange(r, 12).getValue();
    assert.ok(typeof iVal === 'number' && iVal >= 0 && iVal <= 1, `I${r} harus fraksi 0..1, aktual=${iVal}`);
    assert.ok(typeof lVal === 'number' && lVal >= 0 && lVal <= 1, `L${r} harus fraksi 0..1, aktual=${lVal}`);
  }

  // 3) P0, P1, P2 yang lulus POS < 100% wajib bertuliskan "Terlalu Ketat" (BUKAN "False-Pass Kontrol Negatif"!)
  for (const r of [18, 19, 20]) {
    const verdict = String(matrix.getRange(r, 13).getValue());
    assert.match(verdict, /Terlalu Ketat/);
    assert.doesNotMatch(verdict, /False-Pass Kontrol Negatif/);
  }
  // P2 (baris 20) dengan Lulus Uji Normal = 0% wajib menampilkan '-' yang rata tengah, tinggi baris >= 42, & Bahasa Kesimpulan bebas singkatan asing
  assert.equal(matrix.getRange('J20').getValue(), '-');
  assert.equal(matrix.getRange('K20').getValue(), '-');
  assert.equal(matrix.alignments['20,10'], 'center');
  assert.equal(matrix.alignments['20,11'], 'center');
  assert.equal(matrix.vAlignments['20,11'], 'middle');
  assert.ok(matrix.rowHeights[20] >= 42);
  const verdicts = matrix.getRange('M18:M25').getValues().flat().map(String);
  verdicts.forEach((v) => {
    assert.equal(v.includes('SD >'), false, `Singkatan SD tidak boleh muncul: ${v}`);
    assert.equal(v.includes('(NEG)'), false, `Singkatan (NEG) tidak boleh muncul: ${v}`);
    assert.equal(v.includes('(CAL)'), false, `Singkatan (CAL) tidak boleh muncul: ${v}`);
    assert.equal(v.includes('Switch Gas'), false, `Istilah Switch Gas tidak boleh muncul: ${v}`);
    assert.equal(v.includes('Prematur'), false, `Istilah Prematur tidak boleh muncul: ${v}`);
  });
  // P6 (baris 24) tetap ditandai Bahaya Salah Kunci Saat Gangguan
  assert.match(String(matrix.getRange('M24').getValue()), /Bahaya: Salah Kunci Saat Gangguan/);
});

test('Code.gs buildSopOrderedSummarySheet membuat tab duplikat Rekap_Urut_SOP terurut 18 skenario SOP + fallback #99 tanpa ubah Rekap_Pengujian & Matriks_TBD', () => {
  const env = createGasMockEnv('', 'id_ID');
  env.context.setupWorkbook();
  const tpl = env.ss.getSheetByName('_TEMPLATE_TBD');
  const ss = env.ss;

  let seqTab = 0;
  const makeTrial = (tag, o2List, opts = {}) => {
    seqTab++;
    const name = `Uji_Sop_${String(seqTab).padStart(2, '0')}_${tag}`;
    const sh = tpl.copyTo(ss).setName(name);
    sh.showSheet();
    sh.getRange('B6').setValue(1.0);
    if (opts.b7) sh.getRange('B7').setValue(opts.b7);
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue(`aaaa0000-0000-4000-8000-${String(seqTab).padStart(12, '0')}`);
    sh.getRange('D5').setValue(`2026-12-12 09:${String(seqTab % 60).padStart(2, '0')}:00 WIB`);
    sh.getRange('I1').setValue(opts.failed ? 'failed' : 'completed');
    const rows = o2List.map((o2, idx) => [idx + 1, idx, o2]);
    sh.getRange(10, 1, rows.length, 3).setValues(rows);
    return name;
  };

  const flat25 = (o2) => Array.from({ length: 25 }, () => o2);
  const ramp25 = (startO2, step) => Array.from({ length: 25 }, (_, i) => Number((startO2 + i * step).toFixed(4)));
  const switch55 = [
    ...Array.from({ length: 18 }, () => 2.2),
    ...Array.from({ length: 10 }, () => 13.0),
    ...Array.from({ length: 27 }, () => 2.2),
  ];

  // Simulasikan tepat urutan acak 19 blok berwarna seperti sheet live + 1 tab putih polos baru tanpa tag B7:
  // Blok 01 (Udara Ambien -> harus pindah ke 5.1 #16)
  const blockDefs = [
    { bg: '#ff0000', fg: '#000000', tabs: [makeTrial('B01_a', flat25(20.9)), makeTrial('B01_b', flat25(20.9))] },
    { bg: '#ff9900', fg: '#000000', tabs: [makeTrial('B02_s', flat25(20.9)), makeTrial('B02_t', flat25(2.1))] },    // #01 O2_21->N2_2
    { bg: '#ffff00', fg: '#000000', tabs: [makeTrial('B03_s', flat25(13.1)), makeTrial('B03_t', flat25(2.1))] },    // #02 N2_13->N2_2
    { bg: '#00ff00', fg: '#000000', tabs: [makeTrial('B04_a', flat25(2.1)), makeTrial('B04_b', flat25(2.1))] },     // #03 N2_2 B2B
    { bg: '#00ffff', fg: '#000000', tabs: [makeTrial('B05_s', flat25(0.0)), makeTrial('B05_t', flat25(2.1))] },     // #04 N2_0->N2_2
    { bg: '#4a86e8', fg: '#ffffff', tabs: [makeTrial('B06_s', flat25(20.9)), makeTrial('B06_t', flat25(0.0))] },    // #05 O2_21->N2_0
    { bg: '#0000ff', fg: '#ffffff', tabs: [makeTrial('B07_s', flat25(13.1)), makeTrial('B07_t', flat25(0.0))] },    // #06 N2_13->N2_0
    { bg: '#9900ff', fg: '#ffffff', tabs: [makeTrial('B08_a', flat25(0.0)), makeTrial('B08_b', flat25(0.0))] },     // #08 N2_0 B2B
    { bg: '#ff00ff', fg: '#ffffff', tabs: [makeTrial('B09_s', flat25(20.9)), makeTrial('B09_t', flat25(13.1))] },   // #09 O2_21->N2_13
    { bg: '#ff0000', fg: '#000000', tabs: [makeTrial('B10_s', flat25(0.0)), makeTrial('B10_t', flat25(13.1))] },    // #10 N2_0->N2_13
    { bg: '#ff9900', fg: '#000000', tabs: [makeTrial('B11_s', flat25(2.1)), makeTrial('B11_t', flat25(13.1))] },    // #11 N2_2->N2_13
    { bg: '#ffff00', fg: '#000000', tabs: [makeTrial('B12_s', flat25(0.0)), makeTrial('B12_t', flat25(20.9))] },    // #13 N2_0->O2_21
    { bg: '#00ff00', fg: '#000000', tabs: [makeTrial('B13_s', flat25(2.1)), makeTrial('B13_t', flat25(20.9))] },    // #14 N2_2->O2_21
    { bg: '#00ffff', fg: '#000000', tabs: [makeTrial('B14_neg1', ramp25(2.0, 0.05), { failed: true }), makeTrial('B14_neg2', ramp25(2.0, 0.05), { failed: true })] }, // #17 NEG_FLUCT awal
    { bg: '#4a86e8', fg: '#ffffff', tabs: [makeTrial('B15_sw', switch55)] },                                        // #18 NEG_SWITCH
    { bg: '#0000ff', fg: '#ffffff', tabs: [makeTrial('B16_a', flat25(13.1)), makeTrial('B16_b', flat25(13.1))] },   // #12 N2_13 B2B
    { bg: '#9900ff', fg: '#ffffff', tabs: [makeTrial('B17_s', flat25(2.1)), makeTrial('B17_t', flat25(0.0))] },     // #07 N2_2->N2_0
    { bg: '#ff00ff', fg: '#ffffff', tabs: [makeTrial('B18_neg', ramp25(2.0, 0.05), { failed: true })] },             // #17 NEG_FLUCT akhir (harus gabung ke Ungu!)
    { bg: '#ff0000', fg: '#000000', tabs: [makeTrial('B19_s', flat25(13.1)), makeTrial('B19_t', flat25(20.9))] },   // #15 N2_13->O2_21
    { bg: '#ffffff', fg: '#000000', tabs: [makeTrial('White_Tagged', flat25(20.9), { b7: 'POS_O2-21_RISE13_F08_R05' })] }, // Lapis 1 tag B7 pada putih polos -> #15
    { bg: '#ffffff', fg: '#000000', tabs: [makeTrial('White_NoTag', flat25(2.1))] },                                // Lapis 3 putih tanpa tag -> #99 Fallback!
  ];

  // Jalankan Matriks_TBD sebelum buildSopOrderedSummarySheet untuk simpan baseline pembanding
  env.context.runTbdMatrixSimulation();
  const rekap = ss.getSheetByName('Rekap_Pengujian');
  const matrix = ss.getSheetByName('Matriks_TBD');
  const baseMatrixSnapshot = matrix.getRange('D8:D13').getValues();
  const baseRekomNormal = matrix.getRange('I25').getValue();
  const baseRekomAging = matrix.getRange('L25').getValue();

  // Warnai blok baris di Rekap_Pengujian sesuai pengelompokan user
  let curRow = 18;
  blockDefs.forEach((blk) => {
    const rng = rekap.getRange(curRow, 1, blk.tabs.length, 15);
    rng.setBackground(blk.bg).setFontColor(blk.fg);
    curRow += blk.tabs.length;
  });

  const rekapSnapValues = rekap.getRange(18, 1, curRow - 18, 15).getValues();
  const rekapSnapBgs = rekap.getRange(18, 1, curRow - 18, 1).getBackgrounds();
  const rekapSnapFgs = rekap.getRange(18, 1, curRow - 18, 1).getFontColors();

  // Panggil menu baru buildSopOrderedSummarySheet()
  const res = env.context.buildSopOrderedSummarySheet();
  assert.equal(res.ok, true);
  assert.equal(res.sheet_name, 'Rekap_Urut_SOP');
  const expectedTotal = blockDefs.reduce((acc, b) => acc + b.tabs.length, 0);
  assert.equal(res.total, expectedTotal);
  assert.equal(res.mapped, expectedTotal - 1);
  assert.equal(res.unmapped, 1);

  const sopSheet = ss.getSheetByName('Rekap_Urut_SOP');
  assert.ok(sopSheet);
  assert.equal(sopSheet.getIndex(), rekap.getIndex() + 1); // Tepat sebelah kanan Rekap_Pengujian
  assert.equal(sopSheet.getRange('A17').getValue(), 'Pengujian ke-');
  assert.equal(sopSheet.getRange('B17').getValue(), 'Skenario SOP');
  assert.equal(sopSheet.getRange('C17').getValue(), 'Nama Tab');
  assert.equal(sopSheet.getRange('I17').getValue(), 'Status Sheet');
  assert.equal(sopSheet.getRange('L17').getValue(), '|N2 Lock − Tunak| (%)');
  assert.equal(sopSheet.getRange('P17').getValue(), 'Kelayakan Noise Floor');
  assert.equal(sopSheet.getRange('Q17').getValue(), '');
  assert.match(sopSheet.getRange('B17').getNote(), /SKENARIO SOP 4 GAS/);
  assert.match(sopSheet.getRange('L17').getNote(), /RUMUS \|N2 Lock − Tunak\| \(Kol\. L\)/);

  // Header Rekap_Pengujian & Rekap_Urut_SOP wajib TIDAK memuat N2 ESP32 (%) namun tetap mempertahankan Status ESP32
  const rekapHdr = rekap.getRange(17, 1, 1, 15).getValues()[0];
  const sopHdr = sopSheet.getRange(17, 1, 1, 16).getValues()[0];
  assert.equal(rekapHdr.includes('N2 ESP32 (%)'), false);
  assert.equal(sopHdr.includes('N2 ESP32 (%)'), false);
  assert.equal(rekapHdr.includes('Status ESP32'), true);
  assert.equal(sopHdr.includes('Status ESP32'), true);

  const outRows = sopSheet.getRange(18, 1, expectedTotal, 16).getValues();
  const outBgs = sopSheet.getRange(18, 1, expectedTotal, 16).getBackgrounds();
  const outWeights = sopSheet.getRange(18, 1, expectedTotal, 2).getFontWeights();

  // Verifikasi nomor Pengujian ke- urut 1..N dan Kolom B bold
  outRows.forEach((r, idx) => {
    assert.equal(r[0], idx + 1);
    assert.equal(outWeights[idx][0], 'normal');
    assert.equal(outWeights[idx][1], 'bold');
    assert.ok(!String(r[1]).startsWith('='), `Skenario SOP tidak boleh diawali '=': ${r[1]}`);
  });

  // Verifikasi urutan skenario exact 5.1 #01..16 -> 5.2 #01..02 -> #99
  const seenLabels = [];
  const seenColors = [];
  for (let i = 0; i < outRows.length; i++) {
    const lbl = String(outRows[i][1]);
    const bg = outBgs[i][0];
    if (seenLabels.length === 0 || seenLabels[seenLabels.length - 1] !== lbl) {
      seenLabels.push(lbl);
      seenColors.push(bg);
    }
  }
  assert.equal(seenLabels.length, 19); // 18 skenario SOP + 1 fallback #99
  assert.match(seenLabels[0], /^5\.1 #01 \| POS_N2-2_COLD/);
  assert.match(seenLabels[6], /^5\.1 #07 \| POS_N2-0_LOW/);
  assert.match(seenLabels[7], /^5\.1 #08 \| POS_N2-0_B2B/);
  assert.match(seenLabels[11], /^5\.1 #12 \| POS_N2-13_B2B/);
  assert.match(seenLabels[14], /^5\.1 #15 \| POS_O2-21_RISE13/);
  assert.match(seenLabels[15], /^5\.1 #16 \| POS_O2-21_AMB/);
  assert.match(seenLabels[16], /^5\.2 #01 \| NEG_N2-2_FLUCT/);
  assert.match(seenLabels[17], /^5\.2 #02 \| NEG_N2-2_SWITCH/);
  assert.match(seenLabels[18], /^99 \| Belum Terpetakan/);

  // Blok 14 (2 tab) + Blok 18 (1 tab) wajib tergabung menjadi 3 tab berurutan di slot 5.2 #01 warna Ungu #9900ff
  const negFluctRows = outRows.filter((r) => String(r[1]).indexOf('5.2 #01') === 0);
  assert.equal(negFluctRows.length, 3);
  assert.match(negFluctRows[0][2], /B14_neg1/);
  assert.match(negFluctRows[2][2], /B18_neg/);
  const negFluctIdx = outRows.findIndex((r) => String(r[1]).indexOf('5.2 #01') === 0);
  assert.equal(outBgs[negFluctIdx][0], '#9900ff');
  assert.equal(outBgs[negFluctIdx + 2][0], '#9900ff');

  // Lapis 1 tag B7 di baris putih polos (White_Tagged) ikut masuk slot 5.1 #15 berwarna Biru Muda (#4a86e8)
  const rise13Rows = outRows.filter((r) => String(r[1]).indexOf('5.1 #15') === 0);
  assert.equal(rise13Rows.length, 3);
  assert.match(rise13Rows[2][2], /White_Tagged/);
  const rise13Idx = outRows.findIndex((r) => String(r[1]).indexOf('5.1 #15') === 0);
  assert.equal(outBgs[rise13Idx + 2][0], '#4a86e8');

  // Tidak ada 2 blok skenario bertetangga dengan warna background sama
  for (let i = 1; i < seenColors.length; i++) {
    assert.notEqual(seenColors[i], seenColors[i - 1], `Warna blok ke-${i} tabrakan dengan blok sebelumnya!`);
  }

  // Rekap_Pengujian asli 100% tidak berubah (isi & warna)
  assert.deepEqual(rekap.getRange(18, 1, curRow - 18, 15).getValues(), rekapSnapValues);
  assert.deepEqual(rekap.getRange(18, 1, curRow - 18, 1).getBackgrounds(), rekapSnapBgs);
  assert.deepEqual(rekap.getRange(18, 1, curRow - 18, 1).getFontColors(), rekapSnapFgs);

  // Menu formatActiveSheetLayout() & Canvas Animation Studio pada Rekap_Urut_SOP bekerja, & Matriks_TBD tetap identik
  ss.setActiveSheet(sopSheet);
  sopSheet.setActiveRow(18);
  const canvasCatalog = env.context.getCanvasTrialCatalog();
  assert.equal(canvasCatalog.defaultSheetName, outRows[0][2]);
  assert.equal(env.context.formatActiveSheetLayout().ok, true);
  assert.ok(sopSheet.autoResized);
  const recCountAfter = env.context.collectTrialRecordings_(ss).length;
  assert.equal(recCountAfter, expectedTotal);
  env.context.runTbdMatrixSimulation();
  assert.deepEqual(matrix.getRange('D8:D13').getValues(), baseMatrixSnapshot);
  assert.equal(matrix.getRange('I25').getValue(), baseRekomNormal);
  assert.equal(matrix.getRange('L25').getValue(), baseRekomAging);
});

test('Code.gs link navigasi 2 arah RichText (Rekap_Pengujian & Rekap_Urut_SOP -> tab Uji_* + K7:M7 kembali tepat ke baris & finalize)', () => {
  const env = createGasMockEnv('sec-nav', 'id_ID');
  env.context.setupWorkbook();
  const ss = env.ss;
  const tpl = ss.getSheetByName('_TEMPLATE_TBD');
  const rekap = ss.getSheetByName('Rekap_Pengujian');
  const matrix = ss.getSheetByName('Matriks_TBD');

  // 1. Template sudah dibekali navigasi K7:M7 tanpa mengubah K7:M7 jadi formula
  assert.equal(tpl.getRange('K7').getValue(), '⬅ Rekap');
  assert.equal(tpl.getRange('L7').getValue(), '⬅ Urut SOP');
  assert.equal(tpl.getRange('M7').getValue(), '⬅ Matriks');
  assert.equal(tpl.getRange('K7').getRichTextValue().getLinkUrl(), `#gid=${rekap.getSheetId()}`);
  assert.equal(tpl.getRange('M7').getRichTextValue().getLinkUrl(), `#gid=${matrix.getSheetId()}&range=A1`);

  // Buat 2 blok tab: Blok 1 (N2_2 B2B, latar kuning terang + teks hitam) & Blok 2 (N2_0 B2B, latar biru tua + teks putih)
  const makeTrial = (name, o2Val) => {
    const sh = tpl.copyTo(ss).setName(name);
    sh.showSheet();
    sh.getRange('B6').setValue(1.0);
    sh.getRange('D3').setValue('489d312fa224');
    sh.getRange('D4').setValue(`11110000-0000-4000-8000-${String(ss.getSheets().length).padStart(12, '0')}`);
    sh.getRange('D5').setValue('2026-12-12 09:30:00 WIB');
    sh.getRange('I1').setValue('completed');
    sh.getRange(10, 1, 25, 3).setValues(Array.from({ length: 25 }, (_, i) => [i + 1, i, o2Val]));
    return sh;
  };
  const shN2_2_a = makeTrial('Uji_Nav_01_N22', 2.1);
  const shN2_0_a = makeTrial('Uji_Nav_02_N20', 0.0);

  // Build rekap lalu beri warna manual (row 18 kuning terang hitam; row 19 biru tua putih), lalu rebuildSummaryIndex()
  env.context.rebuildSummaryIndex();
  rekap.getRange(18, 1, 1, 15).setBackground('#ffff00').setFontColor('#000000');
  rekap.getRange(19, 1, 1, 15).setBackground('#0000ff').setFontColor('#ffffff');
  env.context.rebuildSummaryIndex();

  // Verifikasi link kolom B di Rekap_Pengujian memakai RichText dengan warna kontras + garis bawah & getValues tetap string murni
  assert.equal(rekap.getRange('B18').getValue(), 'Uji_Nav_01_N22');
  assert.equal(rekap.getRange('B19').getValue(), 'Uji_Nav_02_N20');
  const rtB18 = rekap.getRange('B18').getRichTextValue();
  const rtB19 = rekap.getRange('B19').getRichTextValue();
  assert.equal(rtB18.getLinkUrl(), `#gid=${shN2_2_a.getSheetId()}`);
  assert.equal(rtB19.getLinkUrl(), `#gid=${shN2_0_a.getSheetId()}`);
  assert.equal(rtB18.getTextStyle().underline, true);
  assert.equal(rtB18.getTextStyle().foregroundColor, '#000000');
  assert.equal(rtB19.getTextStyle().foregroundColor, '#ffffff');
  assert.equal(rekap.getRange('B18').getFormula(), '');

  // Verifikasi Rekap_Urut_SOP kolom C punya RichText link & warna kontras sesuai palet pelangi
  env.context.buildSopOrderedSummarySheet();
  const sopSheet = ss.getSheetByName('Rekap_Urut_SOP');
  assert.ok(sopSheet);
  const sopRow18 = sopSheet.getRange('C18').getValue();
  const sopRow19 = sopSheet.getRange('C19').getValue();
  assert.equal(sopRow18, 'Uji_Nav_01_N22'); // 5.1 #03 (Kuning #ffff00 teks hitam)
  assert.equal(sopRow19, 'Uji_Nav_02_N20'); // 5.1 #08 (Ungu #9900ff teks putih)
  const rtC18 = sopSheet.getRange('C18').getRichTextValue();
  const rtC19 = sopSheet.getRange('C19').getRichTextValue();
  assert.equal(rtC18.getLinkUrl(), `#gid=${shN2_2_a.getSheetId()}`);
  assert.equal(rtC19.getLinkUrl(), `#gid=${shN2_0_a.getSheetId()}`);
  assert.equal(rtC18.getTextStyle().foregroundColor, '#000000');
  assert.equal(rtC19.getTextStyle().foregroundColor, '#ffffff');
  assert.equal(rtC18.getTextStyle().underline, true);

  // Verifikasi refreshAllNavigationLinks() memasang tombol balik K7:M7 tepat ke baris di kedua rekap
  const navRes = env.context.refreshAllNavigationLinks();
  assert.equal(navRes.ok, true);
  assert.equal(navRes.rekap_links, 2);
  assert.equal(navRes.sop_links, 2);
  assert.equal(navRes.trial_sheets_updated, 2);

  assert.equal(shN2_2_a.getRange('K7').getRichTextValue().getLinkUrl(), `#gid=${rekap.getSheetId()}&range=B18`);
  assert.equal(shN2_2_a.getRange('L7').getRichTextValue().getLinkUrl(), `#gid=${sopSheet.getSheetId()}&range=C18`);
  assert.equal(shN2_2_a.getRange('M7').getRichTextValue().getLinkUrl(), `#gid=${matrix.getSheetId()}&range=A1`);
  assert.equal(shN2_0_a.getRange('K7').getRichTextValue().getLinkUrl(), `#gid=${rekap.getSheetId()}&range=B19`);
  assert.equal(shN2_0_a.getRange('L7').getRichTextValue().getLinkUrl(), `#gid=${sopSheet.getSheetId()}&range=C19`);
  assert.equal(shN2_2_a.getRange('K7').getRichTextValue().getTextStyle().bold, true);
  assert.equal(shN2_2_a.getRange('K7').getRichTextValue().getTextStyle().underline, true);

  // Warna manual Rekap_Pengujian asli & hasil Matriks_TBD tidak berubah setelah refresh link
  assert.equal(rekap.getRange('B18').getBackgrounds()[0][0], '#ffff00');
  assert.equal(rekap.getRange('B19').getBackgrounds()[0][0], '#0000ff');
  assert.equal(env.context.collectTrialRecordings_(ss).length, 2);
  env.context.runTbdMatrixSimulation();
  assert.equal(matrix.getRange('I25').getValue(), 1);

  // Verifikasi alur collector doPost finalize_sheet otomatis pasang link maju di Rekap_Pengujian & balik di tab barunya
  const initOut = JSON.parse(env.context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'init_sheet',
        secret: 'sec-nav',
        hardware_id: '489d312fa224',
        measurement_id: '99990000-0000-4000-8000-000000000099',
        config: { window_samples: 10, min_stable_duration_ms: 10000, max_range_percent: 0.05, max_stddev_percent: 0.02, max_abs_slope_percent_per_s: 0.005, calibration_factor: 1.0 },
      }),
    },
  }).getContent());
  assert.equal(initOut.ok, true);
  const finOut = JSON.parse(env.context.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'finalize_sheet',
        secret: 'sec-nav',
        sheet_name: initOut.sheet_name,
        measurement_id: '99990000-0000-4000-8000-000000000099',
        recovery_samples: Array.from({ length: 22 }, (_, i) => ({ idx: i + 1, t_s: i, o2_raw: 20.9, pressure_mbar: 960 })),
        esp32_result: { status: 'completed', nitrogen_percent_calculated: 79.1, oxygen_calibrated_percent: 20.9, sample_count: 22 },
      }),
    },
  }).getContent());
  assert.equal(finOut.ok, true);

  const newTrialSheet = ss.getSheetByName(initOut.sheet_name);
  assert.ok(newTrialSheet);
  assert.equal(newTrialSheet.getRange('I2').getValue(), 79.1); // Sel I2 (N2 Resmi ESP32 %) di tab Uji_* tetap utuh
  const rtB20 = rekap.getRange('B20').getRichTextValue();
  assert.equal(rtB20.getText(), initOut.sheet_name);
  assert.equal(rtB20.getLinkUrl(), `#gid=${newTrialSheet.getSheetId()}`);
  assert.equal(newTrialSheet.getRange('K7').getRichTextValue().getLinkUrl(), `#gid=${rekap.getSheetId()}&range=B20`);
  assert.equal(newTrialSheet.getRange('M7').getRichTextValue().getLinkUrl(), `#gid=${matrix.getSheetId()}&range=A1`);

  // Regresi migrasi skema 16-kolom lama (H17='N2 ESP32 (%)', P17='Kelayakan Noise Floor', warna manual A18:P18) -> 15-kolom A17:O17
  rekap.getRange('H17').setValue('N2 ESP32 (%)');
  rekap.getRange('L17').setValue('|N2 Lock − Tunak| (%)');
  rekap.getRange('P17').setValue('Kelayakan Noise Floor');
  rekap.getRange(18, 1, 1, 16).setBackground('#ff9900').setFontColor('#000000');
  rekap.getRange(18, 8).setValue(97.92242);
  env.context.rebuildSummaryIndex();
  assert.equal(rekap.getRange('H17').getValue(), 'Status Sheet');
  assert.equal(rekap.getRange('O17').getValue(), 'Kelayakan Noise Floor');
  assert.equal(rekap.getRange('P17').getValue(), '');
  assert.equal(rekap.getRange('P18').getValue(), '');
  assert.equal(rekap.backgrounds['18,1'], '#ff9900');
  assert.equal(rekap.backgrounds['18,15'], '#ff9900');
  assert.equal(rekap.backgrounds['18,16'], '#ffffff');
  assert.equal(rekap.getRange('B18').getRichTextValue().getLinkUrl(), `#gid=${shN2_2_a.getSheetId()}`);
});


