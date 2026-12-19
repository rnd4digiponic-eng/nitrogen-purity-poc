/**
 * Nitrogen Purity V1 — Ekosistem Google Spreadsheet & Google Apps Script (Eksperimen TBD Stability)
 *
 * Kepatuhan Spesifikasi: docs/role-project-v2.4.md & firmware/src/control/stability_window.cpp
 * - Input Stability Window Measurement: oxygen_calibrated_percent = oxygen_raw_percent * calibration_factor
 * - Input Stability Window Auto-Calibration (referensi): oxygen_raw_percent (20.95 / mean_raw)
 * - Populasi Standard Deviation: STDEVP (pembagi N, BUKAN N-1)
 * - Normalisasi waktu relatif t_s (detik) & nilai mutlak least-squares slope abs(slope)
 * - Timer min_stable_duration_ms mulai 0 ms pada transisi FALSE->TRUE pertama, reset ke 0 pada 1 FALSE
 * - Hasil akhir unclamped: N2 = 100 - mean(o2_cal) - other_gases_percent
 */

const TEMPLATE_SHEET_NAME = '_TEMPLATE_TBD';
const MATRIX_SHEET_NAME = 'Matriks_TBD';
const MATRIX_PRESET_HEADER_ROW = 16;
const MATRIX_ACUAN_ROW = 17;
const MATRIX_PRESET_START_ROW = 18;
const MATRIX_REKOM_ROW = 25;
const MATRIX_LEGEND_TITLE_ROW = 27;
const MATRIX_LEGEND_ROWS = 9;
const MATRIX_SIM_GUIDE_TITLE_ROW = 39;
const MATRIX_SIM_GUIDE_ROWS = 8;
const MATRIX_COL_COUNT = 13;
const SUMMARY_SHEET_NAME = 'Rekap_Pengujian';
const SUMMARY_COL_COUNT = 15;
const SOP_SUMMARY_SHEET_NAME = 'Rekap_Urut_SOP';
const SOP_SUMMARY_COL_COUNT = 16;
const SOP_RAINBOW_PALETTE = [
  { bg: '#ff0000', fg: '#000000' }, // Merah
  { bg: '#ff9900', fg: '#000000' }, // Oranye
  { bg: '#ffff00', fg: '#000000' }, // Kuning
  { bg: '#00ff00', fg: '#000000' }, // Hijau
  { bg: '#00ffff', fg: '#000000' }, // Cyan
  { bg: '#4a86e8', fg: '#ffffff' }, // Biru Muda
  { bg: '#0000ff', fg: '#ffffff' }, // Biru Tua
  { bg: '#9900ff', fg: '#ffffff' }, // Ungu
  { bg: '#ff00ff', fg: '#ffffff' }, // Magenta
];
const SOP_FALLBACK_STYLE = { bg: '#f1f5f9', fg: '#0f172a' };
const SOP_SCENARIO_CATALOG = [
  { order: 1, tagPrefix: 'POS_N2-2_COLD', pattern: 'POS:O2_21->N2_2', label: '5.1 #01 | POS_N2-2_COLD (O2_21 → N2_2)' },
  { order: 2, tagPrefix: 'POS_N2-2_PART', pattern: 'POS:N2_13->N2_2', label: '5.1 #02 | POS_N2-2_PART (N2_13 → N2_2)' },
  { order: 3, tagPrefix: 'POS_N2-2_B2B', pattern: 'POS:N2_2', label: '5.1 #03 | POS_N2-2_B2B (N2_2 jeda 10s)' },
  { order: 4, tagPrefix: 'POS_N2-2_RISE', pattern: 'POS:N2_0->N2_2', label: '5.1 #04 | POS_N2-2_RISE (N2_0 → N2_2)' },
  { order: 5, tagPrefix: 'POS_N2-0_COLD', pattern: 'POS:O2_21->N2_0', label: '5.1 #05 | POS_N2-0_COLD (O2_21 → N2_0)' },
  { order: 6, tagPrefix: 'POS_N2-0_PART', pattern: 'POS:N2_13->N2_0', label: '5.1 #06 | POS_N2-0_PART (N2_13 → N2_0)' },
  { order: 7, tagPrefix: 'POS_N2-0_LOW', pattern: 'POS:N2_2->N2_0', label: '5.1 #07 | POS_N2-0_LOW (N2_2 → N2_0)' },
  { order: 8, tagPrefix: 'POS_N2-0_B2B', pattern: 'POS:N2_0', label: '5.1 #08 | POS_N2-0_B2B (N2_0 jeda 10s)' },
  { order: 9, tagPrefix: 'POS_N2-13_COLD', pattern: 'POS:O2_21->N2_13', label: '5.1 #09 | POS_N2-13_COLD (O2_21 → N2_13)' },
  { order: 10, tagPrefix: 'POS_N2-13_RISE0', pattern: 'POS:N2_0->N2_13', label: '5.1 #10 | POS_N2-13_RISE0 (N2_0 → N2_13)' },
  { order: 11, tagPrefix: 'POS_N2-13_RISE2', pattern: 'POS:N2_2->N2_13', label: '5.1 #11 | POS_N2-13_RISE2 (N2_2 → N2_13)' },
  { order: 12, tagPrefix: 'POS_N2-13_B2B', pattern: 'POS:N2_13', label: '5.1 #12 | POS_N2-13_B2B (N2_13 jeda 10s)' },
  { order: 13, tagPrefix: 'POS_O2-21_RISE0', pattern: 'POS:N2_0->O2_21', label: '5.1 #13 | POS_O2-21_RISE0 (N2_0 → O2_21)' },
  { order: 14, tagPrefix: 'POS_O2-21_RISE2', pattern: 'POS:N2_2->O2_21', label: '5.1 #14 | POS_O2-21_RISE2 (N2_2 → O2_21)' },
  { order: 15, tagPrefix: 'POS_O2-21_RISE13', pattern: 'POS:N2_13->O2_21', label: '5.1 #15 | POS_O2-21_RISE13 (N2_13 → O2_21)' },
  { order: 16, tagPrefix: 'POS_O2-21_AMB', pattern: 'POS:O2_21', label: '5.1 #16 | POS_O2-21_AMB (O2_21 diam jeda 10s)' },
  { order: 17, tagPrefix: 'NEG_N2-2_FLUCT', pattern: 'NEG_FLUCT', label: '5.2 #01 | NEG_N2-2_FLUCT (Goyang flow)' },
  { order: 18, tagPrefix: 'NEG_N2-2_SWITCH', pattern: 'NEG_SWITCH', label: '5.2 #02 | NEG_N2-2_SWITCH (N2_2→N2_13→N2_2)' },
];
const SUMMARY_LEGEND_TITLE_ROW = 1;
const SUMMARY_LEGEND_HEADER_ROW = 2;
const SUMMARY_LEGEND_START_ROW = 3;
const SUMMARY_LEGEND_ROWS = 7;
const SUMMARY_FORMULA_HEADER_ROW = 10;
const SUMMARY_FORMULA_START_ROW = 11;
const SUMMARY_FORMULA_ROWS = 4;
const SUMMARY_SPACER_ROW = 15;
const SUMMARY_TITLE_ROW = 16;
const SUMMARY_HEADER_ROW = 17;
const SUMMARY_DATA_START_ROW = 18;
const SUMMARY_DATA_ROW_HEIGHT = 22;
const HEADER_ROW = 9;
const DATA_START_ROW = 10;
const TEMPLATE_DATA_ROWS = 130;
const DEFAULT_FLOW_LPM = 0.75; // Titik tengah laju aliran kerja LuminOx 0.5–1.0 L/min (Bab 16.1)

const DEFAULT_CONFIG = {
  window_samples: 10,
  min_stable_duration_ms: 10000,
  max_range_percent: 0.05,
  max_stddev_percent: 0.02,
  max_abs_slope_percent_per_s: 0.005,
  calibration_factor: 1.0,
  other_gases_percent: 0.0,
  timeout_s: 120,
};

const DEFAULT_TBD_PRESETS = [
  {
    code: 'P0',
    label: 'Ekstrem Minimum Skema',
    window_samples: 10,
    min_stable_duration_ms: 10000,
    max_range_percent: 0.001,
    max_stddev_percent: 0.001,
    max_abs_slope_percent_per_s: 0.0001,
    default_timeout_ms: 120000,
    goal: 'Uji batas paling ketat kontrak V2.4 (hampir pasti gagal karena lebih kecil dari resolusi 0,01% sensor LuminOx).',
  },
  {
    code: 'P1',
    label: 'Batas Kuantisasi 1-Digit',
    window_samples: 10,
    min_stable_duration_ms: 10000,
    max_range_percent: 0.012,
    max_stddev_percent: 0.005,
    max_abs_slope_percent_per_s: 0.0010,
    default_timeout_ms: 120000,
    goal: 'Uji batas di sekitar 1 digit resolusi 0,01% sensor LuminOx (rawan terhambat guncangan 1 digit / Stddev).',
  },
  {
    code: 'P2',
    label: 'Ketat / Presisi Tinggi',
    window_samples: 12,
    min_stable_duration_ms: 12000,
    max_range_percent: 0.025,
    max_stddev_percent: 0.010,
    max_abs_slope_percent_per_s: 0.0025,
    default_timeout_ms: 120000,
    goal: 'Skenario presisi tinggi (batas ketat & durasi lebih lama); cek apakah tambahan waktu & gas N2 sepadan.',
  },
  {
    code: 'P3',
    label: 'Baseline Default V2.4',
    window_samples: 10,
    min_stable_duration_ms: 10000,
    max_range_percent: 0.050,
    max_stddev_percent: 0.020,
    max_abs_slope_percent_per_s: 0.0050,
    default_timeout_ms: 120000,
    goal: 'Setelan standar awal dokumen V2.4 — acuan utama yang seimbang antara akurasi, kecepatan, dan kestabilan.',
  },
  {
    code: 'P4',
    label: 'Window Panjang + Slope Ketat',
    window_samples: 15,
    min_stable_duration_ms: 10000,
    max_range_percent: 0.050,
    max_stddev_percent: 0.020,
    max_abs_slope_percent_per_s: 0.0030,
    default_timeout_ms: 120000,
    goal: 'Memperpanjang jendela menjadi 15 sampel dengan batas kemiringan (slope) lebih ketat untuk meredam guncangan.',
  },
  {
    code: 'P5',
    label: 'Cepat / Moderat',
    window_samples: 8,
    min_stable_duration_ms: 8000,
    max_range_percent: 0.060,
    max_stddev_percent: 0.025,
    max_abs_slope_percent_per_s: 0.0070,
    default_timeout_ms: 120000,
    goal: 'Skenario lebih cepat & hemat gas N2 (8 sampel, 8 detik); cek apakah tetap akurat tanpa mengunci terlalu cepat.',
  },
  {
    code: 'P6',
    label: 'Terlalu Longgar (Kontrol Negatif)',
    window_samples: 5,
    min_stable_duration_ms: 5000,
    max_range_percent: 0.150,
    max_stddev_percent: 0.060,
    max_abs_slope_percent_per_s: 0.0200,
    default_timeout_ms: 120000,
    goal: 'Pembanding negatif (batas sengaja dibuat terlalu longgar) untuk membuktikan risiko salah kunci terlalu cepat.',
  },
];

// ---------------------------------------------------------------------------
// 1. MENU & INISIALISASI WORKBOOK
// ---------------------------------------------------------------------------

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🔬 Analisis TBD Purity')
    .addItem('🧠 Analisis Otomatis & Panduan Kurva 1–4 (Tab Aktif)', 'showAnalysisSidebar')
    .addItem('🎬 Animasi Canvas Interaktif (Pilih Baris Rekap / Tab)', 'showCanvasAnimationStudio')
    .addSeparator()
    .addItem('🎯 Simulasi Matriks_TBD & Noise Floor (Tab Aktif Saja)', 'runTbdMatrixActiveSheet')
    .addItem('🧪 Simulasi Matriks_TBD & Noise Floor (Gabungan Semua Tab)', 'runTbdMatrixSimulation')
    .addItem('📊 Pindai Noise Floor Saja (Tab Aktif)', 'scanSteadyStateNoiseFloorActiveSheet')
    .addItem('📊 Pindai Noise Floor Saja (Gabungan Semua Tab)', 'scanSteadyStateNoiseFloor')
    .addItem('📑 Bangun Ulang Indeks Rekap_Pengujian (Semua Tab)', 'rebuildSummaryIndex')
    .addItem('🗂️ Buat / Refresh Rekap_Urut_SOP (Urut SOP 4 Gas)', 'buildSopOrderedSummarySheet')
    .addItem('🔗 Pasang / Refresh Link Navigasi Semua Tab (Rekap ↔ Uji)', 'refreshAllNavigationLinks')
    .addItem('📈 Autogenerate / Refresh 4 Kurva Monitoring (Tab Aktif)', 'autoGenerateActiveSheetCharts')
    .addItem('📐 Rapikan Alinea & Auto-Adjust Lebar Kolom (Tab Aktif)', 'formatActiveSheetLayout')
    .addSeparator()
    .addItem('🔧 Perbaiki Rumus & Lebar Kolom Semua Tab (Locale ID/US)', 'repairAllTrialSheetFormulas')
    .addItem('🛠️ Setup / Rebuild Template, Matriks_TBD & Rekap', 'setupWorkbook')
    .addItem('📋 Buat Tab Uji Kosong Manual dari Template', 'createManualTestSheet')
    .addToUi();
}

function safeToast_(ss, message, title, timeoutSec) {
  try {
    if (ss && typeof ss.toast === 'function') {
      ss.toast(String(message || ''), String(title || 'Analisis TBD Purity'), Number(timeoutSec || 6));
    }
  } catch (e) {
    // Non-fatal pada konteks Web App / headless
  }
}

function getFormulaSep_(ss) {
  let loc = 'id_ID';
  try {
    if (ss && typeof ss.getSpreadsheetLocale === 'function') {
      loc = String(ss.getSpreadsheetLocale() || 'id_ID');
    }
  } catch (e) {
    loc = 'id_ID';
  }
  const dotDecimal = /^(en|ja|ko|zh|th|ms|fil|tl|he|hi|ar_eg)(_|$)/i.test(loc);
  return dotDecimal ? ',' : ';';
}

function isSummarySchemaCurrent_(summary) {
  if (!summary) return false;
  return String(summary.getRange(SUMMARY_HEADER_ROW, 1).getValue()) === 'Pengujian ke-' &&
    String(summary.getRange(SUMMARY_HEADER_ROW, 8).getValue()) === 'Status Sheet' &&
    String(summary.getRange(SUMMARY_HEADER_ROW, 11).getValue()) === '|N2 Lock − Tunak| (%)' &&
    String(summary.getRange(SUMMARY_HEADER_ROW, SUMMARY_COL_COUNT).getValue()) === 'Kelayakan Noise Floor' &&
    String(summary.getRange(SUMMARY_HEADER_ROW, SUMMARY_COL_COUNT + 1).getValue() || '').trim() === '' &&
    String(summary.getRange(SUMMARY_LEGEND_TITLE_ROW, 1).getValue()).indexOf('LEGENDA RINGKAS') >= 0 &&
    String(summary.getRange(SUMMARY_FORMULA_HEADER_ROW, 1).getValue()).indexOf('RUMUS PERHITUNGAN') >= 0 &&
    String(summary.getRange('R1').getValue() || '').trim() === '';
}

function isMatrixSchemaCurrent_(matrix) {
  if (!matrix) return false;
  return String(matrix.getRange('A13').getValue()) === 'measurement.default_timeout_ms' &&
    String(matrix.getRange(MATRIX_PRESET_HEADER_ROW, 1).getValue()) === 'Kode' &&
    String(matrix.getRange(MATRIX_PRESET_HEADER_ROW, 8).getValue()) === 'Batas Waktu (ms)' &&
    String(matrix.getRange(MATRIX_PRESET_HEADER_ROW, 11).getValue()) === '|N2 Lock − Tunak| (%)' &&
    String(matrix.getRange(MATRIX_PRESET_HEADER_ROW, 12).getValue()) === 'Lulus Sensor Tua k=1,25 (%)' &&
    String(matrix.getRange(MATRIX_PRESET_HEADER_ROW, MATRIX_COL_COUNT).getValue()) === 'Kesimpulan' &&
    String(matrix.getRange(MATRIX_ACUAN_ROW, 1).getValue()) === 'ACUAN' &&
    String(matrix.getRange(MATRIX_LEGEND_TITLE_ROW, 1).getValue()) === '3. LEGENDA & ARTI ISTILAH' &&
    String(matrix.getRange(MATRIX_SIM_GUIDE_TITLE_ROW, 1).getValue()).indexOf('4. CARA KERJA & RUMUS SIMULASI') === 0 &&
    String(matrix.getRange(MATRIX_PRESET_HEADER_ROW, MATRIX_COL_COUNT + 1).getValue() || '').trim() === '' &&
    String(matrix.getRange('N4').getValue() || '').trim() === '';
}

function getOrRebuildMatrixSheet_(ss) {
  const existing = ss.getSheetByName(MATRIX_SHEET_NAME);
  if (existing && isMatrixSchemaCurrent_(existing)) {
    return existing;
  }
  return buildMatrixSheet_(ss, true);
}

function setupWorkbook() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  buildTemplateSheet_(ss, true);
  getOrRebuildMatrixSheet_(ss);
  const summary = buildSummarySheet_(ss, false);
  if (summary && !isSummarySchemaCurrent_(summary)) {
    rebuildSummaryIndex();
  } else if (summary) {
    autoAdjustSummaryColumns_(summary);
  }
  const tplSheet = ss.getSheetByName(TEMPLATE_SHEET_NAME);
  if (tplSheet) {
    applyTrialBackLinks_(ss, tplSheet, null, null);
  }
  const matrixSheet = ss.getSheetByName(MATRIX_SHEET_NAME);
  if (matrixSheet) {
    ss.setActiveSheet(matrixSheet);
  }
  return { ok: true, template: TEMPLATE_SHEET_NAME, matrix: MATRIX_SHEET_NAME, summary: SUMMARY_SHEET_NAME };
}

function formatActiveSheetLayout() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getActiveSheet();
  if (!sheet) return { ok: false, error: 'NO_ACTIVE_SHEET' };
  const name = sheet.getName();
  if (name === MATRIX_SHEET_NAME) {
    const m = getOrRebuildMatrixSheet_(ss);
    refreshMatrixStaticLabels_(m);
    renderMatrixColumnGuide_(m, MATRIX_LEGEND_TITLE_ROW);
    if (String(m.getRange(MATRIX_SIM_GUIDE_TITLE_ROW, 1).getValue()).indexOf('4. CARA KERJA & RUMUS SIMULASI') !== 0) {
      renderMatrixSimulationGuide_(m, MATRIX_SIM_GUIDE_TITLE_ROW, null);
    }
    autoAdjustMatrixColumns_(m);
  } else if (name === SUMMARY_SHEET_NAME) {
    if (!isSummarySchemaCurrent_(sheet)) {
      rebuildSummaryIndex();
    } else {
      autoAdjustSummaryColumns_(sheet);
    }
  } else if (name === SOP_SUMMARY_SHEET_NAME) {
    autoAdjustSopSummaryColumns_(sheet);
  } else if (String(sheet.getRange(HEADER_ROW, 1).getValue()) === 'idx') {
    sheet.setFrozenRows(0);
    sheet.getRange('L5:N6').setWrap(false);
    sheet.getRange('K1:K6').setWrap(true);
    sheet.setRowHeights(1, 7, 28);
    applySheetLayoutMerges_(sheet);
    autoAdjustColumns_(sheet);
  } else {
    throw new Error('Pilih tab pengujian (Uji_...), Rekap_Pengujian, Rekap_Urut_SOP, atau Matriks_TBD terlebih dahulu.');
  }
  safeToast_(ss, 'Tab "' + name + '" selesai dirapikan alinea & auto-adjust lebar kolomnya.', 'Analisis TBD Purity', 5);
  return { ok: true, sheet_name: name };
}

function trialFormulasNeedRepair_(sheet, targetLast, sep) {
  const wrongSep = sep === ';' ? ',' : ';';
  const fD10 = String(sheet.getRange('D10').getFormulas()[0][0] || '');
  if (!fD10 || fD10.indexOf(sep) < 0 || fD10.indexOf(wrongSep) >= 0) return true;
  const fG1 = String(sheet.getRange('G1').getFormulas()[0][0] || '');
  if (!fG1 || fG1.indexOf(sep) < 0 || fG1.indexOf(wrongSep) >= 0) return true;
  const checkRow = Math.min(targetLast, DATA_START_ROW + 9);
  const fM = String(sheet.getRange(checkRow, 13).getFormulas()[0][0] || '');
  if (!fM || fM.indexOf('$M$10:') < 0 || fM.indexOf(wrongSep) >= 0) return true;
  if (targetLast <= sheet.getMaxRows()) {
    const fLastD = String(sheet.getRange(targetLast, 4).getFormulas()[0][0] || '');
    if (!fLastD) return true;
  }
  return false;
}

function repairAllTrialSheetFormulas() {
  const startedMs = Date.now();
  const MAX_RUN_MS = 260000; // Berhenti aman sebelum batas 6 menit Apps Script
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sep = getFormulaSep_(ss);
  safeToast_(ss, 'Memulai perbaikan template, Matriks_TBD, Rekap, dan tab uji...', 'Analisis TBD Purity', 8);

  buildTemplateSheet_(ss, true);
  const matrix = getOrRebuildMatrixSheet_(ss);
  if (matrix) {
    refreshMatrixStaticLabels_(matrix);
    renderMatrixColumnGuide_(matrix, MATRIX_LEGEND_TITLE_ROW);
    if (String(matrix.getRange(MATRIX_SIM_GUIDE_TITLE_ROW, 1).getValue()).indexOf('4. CARA KERJA & RUMUS SIMULASI') !== 0) {
      renderMatrixSimulationGuide_(matrix, MATRIX_SIM_GUIDE_TITLE_ROW, null);
    }
    autoAdjustMatrixColumns_(matrix);
    matrix.setFrozenRows(0);
  }
  const summary = buildSummarySheet_(ss, false);
  if (summary && !isSummarySchemaCurrent_(summary)) {
    rebuildSummaryIndex();
  } else if (summary) {
    autoAdjustSummaryColumns_(summary);
  }

  const sheets = ss.getSheets();
  const trialSheets = [];
  for (let i = 0; i < sheets.length; i++) {
    const sh = sheets[i];
    const name = sh.getName();
    if (name === TEMPLATE_SHEET_NAME || name === MATRIX_SHEET_NAME || name === SUMMARY_SHEET_NAME || name === SOP_SUMMARY_SHEET_NAME || name.charAt(0) === '_') continue;
    if (String(sh.getRange(HEADER_ROW, 1).getValue()) !== 'idx') continue;
    trialSheets.push(sh);
  }

  const repaired = [];
  let formulasRewritten = 0;
  let chartsRebuilt = 0;
  let partial = false;
  const bulkMode = trialSheets.length > 25;
  for (let i = 0; i < trialSheets.length; i++) {
    if (i > 0 && Date.now() - startedMs > MAX_RUN_MS) {
      partial = true;
      break;
    }
    const sh = trialSheets[i];
    const name = sh.getName();
    if (i === 0 || (i + 1) % 5 === 0 || i === trialSheets.length - 1) {
      safeToast_(ss, 'Merapikan tab ' + (i + 1) + '/' + trialSheets.length + ': ' + name, 'Analisis TBD Purity', 6);
    }

    const sampleCount = countDataSamples_(sh);
    const espStatus = String(sh.getRange('I1').getValue() || '');
    const isFinalized = espStatus === 'completed' || espStatus === 'failed';
    const defaultLast = DATA_START_ROW + TEMPLATE_DATA_ROWS - 1;
    const targetLast = isFinalized
      ? Math.max(DATA_START_ROW + 15, DATA_START_ROW + sampleCount + 4)
      : Math.max(defaultLast, DATA_START_ROW + sampleCount + 40);

    if (sh.getMaxRows() < targetLast + 20) {
      sh.insertRowsAfter(sh.getMaxRows(), (targetLast + 20) - sh.getMaxRows());
    }
    sh.setFrozenRows(0);
    sh.getRange('L5:N6').setWrap(false);
    sh.getRange('K1:K6').setWrap(true);
    if (!String(sh.getRange('A7').getValue() || '').trim()) {
      sh.getRange('A7').setValue('Tag Skenario (POS/CAL/NEG)').setBackground('#f1f5f9').setFontWeight('bold');
      sh.getRange('B7').setBackground('#fef9c3').setHorizontalAlignment('left');
      sh.getRange('C7').setValue('Catatan Lingkungan').setBackground('#f1f5f9').setFontWeight('bold');
      sh.getRange('D7').setBackground('#f8fafc').setHorizontalAlignment('left');
    }
    sh.setRowHeights(1, 7, 28);
    applySheetLayoutMerges_(sh);

    const needFormulaRewrite = trialFormulasNeedRepair_(sh, targetLast, sep);
    if (needFormulaRewrite) {
      writeRowFormulasRange_(sh, DATA_START_ROW, targetLast, sep);
      formulasRewritten++;
    }
    const keepRowsFinal = Math.max(76, targetLast + 8);
    if (isFinalized && (needFormulaRewrite || sh.getMaxRows() > keepRowsFinal || sh.getMaxColumns() > 28)) {
      compactFinalizedTrialSheet_(sh, sampleCount, sep);
    } else if (needFormulaRewrite) {
      applyTopSummaryFormulas_(sh, targetLast, sep);
      applyTemplateConditionalFormatting_(sh, targetLast, sep);
    }

    if (bulkMode) {
      autoAdjustColumns_(sh, { fastAll: true });
    } else {
      autoAdjustColumns_(sh);
    }

    if (sh.getCharts().length !== 4) {
      autoGenerateTbdCharts(sh, sampleCount);
      chartsRebuilt++;
    }
    repaired.push(name);
  }

  SpreadsheetApp.flush();
  const elapsedSec = ((Date.now() - startedMs) / 1000).toFixed(1);
  safeToast_(
    ss,
    'Selesai! ' + repaired.length + '/' + trialSheets.length + ' tab dirapikan & di-autofit dalam ' + elapsedSec + ' dtk (rumus ditulis ulang: ' + formulasRewritten + ', kurva dibangun: ' + chartsRebuilt + ').',
    'Analisis TBD Purity',
    8
  );
  return {
    ok: true,
    separator: sep,
    repaired_count: repaired.length,
    formulas_rewritten: formulasRewritten,
    charts_rebuilt: chartsRebuilt,
    remaining_count: Math.max(0, trialSheets.length - repaired.length),
    partial: partial,
    sheets: repaired,
  };
}

function ensureSystemSheets_(ss) {
  let tpl = ss.getSheetByName(TEMPLATE_SHEET_NAME);
  if (!tpl || String(tpl.getRange('F6').getValue()) !== '|N2 Lock − Tunak| (%)') {
    tpl = buildTemplateSheet_(ss, true);
  }
  if (!ss.getSheetByName(MATRIX_SHEET_NAME)) {
    buildMatrixSheet_(ss, false);
  }
  if (!ss.getSheetByName(SUMMARY_SHEET_NAME)) {
    const summary = buildSummarySheet_(ss, false);
    if (summary && !isSummarySchemaCurrent_(summary)) {
      rebuildSummaryIndex();
    } else if (summary) {
      autoAdjustSummaryColumns_(summary);
    }
  }
  return tpl;
}

function createManualTestSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tpl = ensureSystemSheets_(ss);
  const name = makeUniqueSheetName_(ss, new Date(), 'man');
  const created = tpl.copyTo(ss).setName(name);
  created.showSheet();
  ss.setActiveSheet(created);
  autoGenerateTbdCharts(created, 60);
  return created;
}

// ---------------------------------------------------------------------------
// 2. PEMBANGUN MASTER TEMPLATE (_TEMPLATE_TBD)
// ---------------------------------------------------------------------------

function buildTemplateSheet_(ss, forceRebuild) {
  let sheet = ss.getSheetByName(TEMPLATE_SHEET_NAME);
  if (sheet && !forceRebuild) {
    return sheet;
  }
  if (sheet) {
    sheet.clear();
    sheet.getCharts().forEach((c) => sheet.removeChart(c));
  } else {
    sheet = ss.insertSheet(TEMPLATE_SHEET_NAME);
  }

  const sep = getFormulaSep_(ss);
  const lastRow = DATA_START_ROW + TEMPLATE_DATA_ROWS - 1;
  const maxCols = 28;
  const keepTplRows = lastRow + 25;
  if (sheet.getMaxRows() < keepTplRows) {
    sheet.insertRowsAfter(sheet.getMaxRows(), keepTplRows - sheet.getMaxRows());
  } else if (sheet.getMaxRows() > keepTplRows && typeof sheet.deleteRows === 'function') {
    sheet.deleteRows(keepTplRows + 1, sheet.getMaxRows() - keepTplRows);
  }
  if (sheet.getMaxColumns() < maxCols) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), maxCols - sheet.getMaxColumns());
  } else if (sheet.getMaxColumns() > maxCols && typeof sheet.deleteColumns === 'function') {
    sheet.deleteColumns(maxCols + 1, sheet.getMaxColumns() - maxCols);
  }

  // Bagian Atas (Baris 1-6): Blok Konfigurasi Uji & Ringkasan Hasil
  const topLabels = [
    ['window_samples (N)', DEFAULT_CONFIG.window_samples, 'other_gases_percent', DEFAULT_CONFIG.other_gases_percent, '', 'Status Pengukuran', '', 'Status Resmi ESP32', '-', '', 'Noise Floor Tunak (25 Akhir)', 'Min', 'P95', 'Saran TBD (2.5x P95)'],
    ['min_stable_duration_ms', DEFAULT_CONFIG.min_stable_duration_ms, 'timeout_s', DEFAULT_CONFIG.timeout_s, '', 'Waktu Lock (detik)', '', 'N2 Resmi ESP32 (%)', '-', '', 'win_range (%)', '', '', ''],
    ['max_range_percent (TBD)', DEFAULT_CONFIG.max_range_percent, 'hardware_id', '-', '', 'Sampel ke- (idx)', '', 'O2 Cal Resmi ESP32 (%)', '-', '', 'win_stddev (%)', '', '', ''],
    ['max_stddev_percent (TBD)', DEFAULT_CONFIG.max_stddev_percent, 'measurement_id', '-', '', 'N2 Hasil Lock Sheet (%)', '', 'Jumlah Sampel Resmi', '-', '', 'win_abs_slope (%/s)', '', '', ''],
    ['max_abs_slope_percent_per_s (TBD)', DEFAULT_CONFIG.max_abs_slope_percent_per_s, 'started_at_wib', '-', '', 'Jumlah Reset Timer sblm Lock', '', 'Range / SD / Slope ESP32', '-', '', 'Catatan Penutup', '-', '', ''],
    ['calibration_factor (k)', DEFAULT_CONFIG.calibration_factor, 'config_source', 'V2.4 default', '', '|N2 Lock − Tunak| (%)', '', 'Validasi Sheet vs ESP32', '', '', 'Aturan Input V2.4', 'Measurement: o2_cal | Auto-Cal: o2_raw (20.95/mean_raw)', '', ''],
  ];
  sheet.getRange(1, 1, 6, 14).setValues(topLabels);

  applyTopSummaryFormulas_(sheet, lastRow, sep);

  // Format Bagian Atas (Baris 1-6) dengan alinea konsisten (teks rata kiri, angka rata kanan)
  sheet.getRange('A1:A6').setBackground('#e0f2fe').setFontWeight('bold');
  sheet.getRange('B1:B6').setBackground('#fef9c3').setFontWeight('bold');
  sheet.getRange('C1:C6').setBackground('#e0f2fe').setFontWeight('bold');
  sheet.getRange('D1:D6').setBackground('#f8fafc');
  sheet.getRange('F1:F6').setBackground('#dcfce7').setFontWeight('bold');
  sheet.getRange('G1:G6').setBackground('#f0fdf4');
  sheet.getRange('H1:H6').setBackground('#ede9fe').setFontWeight('bold');
  sheet.getRange('I1:I6').setBackground('#f5f3ff');
  sheet.getRange('K1:N1').setBackground('#1e293b').setFontColor('#ffffff').setFontWeight('bold');
  sheet.getRange('K2:K6').setBackground('#f1f5f9').setFontWeight('bold');
  sheet.getRange('L2:N4').setBackground('#f8fafc');
  sheet.getRange('B1').setNumberFormat('0');
  sheet.getRange('B2').setNumberFormat('0');
  sheet.getRange('B3:B4').setNumberFormat('0.0000');
  sheet.getRange('B5').setNumberFormat('0.00000');
  sheet.getRange('B6').setNumberFormat('0.000000');
  sheet.getRange('D1').setNumberFormat('0.00');
  sheet.getRange('D2').setNumberFormat('0');
  sheet.getRange('G2').setNumberFormat('0.00');
  sheet.getRange('G3').setNumberFormat('0');
  sheet.getRange('G4').setNumberFormat('0.0000');
  sheet.getRange('G5').setNumberFormat('0');
  sheet.getRange('G6').setNumberFormat('0.0000');
  sheet.getRange('L2:N4').setNumberFormat('0.00000');
  sheet.getRange('L5:N6').setWrap(false);
  sheet.getRange('K1:K6').setWrap(true);
  sheet.getRange('A7').setValue('Tag Skenario (POS/CAL/NEG)').setBackground('#f1f5f9').setFontWeight('bold');
  sheet.getRange('B7').setValue('').setBackground('#fef9c3');
  sheet.getRange('C7').setValue('Catatan Lingkungan').setBackground('#f1f5f9').setFontWeight('bold');
  sheet.getRange('D7').setValue('').setBackground('#f8fafc');
  sheet.setRowHeights(1, 7, 28);

  // Baris 8: Pemisah keterangan grup kolom
  sheet.getRange('A8').setValue('BAGIAN BAWAH: 13 KOLOM INTI ANALISIS (A–M) + 5 SERI BANTU GRAFIK (N–R) + OPSIONAL TEKANAN (S)').setFontWeight('bold').setFontColor('#334155');

  // Baris 9: Header 13 Kolom Fokus (A..M) + 5 Kolom Seri Bantu Grafik (N..R) + pressure_mbar (S)
  const headers = [
    'idx',
    't_s',
    'o2_raw',
    'o2_cal',
    'win_mean',
    'win_range',
    'win_stddev',
    'win_abs_slope',
    'cek_R_SD_SL',
    'win_pass',
    'stable_ms',
    'n2_window',
    'lock_flag',
    'titik_lock_o2',
    'batas_range',
    'batas_stddev',
    'batas_slope',
    'target_stable_ms',
    'pressure_mbar',
  ];
  sheet.getRange(HEADER_ROW, 1, 1, headers.length)
    .setValues([headers])
    .setBackground('#0f172a')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setHorizontalAlignment('center');

  // Rumus Baris 10..lastRow untuk kolom D..R
  writeRowFormulasRange_(sheet, DATA_START_ROW, lastRow, sep);

  // Format angka tabel bawah
  sheet.getRange(DATA_START_ROW, 1, TEMPLATE_DATA_ROWS, 1).setNumberFormat('0');
  sheet.getRange(DATA_START_ROW, 2, TEMPLATE_DATA_ROWS, 1).setNumberFormat('0.00');
  sheet.getRange(DATA_START_ROW, 3, TEMPLATE_DATA_ROWS, 4).setNumberFormat('0.0000');
  sheet.getRange(DATA_START_ROW, 7, TEMPLATE_DATA_ROWS, 2).setNumberFormat('0.00000');
  sheet.getRange(DATA_START_ROW, 11, TEMPLATE_DATA_ROWS, 1).setNumberFormat('0');
  sheet.getRange(DATA_START_ROW, 12, TEMPLATE_DATA_ROWS, 1).setNumberFormat('0.0000');
  sheet.getRange(DATA_START_ROW, 14, TEMPLATE_DATA_ROWS, 4).setNumberFormat('0.00000');
  sheet.getRange(DATA_START_ROW, 18, TEMPLATE_DATA_ROWS, 2).setNumberFormat('0.0');

  // Merge A8:G8 (judul bagian bawah) dan L5:R5 / L6:R6 (catatan panjang agar tidak memotong/melebarkan kolom L)
  applySheetLayoutMerges_(sheet);
  applyTrialSheetAlignments_(sheet, lastRow);

  // Tanpa freeze baris agar seluruh area atas maupun bawah leluasa terlihat tanpa terpotong scroll
  sheet.setFrozenRows(0);

  // Conditional Formatting yang jelas untuk memonitor pergerakan B1-B5
  applyTemplateConditionalFormatting_(sheet, lastRow, sep);

  // Auto adjustment lebar kolom agar seluruh label & angka terbaca utuh
  autoAdjustColumns_(sheet);

  // Pasang 4 kurva monitoring langsung pada template (menjangkau hingga baris 220 awal; di-refresh saat finalize)
  autoGenerateTbdCharts(sheet, 200);
  applyTrialBackLinks_(ss, sheet, null, null);

  sheet.hideSheet();
  return sheet;
}

function applyTopSummaryFormulas_(sheet, lastRow, sep) {
  const s = sep || ';';
  const formulasG = [
    ['=IF(COUNTA(A10:A' + lastRow + ')=0' + s + '"MENUNGGU SAMPEL..."' + s + 'IF(COUNTIF(M10:M' + lastRow + s + '"LOCK*")>0' + s + '"LOCK BERHASIL"' + s + '"TIMEOUT / GAGAL"))'],
    ['=IFERROR(INDEX(B10:B' + lastRow + s + 'MATCH("LOCK*"' + s + 'M10:M' + lastRow + s + '0))' + s + '"-")'],
    ['=IFERROR(INDEX(A10:A' + lastRow + s + 'MATCH("LOCK*"' + s + 'M10:M' + lastRow + s + '0))' + s + '"-")'],
    ['=IFERROR(INDEX(L10:L' + lastRow + s + 'MATCH("LOCK*"' + s + 'M10:M' + lastRow + s + '0))' + s + '"-")'],
    ['=IF(COUNT(A10:A' + lastRow + ')<2' + s + '0' + s + 'SUMPRODUCT((J10:J' + (lastRow - 1) + '=TRUE)*(J11:J' + lastRow + '=FALSE)*(A11:A' + lastRow + '<>"")*(ROW(J10:J' + (lastRow - 1) + ')<IFERROR(MATCH("LOCK*"' + s + 'M10:M' + lastRow + s + '0)+9' + s + '99999))))'],
    ['=IF(OR(NOT(ISNUMBER(G4))' + s + 'COUNT(L10:L' + lastRow + ')<1)' + s + '"-"' + s + 'ABS(G4-AVERAGE(OFFSET(L10' + s + 'MAX(0' + s + 'COUNTA(A10:A' + lastRow + ')-MIN(20' + s + 'COUNT(L10:L' + lastRow + ')))' + s + '0' + s + 'MIN(20' + s + 'COUNT(L10:L' + lastRow + '))' + s + '1))))'],
  ];
  sheet.getRange(1, 7, 6, 1).setFormulas(formulasG);

  sheet.getRange('I6').setFormula(
    '=IF(OR(I1="-"' + s + 'I1="")' + s + '"MENUNGGU FINAL"' + s + 'IF(AND(I1="completed"' + s + 'G1="LOCK BERHASIL"' + s + 'ISNUMBER(I2)' + s + 'ISNUMBER(G4))' + s + '"COCOK (Δ="&FIXED(ABS(G4-I2)' + s + '4)&"%) | Δidx="&FIXED(ABS(G3-I4)' + s + '0)' + s + 'IF(AND(I1="failed"' + s + 'G1="TIMEOUT / GAGAL")' + s + '"COCOK (SAMA-SAMA GAGAL/TIMEOUT)"' + s + '"BEDA STATUS / PERLU CEK")))'
  );

  const noiseCols = ['F', 'G', 'H'];
  const noiseFormulas = noiseCols.map((col, idx) => {
    const r = 2 + idx;
    const tailExpr = 'OFFSET(' + col + '10' + s + 'MAX(0' + s + 'COUNTA(A10:A' + lastRow + ')-MIN(25' + s + 'COUNT(' + col + '10:' + col + lastRow + ')))' + s + '0' + s + 'MIN(25' + s + 'COUNT(' + col + '10:' + col + lastRow + '))' + s + '1)';
    return [
      '=IF(COUNT(' + col + '10:' + col + lastRow + ')<3' + s + '"-"' + s + 'MIN(' + tailExpr + '))',
      '=IF(COUNT(' + col + '10:' + col + lastRow + ')<3' + s + '"-"' + s + 'PERCENTILE(' + tailExpr + s + '95/100))',
      '=IF(ISNUMBER(M' + r + ')' + s + 'M' + r + '*5/2' + s + '"-")',
    ];
  });
  sheet.getRange(2, 12, 3, 3).setFormulas(noiseFormulas);
}

function buildRowFormulas_(r, sep) {
  const s = sep || ';';
  const colD = '=IF(OR(A' + r + '=""' + s + 'C' + r + '="")' + s + '""' + s + 'C' + r + '*$B$6)';
  const colE = '=IF(OR(A' + r + '=""' + s + 'A' + r + '<$B$1)' + s + '""' + s + 'AVERAGE(OFFSET(D' + r + s + '-($B$1-1)' + s + '0' + s + '$B$1' + s + '1)))';
  const colF = '=IF(OR(A' + r + '=""' + s + 'A' + r + '<$B$1)' + s + '""' + s + 'MAX(OFFSET(D' + r + s + '-($B$1-1)' + s + '0' + s + '$B$1' + s + '1))-MIN(OFFSET(D' + r + s + '-($B$1-1)' + s + '0' + s + '$B$1' + s + '1)))';
  const colG = '=IF(OR(A' + r + '=""' + s + 'A' + r + '<$B$1)' + s + '""' + s + 'STDEVP(OFFSET(D' + r + s + '-($B$1-1)' + s + '0' + s + '$B$1' + s + '1)))';
  const colH = '=IF(OR(A' + r + '=""' + s + 'A' + r + '<$B$1)' + s + '""' + s + 'IFERROR(ABS(SLOPE(OFFSET(D' + r + s + '-($B$1-1)' + s + '0' + s + '$B$1' + s + '1)' + s + 'OFFSET(B' + r + s + '-($B$1-1)' + s + '0' + s + '$B$1' + s + '1)))' + s + '0))';
  const colI = '=IF(OR(A' + r + '=""' + s + 'A' + r + '<$B$1)' + s + '""' + s + 'IF(F' + r + '<=$B$3' + s + '"R✓"' + s + '"R✗")&" "&IF(G' + r + '<=$B$4' + s + '"SD✓"' + s + '"SD✗")&" "&IF(H' + r + '<=$B$5' + s + '"SL✓"' + s + '"SL✗"))';
  const colJ = '=IF(A' + r + '=""' + s + '""' + s + 'IF(A' + r + '<$B$1' + s + 'FALSE' + s + 'AND(F' + r + '<=$B$3' + s + 'G' + r + '<=$B$4' + s + 'H' + r + '<=$B$5)))';
  const colK = r === DATA_START_ROW
    ? '=IF(A' + r + '=""' + s + '""' + s + '0)'
    : '=IF(A' + r + '=""' + s + '""' + s + 'IF(NOT(J' + r + ')' + s + '0' + s + 'IF(NOT(J' + (r - 1) + ')' + s + '0' + s + 'ROUND(K' + (r - 1) + '+(B' + r + '-B' + (r - 1) + ')*1000' + s + '0))))';
  const colL = '=IF(E' + r + '=""' + s + '""' + s + '100-E' + r + '-$D$1)';
  const colM = r === DATA_START_ROW
    ? '=IF(A' + r + '=""' + s + '""' + s + '"")'
    : '=IF(A' + r + '=""' + s + '""' + s + 'IF(AND(ISNUMBER(K' + r + ')' + s + 'K' + r + '>=$B$2' + s + 'B' + r + '<=$D$2' + s + 'COUNTIF($M$10:M' + (r - 1) + s + '"LOCK (*")=0)' + s + '"LOCK ("&FIXED(L' + r + s + '3)&"%)"' + s + '""))';
  const colN = '=IF(A' + r + '=""' + s + '""' + s + 'IF(LEFT(M' + r + s + '4)="LOCK"' + s + 'D' + r + s + '""))';
  const colO = '=IF(OR(A' + r + '=""' + s + 'A' + r + '<$B$1)' + s + '""' + s + '$B$3)';
  const colP = '=IF(OR(A' + r + '=""' + s + 'A' + r + '<$B$1)' + s + '""' + s + '$B$4)';
  const colQ = '=IF(OR(A' + r + '=""' + s + 'A' + r + '<$B$1)' + s + '""' + s + '$B$5)';
  const colR = '=IF(A' + r + '=""' + s + '""' + s + '$B$2)';

  return [colD, colE, colF, colG, colH, colI, colJ, colK, colL, colM, colN, colO, colP, colQ, colR];
}

function writeRowFormulasRange_(sheet, startRow, endRow, sep) {
  const s = sep || ';';
  const rows = [];
  for (let r = startRow; r <= endRow; r++) {
    rows.push(buildRowFormulas_(r, s));
  }
  if (rows.length > 0) {
    sheet.getRange(startRow, 4, rows.length, 15).setFormulas(rows);
  }
}

function applyTemplateConditionalFormatting_(sheet, lastRow, sep) {
  const s = sep || ';';
  const rules = [
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=AND(A10<>""' + s + 'J10=TRUE)')
      .setBackground('#dcfce7')
      .setFontColor('#166534')
      .setRanges([sheet.getRange('J10:J' + lastRow)])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextStartsWith('LOCK')
      .setBackground('#bbf7d0')
      .setFontColor('#14532d')
      .setBold(true)
      .setRanges([sheet.getRange('M10:M' + lastRow)])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenNumberGreaterThan(0)
      .setBackground('#fef9c3')
      .setFontColor('#854d0e')
      .setRanges([sheet.getRange('K10:K' + lastRow)])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextContains('✗')
      .setBackground('#fee2e2')
      .setFontColor('#991b1b')
      .setRanges([sheet.getRange('I10:I' + lastRow)])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('R✓ SD✓ SL✓')
      .setBackground('#dcfce7')
      .setFontColor('#166534')
      .setRanges([sheet.getRange('I10:I' + lastRow)])
      .build(),
  ];
  sheet.setConditionalFormatRules(rules);
}

// ---------------------------------------------------------------------------
// 3. AUTOGENERATE 4 KURVA MONITORING INTERAKTIF (KOLOM T)
// ---------------------------------------------------------------------------

function autoGenerateActiveSheetCharts() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getActiveSheet();
  if (!sheet || sheet.getName() === MATRIX_SHEET_NAME || sheet.getName() === SUMMARY_SHEET_NAME || sheet.getName() === SOP_SUMMARY_SHEET_NAME) {
    throw new Error('Pilih salah satu tab simulasi pengujian terlebih dahulu.');
  }
  return autoGenerateTbdCharts(sheet);
}

function autoGenerateTbdCharts(sheet, explicitSampleCount) {
  if (!sheet) throw new Error('Sheet target tidak ditemukan.');
  let count = Number(explicitSampleCount || 0);
  if (!count || count < 1) {
    count = countDataSamples_(sheet);
  }
  const numRows = Math.max(count + 1, 21); // Minimal mencakup 20 sampel + header baris 9

  sheet.getCharts().forEach((c) => sheet.removeChart(c));

  const rngTime = sheet.getRange(HEADER_ROW, 2, numRows, 1);      // B: t_s
  const rngO2Cal = sheet.getRange(HEADER_ROW, 4, numRows, 1);     // D: o2_cal
  const rngMean = sheet.getRange(HEADER_ROW, 5, numRows, 1);      // E: win_mean
  const rngRange = sheet.getRange(HEADER_ROW, 6, numRows, 1);     // F: win_range
  const rngStd = sheet.getRange(HEADER_ROW, 7, numRows, 1);       // G: win_stddev
  const rngSlope = sheet.getRange(HEADER_ROW, 8, numRows, 1);     // H: win_abs_slope
  const rngStableMs = sheet.getRange(HEADER_ROW, 11, numRows, 1); // K: stable_ms
  const rngLockPt = sheet.getRange(HEADER_ROW, 14, numRows, 1);   // N: titik_lock_o2
  const rngMaxRange = sheet.getRange(HEADER_ROW, 15, numRows, 1); // O: batas_range (B3)
  const rngMaxStd = sheet.getRange(HEADER_ROW, 16, numRows, 1);   // P: batas_stddev (B4)
  const rngMaxSlope = sheet.getRange(HEADER_ROW, 17, numRows, 1); // Q: batas_slope (B5)
  const rngTargetMs = sheet.getRange(HEADER_ROW, 18, numRows, 1); // R: target_stable_ms (B2)

  // Kurva 1: Peluruhan Penuh O2 Calibrated (0-21%) & Titik Lock
  const chartFull = sheet.newChart()
    .setChartType(Charts.ChartType.LINE)
    .addRange(rngTime).addRange(rngO2Cal).addRange(rngMean).addRange(rngLockPt)
    .setMergeStrategy(Charts.ChartMergeStrategy.MERGE_COLUMNS)
    .setNumHeaders(1)
    .setOption('title', '1. Grafik O2 Sepanjang Pengukuran (0–21%) & Titik LOCK')
    .setOption('hAxis', { title: 'Waktu Pengukuran t_s (detik)' })
    .setOption('vAxis', { title: 'O2 Calibrated (%)', viewWindow: { min: 0 } })
    .setOption('series', {
      0: { lineWidth: 2, color: '#2563eb' },
      1: { lineWidth: 3, lineDashStyle: [4, 2], color: '#eab308' },
      2: { lineWidth: 0, pointSize: 10, color: '#dc2626' },
    })
    .setOption('width', 680)
    .setOption('height', 300)
    .setPosition(9, 20, 0, 0)
    .build();

  // Kurva 2: Zoom Ekor Tunak O2 (0.0–1.0% untuk Nitrogen murni, Auto-Zoom bila udara/gas campuran)
  let zoomTitle = '2. Perbesaran (Zoom) Akhir O2 (0.0%–1.0%) — Cek Lock Prematur';
  let zoomWindow = { min: 0, max: 1.0 };
  if (count >= 2) {
    const kFactor = Number(sheet.getRange('B6').getValue()) || 1.0;
    const rawCol = sheet.getRange(DATA_START_ROW, 3, count, 1).getValues();
    const o2Cals = [];
    for (let i = 0; i < rawCol.length; i++) {
      const v = Number(rawCol[i][0]);
      if (rawCol[i][0] !== '' && !isNaN(v)) o2Cals.push(v * kFactor);
    }
    if (o2Cals.length >= 2) {
      const tail = o2Cals.slice(Math.max(0, o2Cals.length - 25));
      const tailMin = arrayMin_(tail);
      const tailMax = arrayMax_(tail);
      if (tailMin > 1.2) {
        const zMin = Math.max(0, Number((tailMin - 0.15).toFixed(2)));
        const zMax = Number((tailMax + 0.15).toFixed(2));
        zoomWindow = { min: zMin, max: zMax };
        zoomTitle = '2. Perbesaran (Zoom) O2 (' + zMin.toFixed(2) + '%–' + zMax.toFixed(2) + '%) — Cek Kestabilan';
      }
    }
  }

  const chartZoom = sheet.newChart()
    .setChartType(Charts.ChartType.LINE)
    .addRange(rngTime).addRange(rngO2Cal).addRange(rngMean).addRange(rngLockPt)
    .setMergeStrategy(Charts.ChartMergeStrategy.MERGE_COLUMNS)
    .setNumHeaders(1)
    .setOption('title', zoomTitle)
    .setOption('hAxis', { title: 'Waktu Pengukuran t_s (detik)' })
    .setOption('vAxis', { title: 'O2 Calibrated (%)', viewWindow: zoomWindow })
    .setOption('series', {
      0: { lineWidth: 2, color: '#2563eb' },
      1: { lineWidth: 3, lineDashStyle: [4, 2], color: '#eab308' },
      2: { lineWidth: 0, pointSize: 10, color: '#dc2626' },
    })
    .setOption('width', 680)
    .setOption('height', 300)
    .setPosition(25, 20, 0, 0)
    .build();

  // Kurva 3: Monitoring Range (vs B3) & Stddev Populasi (vs B4)
  const chartSpread = sheet.newChart()
    .setChartType(Charts.ChartType.LINE)
    .addRange(rngTime)
    .addRange(rngRange).addRange(rngMaxRange)
    .addRange(rngStd).addRange(rngMaxStd)
    .setMergeStrategy(Charts.ChartMergeStrategy.MERGE_COLUMNS)
    .setNumHeaders(1)
    .setOption('title', '3. Guncangan O2: Rentang (Range vs B3) & Sebaran (Stddev vs B4)')
    .setOption('hAxis', { title: 'Waktu Pengukuran t_s (detik)' })
    .setOption('vAxis', { title: 'Sebaran O2 (%)', viewWindow: { min: 0, max: 0.15 } })
    .setOption('series', {
      0: { lineWidth: 2, color: '#dc2626' },
      1: { lineWidth: 3, lineDashStyle: [6, 4], color: '#eab308' },
      2: { lineWidth: 2, color: '#16a34a' },
      3: { lineWidth: 2, lineDashStyle: [6, 4], color: '#2563eb' },
    })
    .setOption('width', 680)
    .setOption('height', 300)
    .setPosition(41, 20, 0, 0)
    .build();

  // Kurva 4: Combo Dual-Axis |Slope| (vs B5) & Timer stable_ms (vs B2)
  const chartSlopeTimer = sheet.newChart()
    .setChartType(Charts.ChartType.COMBO)
    .addRange(rngTime)
    .addRange(rngSlope).addRange(rngMaxSlope)
    .addRange(rngStableMs).addRange(rngTargetMs)
    .setMergeStrategy(Charts.ChartMergeStrategy.MERGE_COLUMNS)
    .setNumHeaders(1)
    .setOption('title', '4. Kecepatan Perubahan O2 (|Slope| vs B5) & Stopwatch Stabil (stable_ms vs B2)')
    .setOption('hAxis', { title: 'Waktu Pengukuran t_s (detik)' })
    .setOption('vAxes', {
      0: { title: '|Slope| (%/s)', viewWindow: { min: 0, max: 0.02 } },
      1: { title: 'Durasi Stabil (ms)', viewWindow: { min: 0 } },
    })
    .setOption('series', {
      0: { type: 'line', targetAxisIndex: 0, lineWidth: 2, color: '#2563eb' },
      1: { type: 'line', targetAxisIndex: 0, lineWidth: 3, lineDashStyle: [6, 4], color: '#eab308' },
      2: { type: 'area', targetAxisIndex: 1, lineWidth: 2, color: '#16a34a' },
      3: { type: 'line', targetAxisIndex: 1, lineWidth: 2, lineDashStyle: [6, 4], color: '#dc2626' },
    })
    .setOption('width', 680)
    .setOption('height', 320)
    .setPosition(57, 20, 0, 0)
    .build();

  [chartFull, chartZoom, chartSpread, chartSlopeTimer].forEach((c) => sheet.insertChart(c));
  return 4;
}

// ---------------------------------------------------------------------------
// 4. MESIN EVALUASI STABILITY WINDOW (100% IDENTIK FIRMWARE C++ DOUBLE)
// ---------------------------------------------------------------------------

function clampWindowSamples_(n) {
  const num = Math.floor(Number(n) || 10);
  if (num < 5) return 5;
  if (num > 60) return 60;
  return num;
}

function selectSteadyTailWindows_(validList, maxCount) {
  const arr = Array.isArray(validList) ? validList : [];
  if (!arr.length) return [];
  const limit = Number(maxCount || 25);
  const startCap = Math.max(0, arr.length - limit);
  const minKeep = Math.min(5, arr.length);
  let calmStart = arr.length;
  for (let i = arr.length - 1; i >= startCap; i--) {
    const r = arr[i];
    const rng = Number(r.winRange !== undefined ? r.winRange : r.win_range);
    const slp = Number(r.winAbsSlope !== undefined ? r.winAbsSlope : r.win_abs_slope);
    const isCalm = !isNaN(rng) && !isNaN(slp) && rng <= 0.08 && slp <= 0.008;
    if (isCalm) {
      calmStart = i;
    } else if (arr.length - 1 - i >= minKeep) {
      break;
    }
  }
  const effectiveStart = Math.max(startCap, Math.min(calmStart, arr.length - minKeep));
  return arr.slice(effectiveStart);
}

function evaluateStabilityWindow_(samples, config) {
  const cfg = Object.assign({}, DEFAULT_CONFIG, config || {});
  const mode = cfg.mode === 'auto_calibration' ? 'auto_calibration' : 'measurement';
  const N = clampWindowSamples_(cfg.window_samples);
  const minStableMs = Number(cfg.min_stable_duration_ms);
  const maxRange = Number(cfg.max_range_percent);
  const maxStddev = Number(cfg.max_stddev_percent);
  const maxAbsSlope = Number(cfg.max_abs_slope_percent_per_s);
  const factor = Number(cfg.calibration_factor);
  const otherGases = Number(cfg.other_gases_percent);
  const timeoutS = Number(cfg.timeout_s);

  const ring = [];
  let criteriaActive = false;
  let criteriaStartedS = 0;
  let resetCount = 0;
  let lockedRow = null;
  let lastBlocker = '-';
  let timedOutAfterStable = false;
  const validWindowN2 = [];
  const rows = [];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const tS = Number(s.t_s);
    const o2Raw = Number(s.o2_raw);
    const o2Cal = o2Raw * factor;
    const evalVal = mode === 'auto_calibration' ? o2Raw : o2Cal;

    ring.push({ tS: tS, o2Raw: o2Raw, o2Cal: o2Cal, val: evalVal });
    if (ring.length > N) ring.shift();

    const full = ring.length === N;
    let winMean = null;
    let winRange = null;
    let winStddev = null;
    let winAbsSlope = null;
    let passRange = false;
    let passStd = false;
    let passSlope = false;
    let criteria = false;
    let stableMs = 0;
    let n2Window = null;

    if (full) {
      const originS = ring[0].tS;
      let minVal = Infinity;
      let maxVal = -Infinity;
      let sumY = 0;
      let sumX = 0;

      for (let j = 0; j < N; j++) {
        const y = ring[j].val;
        const x = ring[j].tS - originS;
        if (y < minVal) minVal = y;
        if (y > maxVal) maxVal = y;
        sumY += y;
        sumX += x;
      }

      const meanY = sumY / N;
      const meanX = sumX / N;
      let variance = 0;
      let num = 0;
      let den = 0;

      for (let j = 0; j < N; j++) {
        const dy = ring[j].val - meanY;
        const dx = (ring[j].tS - originS) - meanX;
        variance += dy * dy;
        num += dx * dy;
        den += dx * dx;
      }

      winMean = meanY;
      winRange = maxVal - minVal;
      winStddev = Math.sqrt(variance / N); // Populasi (/N), identik stability_window.cpp
      const slope = den > 0 ? num / den : 0;
      winAbsSlope = Math.abs(slope);

      passRange = winRange <= maxRange;
      passStd = winStddev <= maxStddev;
      passSlope = winAbsSlope <= maxAbsSlope;
      criteria = passRange && passStd && passSlope;

      if (!criteria) {
        if (criteriaActive && !lockedRow) {
          resetCount++;
        }
        criteriaActive = false;
        criteriaStartedS = 0;
        stableMs = 0;

        const failedList = [];
        if (!passRange) failedList.push('Range');
        if (!passStd) failedList.push('Stddev');
        if (!passSlope) failedList.push('Slope');
        lastBlocker = failedList.join('+');
      } else {
        if (!criteriaActive) {
          criteriaActive = true;
          criteriaStartedS = tS;
          stableMs = 0;
        } else {
          stableMs = Math.round((tS - criteriaStartedS) * 1000);
        }
      }

      n2Window = 100 - (mode === 'auto_calibration' ? winMean * factor : winMean) - otherGases; // Unclamped sesuai Bab 11.4
      validWindowN2.push({
        tS: tS,
        n2: n2Window,
        winMeanVal: winMean,
        winRange: winRange,
        winStddev: winStddev,
        winAbsSlope: winAbsSlope,
      });

      if (!lockedRow && criteria && stableMs >= minStableMs) {
        if (tS <= timeoutS) {
          const candFactor = mode === 'auto_calibration' && winMean > 0 ? 20.95 / winMean : null;
          lockedRow = {
            idx: Number(s.idx || i + 1),
            tS: tS,
            n2Lock: n2Window,
            o2CalMean: mode === 'auto_calibration' ? winMean * factor : winMean,
            o2RawMean: mode === 'auto_calibration' ? winMean : (factor > 0 ? winMean / factor : winMean),
            stableMs: stableMs,
            resetCountBeforeLock: resetCount,
            lastBlockerBeforeLock: lastBlocker,
            autoCalFactor: candFactor,
            ambientValid: mode === 'auto_calibration'
              ? (winMean >= 19.0 && winMean <= 21.5 && candFactor !== null && candFactor >= 0.5 && candFactor <= 1.5)
              : null,
          };
        } else {
          timedOutAfterStable = true;
        }
      }
    } else if (criteriaActive) {
      criteriaActive = false;
      criteriaStartedS = 0;
    }

    rows.push({
      idx: Number(s.idx || i + 1),
      t_s: tS,
      o2_raw: o2Raw,
      o2_cal: o2Cal,
      win_mean: winMean,
      win_range: winRange,
      win_stddev: winStddev,
      win_abs_slope: winAbsSlope,
      win_pass: criteria,
      stable_ms: stableMs,
      n2_window: n2Window,
    });
  }

  const calmTail = selectSteadyTailWindows_(validWindowN2, 25);
  let n2Ref = null;
  let valRef = null;
  if (calmTail.length > 0) {
    let sumRef = 0;
    let sumValRef = 0;
    for (let k = 0; k < calmTail.length; k++) {
      sumRef += calmTail[k].n2;
      sumValRef += calmTail[k].winMeanVal;
    }
    n2Ref = sumRef / calmTail.length;
    valRef = sumValRef / calmTail.length;
  }

  return {
    mode: mode,
    locked: Boolean(lockedRow),
    lockInfo: lockedRow,
    resetCount: lockedRow ? lockedRow.resetCountBeforeLock : resetCount,
    lastBlocker: lockedRow ? lockedRow.lastBlockerBeforeLock : (timedOutAfterStable ? 'TIMEOUT' : lastBlocker),
    n2Ref: n2Ref,
    valRef: valRef,
    deltaN2: lockedRow && n2Ref !== null ? Math.abs(lockedRow.n2Lock - n2Ref) : null,
    deltaRaw: lockedRow && valRef !== null && mode === 'auto_calibration' ? Math.abs(lockedRow.o2RawMean - valRef) : null,
    validWindowCount: validWindowN2.length,
    rows: rows,
  };
}

// ---------------------------------------------------------------------------
// 5. TAB MATRIKS_TBD (RINGKAS: 13 KOLOM A-M, ACUAN SEGARIS, TIMEOUT & REKOM TERBUKTI)
// ---------------------------------------------------------------------------

function matrixPresetHeaders_() {
  return [
    'Kode',
    'Nama Setelan',
    'Sampel (N)',
    'Tahan Stabil (ms)',
    'Batas Rentang (%)',
    'Batas Guncangan (%)',
    'Batas Kemiringan (%/s)',
    'Batas Waktu (ms)',
    'Lulus Uji Normal (%)',
    'Waktu Kunci (dtk)',
    '|N2 Lock − Tunak| (%)',
    'Lulus Sensor Tua k=1,25 (%)',
    'Kesimpulan',
  ];
}

function formatMatrixPresetTable_(matrix, startRow, totalRows) {
  const count = Math.max(1, totalRows || DEFAULT_TBD_PRESETS.length);
  matrix.getRange(startRow, 1, count, 8).setBackground('#fefce8');
  matrix.getRange(startRow, 9, count, 5).setBackground('#ffffff');
  matrix.getRange(startRow, 3, count, 2).setNumberFormat('0');
  matrix.getRange(startRow, 5, count, 3).setNumberFormat('0.00000');
  matrix.getRange(startRow, 8, count, 1).setNumberFormat('0');
  matrix.getRange(startRow, 9, count, 1).setNumberFormat('0.0%');
  matrix.getRange(startRow, 10, count, 1).setNumberFormat('0.00');
  matrix.getRange(startRow, 11, count, 1).setNumberFormat('0.0000');
  matrix.getRange(startRow, 12, count, 1).setNumberFormat('0.0%');
  matrix.getRange(startRow, 13, count, 1).setWrap(true);
}

function renderMatrixAcuanRow_(matrix, nfStats) {
  let desc = 'Menunggu simulasi data uji (menampilkan Batas Wajar 95% getaran sensor saat gas tenang di kolom E, F, G).';
  let rVal = '-';
  let sVal = '-';
  let slVal = '-';
  if (nfStats && typeof nfStats.range[2] === 'number' && !isNaN(nfStats.range[2])) {
    rVal = Number(nfStats.range[2]);
    sVal = Number(nfStats.stddev[2]);
    slVal = Number(nfStats.abs_slope[2]);
    desc = 'Patokan getaran sensor 95% saat gas diam (' + nfStats.sampleWindows + ' jendela tenang dari ' +
      nfStats.eligibleCount + ' uji normal | ' + nfStats.excludedClamped + ' uji N2 0% & ' +
      nfStats.excludedNeg + ' uji gangguan dipisah).' +
      (nfStats.fallbackClampedOnly ? ' (Catatan: baru ada uji N2 0%).' : '');
  }
  matrix.getRange(MATRIX_ACUAN_ROW, 1, 1, MATRIX_COL_COUNT).setValues([[
    'ACUAN',
    'Batas Wajar 95% (Saat Gas Diam)',
    10,
    '-',
    rVal,
    sVal,
    slVal,
    '-',
    '-',
    '-',
    '-',
    '-',
    desc,
  ]]);
  matrix.getRange(MATRIX_ACUAN_ROW, 1, 1, MATRIX_COL_COUNT)
    .setBackground('#e0f2fe')
    .setFontColor('#0c4a6e');
  matrix.getRange(MATRIX_ACUAN_ROW, 1, 1, 2).setFontWeight('bold');
  matrix.getRange(MATRIX_ACUAN_ROW, 5, 1, 3).setNumberFormat('0.00000').setFontWeight('bold');
  matrix.getRange(MATRIX_ACUAN_ROW, 13, 1, 1).setWrap(true);
}

function buildMatrixSheet_(ss, forceRebuild) {
  let sheet = ss.getSheetByName(MATRIX_SHEET_NAME);
  if (sheet && !forceRebuild && isMatrixSchemaCurrent_(sheet)) {
    return sheet;
  }
  if (sheet) {
    sheet.clear();
  } else {
    sheet = ss.insertSheet(MATRIX_SHEET_NAME);
  }
  if (sheet.getMaxRows() < 52) {
    sheet.insertRowsAfter(sheet.getMaxRows(), 52 - sheet.getMaxRows());
  }
  if (sheet.getMaxColumns() < MATRIX_COL_COUNT) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), MATRIX_COL_COUNT - sheet.getMaxColumns());
  }

  sheet.getRange('A1:M3').breakApart();
  sheet.getRange('A1').setValue('PENENTUAN NILAI 5 PARAMETER STABILITY (TBD) & BATAS WAKTU — RINGKAS & OTOMATIS').setFontSize(13).setFontWeight('bold');
  sheet.getRange('A1:M1').merge();
  sheet.getRange('A2').setValue('Bagian 1 = 5 angka final + Batas Waktu ke alat ESP32 | Bagian 2 = Perbandingan setelan (Acuan, P0–P6 & REKOM) | Bagian 3 = Legenda | Bagian 4 = Rumus Simulasi.').setFontColor('#475569').setWrap(true);
  sheet.getRange('A2:M2').merge();
  sheet.getRange('A3').setValue('Sumber Data Aktif: belum dijalankan — klik Menu "🔬 Analisis TBD Purity -> Simulasi Matriks_TBD".').setFontWeight('bold').setFontColor('#1e3a8a').setBackground('#eff6ff').setWrap(true);
  sheet.getRange('A3:M3').merge();

  renderMatrixRecommendations_(sheet, null, null, null, null, null);

  sheet.getRange('A15:M15').breakApart();
  sheet.getRange('A15').setValue('2. PERBANDINGAN SETELAN (ACUAN DIAM, P0–P6 & REKOM) — KOLOM C–H BISA DIUBAH').setFontSize(12).setFontWeight('bold');
  sheet.getRange('A15:M15').merge();

  const headers = matrixPresetHeaders_();
  sheet.getRange(MATRIX_PRESET_HEADER_ROW, 1, 1, MATRIX_COL_COUNT)
    .setValues([headers])
    .setBackground('#0f172a')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setWrap(true)
    .setHorizontalAlignment('center');
  applyMatrixHeaderNotes_(sheet);

  renderMatrixAcuanRow_(sheet, null);

  const presetRows = DEFAULT_TBD_PRESETS.map((p) => [
    p.code,
    p.label,
    p.window_samples,
    p.min_stable_duration_ms,
    p.max_range_percent,
    p.max_stddev_percent,
    p.max_abs_slope_percent_per_s,
    p.default_timeout_ms || 120000,
    '', '', '', '', '',
  ]);
  sheet.getRange(MATRIX_PRESET_START_ROW, 1, presetRows.length, MATRIX_COL_COUNT).setValues(presetRows);
  formatMatrixPresetTable_(sheet, MATRIX_PRESET_START_ROW, presetRows.length);

  sheet.getRange(MATRIX_REKOM_ROW, 1, 1, MATRIX_COL_COUNT).setValues([[
    'REKOM', 'Rekomendasi 5 Parameter TBD + Timeout', 10, 10000, 0.05, 0.02, 0.005, 120000, '', '', '', '', 'Menunggu simulasi',
  ]]);
  formatMatrixPresetTable_(sheet, MATRIX_REKOM_ROW, 1);
  sheet.getRange(MATRIX_REKOM_ROW, 1, 1, MATRIX_COL_COUNT).setBackground('#ecfdf5');

  renderMatrixColumnGuide_(sheet, MATRIX_LEGEND_TITLE_ROW);
  renderMatrixSimulationGuide_(sheet, MATRIX_SIM_GUIDE_TITLE_ROW, null);
  autoAdjustMatrixColumns_(sheet);
  sheet.setFrozenRows(0);
  return sheet;
}

function applyMatrixHeaderNotes_(matrix) {
  if (!matrix) return;
  const notes = [
    {
      col: 8,
      text:
        'BATAS WAKTU / TIMEOUT (ms) — Kolom H:\n' +
        'Batas maksimal waktu menunggu kestabilan sebelum alat berhenti otomatis & menutup solenoid.\n\n' +
        '• Satuan milidetik (ms): misal 100000 ms = 100 detik (untuk UI Dashboard dibagi 1000).\n' +
        '• Standar V2.4 = 120000 ms (120 detik), rentang sah 10.000–600.000 ms.\n' +
        '• Di tabel P0–P6 kolom H (kuning) bisa diubah manual untuk uji-coba: tab yang mengunci melewati batas ini akan otomatis dihitung TIMEOUT / GAGAL.'
    },
    {
      col: 9,
      text:
        'LULUS UJI NORMAL (%) — Kolom I:\n' +
        'Rumus: (Jumlah tab normal POS yang berhasil LOCK sebelum Batas Waktu H ÷ Total tab normal POS) × 100%\n\n' +
        '• Seluruh tab normal POS (termasuk Ekor Datar 0%) disimulasikan satu per satu.\n' +
        '• Tab gangguan (NEG) tidak dicampur ke persentase ini.\n' +
        '• Target wajib: 100,0%.'
    },
    {
      col: 10,
      text:
        'WAKTU KUNCI (dtk) — Kolom J:\n' +
        'Rumus: Rata-rata detik LOCK khusus dari tab normal (POS) yang berhasil mengunci.\n\n' +
        '• Dihitung dari selisih waktu sampel saat LOCK terhadap sampel awal.\n' +
        '• Target ideal: ≤ 45 detik (makin cepat makin hemat gas Nitrogen).\n' +
        '• Rekor terlama (Max Lock) dari kolom ini ikut dipakai menghitung rekomendasi Batas Waktu di D13.\n' +
        '• Tanda "-" muncul pada baris ACUAN atau bila Lulus Uji Normal = 0,0%.'
    },
    {
      col: 11,
      text:
        'RATA-RATA |N2 Lock − Tunak| (%) — Kolom K:\n' +
        'Nilai rata-rata dari kolom L (|N2 Lock − Tunak|) pada seluruh pengujian normal (POS) yang berhasil mengunci saat disimulasikan memakai setelan baris ini.\n\n' +
        'Rumus per pengujian: |N2 Lock − N2 Tunak|\n' +
        'Target lulus: ≤ 0,03% (makin dekat 0 makin akurat).\n' +
        'Tanda "-" muncul pada baris ACUAN atau bila belum ada pengujian yang berhasil mengunci (Lulus Uji Normal = 0,0%).'
    },
    {
      col: 12,
      text:
        'LULUS SENSOR TUA k=1,25 (%) — Kolom L:\n' +
        'Rumus: (Jumlah tab normal POS yang tetap LOCK sebelum Batas Waktu H saat k_uji = max(k_tab, 1,25) ÷ Total tab normal POS) × 100%\n\n' +
        '• Menyimulasikan sensor menua 1–2 tahun sehingga faktor kalibrasi naik hingga 1,25× (kedipan angka membesar s.d. +25%).\n' +
        '• Target wajib: 100,0% agar setelan tetap awet tanpa gagal kunci di lapangan.'
    },
    {
      col: 13,
      text:
        'KESIMPULAN — Kolom M:\n' +
        'Vonis gabungan dari seluruh hasil uji per baris setelan:\n' +
        '1. Lulus Uji Normal (I) = 100%\n' +
        '2. Lulus Sensor Tua k=1,25 (L) = 100%\n' +
        '3. Rata-rata |N2 Lock − Tunak| (K) ≤ 0,03%\n' +
        '4. Bebas salah kunci pada uji gangguan NEG di balik layar\n' +
        '5. Lulus Auto-Cal (jika ada) & seragam antar-tag gas (≤ 0,05%)\n\n' +
        '⭐ LAYAK DIPAKAI = lulus seluruh syarat & rata-rata Waktu Kunci ≤ 45 detik.'
    }
  ];
  notes.forEach((n) => {
    const cell = matrix.getRange(MATRIX_PRESET_HEADER_ROW, n.col);
    if (typeof cell.setNote === 'function') {
      cell.setNote(n.text);
    }
  });
}

function refreshMatrixStaticLabels_(matrix) {
  if (!matrix) return;
  const headers = matrixPresetHeaders_();
  matrix.getRange(MATRIX_PRESET_HEADER_ROW, 1, 1, MATRIX_COL_COUNT).setValues([headers]);
  applyMatrixHeaderNotes_(matrix);
}

function computeRecommendedTbd_(nfStats, hasHighBiasP3, isAmbientOnly) {
  const hasValidNf = Boolean(nfStats && typeof nfStats.range[2] === 'number' && !isNaN(nfStats.range[2]));
  const p95Range = hasValidNf ? Number(nfStats.range[2]) : null;
  const p95Std = hasValidNf ? Number(nfStats.stddev[2]) : null;
  const p95Slope = hasValidNf ? Number(nfStats.abs_slope[2]) : null;

  const recN = 10;
  const recStableMs = !isAmbientOnly && hasHighBiasP3 ? 12000 : 10000;
  let recRange = hasValidNf ? Math.min(0.095, Math.max(0.025, Math.ceil((p95Range * 2.5) / 0.005) * 0.005)) : 0.05;
  let recStd = hasValidNf ? Math.min(0.038, Math.max(0.010, Math.ceil((p95Std * 2.5) / 0.002) * 0.002)) : 0.02;
  const recSlope = hasValidNf ? Math.min(0.010, Math.max(0.0025, Math.ceil((p95Slope * 2.5) / 0.0005) * 0.0005)) : 0.005;

  // Jaga rasio matematis sehat R / SD berada di 2.2 .. 3.0 (Popoviciu hard limit >= 2.0)
  let ratioAdjusted = false;
  if (recStd > 0) {
    if (recRange / recStd < 2.2) {
      recRange = Math.min(0.095, Math.ceil((recStd * 2.5) / 0.005) * 0.005);
      if (recRange / recStd < 2.2) {
        recStd = Math.max(0.010, Math.floor((recRange / 2.4) / 0.002) * 0.002);
      }
      ratioAdjusted = true;
    } else if (recRange / recStd > 3.0) {
      recStd = Math.min(0.038, Math.ceil((recRange / 2.6) / 0.002) * 0.002);
      ratioAdjusted = true;
    }
  }

  return {
    hasValidNf: hasValidNf,
    p95Range: p95Range,
    p95Std: p95Std,
    p95Slope: p95Slope,
    window_samples: recN,
    min_stable_duration_ms: recStableMs,
    max_range_percent: recRange,
    max_stddev_percent: recStd,
    max_abs_slope_percent_per_s: recSlope,
    ratio: recStd > 0 ? recRange / recStd : null,
    ratioAdjusted: ratioAdjusted,
    basisTag: hasValidNf ? 'Terdekat dari Batas Wajar 95%' : 'Standar V2.4',
  };
}

function computeRecommendedTimeoutMs_(stats) {
  const normalMax = stats && typeof stats.maxLockS === 'number' && isFinite(stats.maxLockS) ? Number(stats.maxLockS) : null;
  const stressMax = stats && typeof stats.stressMaxLockS === 'number' && isFinite(stats.stressMaxLockS) ? Number(stats.stressMaxLockS) : null;
  let worstLockS = null;
  if (normalMax !== null && stressMax !== null) {
    worstLockS = Math.max(normalMax, stressMax);
  } else if (normalMax !== null) {
    worstLockS = normalMax;
  } else if (stressMax !== null) {
    worstLockS = stressMax;
  }

  if (worstLockS === null || worstLockS <= 0) {
    return {
      hasData: false,
      normalMaxLockS: normalMax,
      stressMaxLockS: stressMax,
      worstLockS: null,
      rawTargetS: 120,
      timeoutMs: 120000,
    };
  }

  const rawTargetS = Math.max((worstLockS + 5) * 1.25, worstLockS + 15);
  const roundedMs = Math.ceil(rawTargetS / 10) * 10000;
  const timeoutMs = Math.min(600000, Math.max(30000, roundedMs));
  return {
    hasData: true,
    normalMaxLockS: normalMax,
    stressMaxLockS: stressMax,
    worstLockS: worstLockS,
    rawTargetS: rawTargetS,
    timeoutMs: timeoutMs,
  };
}

function selectBestRecommendedTbd_(nfStats, posList, calList, negList, minRecordingSpanS) {
  const hasValidNf = Boolean(nfStats && typeof nfStats.range[2] === 'number' && !isNaN(nfStats.range[2]));
  const p95Range = hasValidNf ? Number(nfStats.range[2]) : null;
  const p95Std = hasValidNf ? Number(nfStats.stddev[2]) : null;
  const p95Slope = hasValidNf ? Number(nfStats.abs_slope[2]) : null;
  const baseSeed = computeRecommendedTbd_(nfStats, false, false);

  const rawPool = [];
  const seenKey = {};
  const addCandidate = (n, stableMs, rng, std, slope, tag) => {
    const r = Number(Number(rng).toFixed(5));
    const s = Number(Number(std).toFixed(5));
    const sl = Number(Number(slope).toFixed(5));
    if (r >= 0.10 || s <= 0 || r / s < 2.15 || r / s > 3.1) return;
    const key = [n, stableMs, r, s, sl].join('|');
    if (seenKey[key]) return;
    seenKey[key] = true;
    rawPool.push({
      window_samples: n,
      min_stable_duration_ms: stableMs,
      max_range_percent: r,
      max_stddev_percent: s,
      max_abs_slope_percent_per_s: sl,
      tag: tag,
    });
  };

  if (hasValidNf) {
    [1.2, 1.5, 2.0, 2.5].forEach((mult) => {
      let r = Math.min(0.095, Math.max(0.025, Math.ceil((p95Range * mult) / 0.005) * 0.005));
      let s = Math.min(0.038, Math.max(0.010, Math.ceil((p95Std * mult) / 0.002) * 0.002));
      const sl = Math.min(0.010, Math.max(0.0025, Math.ceil((p95Slope * mult) / 0.0005) * 0.0005));
      if (r / s < 2.2) s = Math.max(0.010, Math.floor((r / 2.5) / 0.002) * 0.002);
      if (r / s > 3.0) s = Math.min(0.038, Math.ceil((r / 2.6) / 0.002) * 0.002);
      addCandidate(10, 10000, r, s, sl, mult + 'x Batas Wajar 95%');
    });
  }

  addCandidate(baseSeed.window_samples, baseSeed.min_stable_duration_ms, baseSeed.max_range_percent, baseSeed.max_stddev_percent, baseSeed.max_abs_slope_percent_per_s, 'Turunan P95');
  [
    [10, 10000, 0.050, 0.020, 0.0050, 'Standar V2.4 (P3)'],
    [10, 10000, 0.055, 0.022, 0.0060, 'Teruji di Data (+10% Margin)'],
    [10, 10000, 0.060, 0.024, 0.0060, 'Teruji di Data (Kebal k=1,25)'],
    [10, 10000, 0.060, 0.025, 0.0070, 'Teruji di Data (Moderat 10 dtk)'],
    [10, 10000, 0.065, 0.026, 0.0070, 'Teruji di Data (Stabil & Tahan Tua)'],
    [10, 10000, 0.070, 0.028, 0.0070, 'Teruji di Data (Longgar Aman)'],
    [10, 10000, 0.075, 0.030, 0.0080, 'Teruji di Data (Margin Ekstra)'],
    [10, 10000, 0.085, 0.034, 0.0090, 'Teruji di Data (Batas Aman Atas)'],
  ].forEach((c) => addCandidate(c[0], c[1], c[2], c[3], c[4], c[5]));

  if (minRecordingSpanS === null || minRecordingSpanS >= 21.5) {
    addCandidate(10, 12000, 0.055, 0.022, 0.0055, 'Teruji di Data (12 dtk Presisi)');
    addCandidate(10, 12000, 0.065, 0.026, 0.0070, 'Teruji di Data (12 dtk Tahan Tua)');
  }
  addCandidate(8, 8000, 0.060, 0.025, 0.0070, 'Cepat 8s (Cadangan Rekaman Pendek)');

  let best = null;
  const evalList = rawPool.map((cand) => {
    const st = evaluatePresetAcrossGroups_(Object.assign({}, cand, { default_timeout_ms: null }), posList, calList, negList);
    const negOk = st.negPrematureLockCount === 0 ? 1 : 0;
    const posOk = st.successPct === 100 ? 1 : 0;
    const calOk = st.calCount === 0 || st.calPassPct === 100 ? 1 : 0;
    const stressOk = st.stressPassPct === null || st.stressPassPct === 100 ? 1 : 0;
    const swOk = st.negCount === 0 || st.negSwitchMissedEndCount === 0 ? 1 : 0;
    const biasOk = st.avgBias !== null && st.avgBias <= 0.03 ? 1 : 0;
    const sdOk = st.repeatSd === null || st.repeatSd <= 0.05 ? 1 : 0;
    return {
      cand: cand,
      stats: st,
      score: [negOk, posOk, calOk, stressOk, swOk, biasOk, sdOk, st.successPct, st.stressPassPct !== null ? st.stressPassPct : 0],
    };
  });

  evalList.sort((a, b) => {
    for (let i = 0; i < a.score.length; i++) {
      if (b.score[i] !== a.score[i]) return b.score[i] - a.score[i];
    }
    const biasA = a.stats.avgBias !== null ? a.stats.avgBias : 999;
    const biasB = b.stats.avgBias !== null ? b.stats.avgBias : 999;
    if (Math.abs(biasA - biasB) > 1e-6) return biasA - biasB;
    if (a.cand.max_range_percent !== b.cand.max_range_percent) {
      return a.cand.max_range_percent - b.cand.max_range_percent;
    }
    return (a.stats.avgLockS || 999) - (b.stats.avgLockS || 999);
  });

  best = evalList[0];
  const c = best.cand;
  const timeoutInfo = computeRecommendedTimeoutMs_(best.stats);
  const finalStats = evaluatePresetAcrossGroups_(
    Object.assign({}, c, { default_timeout_ms: timeoutInfo.timeoutMs }),
    posList,
    calList,
    negList
  );
  return {
    cfg: {
      hasValidNf: hasValidNf,
      p95Range: p95Range,
      p95Std: p95Std,
      p95Slope: p95Slope,
      window_samples: c.window_samples,
      min_stable_duration_ms: c.min_stable_duration_ms,
      max_range_percent: c.max_range_percent,
      max_stddev_percent: c.max_stddev_percent,
      max_abs_slope_percent_per_s: c.max_abs_slope_percent_per_s,
      default_timeout_ms: timeoutInfo.timeoutMs,
      timeoutInfo: timeoutInfo,
      ratio: c.max_range_percent / c.max_stddev_percent,
      ratioAdjusted: false,
      basisTag: c.tag,
    },
    stats: finalStats,
  };
}

function renderMatrixRecommendations_(matrix, nfStats, outRowsMeta, recordings, chosenRecCfg, chosenStats) {
  if (matrix.getMaxRows() < 52) {
    matrix.insertRowsAfter(matrix.getMaxRows(), 52 - matrix.getMaxRows());
  }
  matrix.getRange('A5:M14').breakApart();
  matrix.getRange('A14:M14').clearContent().setBackground('#ffffff');
  matrix.getRange('A5').setValue('1. REKOMENDASI FINAL 5 PARAMETER TBD & BATAS WAKTU (ANGKA YANG DIPAKAI KE ALAT ESP32)').setFontSize(12).setFontWeight('bold');
  matrix.getRange('A5:M5').merge();

  let isAmbientOnly = false;
  if (recordings && recordings.length > 0) {
    isAmbientOnly = true;
    for (let i = 0; i < recordings.length; i++) {
      const s = recordings[i].samples;
      const tail = s.slice(Math.max(0, s.length - 25));
      const meanRaw = tail.reduce((acc, row) => acc + Number(row.o2_raw), 0) / (tail.length || 1);
      const meanCal = meanRaw * (Number(recordings[i].calibration_factor) || 1.0);
      if (meanCal <= 19.0) {
        isAmbientOnly = false;
        break;
      }
    }
  }

  const rec = chosenRecCfg || computeRecommendedTbd_(nfStats, false, isAmbientOnly);
  const tInfo = rec.timeoutInfo || computeRecommendedTimeoutMs_(chosenStats);
  const recTimeoutMs = rec.default_timeout_ms || tInfo.timeoutMs || 120000;
  const timeoutSec = Math.round(recTimeoutMs / 1000);
  const recPassesAll = Boolean(
    chosenStats &&
    chosenStats.successPct === 100 &&
    chosenStats.negPrematureLockCount === 0 &&
    (chosenStats.stressPassPct === null || chosenStats.stressPassPct === 100) &&
    chosenStats.avgBias !== null && chosenStats.avgBias <= 0.03 &&
    (!chosenStats.calCount || chosenStats.calPassPct === 100)
  );

  let summaryBanner = 'Jalankan menu "🔬 Analisis TBD Purity -> Simulasi Matriks_TBD" agar sistem memilih 5 angka rekomendasi terbaik + Batas Waktu optimal dari data Anda.';
  let bannerBg = '#f8fafc';
  if (rec.hasValidNf) {
    if (isAmbientOnly) {
      summaryBanner = 'CATATAN: Data yang diuji baru UDARA RUANGAN (>19% O2). Nilai di kolom D baru memakai getaran sensor saat diam. Tambahkan uji gas Nitrogen (<=19% O2) untuk pengesahan final.';
      bannerBg = '#fef9c3';
    } else if (nfStats && nfStats.fallbackClampedOnly) {
      summaryBanner = 'PERHATIAN: Semua tab adalah N2 0% (angka O2 mentok di 0,00%), sehingga getaran alaminya terlihat nol. Gabungkan juga uji Nitrogen 2% / 13% / Udara agar batas tidak terlalu sempit.';
      bannerBg = '#fef9c3';
    } else if (recPassesAll) {
      summaryBanner = 'KESIMPULAN: Nilai Disarankan di kolom D teruji terbaik di data Anda — lulus 100% uji normal, lulus sensor tua k=1,25 (100%), rata-rata |N2 Lock − Tunak| ' +
        fmtId_(chosenStats.avgBias, 4) + '% (<=0,03%), bebas salah kunci gangguan (waktu kunci ~' + fmtId_(chosenStats.avgLockS, 1) +
        ' dtk, batas waktu disarankan ' + timeoutSec + ' dtk / ' + recTimeoutMs + ' ms).';
      bannerBg = '#dcfce7';
    } else if (chosenStats) {
      summaryBanner = 'Kandidat terbaik di data saat ini: lulus ' + Number(chosenStats.successPct).toFixed(0) + '% uji normal, lulus sensor tua ' +
        (chosenStats.stressPassPct !== null ? Number(chosenStats.stressPassPct).toFixed(0) + '%' : '-') +
        ', rata-rata |N2 Lock − Tunak| ' + (chosenStats.avgBias !== null ? fmtId_(chosenStats.avgBias, 4) + '%' : '-') +
        ', batas waktu ' + timeoutSec + ' dtk (' + recTimeoutMs + ' ms). Cek baris REKOM di Bagian 2 untuk rincian kendala.';
      bannerBg = '#fef9c3';
    }
  }
  matrix.getRange('A6').setValue(summaryBanner).setBackground(bannerBg).setFontWeight('bold').setWrap(true);
  matrix.getRange('A6:M6').merge();

  matrix.getRange('A7:M7').setBackground('#1e293b').setFontColor('#ffffff').setFontWeight('bold').setHorizontalAlignment('center');
  matrix.getRange('A7').setValue('Parameter (di Firmware)');
  matrix.getRange('A7:B7').merge();
  matrix.getRange('C7').setValue('Standar V2.4');
  matrix.getRange('D7').setValue('Nilai Disarankan');
  matrix.getRange('E7').setValue('Dasar Pilihan');
  matrix.getRange('E7:F7').merge();
  matrix.getRange('G7').setValue('Penjelasan');
  matrix.getRange('G7:M7').merge();

  const ratioNote = rec.ratio !== null ? ' (rasio Rentang/Guncangan = ' + rec.ratio.toFixed(2) + ')' : '';
  const durS = (rec.min_stable_duration_ms / 1000).toFixed(0);
  const timeoutBasis = tInfo.hasData
    ? timeoutSec + ' detik (Max ' + fmtId_(tInfo.worstLockS, 1) + ' dtk +25%)'
    : 'Standar V2.4 (120 detik)';
  const timeoutDesc = tInfo.hasData
    ? 'Batas waktu maksimal menunggu sebelum alat berhenti otomatis (mencegah boros gas saat selang bocor/lepas). Dihitung dari rekor kunci terlama uji normal & sensor tua k=1,25 (' +
      fmtId_(tInfo.worstLockS, 2) + ' dtk) + 5 dtk jeda awal × 1,25 margin aman (min +15 dtk), dibulatkan ke kelipatan 10 dtk = ' +
      recTimeoutMs + ' ms (set di UI Dashboard = ' + timeoutSec + ' detik; rentang sah V2.4: 10.000–600.000 ms).'
    : 'Batas waktu maksimal menunggu sebelum alat berhenti otomatis & menutup solenoid agar tidak boros gas saat terjadi kebocoran/gangguan. Default V2.4 = 120000 ms (120 detik); menunggu simulasi untuk menghitung rekomendasi tercepat yang tetap aman 100%.';

  const rows = [
    [
      'window_samples (N)',
      10,
      rec.window_samples,
      rec.basisTag || 'Teruji di Data',
      'Jumlah data terakhir yang dikumpulkan berurutan untuk dicek kestabilannya. N=' + rec.window_samples + ' cukup halus untuk meredam kedipan 1 angka acak sensor (0,01%), tetapi tidak boros gas N2.',
    ],
    [
      'min_stable_duration_ms',
      10000,
      rec.min_stable_duration_ms,
      durS + ' detik (teruji di data)',
      'Lama waktu stopwatch wajib bertahan tenang tanpa putus sebelum alat mengunci. Nilai ' + rec.min_stable_duration_ms + ' ms (' + durS + ' detik) menjaga tab uji pendek tetap lulus 100% sekaligus memastikan gas sudah tenang.',
    ],
    [
      'max_range_percent',
      0.05000,
      rec.max_range_percent,
      rec.hasValidNf ? 'Teruji vs Acuan (' + rec.p95Range.toFixed(4) + '%)' : 'Menunggu simulasi',
      rec.hasValidNf
        ? 'Batas selisih terbesar (tertinggi dikurangi terendah) selama N sampel. Patokan Batas Wajar 95% saat gas diam adalah ' + rec.p95Range.toFixed(4) + '% (Baris ACUAN E17). Nilai ' + rec.max_range_percent.toFixed(5) + '%' + ratioNote + ' dipilih karena paling aman menghadapi kedipan normal & penuaan sensor.'
        : 'Batas selisih tertinggi dikurangi terendah selama N sampel. Menunggu hasil simulasi data uji.',
    ],
    [
      'max_stddev_percent',
      0.02000,
      rec.max_stddev_percent,
      rec.hasValidNf ? 'Teruji vs Acuan (' + rec.p95Std.toFixed(4) + '%)' : 'Menunggu simulasi',
      rec.hasValidNf
        ? 'Batas guncangan rata-rata terhadap titik tengahnya. Patokan Batas Wajar 95% saat gas diam adalah ' + rec.p95Std.toFixed(4) + '% (Baris ACUAN F17). Nilai ' + rec.max_stddev_percent.toFixed(5) + '%' + ratioNote + ' seimbang dengan Batas Rentang.'
        : 'Batas guncangan rata-rata di dalam jendela stabilitas. Menunggu hasil simulasi data uji.',
    ],
    [
      'max_abs_slope_percent_per_s',
      0.00500,
      rec.max_abs_slope_percent_per_s,
      rec.hasValidNf ? 'Teruji vs Acuan (' + rec.p95Slope.toFixed(5) + ')' : 'Menunggu simulasi',
      rec.hasValidNf
        ? 'Batas kecepatan naik atau turun angka O2 tiap detik. Patokan Batas Wajar 95% saat gas diam adalah ' + rec.p95Slope.toFixed(5) + ' %/s (Baris ACUAN G17). Nilai ' + rec.max_abs_slope_percent_per_s.toFixed(5) + ' %/s menahan kunci dini saat gas masih bergerak.'
        : 'Batas kecepatan naik/turun per detik agar alat tidak mengunci ketika pembacaan masih bergeser.',
    ],
    [
      'measurement.default_timeout_ms',
      120000,
      recTimeoutMs,
      timeoutBasis,
      timeoutDesc,
    ],
  ];

  for (let i = 0; i < rows.length; i++) {
    const r = 8 + i;
    matrix.getRange(r, 1).setValue(rows[i][0]).setFontWeight('bold').setBackground('#f1f5f9').setHorizontalAlignment('left');
    matrix.getRange(r, 1, 1, 2).merge();
    matrix.getRange(r, 3).setValue(rows[i][1]).setHorizontalAlignment('right');
    matrix.getRange(r, 4).setValue(rows[i][2]).setFontWeight('bold').setBackground('#dcfce7').setHorizontalAlignment('right');
    matrix.getRange(r, 5).setValue(rows[i][3]).setHorizontalAlignment('center');
    matrix.getRange(r, 5, 1, 2).merge();
    matrix.getRange(r, 7).setValue(rows[i][4]).setWrap(true).setHorizontalAlignment('left');
    matrix.getRange(r, 7, 1, 7).merge();
  }
  matrix.getRange('C8:D9').setNumberFormat('0');
  matrix.getRange('C10:D12').setNumberFormat('0.00000');
  matrix.getRange('C13:D13').setNumberFormat('0');
  return rec;
}

function renderMatrixColumnGuide_(matrix, startTitleRow) {
  const titleRow = startTitleRow || MATRIX_LEGEND_TITLE_ROW;
  const needLast = titleRow + 2 + MATRIX_LEGEND_ROWS;
  if (matrix.getMaxRows() < needLast) {
    matrix.insertRowsAfter(matrix.getMaxRows(), needLast - matrix.getMaxRows());
  }
  matrix.getRange(titleRow, 1, 2 + MATRIX_LEGEND_ROWS, MATRIX_COL_COUNT).breakApart();
  if (titleRow > 1) {
    matrix.getRange(titleRow - 1, 1, 1, MATRIX_COL_COUNT).breakApart();
    matrix.getRange(titleRow - 1, 1, 1, MATRIX_COL_COUNT).clearContent().setBackground('#ffffff');
  }
  matrix.getRange(titleRow, 1).setValue('3. LEGENDA & ARTI ISTILAH').setFontSize(12).setFontWeight('bold').setVerticalAlignment('middle');
  matrix.getRange(titleRow, 1, 1, MATRIX_COL_COUNT).merge();

  const headerRow = titleRow + 1;
  matrix.getRange(headerRow, 1, 1, MATRIX_COL_COUNT)
    .setBackground('#1e293b')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle');
  matrix.getRange(headerRow, 1).setValue('Istilah / Kolom');
  matrix.getRange(headerRow, 1, 1, 3).merge();
  matrix.getRange(headerRow, 4).setValue('Arti Sederhana & Target Aman');
  matrix.getRange(headerRow, 4, 1, MATRIX_COL_COUNT - 3).merge();

  const guides = [
    [
      '5 Parameter TBD (Kolom C–G)',
      '5 angka kunci pengatur kecerdasan alat saat menentukan gas sudah stabil. Baris P0–P6 kolom C–G (kuning) bisa diubah manual lalu dijalankan ulang lewat Menu Simulasi Matriks_TBD.',
    ],
    [
      'Batas Waktu / Timeout (ms) — Kolom H',
      'Batas waktu maksimal menunggu sebelum alat berhenti otomatis & menutup solenoid (bayangkan seperti timer kompor agar tidak boros gas saat selang bocor/lepas). Kolom H (kuning) pada P0–P6 bisa diubah manual (mis. 60000 ms = 60 dtk). Standar V2.4 = 120000 ms; baris REKOM & sel D13 otomatis menghitung batas waktu paling hemat namun aman 100%.',
    ],
    [
      'ACUAN — Batas Wajar 95% (Baris 17)',
      'Bayangkan timbangan digital tetap berkedip kecil ±0,01 walau benda sudah diam. Baris ACUAN di atas P0 menunjukkan batas getaran alami sensor (95 dari 100 detik tenang tidak melewati angka ini) tepat di kolom E, F, G agar mudah dibandingkan langsung ke bawah.',
    ],
    [
      'Lulus Uji Normal (I) & Waktu Kunci (J)',
      'Tingkat keberhasilan (%) pengukuran gas normal yang berhasil mengunci sebelum Batas Waktu H (target wajib 100%) dan rata-rata durasi menunggunya dalam detik (makin cepat makin hemat gas Nitrogen).',
    ],
    [
      '|N2 Lock − Tunak| (%) — Kolom K',
      'Rata-rata dari semua nilai |N2 Lock − Tunak| pada pengujian normal (POS) yang berhasil mengunci — mengukur rata-rata selisih absolut kadar N2 saat alat mengunci dibanding kadar N2 tenang di ujung rekaman. Target aman <= 0,03%. Jika > 0,03%, artinya alat terlalu cepat mengunci saat gas sebenarnya masih bergerak turun/naik.',
    ],
    [
      'Lulus Sensor Tua k=1,25 (%) — Kolom L',
      'Sama seperti Kolom I, ini adalah tingkat keberhasilan lulus uji (%), tetapi disimulasikan saat sensor sudah menua 1–2 tahun (faktor kalibrasi naik ke 1,25x sehingga kedipan sensor ikut membesar 25%). Target wajib 100% agar alat awet jangka panjang.',
    ],
    [
      'Arti Tanda "-" di Tabel',
      'Tanda "-" berarti nilainya memang tidak berlaku atau tidak ada hasil kunci. Pada baris biru ACUAN, "-" menandakan baris ini hanya patokan getaran diam untuk kolom E, F, G (bukan setelan uji). Pada baris setelan (mis. P2/P4), "-" di Waktu Kunci & |N2 Lock − Tunak| muncul karena Lulus Uji Normal = 0,0% (tidak ada satu pun pengujian yang berhasil mengunci).',
    ],
    [
      'Cek Gangguan & Cakupan 4 Media Gas',
      'Pengujian gangguan (aliran tidak stabil dan pindah gas di tengah) dicek otomatis di balik layar — setelan ditandai bahaya di Kesimpulan bila tertipu mengunci saat gangguan. Cakupan 4 gas workshop (N2 0%, N2 ~2%, N2 ~13%, Udara >19%) & Kalibrasi Otomatis dirangkum di Baris 3.',
    ],
    [
      'Arti Simbol Kesimpulan (Kolom M)',
      '⭐ LAYAK DIPAKAI = lulus semua syarat (normal 100%, lulus sensor tua 100%, rata-rata |N2 Lock − Tunak| <=0,03%, bebas gangguan, cepat <=45 detik). ✓ Layak = akurat tapi >45 detik. ✗ Terlalu Ketat = gagal mengunci. ✗ Bahaya = salah kunci saat gangguan. ⚠ Kurang Tahan Saat Sensor Menua = belum tahan k=1,25. ⚠ Hasil Uji Ulang di Gas Sama Berbeda > 0,05% = pengulangan pada tag gas sama belum seragam.',
    ],
  ];

  for (let i = 0; i < guides.length; i++) {
    const r = headerRow + 1 + i;
    matrix.getRange(r, 1).setValue(guides[i][0]).setFontWeight('bold').setBackground('#f1f5f9').setWrap(true).setHorizontalAlignment('left').setVerticalAlignment('middle');
    matrix.getRange(r, 1, 1, 3).merge();
    matrix.getRange(r, 4).setValue(guides[i][1]).setWrap(true).setHorizontalAlignment('left').setVerticalAlignment('middle');
    matrix.getRange(r, 4, 1, MATRIX_COL_COUNT - 3).merge();
  }
  matrix.setRowHeights(headerRow + 1, guides.length, 48);
}

function renderMatrixSimulationGuide_(matrix, startTitleRow, simCtx) {
  const titleRow = startTitleRow || MATRIX_SIM_GUIDE_TITLE_ROW;
  const needLast = titleRow + 2 + MATRIX_SIM_GUIDE_ROWS;
  if (matrix.getMaxRows() < needLast) {
    matrix.insertRowsAfter(matrix.getMaxRows(), needLast - matrix.getMaxRows());
  }
  const clearRows = Math.max(2 + MATRIX_SIM_GUIDE_ROWS, matrix.getLastRow() - titleRow + 1);
  if (clearRows > 0) {
    matrix.getRange(titleRow, 1, clearRows, MATRIX_COL_COUNT).breakApart();
    matrix.getRange(titleRow, 1, clearRows, MATRIX_COL_COUNT).clearContent().setBackground('#ffffff');
  }
  if (titleRow > 1) {
    matrix.getRange(titleRow - 1, 1, 1, MATRIX_COL_COUNT).breakApart();
    matrix.getRange(titleRow - 1, 1, 1, MATRIX_COL_COUNT).clearContent().setBackground('#ffffff');
  }

  matrix.getRange(titleRow, 1).setValue('4. CARA KERJA & RUMUS SIMULASI BAGIAN 2 (ACUAN, P0–P6 & REKOM)').setFontSize(12).setFontWeight('bold').setVerticalAlignment('middle');
  matrix.getRange(titleRow, 1, 1, MATRIX_COL_COUNT).merge();

  const headerRow = titleRow + 1;
  matrix.getRange(headerRow, 1, 1, MATRIX_COL_COUNT)
    .setBackground('#1e293b')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrap(true);
  matrix.getRange(headerRow, 1).setValue('Tahap / Kolom yang Dihitung');
  matrix.getRange(headerRow, 1, 1, 3).merge();
  matrix.getRange(headerRow, 4).setValue('Cara Kerja & Rumus Detail (Semua Level)');
  matrix.getRange(headerRow, 4, 1, 7).merge();
  matrix.getRange(headerRow, 11).setValue('Contoh Hitungan di Data Live Anda');
  matrix.getRange(headerRow, 11, 1, 3).merge();

  const waitMsg = 'Menunggu simulasi — klik Menu "🔬 Analisis TBD Purity -> Simulasi Matriks_TBD" untuk mengisi contoh angka nyata dari data Anda.';
  const hasSim = Boolean(simCtx && typeof simCtx === 'object');
  const nf = hasSim && simCtx.nfStats ? simCtx.nfStats : null;
  const hasFullSim = Boolean(hasSim && simCtx.recCfg && simCtx.recStats);
  const scanWaitMsg = 'Scan Noise Floor selesai — jalankan "Simulasi Matriks_TBD" untuk menghitung angka simulasi lengkap P0–REKOM.';

  const nfEligible = nf ? Number(nf.eligibleCount || 0) : 0;
  const nfClamped = nf ? Number(nf.excludedClamped || 0) : 0;
  const nfNeg = nf ? Number(nf.excludedNeg || 0) : 0;
  const nfWins = nf ? Number(nf.sampleWindows || 0) : 0;
  const p95R = nf && typeof nf.range[2] === 'number' ? fmtId_(nf.range[2], 5) + '%' : '-';
  const p95Sd = nf && typeof nf.stddev[2] === 'number' ? fmtId_(nf.stddev[2], 5) + '%' : '-';
  const p95Sl = nf && typeof nf.abs_slope[2] === 'number' ? fmtId_(nf.abs_slope[2], 5) + ' %/s' : '-';

  let ex1 = waitMsg;
  let ex2 = waitMsg;
  let ex3 = waitMsg;
  let ex4 = waitMsg;
  let ex5 = waitMsg;
  let ex6 = waitMsg;
  let ex7 = waitMsg;
  let ex8 = waitMsg;

  if (nf) {
    ex3 = 'Tab masuk ACUAN: ' + nfEligible + ' tab normal non-nol | Dipisah: ' + nfClamped + ' tab Ekor 0% & ' + nfNeg + ' tab gangguan.\n' +
      'Dari ' + nfWins + ' jendela tenang -> Baris ACUAN (17): E17 = ' + p95R + ' | F17 = ' + p95Sd + ' | G17 = ' + p95Sl + '.';
  }
  if (hasSim && !hasFullSim) {
    ex1 = 'Total tab terbaca (' + (simCtx.modeLabel || 'AKTIF') + '): ' + Number(simCtx.totalTabs || 0) + ' tab.\n' + scanWaitMsg;
    ex2 = scanWaitMsg;
    ex4 = scanWaitMsg;
    ex5 = scanWaitMsg;
    ex6 = scanWaitMsg;
    ex7 = scanWaitMsg;
    ex8 = scanWaitMsg;
  } else if (hasFullSim) {
    const posN = Number(simCtx.posCount || 0);
    const calN = Number(simCtx.calCount || 0);
    const negN = Number(simCtx.negCount || 0);
    const presetRowsTotal = Number(simCtx.presetTotalRows || 8);
    const perPreset = posN + posN + negN + calN;
    const totalSimAll = presetRowsTotal * perPreset;
    const rc = simCtx.recCfg;
    const st = simCtx.recStats;
    const p3 = simCtx.p3Meta || null;
    const p6 = simCtx.p6Meta || null;

    ex1 = 'Data Anda (' + (simCtx.modeLabel || 'AKTIF') + '): ' + Number(simCtx.totalTabs || 0) + ' tab valid -> ' +
      posN + ' POS (' + nfEligible + ' MASUK NF + ' + nfClamped + ' Ekor 0%)' +
      (calN > 0 ? ' + ' + calN + ' CAL' : '') + ' + ' + negN + ' NEG.\n' +
      'Total putaran simulasi: ' + presetRowsTotal + ' setelan × (' + posN + ' normal + ' + posN + ' sensor tua' +
      (negN > 0 ? ' + ' + negN + ' gangguan' : '') + (calN > 0 ? ' + ' + calN + ' cal' : '') + ') = ' + totalSimAll + ' simulasi individu.';

    const recToutMs = Number(rc.default_timeout_ms || 120000);
    ex2 = 'Contoh aktif REKOM: N=' + Number(rc.window_samples) + ' sampel | Tahan=' + Number(rc.min_stable_duration_ms) +
      ' ms | Rentang ≤ ' + fmtId_(rc.max_range_percent, 5) + '% | Guncangan ≤ ' + fmtId_(rc.max_stddev_percent, 5) +
      '% | Kemiringan ≤ ' + fmtId_(rc.max_abs_slope_percent_per_s, 5) + ' %/s | Batas Waktu=' + recToutMs + ' ms.';

    ex4 = 'REKOM: I = ' + st.lockedCount + '/' + st.totalPosCount + ' (' + fmtId_(st.successPct, 1) + '%) | ' +
      'J = ' + (st.avgLockS !== null ? fmtId_(st.avgLockS, 2) + ' dtk' : '-') + ' | ' +
      'K = ' + (st.avgBias !== null ? fmtId_(st.avgBias, 4) + '%' : '-') +
      (p3 ? '\nPembanding P3 (V2.4): I=' + fmtId_(p3.successPct, 1) + '% | J=' +
        (p3.avgLockS !== null ? fmtId_(p3.avgLockS, 2) + ' dtk' : '-') + ' | K=' +
        (p3.avgBias !== null ? fmtId_(p3.avgBias, 4) + '%' : '-') : '');

    ex5 = 'REKOM saat k=1,25: L = ' + st.stressLockedCount + '/' + st.stressTotalCount + ' tab lulus (' +
      (st.stressPassPct !== null ? fmtId_(st.stressPassPct, 1) + '%' : '-') + ').' +
      (p3 && p3.stressPassPct !== null ? '\nPembanding P3 (V2.4): hanya ' + p3.stressLockedCount + '/' + p3.stressTotalCount +
        ' tab lulus (' + fmtId_(p3.stressPassPct, 1) + '%) — kurang tahan penuaan.' : '');

    ex6 = negN > 0
      ? ('Uji gangguan REKOM: ' + st.negPassedCount + '/' + negN + ' tab gangguan aman (salah kunci = ' +
          st.negPrematureLockCount + ') -> ' + simCtx.recVerdict +
          (p6 ? '\nPembanding P6 (Longgar): salah kunci = ' + p6.negPrematureLockCount + ' tab gangguan -> langsung ditandai Bahaya.' : ''))
      : ('Belum ada tab gangguan (NEG) di data ini -> cek gangguan sementara netral | Vonis REKOM: ' + simCtx.recVerdict);

    const ratioVal = Number(rc.max_stddev_percent) > 0 ? Number(rc.max_range_percent) / Number(rc.max_stddev_percent) : 0;
    ex7 = 'Pemenang REKOM (' + (rc.basisTag || 'Teruji di Data') + '): N=' + Number(rc.window_samples) + ', ' +
      Number(rc.min_stable_duration_ms) + ' ms, ' + fmtId_(rc.max_range_percent, 5) + '% / ' +
      fmtId_(rc.max_stddev_percent, 5) + '% / ' + fmtId_(rc.max_abs_slope_percent_per_s, 5) + ' %/s.\n' +
      'Rasio Rentang/Guncangan = ' + fmtId_(ratioVal, 2) + ' (sehat 2,2–3,0) | rata-rata |N2 Lock − Tunak| = ' +
      (st.avgBias !== null ? fmtId_(st.avgBias, 4) + '%' : '-') + '.';

    const ti = simCtx.recTimeoutInfo || rc.timeoutInfo || computeRecommendedTimeoutMs_(st);
    if (ti && ti.hasData) {
      const normMaxStr = ti.normalMaxLockS !== null ? fmtId_(ti.normalMaxLockS, 2) + ' dtk' : '-';
      const stressMaxStr = ti.stressMaxLockS !== null ? fmtId_(ti.stressMaxLockS, 2) + ' dtk' : '-';
      const worstStr = fmtId_(ti.worstLockS, 2) + ' dtk';
      const rawStr = fmtId_(ti.rawTargetS, 1) + ' dtk';
      const recSec = Math.round(ti.timeoutMs / 1000);
      const savedSec = Math.max(0, 120 - recSec);
      ex8 = 'Rekor kunci terlama REKOM: Normal = ' + normMaxStr + ' | Sensor Tua = ' + stressMaxStr +
        ' -> Pakai Terlama = ' + worstStr + '.\n' +
        'Hitung: max((' + fmtId_(ti.worstLockS, 1) + '+5)×1,25 ; ' + fmtId_(ti.worstLockS, 1) + '+15) = ' + rawStr +
        ' -> bulat kelipatan 10 dtk = ' + ti.timeoutMs + ' ms (' + recSec + ' detik' +
        (savedSec > 0 ? ', lebih hemat ' + savedSec + ' dtk vs default 120 dtk' : '') + ').';
    } else {
      ex8 = 'Belum ada tab POS yang mengunci -> pakai standar aman V2.4 = 120000 ms (120 detik).';
    }
  }

  const rows = [
    [
      '1. Alur Simulasi 1-per-1 & Pemilahan Tab',
      'Setiap tab uji valid (≥5 sampel) disimulasikan SATU PER SATU secara terpisah — BUKAN dipilih 1 tab perwakilan dan BUKAN data mentahnya dirata-rata duluan. Tab dipilah menjadi POS (uji normal, termasuk Ekor Datar 0%) untuk dihitung ke Kolom I–L, CAL (jika ada) untuk Auto-Cal, dan NEG (gangguan) untuk dicek di balik layar pada Kolom M. Baru setelah semua tab selesai diputar satu per satu, hasilnya direkap menjadi angka rata-rata dan persentase di Bagian 2.',
      ex1,
    ],
    [
      '2. Mesin Inti ESP32 per Tab (3 Gerbang, Stopwatch & Timeout)',
      'Di dalam setiap tab, tiap detik dihitung identik dengan firmware ESP32: o2_cal = o2_raw × k. Ambil N sampel terakhir (Kol. C), lalu uji 3 gerbang serentak: (1) Rentang = Max − Min ≤ Kol. E, (2) Guncangan = STDEVP pembagi N ≤ Kol. F, dan (3) Kemiringan = |slope least-squares| ≤ Kol. G. Stopwatch stable_ms berjalan selama ketiganya lulus (reset ke 0 bila 1 detik saja gagal), dan hanya mengunci (LOCK) bila stable_ms ≥ Kol. D SEBELUM waktu t_s melewati Batas Waktu (Kol. H). N2 Lock = 100 − rata-rata(o2_cal) − other_gases.',
      ex2,
    ],
    [
      '3. Baris Biru ACUAN — Noise Floor P95 (Kolom E, F, G)',
      'ACUAN BUKAN simulasi setelan, melainkan patokan getaran alami sensor saat gas diam. Hanya mengambil tab POS normal non-nol (MASUK NF) — tab Ekor Datar 0% (angka O2 mentok 0,00%) dan tab gangguan NEG otomatis dipisah. Dari tiap tab diambil jendela tenang (Rentang ≤ 0,08% & Kemiringan ≤ 0,008 %/dtk; ~1,6× standar V2.4), diambil maks 25 jendela terakhir, digabung, diurutkan, lalu diambil Persentil ke-95 (P95) menjadi nilai E17, F17, dan G17.',
      ex3,
    ],
    [
      '4. Lulus Normal (I), Waktu Kunci (J) & |N2 Lock − Tunak| (K)',
      '• I = (Jumlah tab POS yang LOCK sebelum Batas Waktu H ÷ Total tab POS) × 100% (target wajib 100,0%).\n' +
      '• J = Rata-rata detik LOCK khusus tab POS yang berhasil mengunci.\n' +
      '• K = Rata-rata |N2 Lock − N2 Tunak| khusus tab POS yang berhasil mengunci (N2 Tunak = rata-rata hingga 25 jendela tenang paling akhir; target lulus ≤ 0,03%).\n' +
      '• Jika I = 0,0% (0 tab mengunci seperti P2/P4), J & K otomatis bernilai "-".',
      ex4,
    ],
    [
      '5. Lulus Sensor Tua k=1,25 (Kolom L — Uji Penuaan)',
      'Seluruh tab POS disimulasikan ulang 1-per-1 dengan faktor kalibrasi dinaikkan ke k_uji = max(k_tab, 1,25) untuk meniru sensor berumur 1–2 tahun (kedipan O2 ikut membesar s.d. +25%). Rumus: L = (Jumlah tab POS yang tetap LOCK sebelum Batas Waktu H saat k_uji ÷ Total tab POS) × 100% (target wajib 100,0%). Setelan terlalu sempit seperti P3 sering turun drastis di uji ini.',
      ex5,
    ],
    [
      '6. Cek Gangguan NEG & Urutan Vonis Kesimpulan (Kolom M)',
      'Semua tab NEG diputar ulang 1-per-1 di balik layar: uji fluktuasi wajib TIDAK mengunci sepanjang rekaman, dan uji pindah gas (SWITCH) wajib TIDAK mengunci di tengah & tetap mengunci di gas akhir. Urutan vonis Kolom M: Data Pendek -> Lulus Normal <100% -> Salah Kunci Gangguan (Bahaya) -> Terlambat di Akhir Switch -> |N2 Lock − Tunak| > 0,03% -> Gagal Auto-Cal -> Sensor Tua <100% -> Ulang Gas Sama >0,05% -> ⭐ LAYAK DIPAKAI (≤ 45 dtk).',
      ex6,
    ],
    [
      '7. Cara Sistem Memilih Pemenang 5 TBD (Baris 25 & D8:D12)',
      'Sistem membentuk pool kandidat dari kelipatan ACUAN (1,2×, 1,5×, 2,0×, 2,5× P95 dengan rasio sehat Rentang/Guncangan = 2,2–3,0) plus kandidat moderat N=10 & cadangan cepat N=8. Semua kandidat diadu di seluruh tab data: diprioritaskan yang lulus semua syarat wajib (bebas gangguan NEG, I=100%, L=100%, Auto-Cal=100%, K ≤ 0,03%), lalu dipilih yang rata-rata |N2 Lock − Tunak| terkecil, batas paling rapi, dan Waktu Kunci tercepat.',
      ex7,
    ],
    [
      '8. Rumus Rekomendasi Batas Waktu / Timeout (Kolom H & D13)',
      'Sistem mengambil waktu kunci paling lama (Max Lock) milik pemenang REKOM dari uji normal maupun uji sensor tua k=1,25, menambah +5 dtk jeda buka katup awal (precheck), mengalikan margin aman 1,25× (+25%, minimal +15 dtk di atas Max Lock), lalu membulatkan ke atas ke kelipatan 10.000 ms (rentang V2.4: 30.000–600.000 ms). Di Bagian 2, nilai Kolom H benar-benar ikut membatasi simulasi (ubah manual di P0–P6 untuk mencoba efek timeout lebih pendek).',
      ex8,
    ],
  ];

  for (let i = 0; i < rows.length; i++) {
    const r = headerRow + 1 + i;
    matrix.getRange(r, 1).setValue(rows[i][0]).setFontWeight('bold').setBackground('#f1f5f9').setWrap(true).setHorizontalAlignment('left').setVerticalAlignment('middle');
    matrix.getRange(r, 1, 1, 3).merge();
    matrix.getRange(r, 4).setValue(rows[i][1]).setBackground('#ffffff').setWrap(true).setHorizontalAlignment('left').setVerticalAlignment('middle');
    matrix.getRange(r, 4, 1, 7).merge();
    matrix.getRange(r, 11).setValue(rows[i][2]).setBackground('#eff6ff').setWrap(true).setHorizontalAlignment('left').setVerticalAlignment('middle');
    matrix.getRange(r, 11, 1, 3).merge();
  }
  matrix.setRowHeights(headerRow + 1, rows.length, 78);
}

function applyMatrixAlignments_(matrix, presetCount, legendTitleRow) {
  const count = Math.max(7, presetCount || DEFAULT_TBD_PRESETS.length);
  const legTitle = legendTitleRow || (MATRIX_PRESET_START_ROW + count + 2);
  const simTitle = legTitle + MATRIX_LEGEND_ROWS + 3;
  const simLastRow = simTitle + 1 + MATRIX_SIM_GUIDE_ROWS;

  matrix.getRange('A1:A3').setHorizontalAlignment('left');
  matrix.getRange('A5:A6').setHorizontalAlignment('left');
  matrix.getRange('A15').setHorizontalAlignment('left');

  matrix.getRange(MATRIX_PRESET_HEADER_ROW, 1, 1, MATRIX_COL_COUNT)
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrap(true);

  const totalTableRows = count + 2; // ACUAN + presets + REKOM
  const tableVals = matrix.getRange(MATRIX_ACUAN_ROW, 1, totalTableRows, MATRIX_COL_COUNT).getValues();
  const alignGrid = [];
  for (let r = 0; r < totalTableRows; r++) {
    const rowAlign = new Array(MATRIX_COL_COUNT);
    for (let c = 0; c < MATRIX_COL_COUNT; c++) {
      if (c === 0) {
        rowAlign[c] = 'center';
      } else if (c === 1 || c === MATRIX_COL_COUNT - 1) {
        rowAlign[c] = 'left';
      } else {
        const rawVal = tableVals[r][c];
        const txt = String(rawVal === null || rawVal === undefined ? '' : rawVal).trim();
        rowAlign[c] = txt === '-' ? 'center' : 'right';
      }
    }
    alignGrid.push(rowAlign);
  }
  matrix.getRange(MATRIX_ACUAN_ROW, 1, totalTableRows, MATRIX_COL_COUNT).setHorizontalAlignments(alignGrid);
  matrix.getRange(MATRIX_PRESET_START_ROW, 1, count + 1, 1).setFontWeight('bold');
  matrix.getRange(1, 1, simLastRow, MATRIX_COL_COUNT).setVerticalAlignment('middle');
}

function autoAdjustMatrixColumns_(matrix, presetCount, legendTitleRow) {
  matrix.getRange('A1:M1').breakApart();
  matrix.getRange('A1:M1').merge();
  matrix.getRange('A2:M2').breakApart();
  matrix.getRange('A2:M2').merge().setWrap(true);
  matrix.getRange('A3:M3').breakApart();
  matrix.getRange('A3:M3').merge().setWrap(true);
  applyMatrixAlignments_(matrix, presetCount, legendTitleRow);

  const minWidths = [
    105, // A: Kode
    235, // B: Nama Setelan
    105, // C: Sampel (N)
    125, // D: Tahan Stabil (ms)
    130, // E: Batas Rentang (%)
    140, // F: Batas Guncangan (%)
    160, // G: Batas Kemiringan (%/s)
    135, // H: Batas Waktu (ms)
    145, // I: Lulus Uji Normal (%)
    135, // J: Waktu Kunci (dtk)
    175, // K: |N2 Lock − Tunak| (%)
    215, // L: Lulus Sensor Tua k=1,25 (%)
    460, // M: Kesimpulan
  ];
  SpreadsheetApp.flush();
  matrix.autoResizeColumns(1, MATRIX_COL_COUNT);
  for (let c = 1; c <= MATRIX_COL_COUNT; c++) {
    const w = matrix.getColumnWidth(c);
    const maxW = c === MATRIX_COL_COUNT ? 540 : 295;
    const bounded = Math.min(maxW, Math.max(minWidths[c - 1], w + 16));
    if (bounded !== w) {
      matrix.setColumnWidth(c, bounded);
    }
  }
  matrix.setRowHeights(1, 1, 28);
  matrix.setRowHeights(2, 1, 26);
  matrix.setRowHeights(3, 1, 38);
  matrix.setRowHeights(4, 1, 10);
  matrix.setRowHeights(5, 1, 26);
  matrix.setRowHeights(6, 1, 50);
  matrix.setRowHeights(7, 1, 28);
  matrix.setRowHeights(8, 5, 48);
  matrix.setRowHeights(13, 1, 56);
  matrix.setRowHeights(14, 1, 10);
  matrix.setRowHeights(15, 1, 26);
  matrix.setRowHeights(MATRIX_PRESET_HEADER_ROW, 1, 44);
  matrix.setRowHeights(MATRIX_ACUAN_ROW, 1, 44);
  matrix.setRowHeights(MATRIX_PRESET_START_ROW, (presetCount || DEFAULT_TBD_PRESETS.length) + 1, 42);
  const legTitle = legendTitleRow || MATRIX_LEGEND_TITLE_ROW;
  matrix.setRowHeights(legTitle - 1, 1, 10);
  matrix.setRowHeights(legTitle, 1, 26);
  matrix.setRowHeights(legTitle + 1, 1, 28);
  matrix.setRowHeights(legTitle + 2, MATRIX_LEGEND_ROWS, 48);
  const simTitle = legTitle + MATRIX_LEGEND_ROWS + 3;
  matrix.setRowHeights(simTitle - 1, 1, 10);
  matrix.setRowHeights(simTitle, 1, 26);
  matrix.setRowHeights(simTitle + 1, 1, 28);
  matrix.setRowHeights(simTitle + 2, MATRIX_SIM_GUIDE_ROWS, 78);
}

function fmtId_(val, decimals) {
  if (val === null || val === undefined || isNaN(Number(val))) return '-';
  return Number(val).toFixed(decimals !== undefined ? decimals : 2).replace('.', ',');
}

function detectGasSwitchEvent_(samples, factor) {
  if (!samples || samples.length < 20) return null;
  const f = Number(factor) || 1.0;
  const n = samples.length;
  const vals = new Array(n);
  const times = new Array(n);
  for (let i = 0; i < n; i++) {
    vals[i] = Number(samples[i].o2_raw) * f;
    times[i] = Number(samples[i].t_s);
  }
  const MIN_SWING = 2.0;
  const MIN_TAIL_SAMPLES = 10;

  let upDown = null;
  let minVal = vals[0];
  let peakVal = -Infinity;
  let peakIdx = -1;
  for (let i = 1; i < n; i++) {
    if (peakIdx < 0) {
      if (vals[i] < minVal) minVal = vals[i];
      if (vals[i] - minVal >= MIN_SWING) {
        peakVal = vals[i];
        peakIdx = i;
      }
    } else if (vals[i] > peakVal) {
      peakVal = vals[i];
      peakIdx = i;
    }
  }
  if (peakIdx >= 0 && peakIdx <= n - MIN_TAIL_SAMPLES) {
    let minAfter = Infinity;
    for (let i = peakIdx + 1; i < n; i++) {
      if (vals[i] < minAfter) minAfter = vals[i];
    }
    if (peakVal - minAfter >= MIN_SWING) {
      upDown = {
        direction: 'up_down',
        excursionIdx: peakIdx,
        excursionTimeS: times[peakIdx],
        excursionO2Cal: peakVal,
        swingPercent: Math.min(peakVal - minVal, peakVal - minAfter),
      };
    }
  }

  let downUp = null;
  let maxVal = vals[0];
  let troughVal = Infinity;
  let troughIdx = -1;
  for (let i = 1; i < n; i++) {
    if (troughIdx < 0) {
      if (vals[i] > maxVal) maxVal = vals[i];
      if (maxVal - vals[i] >= MIN_SWING) {
        troughVal = vals[i];
        troughIdx = i;
      }
    } else if (vals[i] < troughVal) {
      troughVal = vals[i];
      troughIdx = i;
    }
  }
  if (troughIdx >= 0 && troughIdx <= n - MIN_TAIL_SAMPLES) {
    let maxAfter = -Infinity;
    for (let i = troughIdx + 1; i < n; i++) {
      if (vals[i] > maxAfter) maxAfter = vals[i];
    }
    if (maxAfter - troughVal >= MIN_SWING) {
      downUp = {
        direction: 'down_up',
        excursionIdx: troughIdx,
        excursionTimeS: times[troughIdx],
        excursionO2Cal: troughVal,
        swingPercent: Math.min(maxVal - troughVal, maxAfter - troughVal),
      };
    }
  }

  let chosen = null;
  if (upDown && downUp) {
    chosen = upDown.excursionIdx >= downUp.excursionIdx ? upDown : downUp;
  } else {
    chosen = upDown || downUp;
  }
  if (!chosen) return null;

  const tail10 = vals.slice(Math.max(0, n - 10));
  let sumTail = 0;
  for (let i = 0; i < tail10.length; i++) sumTail += tail10[i];
  chosen.finalTailO2Cal = sumTail / (tail10.length || 1);
  return chosen;
}

function isCaptureModeConfig_(cfg) {
  if (!cfg) return false;
  return Number(cfg.max_range_percent) <= 0.005 ||
    Number(cfg.max_stddev_percent) <= 0.005 ||
    Number(cfg.max_abs_slope_percent_per_s) <= 0.0005 ||
    Number(cfg.min_stable_duration_ms) >= 90000;
}

function classifyRecording_(rec, optionalEvalRes) {
  const samples = (rec && rec.samples) || [];
  const factor = Number(rec && rec.calibration_factor) || 1.0;
  const otherGases = Number(rec && rec.other_gases_percent) || 0.0;
  const tagText = ((rec && rec.scenario_tag ? rec.scenario_tag : '') + ' ' + (rec && rec.sheetName ? rec.sheetName : '')).trim();

  const explicitSwitch = /(^|[_\-\s])SWITCH([_\-\s]|$)/i.test(tagText);
  const switchInfo = detectGasSwitchEvent_(samples, factor);

  let explicitClass = '';
  let trialClass = 'POS';
  let negSubtype = '';
  let autoNegSwitch = false;
  if (/(^|[_\-\s])NEG([_\-\s]|$)/i.test(tagText) || /KONTROL[_\-\s]?NEG/i.test(tagText)) {
    trialClass = 'NEG';
    explicitClass = 'NEG';
    negSubtype = explicitSwitch ? 'SWITCH' : 'REJECT_ALL';
  } else if (/(^|[_\-\s])CAL([_\-\s]|$)/i.test(tagText) || /AUTO[_\-\s]?CAL/i.test(tagText)) {
    trialClass = 'CAL';
    explicitClass = 'CAL';
  } else if (/(^|[_\-\s])POS([_\-\s]|$)/i.test(tagText)) {
    trialClass = 'POS';
    explicitClass = 'POS';
  } else if (explicitSwitch) {
    trialClass = 'NEG';
    explicitClass = 'NEG';
    negSubtype = 'SWITCH';
    autoNegSwitch = !(rec && rec.scenario_tag);
  }

  const tail = samples.slice(Math.max(0, samples.length - 25));
  let sumRaw = 0;
  let zeroCount = 0;
  for (let i = 0; i < tail.length; i++) {
    const raw = Number(tail[i].o2_raw);
    sumRaw += raw;
    if (raw <= 0.005) zeroCount++;
  }
  const avgTailO2Raw = tail.length ? sumRaw / tail.length : 0;
  const avgTailO2Cal = avgTailO2Raw * factor;
  const zeroFrac = tail.length ? zeroCount / tail.length : 0;
  const spanS = samples.length >= 2 ? Number(samples[samples.length - 1].t_s) - Number(samples[0].t_s) : 0;

  // Gunakan nilai LOCK Sheet sebagai acuan utama jenis gas agar 100% cocok dengan kolom N2 Lock Sheet (%),
  // dan hanya jatuh ke rata-rata 10 sampel akhir bila pengukuran belum mencapai LOCK (TIMEOUT / GAGAL).
  const evalCfg = (rec && rec.sheet_config) ? rec.sheet_config : Object.assign({}, DEFAULT_CONFIG, {
    calibration_factor: factor,
    other_gases_percent: otherGases,
    timeout_s: Number(rec && rec.timeout_s) || DEFAULT_CONFIG.timeout_s,
  });
  const evalRes = optionalEvalRes || (samples.length > 0 ? evaluateStabilityWindow_(samples, evalCfg) : null);
  const tail10 = samples.slice(Math.max(0, samples.length - 10));
  let sumTail10Raw = 0;
  for (let i = 0; i < tail10.length; i++) sumTail10Raw += Number(tail10[i].o2_raw);
  const avgTail10O2Raw = tail10.length ? sumTail10Raw / tail10.length : avgTailO2Raw;

  let refLocked = false;
  let refO2Cal = avgTail10O2Raw * factor;
  let refO2Raw = avgTail10O2Raw;
  let refN2 = 100 - refO2Cal - otherGases;
  if (evalRes && evalRes.locked && evalRes.lockInfo) {
    refLocked = true;
    refN2 = Number(evalRes.lockInfo.n2Lock);
    refO2Cal = Number(evalRes.lockInfo.o2CalMean);
    refO2Raw = Number(evalRes.lockInfo.o2RawMean);
  }

  let autoNegUnlocked = false;
  if (!explicitClass && samples.length > 0 && !refLocked) {
    let unlockedEvenOnBaseline = true;
    if (isCaptureModeConfig_(evalCfg)) {
      const baseEval = evaluateStabilityWindow_(samples, Object.assign({}, DEFAULT_CONFIG, {
        calibration_factor: factor,
        other_gases_percent: otherGases,
        timeout_s: Number(rec && rec.timeout_s) || DEFAULT_CONFIG.timeout_s,
      }));
      unlockedEvenOnBaseline = !(baseEval && baseEval.locked);
    }
    if (unlockedEvenOnBaseline) {
      trialClass = 'NEG';
      autoNegUnlocked = true;
      negSubtype = 'REJECT_ALL';
    }
  } else if (!explicitClass && samples.length > 0 && refLocked && switchInfo) {
    trialClass = 'NEG';
    autoNegSwitch = true;
    negSubtype = 'SWITCH';
  }

  const clampedZero = trialClass !== 'NEG' && (refO2Raw < 0.05 || (avgTailO2Raw < 0.05 && zeroFrac >= 0.8));

  // Regresi linear |slope| pada maks 30 sampel akhir untuk menilai keterdataran ekor
  const tail30 = samples.slice(Math.max(0, samples.length - 30));
  let tailSlopeAbs = null;
  if (tail30.length >= 10) {
    const t0 = Number(tail30[0].t_s);
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < tail30.length; i++) {
      sx += Number(tail30[i].t_s) - t0;
      sy += Number(tail30[i].o2_raw) * factor;
    }
    const mx = sx / tail30.length;
    const my = sy / tail30.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < tail30.length; i++) {
      const dx = (Number(tail30[i].t_s) - t0) - mx;
      const dy = (Number(tail30[i].o2_raw) * factor) - my;
      num += dx * dy;
      den += dx * dx;
    }
    tailSlopeAbs = den > 0 ? Math.abs(num / den) : 0;
  }

  let explicitGasTag = '';
  let gasGroup = 'O2_21';
  if (/N2[-_]?0(?![0-9])/i.test(tagText)) {
    gasGroup = 'N2_0';
    explicitGasTag = 'N2_0';
  } else if (/N2[-_]?2(?![0-9])/i.test(tagText)) {
    gasGroup = 'N2_2';
    explicitGasTag = 'N2_2';
  } else if (/N2[-_]?13(?![0-9])/i.test(tagText)) {
    gasGroup = 'N2_13';
    explicitGasTag = 'N2_13';
  } else if (/O2[-_]?21(?![0-9])/i.test(tagText)) {
    gasGroup = 'O2_21';
    explicitGasTag = 'O2_21';
  } else if (refO2Cal <= 0.5) {
    gasGroup = 'N2_0';
  } else if (refO2Cal <= 5.0) {
    gasGroup = 'N2_2';
  } else if (refO2Cal <= 19.0) {
    gasGroup = 'N2_13';
  } else {
    gasGroup = 'O2_21';
  }

  let gasLabel = '-';
  if (samples.length > 0) {
    const o2Str = fmtId_(refO2Cal, 2) + '%';
    const n2Str = fmtId_(refN2, 2) + '%';
    const lockSuffix = refLocked ? '' : ' [Belum Lock]';
    if (trialClass === 'NEG') {
      gasLabel = negSubtype === 'SWITCH'
        ? 'Kontrol Negatif Switch (N2 ' + n2Str + ' | O2 ' + o2Str + ')' + lockSuffix
        : 'Kontrol Negatif (O2 ' + o2Str + ' | N2 ' + n2Str + ')' + lockSuffix;
    } else if (trialClass === 'CAL') {
      gasLabel = 'Auto-Cal Udara (O2 ' + o2Str + ' | N2 ' + n2Str + ')' + lockSuffix;
    } else if (gasGroup === 'N2_0') {
      gasLabel = 'Nitrogen Murni (N2 ' + n2Str + ' | O2 ' + o2Str + ')' + lockSuffix;
    } else if (gasGroup === 'N2_2') {
      gasLabel = 'Nitrogen PSA (N2 ' + n2Str + ' | O2 ' + o2Str + ')' + lockSuffix;
    } else if (gasGroup === 'N2_13') {
      gasLabel = 'Nitrogen Campuran (N2 ' + n2Str + ' | O2 ' + o2Str + ')' + lockSuffix;
    } else {
      gasLabel = 'Udara Ruangan / O2 (O2 ' + o2Str + ' | N2 ' + n2Str + ')' + lockSuffix;
    }
  }

  let nfEligible = true;
  let nfStatusLabel = 'MASUK NF';
  if (trialClass === 'NEG') {
    nfEligible = false;
    nfStatusLabel = negSubtype === 'SWITCH'
      ? 'Kontrol Negatif (Uji Switch)'
      : 'Kontrol Negatif (Uji Tolak)';
  } else if (clampedZero) {
    nfEligible = false;
    nfStatusLabel = 'Ekor Datar 0% (Valid POS)';
  } else if (tailSlopeAbs !== null && tailSlopeAbs > 0.0015) {
    nfStatusLabel = 'MASUK NF (Ekor Belum Datar)';
  } else if (spanS < 30) {
    nfStatusLabel = 'MASUK NF (Ekor Pendek <30s)';
  }

  return {
    rec: rec,
    trialClass: trialClass,
    autoNegUnlocked: autoNegUnlocked,
    autoNegSwitch: autoNegSwitch,
    negSubtype: negSubtype,
    switchInfo: switchInfo,
    gasGroup: gasGroup,
    explicitGasTag: explicitGasTag,
    gasLabel: gasLabel,
    clampedZero: clampedZero,
    refLocked: refLocked,
    refO2Raw: refO2Raw,
    refO2Cal: refO2Cal,
    refN2: refN2,
    avgTailO2Raw: avgTailO2Raw,
    avgTailO2Cal: avgTailO2Cal,
    tailSlopeAbs: tailSlopeAbs,
    spanS: spanS,
    nfEligible: nfEligible,
    nfStatusLabel: nfStatusLabel,
  };
}

function extractSheetRecording_(sh) {
  if (!sh) return null;
  const name = sh.getName();
  if (name === TEMPLATE_SHEET_NAME || name === MATRIX_SHEET_NAME || name === SUMMARY_SHEET_NAME || name === SOP_SUMMARY_SHEET_NAME || name.charAt(0) === '_') return null;
  const lastRow = sh.getLastRow();
  if (lastRow < DATA_START_ROW + 4) return null;

  // Pembacaan 1-RPC terpadu (baris 1..lastRow, kolom A..I) agar sanggup memindai ratusan tab dengan cepat
  const block = sh.getRange(1, 1, lastRow, 9).getValues();
  if (String(block[HEADER_ROW - 1][0]) !== 'idx') return null;

  const samples = [];
  for (let r = DATA_START_ROW - 1; r < block.length; r++) {
    const idxVal = block[r][0];
    const tVal = block[r][1];
    const o2Raw = block[r][2];
    if (idxVal === '' || idxVal === null) break;
    if (o2Raw === '' || isNaN(Number(o2Raw))) continue;
    samples.push({ idx: Number(idxVal), t_s: Number(tVal), o2_raw: Number(o2Raw) });
  }
  if (samples.length < 5) return null;

  const factor = Number(block[5][1]) || 1.0;        // B6
  const otherGases = Number(block[0][3]) || 0.0;    // D1
  const timeoutS = Number(block[1][3]) || 120;      // D2
  const hardwareId = String(block[2][3] || '-');    // D3
  const measurementId = String(block[3][3] || '-'); // D4
  const startedWib = String(block[4][3] || '-');    // D5
  const scenarioTag = block[6] ? String(block[6][1] || '').trim() : ''; // B7
  const envNotes = block[6] ? String(block[6][3] || '').trim() : '';    // D7
  const espStatus = String(block[0][8] || '-');     // I1
  const espN2Raw = block[1][8];                     // I2
  const espN2 = espN2Raw !== '-' && espN2Raw !== '' && !isNaN(Number(espN2Raw)) ? Number(espN2Raw) : null;
  const sheetCfg = {
    window_samples: Number(block[0][1]) || DEFAULT_CONFIG.window_samples,
    min_stable_duration_ms: Number(block[1][1]) || DEFAULT_CONFIG.min_stable_duration_ms,
    max_range_percent: Number(block[2][1]) || DEFAULT_CONFIG.max_range_percent,
    max_stddev_percent: Number(block[3][1]) || DEFAULT_CONFIG.max_stddev_percent,
    max_abs_slope_percent_per_s: Number(block[4][1]) || DEFAULT_CONFIG.max_abs_slope_percent_per_s,
    calibration_factor: factor,
    other_gases_percent: otherGases,
    timeout_s: timeoutS,
  };
  return {
    sheetName: name,
    hardware_id: hardwareId,
    measurement_id: measurementId,
    started_at_wib: startedWib,
    scenario_tag: scenarioTag,
    env_notes: envNotes,
    esp_status: espStatus,
    esp_n2: espN2,
    sheet_config: sheetCfg,
    calibration_factor: factor,
    other_gases_percent: otherGases,
    timeout_s: timeoutS,
    samples: samples,
  };
}

function collectSingleRecording_(sheet) {
  const rec = extractSheetRecording_(sheet);
  if (!rec) {
    throw new Error('Pilih salah satu tab uji (Uji_...) yang berisi minimal 5 sampel di kolom A–C terlebih dahulu.');
  }
  return rec;
}

function collectTrialRecordings_(ss, maxRunMs) {
  const startedMs = Date.now();
  const limitMs = Number(maxRunMs || 220000);
  const sheets = ss.getSheets();
  const recordings = [];
  for (let i = 0; i < sheets.length; i++) {
    if (i > 0 && Date.now() - startedMs > limitMs) {
      safeToast_(ss, 'Pemindaian dihentikan aman pada ' + recordings.length + ' tab sebelum batas waktu Apps Script.', 'Analisis TBD Purity', 8);
      break;
    }
    const rec = extractSheetRecording_(sheets[i]);
    if (rec) recordings.push(rec);
  }
  return recordings;
}

function percentile_(sortedAsc, p) {
  if (!sortedAsc.length) return null;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const rank = p * (sortedAsc.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sortedAsc[lo];
  const frac = rank - lo;
  return sortedAsc[lo] + frac * (sortedAsc[hi] - sortedAsc[lo]);
}

function populationStddev_(arr) {
  if (!arr.length) return null;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  const mean = sum / arr.length;
  let v = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - mean;
    v += d * d;
  }
  return Math.sqrt(v / arr.length);
}

function runTbdMatrixActiveSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const active = ss.getActiveSheet();
  const rec = collectSingleRecording_(active);
  return runMatrixForRecordings_(ss, [rec], 'TAB AKTIF SAJA');
}

function runTbdMatrixSimulation() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  safeToast_(ss, 'Memindai semua tab uji & menjalankan simulasi Matriks_TBD (P0–P6)...', 'Analisis TBD Purity', 10);
  const recordings = collectTrialRecordings_(ss);
  if (recordings.length === 0) {
    throw new Error('Belum ada tab rekaman uji dengan minimal 5 sampel di kolom A–C.');
  }
  const count = runMatrixForRecordings_(ss, recordings, 'GABUNGAN SEMUA TAB');
  safeToast_(ss, 'Selesai menganalisis ' + recordings.length + ' tab uji pada Matriks_TBD & Rekap_Pengujian.', 'Analisis TBD Purity', 6);
  return count;
}

function evaluatePresetAcrossGroups_(presetCfg, posList, calList, negList) {
  const evalPool = posList.length > 0 ? posList : (calList.length > 0 ? calList : negList);
  const evalMode = posList.length === 0 && calList.length > 0 ? 'auto_calibration' : 'measurement';
  const presetTimeoutS = (presetCfg.default_timeout_ms !== undefined && presetCfg.default_timeout_ms !== null && Number(presetCfg.default_timeout_ms) > 0)
    ? (Number(presetCfg.default_timeout_ms) / 1000)
    : null;

  let lockedCount = 0;
  const lockTimes = [];
  const taggedLocksByGas = {};
  const biases = [];
  const resets = [];
  const blockerTally = {};

  for (let j = 0; j < evalPool.length; j++) {
    const item = evalPool[j];
    const rec = item.rec;
    const res = evaluateStabilityWindow_(rec.samples, Object.assign({}, presetCfg, {
      mode: evalMode,
      calibration_factor: rec.calibration_factor,
      other_gases_percent: rec.other_gases_percent,
      timeout_s: presetTimeoutS !== null ? presetTimeoutS : rec.timeout_s,
    }));
    resets.push(res.resetCount);
    if (res.lastBlocker && res.lastBlocker !== '-') {
      blockerTally[res.lastBlocker] = (blockerTally[res.lastBlocker] || 0) + 1;
    }
    if (res.locked && res.lockInfo) {
      lockedCount++;
      lockTimes.push(res.lockInfo.tS);
      if (item.explicitGasTag) {
        if (!taggedLocksByGas[item.explicitGasTag]) taggedLocksByGas[item.explicitGasTag] = [];
        taggedLocksByGas[item.explicitGasTag].push(res.lockInfo.n2Lock);
      }
      if (res.deltaN2 !== null) biases.push(res.deltaN2);
    }
  }

  const totalRuns = evalPool.length || 1;
  const successPct = (lockedCount / totalRuns) * 100;
  const avgLockS = lockTimes.length ? lockTimes.reduce((a, b) => a + b, 0) / lockTimes.length : null;
  const maxLockS = lockTimes.length ? arrayMax_(lockTimes) : null;
  const avgBias = biases.length ? biases.reduce((a, b) => a + b, 0) / biases.length : null;
  const maxBias = biases.length ? arrayMax_(biases) : null;
  const avgReset = resets.length ? resets.reduce((a, b) => a + b, 0) / resets.length : 0;

  // Keseragaman hasil uji ulang hanya dihitung untuk tab yang memang bertag sumber gas
  // yang sama secara eksplisit. Tab tanpa tag tidak diklaster otomatis agar variasi alami
  // kadar gas PSA antar-hari tidak memunculkan peringatan palsu.
  let repeatSd = null;
  const groupSds = [];
  Object.keys(taggedLocksByGas).forEach((k) => {
    if (taggedLocksByGas[k].length >= 2) {
      groupSds.push(populationStddev_(taggedLocksByGas[k]));
    }
  });
  if (groupSds.length > 0) {
    repeatSd = arrayMax_(groupSds);
  }

  let domBlocker = '-';
  let domCount = -1;
  Object.keys(blockerTally).forEach((k) => {
    if (blockerTally[k] > domCount) {
      domCount = blockerTally[k];
      domBlocker = k;
    }
  });

  // Stress test k=1.25 untuk menyimulasikan penuaan sensor pada data positif
  let stressPassPct = null;
  let stressMaxBias = null;
  let stressMaxLockS = null;
  let stressLocked = 0;
  const stressPool = posList.length > 0 ? posList : [];
  if (stressPool.length > 0) {
    const stressBiases = [];
    const stressLockTimes = [];
    for (let j = 0; j < stressPool.length; j++) {
      const rec = stressPool[j].rec;
      const resS = evaluateStabilityWindow_(rec.samples, Object.assign({}, presetCfg, {
        mode: 'measurement',
        calibration_factor: Math.max(Number(rec.calibration_factor) || 1.0, 1.25),
        other_gases_percent: rec.other_gases_percent,
        timeout_s: presetTimeoutS !== null ? presetTimeoutS : rec.timeout_s,
      }));
      if (resS.locked) {
        stressLocked++;
        if (resS.lockInfo && typeof resS.lockInfo.tS === 'number') {
          stressLockTimes.push(resS.lockInfo.tS);
        }
        if (resS.deltaN2 !== null) stressBiases.push(resS.deltaN2);
      }
    }
    stressPassPct = (stressLocked / stressPool.length) * 100;
    stressMaxBias = stressBiases.length ? arrayMax_(stressBiases) : null;
    stressMaxLockS = stressLockTimes.length ? arrayMax_(stressLockTimes) : null;
  }

  // Evaluasi mode Auto-Calibration (CAL) menggunakan o2_raw
  let calPassPct = null;
  let calOk = 0;
  if (calList.length > 0) {
    for (let j = 0; j < calList.length; j++) {
      const rec = calList[j].rec;
      const resC = evaluateStabilityWindow_(rec.samples, Object.assign({}, presetCfg, {
        mode: 'auto_calibration',
        calibration_factor: rec.calibration_factor,
        other_gases_percent: rec.other_gases_percent,
        timeout_s: presetTimeoutS !== null ? presetTimeoutS : rec.timeout_s,
      }));
      if (resC.locked && resC.lockInfo && resC.lockInfo.ambientValid) {
        calOk++;
      }
    }
    calPassPct = (calOk / calList.length) * 100;
  }

  // Evaluasi Kontrol Negatif (NEG):
  // - NEG biasa (DRIFT/FLUCT): lulus = TIDAK lock sama sekali (!resN.locked); jika lock -> bahaya (terlalu longgar).
  // - NEG Switch (mis. N2_2 -> N2_13 -> N2_2):
  //   * Jika lock SEBELUM / SAAT puncak gangguan atau tidak di gas akhir -> bahaya (lolos saat gangguan)!
  //   * Jika TIDAK lock bahkan setelah gangguan berakhir -> terlalu ketat (gagal kunci di akhir).
  let negPrematureLockCount = 0;
  let negSwitchMissedEndCount = 0;
  let negRejectPct = null;
  if (negList.length > 0) {
    for (let j = 0; j < negList.length; j++) {
      const item = negList[j];
      const rec = item.rec;
      const negTimeoutS = item.negSubtype === 'SWITCH'
        ? (presetTimeoutS !== null ? Math.max(presetTimeoutS, Number(rec.timeout_s) || 120) : rec.timeout_s)
        : (presetTimeoutS !== null ? presetTimeoutS : rec.timeout_s);
      const resN = evaluateStabilityWindow_(rec.samples, Object.assign({}, presetCfg, {
        mode: 'measurement',
        calibration_factor: rec.calibration_factor,
        other_gases_percent: rec.other_gases_percent,
        timeout_s: negTimeoutS,
      }));
      if (item.negSubtype === 'SWITCH' && item.switchInfo) {
        if (!resN.locked || !resN.lockInfo) {
          negSwitchMissedEndCount++;
        } else {
          const lockedAfterSwitch =
            Number(resN.lockInfo.tS) > Number(item.switchInfo.excursionTimeS) &&
            Math.abs(Number(resN.lockInfo.o2CalMean) - Number(item.switchInfo.finalTailO2Cal)) <= 0.5;
          if (!lockedAfterSwitch) negPrematureLockCount++;
        }
      } else if (resN.locked) {
        negPrematureLockCount++;
      }
    }
    const negFalsePassCount = negPrematureLockCount + negSwitchMissedEndCount;
    negRejectPct = ((negList.length - negFalsePassCount) / negList.length) * 100;
  }

  return {
    successPct: successPct,
    avgLockS: avgLockS,
    maxLockS: maxLockS,
    avgBias: avgBias,
    maxBias: maxBias,
    repeatSd: repeatSd,
    avgReset: avgReset,
    domBlocker: domBlocker,
    stressPassPct: stressPassPct,
    stressMaxBias: stressMaxBias,
    stressMaxLockS: stressMaxLockS,
    calPassPct: calPassPct,
    negCount: negList.length,
    calCount: calList.length,
    negPrematureLockCount: negPrematureLockCount,
    negSwitchMissedEndCount: negSwitchMissedEndCount,
    negFalsePassCount: negPrematureLockCount + negSwitchMissedEndCount,
    negRejectPct: negRejectPct,
    lockedCount: lockedCount,
    totalPosCount: evalPool.length,
    stressLockedCount: stressLocked,
    stressTotalCount: stressPool.length,
    calOkCount: calOk,
    negPassedCount: negList.length - (negPrematureLockCount + negSwitchMissedEndCount),
  };
}

function friendlyBlocker_(raw) {
  if (!raw || raw === '-') return '-';
  return String(raw)
    .replace(/TIMEOUT/g, 'Batas Waktu (Timeout)')
    .replace(/Range/g, 'Rentang')
    .replace(/Stddev/g, 'Guncangan')
    .replace(/Slope/g, 'Kemiringan');
}

function computeMatrixVerdict_(stats, isNegativeControl, maxRecordingSpanS, minTheoreticalS) {
  if (isNegativeControl) {
    if (stats.negCount > 0 && stats.negPrematureLockCount > 0) {
      return '✗ Bahaya: Salah Kunci Saat Gangguan Aliran (Setelan Terlalu Longgar)';
    }
    if (stats.successPct === 100 && stats.avgBias !== null && stats.avgBias > 0.03) {
      return '⚠ Terlalu Longgar — Mengunci Terlalu Cepat (Jangan Dipakai)';
    }
    return '⚠ Pembanding Negatif (Terlalu Longgar, Jangan Dipakai)';
  }
  if (stats.successPct === 0 && maxRecordingSpanS < minTheoreticalS - 0.05) {
    return '⚠ Data Terlalu Pendek (butuh >=' + Math.ceil(minTheoreticalS) + ' detik)';
  }
  if (stats.successPct < 100) {
    return '✗ Terlalu Ketat — Lulus ' + stats.successPct.toFixed(0) + '% (Terhambat: ' + friendlyBlocker_(stats.domBlocker) + ')';
  }
  if (stats.negCount > 0 && stats.negPrematureLockCount > 0) {
    return '✗ Bahaya: Salah Kunci Saat Gangguan Aliran';
  }
  if (stats.negCount > 0 && stats.negSwitchMissedEndCount > 0) {
    return '⚠ Terlalu Ketat di Akhir Uji Pindah Gas';
  }
  if (stats.avgBias !== null && stats.avgBias > 0.03) {
    return '⚠ Mengunci Terlalu Cepat (Selisih Hasil > 0,03%)';
  }
  if (stats.calCount > 0 && stats.calPassPct < 100) {
    return '✗ Gagal di Uji Kalibrasi Otomatis';
  }
  if (stats.stressPassPct !== null && stats.stressPassPct < 100) {
    return '⚠ Kurang Tahan Saat Sensor Menua (Lulus ' + stats.stressPassPct.toFixed(0) + '%)';
  }
  if (stats.repeatSd !== null && stats.repeatSd > 0.05) {
    return '⚠ Hasil Uji Ulang di Gas Sama Berbeda > 0,05%';
  }
  if (stats.avgLockS !== null && stats.avgLockS <= 45) {
    return '⭐ LAYAK DIPAKAI (Cepat & Akurat)';
  }
  return '✓ Layak & Akurat (Waktu Kunci > 45 detik)';
}

function releaseGateVerdictText_(stats, isNegativePreset) {
  return computeMatrixVerdict_(stats, isNegativePreset, 9999, 0);
}

function buildMatrixCoverageBanner_(modeLabel, recordings, classified) {
  const namesText = formatSheetNamesSummary_(recordings);
  const counts = { N2_0: 0, N2_2: 0, N2_13: 0, O2_21: 0, CAL: 0, NEG: 0, CLAMPED: 0 };
  (classified || []).forEach((item) => {
    if (item.trialClass === 'NEG') { counts.NEG++; return; }
    if (item.trialClass === 'CAL') counts.CAL++;
    if (item.clampedZero) counts.CLAMPED++;
    if (counts[item.gasGroup] !== undefined) counts[item.gasGroup]++;
  });
  const missingParts = [];
  if (counts.N2_0 === 0) missingParts.push('N2 0%');
  if (counts.N2_2 === 0) missingParts.push('N2 ~2%');
  if (counts.N2_13 === 0) missingParts.push('N2 ~13%');
  if (counts.O2_21 === 0) missingParts.push('Udara >19%');
  if (counts.CAL === 0) missingParts.push('Auto-Cal');
  if (counts.NEG === 0) missingParts.push('NEG');
  const covStatus = missingParts.length === 0 ? 'CAKUPAN LENGKAP' : 'Belum ada: ' + missingParts.join(', ');
  const text = 'Sumber Data (' + modeLabel + '): ' + recordings.length + ' tab (' + namesText + ') | Diperbarui: ' + formatWib_(new Date()) +
    ' | Zona -> N2 0%: ' + counts.N2_0 + ' (Ekor 0%: ' + counts.CLAMPED + ') · N2 ~2%: ' + counts.N2_2 +
    ' · N2 ~13%: ' + counts.N2_13 + ' · Udara >19%: ' + counts.O2_21 + ' · Auto-Cal: ' + counts.CAL +
    ' · NEG: ' + counts.NEG + ' -> ' + covStatus;
  return { text: text, complete: missingParts.length === 0 };
}

function runMatrixForRecordings_(ss, recordings, modeLabel) {
  const matrix = getOrRebuildMatrixSheet_(ss);
  refreshMatrixStaticLabels_(matrix);
  const maxScanRows = Math.min(20, Math.max(DEFAULT_TBD_PRESETS.length, matrix.getLastRow() - MATRIX_PRESET_START_ROW + 1));
  const tableValues = matrix.getRange(MATRIX_PRESET_START_ROW, 1, maxScanRows, MATRIX_COL_COUNT).getValues();
  const outRows = [];
  const outRowsMeta = [];

  const classified = recordings.map((rec) => classifyRecording_(rec));
  const posList = classified.filter((c) => c.trialClass === 'POS');
  const calList = classified.filter((c) => c.trialClass === 'CAL');
  const negList = classified.filter((c) => c.trialClass === 'NEG');

  let maxRecordingSpanS = 0;
  let minRecordingSpanS = Infinity;
  for (let k = 0; k < recordings.length; k++) {
    const s = recordings[k].samples;
    const span = s.length ? (s[s.length - 1].t_s - s[0].t_s) : 0;
    if (span > maxRecordingSpanS) maxRecordingSpanS = span;
    if (span < minRecordingSpanS) minRecordingSpanS = span;
  }
  if (!isFinite(minRecordingSpanS)) minRecordingSpanS = null;

  for (let r = 0; r < tableValues.length; r++) {
    const row = tableValues[r];
    const colA = String(row[0] || '').trim();
    if (!colA || colA === 'REKOM' || colA === 'ACUAN' || colA.indexOf('3.') === 0 || colA.indexOf('LEGENDA') === 0 || colA.indexOf('Istilah') === 0) {
      break;
    }
    const presetCfg = {
      window_samples: Number(row[2]),
      min_stable_duration_ms: Number(row[3]),
      max_range_percent: Number(row[4]),
      max_stddev_percent: Number(row[5]),
      max_abs_slope_percent_per_s: Number(row[6]),
      default_timeout_ms: Number(row[7]) > 0 ? Number(row[7]) : 120000,
    };

    const stats = evaluatePresetAcrossGroups_(presetCfg, posList, calList, negList);
    const minTheoreticalS = Math.max(0, presetCfg.window_samples - 1) + (presetCfg.min_stable_duration_ms / 1000);
    const isNegativeControl = colA.toUpperCase() === 'P6' || (presetCfg.max_range_percent >= 0.12 && presetCfg.min_stable_duration_ms <= 6000);
    const verdict = computeMatrixVerdict_(stats, isNegativeControl, maxRecordingSpanS, minTheoreticalS);

    outRowsMeta.push({
      code: colA,
      label: String(row[1]),
      successPct: stats.successPct,
      avgLockS: stats.avgLockS,
      avgBias: stats.avgBias,
      maxBias: stats.maxBias,
      negCount: stats.negCount,
      negRejectPct: stats.negRejectPct,
      calCount: stats.calCount,
      calPassPct: stats.calPassPct,
      stressPassPct: stats.stressPassPct,
      lockedCount: stats.lockedCount,
      totalPosCount: stats.totalPosCount,
      stressLockedCount: stats.stressLockedCount,
      stressTotalCount: stats.stressTotalCount,
      negPrematureLockCount: stats.negPrematureLockCount,
      negPassedCount: stats.negPassedCount,
      verdict: verdict,
    });
    outRows.push({
      rowIndex: MATRIX_PRESET_START_ROW + r,
      values: [
        stats.successPct / 100,
        stats.avgLockS !== null ? stats.avgLockS : '-',
        stats.avgBias !== null ? stats.avgBias : '-',
        stats.stressPassPct !== null ? stats.stressPassPct / 100 : '-',
        verdict,
      ],
    });
  }

  outRows.forEach((item) => {
    matrix.getRange(item.rowIndex, 9, 1, 5).setValues([item.values]);
  });

  const rekomRowIdx = MATRIX_PRESET_START_ROW + outRows.length;
  const nfRes = scanNoiseFloorForRecordings_(ss, recordings, modeLabel, true);
  renderMatrixAcuanRow_(matrix, nfRes);

  const selected = selectBestRecommendedTbd_(nfRes, posList, calList, negList, minRecordingSpanS);
  const recTbd = selected.cfg;
  const recStats = selected.stats;
  const recMinTheoS = Math.max(0, recTbd.window_samples - 1) + (recTbd.min_stable_duration_ms / 1000);
  const recVerdict = computeMatrixVerdict_(recStats, false, maxRecordingSpanS, recMinTheoS);

  matrix.getRange(rekomRowIdx, 1, 1, MATRIX_COL_COUNT).setValues([[
    'REKOM',
    'Kandidat Rekomendasi 5 TBD + Timeout',
    recTbd.window_samples,
    recTbd.min_stable_duration_ms,
    recTbd.max_range_percent,
    recTbd.max_stddev_percent,
    recTbd.max_abs_slope_percent_per_s,
    recTbd.default_timeout_ms,
    recStats.successPct / 100,
    recStats.avgLockS !== null ? recStats.avgLockS : '-',
    recStats.avgBias !== null ? recStats.avgBias : '-',
    recStats.stressPassPct !== null ? recStats.stressPassPct / 100 : '-',
    recVerdict,
  ]]);
  formatMatrixPresetTable_(matrix, MATRIX_PRESET_START_ROW, outRows.length);
  formatMatrixPresetTable_(matrix, rekomRowIdx, 1);
  matrix.getRange(rekomRowIdx, 1, 1, MATRIX_COL_COUNT).setBackground('#ecfdf5');

  const cov = buildMatrixCoverageBanner_(modeLabel, recordings, classified);
  matrix.getRange('A3').setValue(cov.text)
    .setFontWeight('bold')
    .setFontColor(cov.complete ? '#14532d' : '#1e3a8a')
    .setBackground(cov.complete ? '#dcfce7' : '#eff6ff')
    .setWrap(true);

  renderMatrixRecommendations_(matrix, nfRes, outRowsMeta, recordings, recTbd, recStats);
  const legendTitleRow = rekomRowIdx + 2;
  const simGuideTitleRow = legendTitleRow + MATRIX_LEGEND_ROWS + 3;
  const p3Meta = outRowsMeta.find((x) => x.code.toUpperCase() === 'P3') || null;
  const p6Meta = outRowsMeta.find((x) => x.code.toUpperCase() === 'P6') || null;
  renderMatrixColumnGuide_(matrix, legendTitleRow);
  renderMatrixSimulationGuide_(matrix, simGuideTitleRow, {
    modeLabel: modeLabel,
    totalTabs: recordings.length,
    posCount: posList.length,
    calCount: calList.length,
    negCount: negList.length,
    presetTotalRows: outRows.length + 1,
    nfStats: nfRes,
    recCfg: recTbd,
    recStats: recStats,
    recVerdict: recVerdict,
    recTimeoutInfo: recTbd.timeoutInfo,
    p3Meta: p3Meta,
    p6Meta: p6Meta,
  });
  autoAdjustMatrixColumns_(matrix, outRows.length, legendTitleRow);
  if (modeLabel === 'GABUNGAN SEMUA TAB') {
    rebuildSummaryIndex(recordings);
  }
  ss.setActiveSheet(matrix);
  SpreadsheetApp.flush();
  return outRows.length;
}

function scanSteadyStateNoiseFloorActiveSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const active = ss.getActiveSheet();
  const rec = collectSingleRecording_(active);
  const res = scanNoiseFloorForRecordings_(ss, [rec], 'TAB AKTIF SAJA');
  const matrix = ss.getSheetByName(MATRIX_SHEET_NAME);
  if (matrix) ss.setActiveSheet(matrix);
  return res;
}

function scanSteadyStateNoiseFloor() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const recordings = collectTrialRecordings_(ss);
  if (recordings.length === 0) return null;
  const res = scanNoiseFloorForRecordings_(ss, recordings, 'GABUNGAN SEMUA TAB');
  const matrix = ss.getSheetByName(MATRIX_SHEET_NAME);
  if (matrix) ss.setActiveSheet(matrix);
  return res;
}

function scanNoiseFloorForRecordings_(ss, recordings, modeLabel, skipLayout) {
  const matrix = getOrRebuildMatrixSheet_(ss);
  if (!recordings || recordings.length === 0) return null;

  const classified = recordings.map((rec) => classifyRecording_(rec));
  const eligible = [];
  let excludedClamped = 0;
  let excludedNeg = 0;
  classified.forEach((item) => {
    if (item.trialClass === 'NEG') {
      excludedNeg++;
    } else if (item.clampedZero) {
      excludedClamped++;
    } else {
      eligible.push(item.rec);
    }
  });

  let fallbackClampedOnly = false;
  let nfSource = eligible;
  if (nfSource.length === 0) {
    const nonNeg = classified.filter((item) => item.trialClass !== 'NEG').map((item) => item.rec);
    nfSource = nonNeg.length > 0 ? nonNeg : recordings;
    fallbackClampedOnly = excludedClamped > 0;
  }

  const ranges = [];
  const stddevs = [];
  const slopes = [];

  nfSource.forEach((rec) => {
    const evalRes = evaluateStabilityWindow_(rec.samples, {
      window_samples: DEFAULT_CONFIG.window_samples,
      calibration_factor: rec.calibration_factor,
      other_gases_percent: rec.other_gases_percent,
      timeout_s: rec.timeout_s,
    });
    const fullRows = evalRes.rows.filter((x) => x.win_range !== null);
    const tail = selectSteadyTailWindows_(fullRows, 25);
    tail.forEach((row) => {
      ranges.push(row.win_range);
      stddevs.push(row.win_stddev);
      slopes.push(row.win_abs_slope);
    });
  });

  const stats = [ranges, stddevs, slopes].map((arr) => {
    const sorted = arr.slice().sort((a, b) => a - b);
    if (!sorted.length) return ['-', '-', '-', '-', '-', '-', 0];
    const p50 = percentile_(sorted, 0.50);
    const p95 = percentile_(sorted, 0.95);
    return [sorted[0], p50, p95, sorted[sorted.length - 1], p95 * 2, p95 * 3, sorted.length];
  });

  const result = {
    mode: modeLabel || 'AKTIF',
    sampleWindows: ranges.length,
    eligibleCount: eligible.length,
    excludedClamped: excludedClamped,
    excludedNeg: excludedNeg,
    fallbackClampedOnly: fallbackClampedOnly,
    range: stats[0],
    stddev: stats[1],
    abs_slope: stats[2],
  };
  if (!skipLayout) {
    const cov = buildMatrixCoverageBanner_(modeLabel || 'AKTIF', recordings, classified);
    matrix.getRange('A3').setValue(cov.text)
      .setFontWeight('bold')
      .setFontColor(cov.complete ? '#14532d' : '#1e3a8a')
      .setBackground(cov.complete ? '#dcfce7' : '#eff6ff')
      .setWrap(true);
    refreshMatrixStaticLabels_(matrix);
    renderMatrixAcuanRow_(matrix, result);
    renderMatrixRecommendations_(matrix, result, null, recordings, null, null);
    renderMatrixColumnGuide_(matrix, MATRIX_LEGEND_TITLE_ROW);
    renderMatrixSimulationGuide_(matrix, MATRIX_SIM_GUIDE_TITLE_ROW, {
      modeLabel: modeLabel || 'AKTIF',
      totalTabs: recordings.length,
      nfStats: result,
    });
    autoAdjustMatrixColumns_(matrix, DEFAULT_TBD_PRESETS.length, MATRIX_LEGEND_TITLE_ROW);
  }
  return result;
}

// ---------------------------------------------------------------------------
// 6. WEB APP ENDPOINT (doGet / doPost) + LOCKSERVICE ANTI-RACE
// ---------------------------------------------------------------------------

function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'nitropurity-tbd-sheets-receiver',
    template: TEMPLATE_SHEET_NAME,
    matrix: MATRIX_SHEET_NAME,
    timestamp: new Date().toISOString(),
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let hasLock = false;
  try {
    hasLock = typeof lock.tryLock === 'function' ? lock.tryLock(25000) : (lock.waitLock(25000), true);
    if (!hasLock) {
      return jsonResponse_({
        ok: false,
        error: 'LOCK_BUSY',
        retryable: true,
        message: 'Apps Script masih memproses permintaan sebelumnya; collector akan mengulang otomatis.',
      });
    }

    const bodyText = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(bodyText);

    const configuredSecret = PropertiesService.getScriptProperties().getProperty('COLLECTOR_SECRET');
    if (configuredSecret && payload.secret !== configuredSecret) {
      return jsonResponse_({ ok: false, error: 'UNAUTHORIZED_SECRET', retryable: false });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const action = payload.action;
    if (action === 'init_sheet') {
      return jsonResponse_(handleInitSheet_(ss, payload));
    }
    if (action === 'append_samples') {
      return jsonResponse_(handleAppendSamples_(ss, payload));
    }
    if (action === 'finalize_sheet') {
      return jsonResponse_(handleFinalizeSheet_(ss, payload));
    }
    return jsonResponse_({ ok: false, error: 'UNKNOWN_ACTION', retryable: false, action: action || null });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
      retryable: true,
    });
  } finally {
    if (hasLock) {
      lock.releaseLock();
    }
  }
}

function lookupRecentMeasurementSheet_(ss, measurementId) {
  if (!measurementId) return null;
  try {
    const raw = PropertiesService.getScriptProperties().getProperty('RECENT_MID_MAP');
    if (raw) {
      const map = JSON.parse(raw);
      if (map && map[measurementId]) {
        const found = ss.getSheetByName(String(map[measurementId]));
        if (found) return found;
      }
    }
  } catch (e) {
    // Abaikan kesalahan parse cache property
  }
  // Fallback ringan: periksa D4 pada maks 10 tab paling baru di ujung workbook
  const sheets = ss.getSheets();
  let checked = 0;
  for (let i = sheets.length - 1; i >= 0 && checked < 10; i--) {
    const sh = sheets[i];
    const name = sh.getName();
    if (name === TEMPLATE_SHEET_NAME || name === MATRIX_SHEET_NAME || name === SUMMARY_SHEET_NAME || name === SOP_SUMMARY_SHEET_NAME || name.charAt(0) === '_') continue;
    checked++;
    if (String(sh.getRange('D4').getValue()) === measurementId) {
      rememberMeasurementSheet_(measurementId, name);
      return sh;
    }
  }
  return null;
}

function rememberMeasurementSheet_(measurementId, sheetName) {
  if (!measurementId || !sheetName) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const raw = props.getProperty('RECENT_MID_MAP');
    const map = raw ? JSON.parse(raw) : {};
    map[measurementId] = sheetName;
    const keys = Object.keys(map);
    while (keys.length > 50) {
      const oldest = keys.shift();
      delete map[oldest];
    }
    props.setProperty('RECENT_MID_MAP', JSON.stringify(map));
  } catch (e) {
    // Non-fatal
  }
}

function handleInitSheet_(ss, payload) {
  const tpl = ensureSystemSheets_(ss);
  const measurementId = String(payload.measurement_id || '');
  const existing = lookupRecentMeasurementSheet_(ss, measurementId);
  if (existing) {
    return {
      ok: true,
      action: 'init_sheet',
      sheet_name: existing.getName(),
      measurement_id: measurementId,
      reused: true,
    };
  }
  const shortId = measurementId ? measurementId.replace(/-/g, '').slice(-4) : '0000';
  const startedAt = payload.started_at ? new Date(payload.started_at) : new Date();
  const sheetName = makeUniqueSheetName_(ss, startedAt, shortId);

  const sheet = tpl.copyTo(ss).setName(sheetName);
  sheet.showSheet();

  const cfg = Object.assign({}, DEFAULT_CONFIG, payload.config || {});
  sheet.getRange('B1:B6').setValues([
    [Number(cfg.window_samples)],
    [Number(cfg.min_stable_duration_ms)],
    [Number(cfg.max_range_percent)],
    [Number(cfg.max_stddev_percent)],
    [Number(cfg.max_abs_slope_percent_per_s)],
    [Number(cfg.calibration_factor)],
  ]);

  sheet.getRange('D1:D6').setValues([
    [Number(cfg.other_gases_percent)],
    [Number(cfg.timeout_s)],
    [String(payload.hardware_id || '-')],
    [measurementId || '-'],
    [formatWib_(startedAt)],
    [String(cfg.config_source || 'runtime')],
  ]);

  if (payload.scenario_tag) {
    sheet.getRange('B7').setValue(String(payload.scenario_tag));
  }
  if (payload.environment_note) {
    sheet.getRange('D7').setValue(String(payload.environment_note));
  }

  rememberMeasurementSheet_(measurementId, sheetName);
  // Template sudah di-autofit penuh; saat init cukup auto-adjust cepat kolom dinamis (B, D, I, K) tanpa flush ganda.
  autoAdjustColumns_(sheet, { dynamicOnly: true });
  return {
    ok: true,
    action: 'init_sheet',
    sheet_name: sheetName,
    measurement_id: measurementId,
  };
}

function handleAppendSamples_(ss, payload) {
  let sheet = payload.sheet_name ? ss.getSheetByName(String(payload.sheet_name)) : null;
  if (!sheet && payload.measurement_id) {
    sheet = lookupRecentMeasurementSheet_(ss, String(payload.measurement_id));
  }
  if (!sheet) {
    const initRes = handleInitSheet_(ss, payload);
    sheet = ss.getSheetByName(initRes.sheet_name);
  }

  const samples = Array.isArray(payload.samples) ? payload.samples : [];
  if (samples.length === 0) {
    return { ok: true, action: 'append_samples', sheet_name: sheet.getName(), written: 0, last_idx: countDataSamples_(sheet) };
  }

  // Sort & deduplicate by integer idx >= 1
  const cleanMap = {};
  let maxIdx = 0;
  for (let i = 0; i < samples.length; i++) {
    const item = samples[i];
    const idx = Math.floor(Number(item.idx));
    if (!idx || idx < 1) continue;
    cleanMap[idx] = {
      idx: idx,
      t_s: Number(item.t_s),
      o2_raw: Number(item.o2_raw),
      pressure_mbar: item.pressure_mbar !== undefined && item.pressure_mbar !== null ? Number(item.pressure_mbar) : '',
    };
    if (idx > maxIdx) maxIdx = idx;
  }

  ensureFormulaCapacity_(sheet, DATA_START_ROW + maxIdx - 1);

  const sortedIdxs = Object.keys(cleanMap).map(Number).sort((a, b) => a - b);
  let written = 0;
  let runStart = 0;

  while (runStart < sortedIdxs.length) {
    let runEnd = runStart;
    while (runEnd + 1 < sortedIdxs.length && sortedIdxs[runEnd + 1] === sortedIdxs[runEnd] + 1) {
      runEnd++;
    }
    const startIdx = sortedIdxs[runStart];
    const runLen = runEnd - runStart + 1;
    const coreRows = [];
    const pressureRows = [];

    for (let k = runStart; k <= runEnd; k++) {
      const s = cleanMap[sortedIdxs[k]];
      coreRows.push([s.idx, s.t_s, s.o2_raw]);
      pressureRows.push([s.pressure_mbar]);
    }

    const startRow = DATA_START_ROW + startIdx - 1;
    sheet.getRange(startRow, 1, runLen, 3).setValues(coreRows);
    sheet.getRange(startRow, 19, runLen, 1).setValues(pressureRows);
    written += runLen;
    runStart = runEnd + 1;
  }

  return {
    ok: true,
    action: 'append_samples',
    sheet_name: sheet.getName(),
    written: written,
    last_idx: maxIdx,
  };
}

function handleFinalizeSheet_(ss, payload) {
  let sheet = payload.sheet_name ? ss.getSheetByName(String(payload.sheet_name)) : null;
  if (!sheet && payload.measurement_id) {
    sheet = lookupRecentMeasurementSheet_(ss, String(payload.measurement_id));
  }
  if (!sheet) {
    const initRes = handleInitSheet_(ss, payload);
    sheet = ss.getSheetByName(initRes.sheet_name);
  }

  // Gabungkan recovery_samples dan closing_sample ke satu kali tulis agar hemat RPC & waktu lock
  const pendingSamples = [];
  if (Array.isArray(payload.recovery_samples) && payload.recovery_samples.length > 0) {
    for (let i = 0; i < payload.recovery_samples.length; i++) {
      pendingSamples.push(payload.recovery_samples[i]);
    }
  }
  if (payload.closing_sample) {
    pendingSamples.push(payload.closing_sample);
  }
  if (pendingSamples.length > 0) {
    handleAppendSamples_(ss, {
      sheet_name: sheet.getName(),
      measurement_id: payload.measurement_id,
      samples: pendingSamples,
    });
  }

  if (payload.scenario_tag && !String(sheet.getRange('B7').getValue() || '').trim()) {
    sheet.getRange('B7').setValue(String(payload.scenario_tag));
  }
  if (payload.environment_note && !String(sheet.getRange('D7').getValue() || '').trim()) {
    sheet.getRange('D7').setValue(String(payload.environment_note));
  }

  const esp = payload.esp32_result || {};
  if (esp.calibration_factor !== undefined && esp.calibration_factor !== null) {
    sheet.getRange('B6').setValue(Number(esp.calibration_factor));
  }
  if (esp.other_gases_percent !== undefined && esp.other_gases_percent !== null) {
    sheet.getRange('D1').setValue(Number(esp.other_gases_percent));
  }

  const statusText = String(esp.status || '-');
  const metricsSummary = statusText === 'completed'
    ? 'R=' + fmt_(esp.window_range_percent, 4) + ' | SD=' + fmt_(esp.window_stddev_percent, 4) + ' | SL=' + fmt_(esp.window_slope_percent_per_s, 5)
    : String(esp.error_code || esp.reason || '-');

  sheet.getRange('I1:I5').setValues([
    [statusText],
    [esp.nitrogen_percent_calculated !== undefined && esp.nitrogen_percent_calculated !== null ? Number(esp.nitrogen_percent_calculated) : '-'],
    [esp.oxygen_calibrated_percent !== undefined && esp.oxygen_calibrated_percent !== null ? Number(esp.oxygen_calibrated_percent) : '-'],
    [esp.sample_count !== undefined && esp.sample_count !== null ? Number(esp.sample_count) : '-'],
    [metricsSummary],
  ]);

  if (payload.closing_note) {
    sheet.getRange('L5').setValue(String(payload.closing_note));
  }

  const totalSamples = countDataSamples_(sheet);
  const sep = getFormulaSep_(ss);
  compactFinalizedTrialSheet_(sheet, totalSamples, sep);
  // Autofit tetap dipertahankan (hanya 1x flush di dalam autoAdjustColumns_), lalu bangun 4 kurva & upsert Rekap cepat.
  autoAdjustColumns_(sheet);
  const chartsGenerated = autoGenerateTbdCharts(sheet, totalSamples);
  upsertSummaryForSheet_(ss, sheet);

  return {
    ok: true,
    action: 'finalize_sheet',
    sheet_name: sheet.getName(),
    total_samples: totalSamples,
    charts_generated: chartsGenerated,
  };
}

// ---------------------------------------------------------------------------
// 7. HELPER UTILITAS & AUTO-LAYOUT KOLOM
// ---------------------------------------------------------------------------

function applySheetLayoutMerges_(sheet) {
  sheet.getRange('D7:I7').breakApart();
  sheet.getRange('D7:I7').merge().setHorizontalAlignment('left');
  sheet.getRange('A8:S8').breakApart();
  sheet.getRange('A8:G8').merge().setHorizontalAlignment('left');
  sheet.getRange('L5:R5').breakApart();
  sheet.getRange('L5:R5').merge().setHorizontalAlignment('left');
  sheet.getRange('L6:R6').breakApart();
  sheet.getRange('L6:R6').merge().setHorizontalAlignment('left');
}

function applyTrialSheetAlignments_(sheet, explicitLastRow) {
  // Konsistensi alinea Tab Pengujian (Uji_* & _TEMPLATE_TBD):
  // - Label & teks/ID/status -> rata kiri
  // - Angka -> rata kanan
  // - Kolom nomor urut (idx) & status/indikator tabel bawah (I, J, K, M) -> rata tengah
  sheet.getRange('A1:A6').setHorizontalAlignment('left');
  sheet.getRange('B1:B6').setHorizontalAlignment('right');
  sheet.getRange('C1:C6').setHorizontalAlignment('left');
  sheet.getRange('D1:D2').setHorizontalAlignment('right');
  sheet.getRange('D3:D6').setHorizontalAlignment('left');
  sheet.getRange('F1:F6').setHorizontalAlignment('left');
  sheet.getRange('G1').setHorizontalAlignment('left');
  sheet.getRange('G2:G6').setHorizontalAlignment('right');
  sheet.getRange('H1:H6').setHorizontalAlignment('left');
  sheet.getRange('I1').setHorizontalAlignment('left');
  sheet.getRange('I2:I4').setHorizontalAlignment('right');
  sheet.getRange('I5:I6').setHorizontalAlignment('left');
  sheet.getRange('K1:K6').setHorizontalAlignment('left');
  sheet.getRange('L1:N1').setHorizontalAlignment('center');
  sheet.getRange('L2:N4').setHorizontalAlignment('right');
  sheet.getRange('L5:R6').setHorizontalAlignment('left');
  sheet.getRange('A7:D7').setHorizontalAlignment('left');

  const dataRows = Math.max(1, (explicitLastRow ? explicitLastRow : sheet.getMaxRows()) - HEADER_ROW);
  sheet.getRange(DATA_START_ROW, 1, dataRows, 1).setHorizontalAlignment('center');  // A: idx
  sheet.getRange(DATA_START_ROW, 2, dataRows, 7).setHorizontalAlignment('right');   // B..H: angka
  sheet.getRange(DATA_START_ROW, 9, dataRows, 3).setHorizontalAlignment('center');  // I..K: cek, pass, stable_ms
  sheet.getRange(DATA_START_ROW, 12, dataRows, 1).setHorizontalAlignment('right');  // L: n2_window
  sheet.getRange(DATA_START_ROW, 13, dataRows, 1).setHorizontalAlignment('center'); // M: lock_flag
  sheet.getRange(DATA_START_ROW, 14, dataRows, 6).setHorizontalAlignment('right');  // N..S: seri grafik & pressure
}

const TRIAL_COL_MIN_WIDTHS = [
  235, 95, 165, 285, 95, 220, 155, 195, 245, 85, 125, 100, 140, 155, 100, 105, 100, 125, 115,
];

function applyStandardColumnWidths_(sheet) {
  autoAdjustColumns_(sheet, { fastAll: true });
}

function estimatePixelWidth_(text, minW, maxW) {
  const s = text === null || text === undefined ? '' : String(text);
  const estimated = Math.ceil(s.length * 7.6 + 26);
  return Math.min(maxW, Math.max(minW, estimated));
}

function autoAdjustColumns_(sheet, options) {
  const opts = options || {};
  const numCols = 19;
  const minWidths = TRIAL_COL_MIN_WIDTHS;
  sheet.getRange('K1:K6').setWrap(true);
  applyTrialSheetAlignments_(sheet);

  if (opts.dynamicOnly || opts.fastAll) {
    const topBlock = sheet.getRange(1, 1, 7, 14).getValues();
    const targetCols = opts.fastAll ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19] : [2, 4, 9];
    for (let idx = 0; idx < targetCols.length; idx++) {
      const c = targetCols[idx];
      const maxW = c === 11 ? 145 : 420;
      let maxTextLen = 0;
      if (c <= 14) {
        for (let r = 0; r < topBlock.length; r++) {
          if (r === 6 && c >= 4) continue;
          if ((r === 4 || r === 5) && c >= 12) continue;
          const val = topBlock[r][c - 1];
          const len = val === null || val === undefined ? 0 : String(val).length;
          if (len > maxTextLen) maxTextLen = len;
        }
      }
      const curW = sheet.getColumnWidth(c);
      const needed = estimatePixelWidth_('x'.repeat(maxTextLen), minWidths[c - 1], maxW);
      if (opts.fastAll) {
        if (needed !== curW) {
          sheet.setColumnWidth(c, needed);
        }
      } else if (needed > curW) {
        sheet.setColumnWidth(c, needed);
      }
    }
    const curK = sheet.getColumnWidth(11);
    const boundedK = Math.min(145, Math.max(minWidths[10], curK));
    if (boundedK !== curK) {
      sheet.setColumnWidth(11, boundedK);
    }
    return;
  }

  SpreadsheetApp.flush();
  sheet.autoResizeColumns(1, numCols);
  for (let c = 1; c <= numCols; c++) {
    const resized = sheet.getColumnWidth(c);
    const maxW = c === 11 ? 145 : 420;
    const bounded = Math.min(maxW, Math.max(minWidths[c - 1], resized + 16));
    if (bounded !== resized) {
      sheet.setColumnWidth(c, bounded);
    }
  }
}

function compactFinalizedTrialSheet_(sheet, totalSamples, sep) {
  const finalFormulaLast = Math.max(DATA_START_ROW + 15, DATA_START_ROW + Math.max(0, totalSamples) + 4);
  const maxRows = sheet.getMaxRows();
  if (maxRows > finalFormulaLast) {
    sheet.getRange(finalFormulaLast + 1, 4, maxRows - finalFormulaLast, 15).clearContent();
  }
  applyTopSummaryFormulas_(sheet, finalFormulaLast, sep);
  applyTemplateConditionalFormatting_(sheet, finalFormulaLast, sep);

  const keepRows = Math.max(76, finalFormulaLast + 8);
  if (maxRows > keepRows && typeof sheet.deleteRows === 'function') {
    sheet.deleteRows(keepRows + 1, maxRows - keepRows);
  }
  const keepCols = 28;
  const maxCols = sheet.getMaxColumns();
  if (maxCols > keepCols && typeof sheet.deleteColumns === 'function') {
    sheet.deleteColumns(keepCols + 1, maxCols - keepCols);
  }
}

function arrayMin_(arr) {
  if (!arr || !arr.length) return null;
  let m = arr[0];
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] < m) m = arr[i];
  }
  return m;
}

function arrayMax_(arr) {
  if (!arr || !arr.length) return null;
  let m = arr[0];
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] > m) m = arr[i];
  }
  return m;
}

function formatSheetNamesSummary_(recordings) {
  if (!recordings || !recordings.length) return '-';
  if (recordings.length <= 5) {
    return recordings.map((x) => x.sheetName).join(', ');
  }
  return recordings[0].sheetName + ' ... ' + recordings[recordings.length - 1].sheetName + ' (total ' + recordings.length + ' tab uji)';
}

function getSummaryDataLastRow_(summarySheet, checkCol) {
  if (!summarySheet) return SUMMARY_HEADER_ROW;
  const sheetLast = summarySheet.getLastRow();
  if (sheetLast < SUMMARY_DATA_START_ROW) return SUMMARY_HEADER_ROW;
  const colValues = summarySheet.getRange(SUMMARY_DATA_START_ROW, checkCol || 2, sheetLast - SUMMARY_HEADER_ROW, 1).getValues();
  let lastDataRow = SUMMARY_HEADER_ROW;
  for (let i = 0; i < colValues.length; i++) {
    if (String(colValues[i][0] || '').trim() !== '') {
      lastDataRow = SUMMARY_DATA_START_ROW + i;
    }
  }
  return lastDataRow;
}

function renderSummaryLegend_(summarySheet, options) {
  if (!summarySheet) return;
  const opts = options || {};
  const totalCols = Number(opts.totalCols || SUMMARY_COL_COUNT);
  const colShift = Number(opts.colShift || 0);
  const titleText = String(opts.titleText || '📖 LEGENDA RINGKAS & RUMUS REKAP_PENGUJIAN');
  const colLock = colShift ? 'K' : 'J';
  const colDelta = colShift ? 'L' : 'K';
  const colReset = colShift ? 'M' : 'L';
  const colGas = colShift ? 'N' : 'M';
  const colTag = colShift ? 'O' : 'N';
  const colNf = colShift ? 'P' : 'O';
  const colEspSheet = colShift ? 'H & I' : 'G & H';

  const legendPairs = [
    [
      'Tunak (Steady State)',
      'Gas sudah stabil di bagian akhir; nilai N2 Tunak adalah rata-rata N2 jendela tenang (mundur dari akhir, maks 25 / min 5 jendela).',
      'Ekor Datar 0% (Valid POS)',
      'Gas N2 murni datar di lantai 0% sensor (O2 mentah saat lock < 0,05%, atau 25 data akhir rata-rata < 0,05% & >=80% bernilai 0,00). Valid POS; dipisah dari NF agar batas TBD tidak terlalu ketat.',
    ],
    [
      'Ekor (Tail) — 4 Jenis',
      'Bukan cuma 1 ukuran: jendela tenang (maks 25/min 5) untuk Tunak & NF; 25 data akhir untuk Ekor 0%; 30 data akhir untuk cek datar; 10 data akhir untuk [Belum Lock].',
      'MASUK NF (Kol. ' + colNf + ')',
      'Layak masuk hitung Noise Floor (bukan Kontrol Negatif & bukan Ekor Datar 0%). Catatan Ekor Pendek (<30 dtk) / Belum Datar tetap ikut dihitung.',
    ],
    [
      '|N2 Lock − Tunak| (%) — Kol. ' + colDelta,
      'Selisih absolut N2 saat mengunci dikurangi N2 Tunak. Aman <= 0,03%; > 0,03% menandakan alat mengunci terlalu cepat saat gas masih bergerak.',
      'Kontrol Negatif (Tolak / Switch)',
      'Uji Tolak = gangguan/belum lock (wajib tidak mengunci); Uji Pindah Gas (Switch) = ayunan O2 >= 2% lalu kembali (wajib mengunci hanya di gas akhir).',
    ],
    [
      'Noise Floor (NF)',
      'Getaran alami terkecil sensor saat gas diam (langkah terkecil 0,01%). Nilai P95 dari semua jendela tenang menjadi patokan batas TBD (2x–3x P95).',
      'Jenis Gas — Kol. ' + colGas,
      'Auto-deteksi dari O2 LOCK Sheet (atau rata-rata 10 data akhir bila [Belum Lock]); tag manual di B7 diprioritaskan.',
    ],
    [
      'Rentang: Murni & PSA',
      'Nitrogen Murni: O2 <= 0,5% (N2 >= 99,5%)  |  Nitrogen PSA: O2 > 0,5%–5,0% (N2 95,0%–<99,5%).',
      'Rentang: Campuran & Udara',
      'Nitrogen Campuran: O2 > 5,0%–19,0% (N2 81,0%–<95,0%)  |  Udara Ruangan / O2: O2 > 19,0% (N2 < 81,0%).',
    ],
    [
      'Reset Timer — Kol. ' + colReset,
      'Berapa kali stopwatch stabil jatuh kembali ke 0 akibat Rentang/Guncangan/Kemiringan terlewati sebelum mengunci. Ideal 0–1x; >= 2x = terlalu ketat.',
      'Kelas / Tag — Kol. ' + colTag,
      'POS = uji normal; CAL = kalibrasi otomatis (o2_raw); NEG = uji gangguan / otomatis saat [Belum Lock] atau pola Switch Gas & B7 kosong.',
    ],
    [
      'Status ESP32 vs Sheet (' + colEspSheet + ')',
      'Perbandingan status resmi alat (Kol. ' + (colShift ? 'H' : 'G') + ') vs simulasi ulang Google Sheets (Kol. ' + (colShift ? 'I' : 'H') + '); idealnya selalu selaras.',
      '[Belum Lock] — Kol. ' + colGas,
      'Sheet belum mengunci (TIMEOUT/GAGAL); otomatis masuk NEG bila B7 kosong (tulis POS di B7 untuk memaksa POS).',
    ],
  ];

  const needRows = SUMMARY_DATA_START_ROW + 14;
  if (summarySheet.getMaxRows() < needRows) {
    summarySheet.insertRowsAfter(summarySheet.getMaxRows(), needRows - summarySheet.getMaxRows());
  }
  if (summarySheet.getMaxColumns() < totalCols) {
    summarySheet.insertColumnsAfter(summarySheet.getMaxColumns(), totalCols - summarySheet.getMaxColumns());
  }

  // Bersihkan sisa kolom lama/sidebar (kolom P:S pada 15-kolom) bila ada setelah migrasi dari skema 16 kolom
  if (!colShift && totalCols === SUMMARY_COL_COUNT && summarySheet.getMaxColumns() > SUMMARY_COL_COUNT) {
    const cleanCols = Math.min(4, summarySheet.getMaxColumns() - SUMMARY_COL_COUNT);
    const cleanRows = Math.min(summarySheet.getLastRow() || 25, Math.max(25, summarySheet.getLastRow()));
    const oldSide = summarySheet.getRange(1, SUMMARY_COL_COUNT + 1, cleanRows, cleanCols);
    oldSide.breakApart();
    oldSide.clearContent();
    if (typeof oldSide.clearNote === 'function') oldSide.clearNote();
    oldSide.setBackground('#ffffff');
    for (let sc = SUMMARY_COL_COUNT + 1; sc <= SUMMARY_COL_COUNT + cleanCols; sc++) {
      const cw = summarySheet.getColumnWidth(sc);
      if (cw === 28 || cw === 245 || cw === 620) {
        summarySheet.setColumnWidth(sc, 100);
      }
    }
  }

  const topBlock = summarySheet.getRange(1, 1, SUMMARY_SPACER_ROW, totalCols);
  topBlock.breakApart();
  topBlock.clearContent();
  if (typeof topBlock.clearNote === 'function') topBlock.clearNote();

  summarySheet.getRange(SUMMARY_LEGEND_TITLE_ROW, 1)
    .setValue(titleText)
    .setFontSize(11)
    .setFontWeight('bold')
    .setBackground('#0f172a')
    .setFontColor('#ffffff')
    .setHorizontalAlignment('left');
  const titleBar = summarySheet.getRange(SUMMARY_LEGEND_TITLE_ROW, 1, 1, totalCols);
  titleBar.merge();
  if (typeof titleBar.setVerticalAlignment === 'function') titleBar.setVerticalAlignment('middle');

  const headerSpecs = [
    { startCol: 1, numCols: 2, label: 'Istilah / Kolom' },
    { startCol: 3, numCols: 6, label: 'Penjelasan Ringkas' },
    { startCol: 9, numCols: 2, label: 'Istilah / Kolom' },
    { startCol: 11, numCols: totalCols - 10, label: 'Penjelasan Ringkas' },
  ];
  headerSpecs.forEach((h) => {
    const rng = summarySheet.getRange(SUMMARY_LEGEND_HEADER_ROW, h.startCol, 1, h.numCols);
    summarySheet.getRange(SUMMARY_LEGEND_HEADER_ROW, h.startCol).setValue(h.label);
    rng.merge()
      .setBackground('#1e293b')
      .setFontColor('#ffffff')
      .setFontWeight('bold')
      .setHorizontalAlignment('center');
    if (typeof rng.setVerticalAlignment === 'function') rng.setVerticalAlignment('middle');
  });

  for (let i = 0; i < legendPairs.length; i++) {
    const r = SUMMARY_LEGEND_START_ROW + i;
    const rowBg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
    const pair = legendPairs[i];

    const lTerm = summarySheet.getRange(r, 1, 1, 2);
    summarySheet.getRange(r, 1).setValue(pair[0]);
    lTerm.merge().setFontWeight('bold').setBackground('#f1f5f9').setHorizontalAlignment('left').setWrap(true);
    if (typeof lTerm.setVerticalAlignment === 'function') lTerm.setVerticalAlignment('middle');

    const lDesc = summarySheet.getRange(r, 3, 1, 6);
    summarySheet.getRange(r, 3).setValue(pair[1]);
    lDesc.merge().setFontWeight('normal').setBackground(rowBg).setHorizontalAlignment('left').setWrap(true);
    if (typeof lDesc.setVerticalAlignment === 'function') lDesc.setVerticalAlignment('middle');

    const rTerm = summarySheet.getRange(r, 9, 1, 2);
    summarySheet.getRange(r, 9).setValue(pair[2]);
    rTerm.merge().setFontWeight('bold').setBackground('#f1f5f9').setHorizontalAlignment('left').setWrap(true);
    if (typeof rTerm.setVerticalAlignment === 'function') rTerm.setVerticalAlignment('middle');

    const rDesc = summarySheet.getRange(r, 11, 1, totalCols - 10);
    summarySheet.getRange(r, 11).setValue(pair[3]);
    rDesc.merge().setFontWeight('normal').setBackground(rowBg).setHorizontalAlignment('left').setWrap(true);
    if (typeof rDesc.setVerticalAlignment === 'function') rDesc.setVerticalAlignment('middle');
  }

  // Blok RUMUS PERHITUNGAN & PANDUAN DATA YANG DIAMBIL (baris 10..14)
  summarySheet.getRange(SUMMARY_FORMULA_HEADER_ROW, 1)
    .setValue('📐 RUMUS PERHITUNGAN & PANDUAN DATA YANG DIAMBIL (CONTOH: JIKA ADA 100 DATA)')
    .setFontSize(10)
    .setFontWeight('bold')
    .setBackground('#1e3a8a')
    .setFontColor('#ffffff')
    .setHorizontalAlignment('left');
  const fHdr = summarySheet.getRange(SUMMARY_FORMULA_HEADER_ROW, 1, 1, totalCols);
  fHdr.merge();
  if (typeof fHdr.setVerticalAlignment === 'function') fHdr.setVerticalAlignment('middle');

  const formulaRows = [
    [
      '1. Dasar Jendela (N=10) & N2 Lock (Kol. ' + colLock + ')',
      'Setiap detik dihitung 10 data terakhir sekaligus: o2_cal = o2_raw × k  →  N2 jendela = 100 − rata-rata(10 o2_cal) − gas_lain.  N2 Lock (Kol. ' + colLock + ') = N2 jendela tepat pada detik alat mengunci (tidak pernah diambil dari 1 data saja).',
    ],
    [
      '2. N2 Tunak & |N2 Lock − Tunak| (Kol. ' + colDelta + ') — Contoh 100 Data',
      'Dari jendela paling akhir, mundur selama jendela tenang (Rentang ≤ 0,08% & Kemiringan ≤ 0,008 %/dtk — asal angka: filter bantu analisis ~1,6× baseline V2.4 yaitu 0,05%×1,6 = 0,08% & 0,005×1,6 = 0,008 %/dtk; bukan aturan firmware), batas min 5 s/d maks 25 jendela → N2 Tunak = rata-rata(N2 jendela tenang) → |N2 Lock − Tunak| = |N2 Lock − N2 Tunak|.  Contoh 100 data: maks jendela ke-76…100 (data ke-67…100), min jendela ke-96…100 (data ke-87…100).',
    ],
    [
      '3. Posisi Data 4 Jenis Ekor (Contoh 100 Data)',
      'Ekor Datar 0% = 25 data akhir (ke-76…100: rata-rata o2_raw < 0,05% & ≥80% bernilai 0,00) atau o2_raw saat lock < 0,05%  |  Ekor Belum Datar (Kol. ' + colNf + ') = 30 data akhir (ke-71…100, kemiringan > 0,0015 %/dtk)  |  Ekor Pendek = total durasi < 30 dtk  |  [Belum Lock] (Kol. ' + colGas + ') = rata-rata 10 data akhir (ke-91…100).',
    ],
    [
      '4. Noise Floor (P95) & Catatan Rekaman Pendek',
      'Noise Floor = kumpulkan Rentang, Guncangan, & Kemiringan dari semua jendela tenang pada tab MASUK NF lalu ambil P95 (batas 95% jendela tenang).  Catatan penting: bila rekaman berhenti tepat setelah lock, N2 Tunak ikut memakai jendela tenang sebelum lock; agar murni menguji lock terlalu cepat, lanjutkan rekam ≥20–30 dtk setelah lock.',
    ],
  ];
  for (let i = 0; i < formulaRows.length; i++) {
    const r = SUMMARY_FORMULA_START_ROW + i;
    const fTerm = summarySheet.getRange(r, 1, 1, 3);
    summarySheet.getRange(r, 1).setValue(formulaRows[i][0]);
    fTerm.merge().setFontWeight('bold').setBackground('#eff6ff').setHorizontalAlignment('left').setWrap(true);
    if (typeof fTerm.setVerticalAlignment === 'function') fTerm.setVerticalAlignment('middle');

    const fDesc = summarySheet.getRange(r, 4, 1, totalCols - 3);
    summarySheet.getRange(r, 4).setValue(formulaRows[i][1]);
    fDesc.merge().setFontWeight('normal').setBackground(i % 2 === 0 ? '#ffffff' : '#f8fafc').setHorizontalAlignment('left').setWrap(true);
    if (typeof fDesc.setVerticalAlignment === 'function') fDesc.setVerticalAlignment('middle');
  }

  summarySheet.setRowHeights(SUMMARY_LEGEND_TITLE_ROW, 1, 26);
  summarySheet.setRowHeights(SUMMARY_LEGEND_HEADER_ROW, 1, 24);
  summarySheet.setRowHeights(SUMMARY_LEGEND_START_ROW, SUMMARY_LEGEND_ROWS, 32);
  summarySheet.setRowHeights(SUMMARY_FORMULA_HEADER_ROW, 1, 24);
  summarySheet.setRowHeights(SUMMARY_FORMULA_START_ROW, SUMMARY_FORMULA_ROWS, 42);
  summarySheet.getRange(SUMMARY_SPACER_ROW, 1, 1, totalCols).clearContent().setBackground('#ffffff');
  summarySheet.setRowHeights(SUMMARY_SPACER_ROW, 1, 12);
}

function applySummaryHeaderNotes_(summarySheet, colOffset) {
  if (!summarySheet) return;
  const off = Number(colOffset || 0);
  const colLock = off ? 'K' : 'J';
  const colDelta = off ? 'L' : 'K';
  const colGas = off ? 'N' : 'M';
  const colNf = off ? 'P' : 'O';
  const notes = [
    {
      col: 10 + off,
      text: 'RUMUS N2 LOCK SHEET (Kol. ' + colLock + '):\n' +
        '1. Setiap detik dihitung 10 data terakhir sekaligus (N = 10).\n' +
        '2. o2_cal = o2_raw × faktor_kalibrasi (k).\n' +
        '3. N2 jendela = 100 − rata-rata(10 o2_cal) − gas_lain.\n' +
        '4. N2 Lock = N2 jendela tepat pada detik alat mengunci.\n' +
        '(Bukan dari 1 data saja; bila belum lock tampil "-").',
    },
    {
      col: 11 + off,
      text: 'RUMUS |N2 Lock − Tunak| (Kol. ' + colDelta + '):\n' +
        '|N2 Lock − Tunak| = |N2 Lock − N2 Tunak|\n\n' +
        'Cara ambil N2 Tunak:\n' +
        '• Mulai dari jendela paling akhir, mundur selama jendela tenang (Rentang <= 0,08% dan Kemiringan <= 0,008 %/dtk).\n' +
        '• Asal angka 0,08 & 0,008: filter bantu analisis ~1,6× baseline V2.4 (0,05% × 1,6 = 0,08% & 0,005 × 1,6 = 0,008 %/dtk; bukan aturan firmware).\n' +
        '• Batas: min 5 s/d maks 25 jendela terakhir.\n' +
        '• Contoh 100 data: maks jendela ke-76…100 (data ke-67…100), min jendela ke-96…100 (data ke-87…100).\n' +
        '• Aman <= 0,03% (> 0,03% = kunci terlalu cepat).\n' +
        '• Catatan: bila rekaman langsung stop setelah lock, N2 Tunak ikut memakai jendela sebelum lock. Rekam >= 20–30 dtk setelah lock untuk uji murni.',
    },
    {
      col: 13 + off,
      text: 'SUMBER JENIS GAS (Kol. ' + colGas + '):\n' +
        '• Utamanya memakai N2 & O2 saat LOCK Sheet.\n' +
        '• Jika [Belum Lock]: rata-rata 10 data akhir (dari 100 data = data ke-91…100).\n' +
        '• Rentang: Murni <=0,5% | PSA >0,5%–5% | Campuran >5%–19% | Udara >19% O2.',
    },
    {
      col: 15 + off,
      text: 'KELAYAKAN NOISE FLOOR (Kol. ' + colNf + '):\n' +
        '• MASUK NF: tab non-NEG & non-Ekor Datar 0%; semua jendela tenang (maks 25/min 5, contoh 100 data: 67…100) digabung ke hitungan Noise Floor P95.\n' +
        '• Ekor Datar 0%: o2_raw lock < 0,05%, atau 25 data akhir (ke-76…100) rata-rata < 0,05% & >=80% bernilai 0,00.\n' +
        '• Ekor Belum Datar: kemiringan 30 data akhir (ke-71…100) > 0,0015 %/dtk.\n' +
        '• Ekor Pendek <30s: durasi total < 30 detik.',
    },
  ];
  if (off === 1) {
    notes.unshift({
      col: 2,
      text: 'SKENARIO SOP 4 GAS (Kol. B):\n' +
        '• Nomor & kode skenario mengikuti SOP_Pengujian_TBD_4_Gas.md (5.1 #01..16 -> 5.2 #01..02).\n' +
        '• Dipetakan otomatis dari tag B7 eksplisit atau blok warna + pola gas di Rekap_Pengujian (baris belum terpetakan masuk #99).\n' +
        '• Diwarnai 2 siklus penuh 9 warna pelangi tanpa tabrakan antar-blok bertetangga.\n' +
        '• Tab Rekap_Pengujian asli, seluruh tab Uji_*, & Matriks_TBD tidak berubah.',
    });
  }
  notes.forEach((n) => {
    const cell = summarySheet.getRange(SUMMARY_HEADER_ROW, n.col);
    if (typeof cell.setNote === 'function') {
      cell.setNote(n.text);
    }
  });
}

function formatSummaryDataRows_(summarySheet, startRow, numRows, colOffset) {
  if (!summarySheet || numRows < 1) return;
  const off = Number(colOffset || 0);
  const totalCols = off ? SOP_SUMMARY_COL_COUNT : SUMMARY_COL_COUNT;
  const allRange = summarySheet.getRange(startRow, 1, numRows, totalCols).setWrap(false);
  if (typeof allRange.setVerticalAlignment === 'function') {
    allRange.setVerticalAlignment('middle');
  }
  summarySheet.getRange(startRow, 1, numRows, 1).setHorizontalAlignment('center').setNumberFormat('0');
  if (off > 0) {
    summarySheet.getRange(startRow, 2, numRows, off).setHorizontalAlignment('left');
  }
  summarySheet.getRange(startRow, 2 + off, numRows, 4).setHorizontalAlignment('left');
  summarySheet.getRange(startRow, 6 + off, numRows, 1).setHorizontalAlignment('right').setNumberFormat('0');
  summarySheet.getRange(startRow, 7 + off, numRows, 2).setHorizontalAlignment('left');
  summarySheet.getRange(startRow, 9 + off, numRows, 1).setHorizontalAlignment('right').setNumberFormat('0.00');
  summarySheet.getRange(startRow, 10 + off, numRows, 2).setHorizontalAlignment('right').setNumberFormat('0.0000');
  summarySheet.getRange(startRow, 12 + off, numRows, 1).setHorizontalAlignment('right').setNumberFormat('0');
  summarySheet.getRange(startRow, 13 + off, numRows, 3).setHorizontalAlignment('left');
  summarySheet.setRowHeights(startRow, numRows, SUMMARY_DATA_ROW_HEIGHT);
}

function autoAdjustSummaryColumns_(summarySheet, options) {
  if (!summarySheet) return;
  const opts = options || {};
  const minWidths = [115, 165, 165, 120, 265, 80, 110, 140, 145, 135, 175, 105, 265, 185, 205];

  if (opts.incrementalRow && Array.isArray(opts.rowValues)) {
    // Mode autofit cepat saat finalize_sheet: rapikan format baris baru saja dan
    // perlebar otomatis kolom mana pun yang lebih sempit dari isi baris baru (tanpa flush ulang 150 baris!).
    formatSummaryDataRows_(summarySheet, opts.incrementalRow, 1);
    for (let c = 1; c <= SUMMARY_COL_COUNT; c++) {
      const curW = summarySheet.getColumnWidth(c);
      const cellVal = opts.rowValues[c - 1];
      const text = typeof cellVal === 'number' ? cellVal.toFixed(5) : String(cellVal === null || cellVal === undefined ? '' : cellVal);
      const maxW = c === 1 ? 145 : (c === 13 ? 400 : 360);
      const needed = estimatePixelWidth_(text, minWidths[c - 1], maxW);
      if (needed > curW) {
        summarySheet.setColumnWidth(c, needed);
      }
    }
    if (String(summarySheet.getRange(SUMMARY_LEGEND_TITLE_ROW, 1).getValue() || '').indexOf('LEGENDA RINGKAS') < 0) {
      renderSummaryLegend_(summarySheet);
    }
    return;
  }

  renderSummaryLegend_(summarySheet);
  summarySheet.getRange(SUMMARY_TITLE_ROW, 1, 1, SUMMARY_COL_COUNT).breakApart();
  summarySheet.getRange(SUMMARY_TITLE_ROW, 1, 1, SUMMARY_COL_COUNT).merge().setHorizontalAlignment('left');
  summarySheet.setRowHeights(SUMMARY_TITLE_ROW, 1, 28);
  summarySheet.getRange(SUMMARY_HEADER_ROW, 1, 1, SUMMARY_COL_COUNT).setWrap(false).setHorizontalAlignment('center');
  summarySheet.setRowHeights(SUMMARY_HEADER_ROW, 1, 26);
  applySummaryHeaderNotes_(summarySheet);

  const lastDataRow = getSummaryDataLastRow_(summarySheet);
  if (lastDataRow >= SUMMARY_DATA_START_ROW) {
    const count = lastDataRow - SUMMARY_HEADER_ROW;
    const seqVals = [];
    for (let i = 1; i <= count; i++) {
      seqVals.push([i]);
    }
    summarySheet.getRange(SUMMARY_DATA_START_ROW, 1, count, 1).setValues(seqVals);
    formatSummaryDataRows_(summarySheet, SUMMARY_DATA_START_ROW, count);
  }
  const resetEnd = Math.min(summarySheet.getMaxRows(), Math.max(lastDataRow, SUMMARY_DATA_START_ROW + 12));
  if (resetEnd >= SUMMARY_DATA_START_ROW) {
    summarySheet.setRowHeights(SUMMARY_DATA_START_ROW, resetEnd - SUMMARY_HEADER_ROW, SUMMARY_DATA_ROW_HEIGHT);
  }

  SpreadsheetApp.flush();
  summarySheet.autoResizeColumns(1, SUMMARY_COL_COUNT);
  for (let c = 1; c <= SUMMARY_COL_COUNT; c++) {
    const w = summarySheet.getColumnWidth(c);
    const maxW = c === 1 ? 145 : (c === 13 ? 400 : 360);
    const bounded = Math.min(maxW, Math.max(minWidths[c - 1], w + 18));
    if (bounded !== w) {
      summarySheet.setColumnWidth(c, bounded);
    }
  }
}

function captureSummaryRowStyles_(summarySheet) {
  const styles = {};
  if (!summarySheet) return styles;
  const lastRow = summarySheet.getLastRow();
  if (lastRow < 2) return styles;
  const scanRows = Math.min(Math.max(30, SUMMARY_HEADER_ROW + 5), lastRow);
  const colA = summarySheet.getRange(1, 1, scanRows, 1).getValues();
  let headerRow = 0;
  let tabCol = 2;
  for (let r = 0; r < scanRows; r++) {
    const val = String(colA[r][0] || '').trim();
    if (val === 'Pengujian ke-') {
      headerRow = r + 1;
      tabCol = 2;
    } else if (val === 'Nama Tab') {
      headerRow = r + 1;
      tabCol = 1;
    }
  }
  if (headerRow <= 0 || lastRow <= headerRow) return styles;
  const numRows = lastRow - headerRow;
  const tabNames = summarySheet.getRange(headerRow + 1, tabCol, numRows, 1).getValues();
  const dataRange = summarySheet.getRange(headerRow + 1, 1, numRows, SUMMARY_COL_COUNT);
  const bgs = typeof dataRange.getBackgrounds === 'function' ? dataRange.getBackgrounds() : null;
  const fgs = typeof dataRange.getFontColors === 'function' ? dataRange.getFontColors() : null;
  const weights = typeof dataRange.getFontWeights === 'function' ? dataRange.getFontWeights() : null;
  const families = typeof dataRange.getFontFamilies === 'function' ? dataRange.getFontFamilies() : null;
  const sizes = typeof dataRange.getFontSizes === 'function' ? dataRange.getFontSizes() : null;
  for (let i = 0; i < numRows; i++) {
    const key = String(tabNames[i][0] || '').trim();
    if (!key) continue;
    styles[key] = {
      bg: bgs ? bgs[i] : null,
      fg: fgs ? fgs[i] : null,
      weight: weights ? weights[i] : null,
      family: families ? families[i] : null,
      size: sizes ? sizes[i] : null,
    };
  }
  return styles;
}

function restoreSummaryRowStyles_(summarySheet, rows, stylesByTab) {
  if (!summarySheet || !rows || !rows.length || !stylesByTab) return;
  let hasAny = false;
  for (let i = 0; i < rows.length; i++) {
    if (stylesByTab[String(rows[i][1] || '').trim()]) {
      hasAny = true;
      break;
    }
  }
  if (!hasAny) return;
  const targetRange = summarySheet.getRange(SUMMARY_DATA_START_ROW, 1, rows.length, SUMMARY_COL_COUNT);
  const props = [
    { key: 'bg', get: 'getBackgrounds', set: 'setBackgrounds' },
    { key: 'fg', get: 'getFontColors', set: 'setFontColors' },
    { key: 'weight', get: 'getFontWeights', set: 'setFontWeights' },
    { key: 'family', get: 'getFontFamilies', set: 'setFontFamilies' },
    { key: 'size', get: 'getFontSizes', set: 'setFontSizes' },
  ];
  props.forEach((p) => {
    if (typeof targetRange[p.get] !== 'function' || typeof targetRange[p.set] !== 'function') return;
    const grid = targetRange[p.get]();
    let changed = false;
    for (let i = 0; i < rows.length; i++) {
      const saved = stylesByTab[String(rows[i][1] || '').trim()];
      if (saved && saved[p.key]) {
        grid[i] = saved[p.key].slice(0, SUMMARY_COL_COUNT);
        changed = true;
      }
    }
    if (changed) targetRange[p.set](grid);
  });
}

function buildSummarySheet_(ss, forceRebuild) {
  let sheet = ss.getSheetByName(SUMMARY_SHEET_NAME);
  if (sheet && !forceRebuild) {
    return sheet;
  }
  if (sheet) {
    sheet.clear();
  } else {
    sheet = ss.insertSheet(SUMMARY_SHEET_NAME);
  }
  if (sheet.getMaxRows() < SUMMARY_DATA_START_ROW + 14) {
    sheet.insertRowsAfter(sheet.getMaxRows(), (SUMMARY_DATA_START_ROW + 14) - sheet.getMaxRows());
  }
  renderSummaryLegend_(sheet);
  sheet.getRange(SUMMARY_TITLE_ROW, 1).setValue('REKAPITULASI INDEKS SEMUA PENGUJIAN TBD (AUTO-UPDATE)').setFontSize(13).setFontWeight('bold');
  const headers = [
    'Pengujian ke-', 'Nama Tab', 'Waktu Mulai (WIB)', 'Hardware ID', 'Measurement ID', 'Sampel',
    'Status ESP32', 'Status Sheet', 'Waktu Lock Sheet (s)',
    'N2 Lock Sheet (%)', '|N2 Lock − Tunak| (%)', 'Reset Timer', 'Jenis Gas',
    'Kelas / Tag Skenario', 'Kelayakan Noise Floor',
  ];
  sheet.getRange(SUMMARY_HEADER_ROW, 1, 1, headers.length)
    .setValues([headers])
    .setBackground('#0f172a')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setHorizontalAlignment('center');
  applySummaryHeaderNotes_(sheet);
  sheet.setFrozenRows(0);
  autoAdjustSummaryColumns_(sheet);
  return sheet;
}

function summarizeRecordingRow_(rec, seqNum) {
  const cfg = rec.sheet_config || DEFAULT_CONFIG;
  const evalRes = evaluateStabilityWindow_(rec.samples, cfg);
  const info = classifyRecording_(rec, evalRes);
  const tagDisplay = rec.scenario_tag
    ? (info.trialClass + ': ' + rec.scenario_tag)
    : (info.autoNegUnlocked
      ? 'NEG (Auto: Belum Lock)'
      : (info.autoNegSwitch ? 'NEG (Auto: Switch Gas)' : info.trialClass));
  return [
    seqNum !== undefined && seqNum !== null ? seqNum : 1,
    rec.sheetName,
    rec.started_at_wib || '-',
    rec.hardware_id || '-',
    rec.measurement_id || '-',
    rec.samples.length,
    rec.esp_status || '-',
    evalRes.locked ? 'LOCK BERHASIL' : 'TIMEOUT / GAGAL',
    evalRes.lockInfo ? Number(evalRes.lockInfo.tS) : '-',
    evalRes.lockInfo ? Number(evalRes.lockInfo.n2Lock) : '-',
    evalRes.deltaN2 !== null ? Number(evalRes.deltaN2) : '-',
    evalRes.resetCount,
    info.gasLabel,
    tagDisplay,
    info.nfStatusLabel,
  ];
}

function upsertSummaryForSheet_(ss, sheet) {
  const rec = extractSheetRecording_(sheet);
  if (!rec) return;
  const summarySheet = buildSummarySheet_(ss, false);
  if (!isSummarySchemaCurrent_(summarySheet)) {
    rebuildSummaryIndex();
    return;
  }
  const lastDataRow = getSummaryDataLastRow_(summarySheet);
  let targetRow = Math.max(SUMMARY_DATA_START_ROW, lastDataRow + 1);
  if (lastDataRow >= SUMMARY_DATA_START_ROW) {
    const names = summarySheet.getRange(SUMMARY_DATA_START_ROW, 2, lastDataRow - SUMMARY_HEADER_ROW, 1).getValues();
    for (let i = 0; i < names.length; i++) {
      if (String(names[i][0]) === rec.sheetName) {
        targetRow = SUMMARY_DATA_START_ROW + i;
        break;
      }
    }
  }
  const rowVals = summarizeRecordingRow_(rec, targetRow - SUMMARY_HEADER_ROW);
  summarySheet.getRange(targetRow, 1, 1, rowVals.length).setValues([rowVals]);
  applySummaryTabLinks_(ss, summarySheet, targetRow, 2, 1);
  applyTrialBackLinks_(ss, sheet, targetRow, null);
  autoAdjustSummaryColumns_(summarySheet, { incrementalRow: targetRow, rowValues: rowVals });
}

function rebuildSummaryIndex(preloadedRecordings) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!Array.isArray(preloadedRecordings)) {
    safeToast_(ss, 'Membangun ulang indeks Rekap_Pengujian untuk seluruh tab...', 'Analisis TBD Purity', 8);
  }
  const recordings = Array.isArray(preloadedRecordings) ? preloadedRecordings : collectTrialRecordings_(ss);
  const existingSheet = ss.getSheetByName(SUMMARY_SHEET_NAME);
  const savedStyles = captureSummaryRowStyles_(existingSheet);
  const rows = recordings.map((rec, idx) => summarizeRecordingRow_(rec, idx + 1));

  let summarySheet;
  if (existingSheet && isSummarySchemaCurrent_(existingSheet)) {
    summarySheet = existingSheet;
    const prevLastDataRow = getSummaryDataLastRow_(summarySheet);
    const needRows = SUMMARY_DATA_START_ROW + Math.max(14, rows.length);
    if (summarySheet.getMaxRows() < needRows) {
      summarySheet.insertRowsAfter(summarySheet.getMaxRows(), needRows - summarySheet.getMaxRows());
    }
    if (rows.length > 0) {
      summarySheet.getRange(SUMMARY_DATA_START_ROW, 1, rows.length, rows[0].length).setValues(rows);
      restoreSummaryRowStyles_(summarySheet, rows, savedStyles);
    }
    const newLastDataRow = SUMMARY_HEADER_ROW + rows.length;
    if (prevLastDataRow > newLastDataRow) {
      const extraStart = Math.max(SUMMARY_DATA_START_ROW, newLastDataRow + 1);
      const extraCount = prevLastDataRow - extraStart + 1;
      if (extraCount > 0) {
        const extraRange = summarySheet.getRange(extraStart, 1, extraCount, SUMMARY_COL_COUNT);
        extraRange.clearContent();
        extraRange.setBackground('#ffffff');
        extraRange.setFontColor('#000000');
        extraRange.setFontWeight('normal');
      }
    }
  } else {
    summarySheet = buildSummarySheet_(ss, true);
    if (rows.length > 0) {
      summarySheet.getRange(SUMMARY_DATA_START_ROW, 1, rows.length, rows[0].length).setValues(rows);
      restoreSummaryRowStyles_(summarySheet, rows, savedStyles);
    }
  }

  if (rows.length > 0) {
    applySummaryTabLinks_(ss, summarySheet, SUMMARY_DATA_START_ROW, 2, rows.length);
  }
  autoAdjustSummaryColumns_(summarySheet);
  if (!Array.isArray(preloadedRecordings)) {
    safeToast_(ss, 'Rekap_Pengujian selesai dibangun ulang (' + rows.length + ' tab uji).', 'Analisis TBD Purity', 5);
  }
  return { ok: true, count: rows.length };
}

function parseGasCodeFromSummaryLabel_(gasLabel) {
  const s = String(gasLabel || '').trim();
  if (s.indexOf('Nitrogen Murni') === 0) return 'N2_0';
  if (s.indexOf('Nitrogen PSA') === 0) return 'N2_2';
  if (s.indexOf('Nitrogen Campuran') === 0) return 'N2_13';
  if (s.indexOf('Udara Ruangan') === 0) return 'O2_21';
  return 'OTHER';
}

function matchExplicitSopTag_(tagText) {
  const raw = String(tagText || '').trim();
  if (!raw) return null;
  const sorted = SOP_SCENARIO_CATALOG.slice().sort((a, b) => b.tagPrefix.length - a.tagPrefix.length);
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const escaped = entry.tagPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(?:^|[^A-Z0-9_-])' + escaped + '(?:[_-]|$)', 'i');
    if (re.test(raw)) return entry;
  }
  return null;
}

function findSopByPattern_(patternKey) {
  for (let i = 0; i < SOP_SCENARIO_CATALOG.length; i++) {
    if (SOP_SCENARIO_CATALOG[i].pattern === patternKey) return SOP_SCENARIO_CATALOG[i];
  }
  return null;
}

function classifyColorBlockToSop_(blockRows) {
  const fallback = { order: 99, label: '99 | Belum Terpetakan (Cek Warna Blok / Tag B7)', fallback: true };
  if (!blockRows || !blockRows.length) return fallback;

  // Lapis 1: jika semua baris punya tag SOP eksplisit yang sama
  for (let i = 0; i < blockRows.length; i++) {
    const tagHit = matchExplicitSopTag_(blockRows[i][13]);
    if (tagHit) return tagHit;
  }

  // Lapis 2: deteksi kelas (POS / NEG FLUCT / NEG Switch) + pola urutan gas dalam blok
  const classes = blockRows.map((r) => String(r[13] || '').trim());
  if (classes.every((c) => c.indexOf('Switch') >= 0)) {
    return findSopByPattern_('NEG_SWITCH') || fallback;
  }
  if (classes.every((c) => c.indexOf('NEG') === 0)) {
    return findSopByPattern_('NEG_FLUCT') || fallback;
  }

  const uniqGases = [];
  for (let i = 0; i < blockRows.length; i++) {
    const code = parseGasCodeFromSummaryLabel_(blockRows[i][12]);
    if (code !== 'OTHER' && uniqGases.indexOf(code) < 0) {
      uniqGases.push(code);
    }
  }
  let sig = '';
  if (uniqGases.length === 1) {
    sig = 'POS:' + uniqGases[0];
  } else if (uniqGases.length === 2) {
    sig = 'POS:' + uniqGases[0] + '->' + uniqGases[1];
  }
  return (sig && findSopByPattern_(sig)) || fallback;
}

function groupSummaryRowsIntoColorBlocks_(rows, colBgs, colFgs) {
  const blocks = [];
  let cur = null;
  const normHex = (val, fallback) => {
    const s = String(val || '').trim().toLowerCase();
    return s || fallback;
  };
  const isPlainWhite = (bg) => !bg || bg === '#ffffff' || bg === '#fff';

  for (let i = 0; i < rows.length; i++) {
    const bg = normHex(colBgs && colBgs[i] ? colBgs[i][0] : '', '#ffffff');
    const fg = normHex(colFgs && colFgs[i] ? colFgs[i][0] : '', '#000000');
    const key = bg + '|' + fg;
    const plain = isPlainWhite(bg);
    if (!cur || plain || cur.isPlainWhite || cur.key !== key) {
      cur = { blockIndex: blocks.length, key: key, bg: bg, fg: fg, isPlainWhite: plain, items: [] };
      blocks.push(cur);
    }
    cur.items.push({ row: rows[i], rowIndex: i });
  }
  return blocks;
}

function partitionBlockBySopLayer_(block) {
  const buckets = [];
  const taggedMap = {};
  const untaggedItems = [];
  for (let i = 0; i < block.items.length; i++) {
    const item = block.items[i];
    const explicitHit = matchExplicitSopTag_(item.row[13]);
    if (explicitHit) {
      if (!taggedMap[explicitHit.order]) {
        taggedMap[explicitHit.order] = {
          sop: explicitHit,
          blockIndex: block.blockIndex,
          firstRowIndex: item.rowIndex,
          items: [],
        };
        buckets.push(taggedMap[explicitHit.order]);
      }
      taggedMap[explicitHit.order].items.push(item);
    } else {
      untaggedItems.push(item);
    }
  }
  if (untaggedItems.length > 0) {
    const patternSop = block.isPlainWhite
      ? { order: 99, label: '99 | Belum Terpetakan (Cek Warna Blok / Tag B7)', fallback: true }
      : classifyColorBlockToSop_(untaggedItems.map((x) => x.row));
    buckets.push({
      sop: patternSop,
      blockIndex: block.blockIndex,
      firstRowIndex: untaggedItems[0].rowIndex,
      items: untaggedItems,
    });
  }
  return buckets;
}

function autoAdjustSopSummaryColumns_(sopSheet) {
  if (!sopSheet) return;
  const minWidths = [
    115, 290, 165, 165, 120, 265, 80, 110, 140, 145, 135, 175, 105, 265, 185, 205,
  ];
  renderSummaryLegend_(sopSheet, {
    totalCols: SOP_SUMMARY_COL_COUNT,
    colShift: 1,
    titleText: '📖 LEGENDA RINGKAS & RUMUS REKAP_URUT_SOP (URUT SOP 4 GAS)',
  });
  sopSheet.getRange(SUMMARY_TITLE_ROW, 1, 1, SOP_SUMMARY_COL_COUNT).breakApart();
  sopSheet.getRange(SUMMARY_TITLE_ROW, 1, 1, SOP_SUMMARY_COL_COUNT).merge().setHorizontalAlignment('left');
  sopSheet.setRowHeights(SUMMARY_TITLE_ROW, 1, 28);
  sopSheet.getRange(SUMMARY_HEADER_ROW, 1, 1, SOP_SUMMARY_COL_COUNT).setWrap(false).setHorizontalAlignment('center');
  sopSheet.setRowHeights(SUMMARY_HEADER_ROW, 1, 26);
  applySummaryHeaderNotes_(sopSheet, 1);

  const lastDataRow = getSummaryDataLastRow_(sopSheet, 3);
  if (lastDataRow >= SUMMARY_DATA_START_ROW) {
    const count = lastDataRow - SUMMARY_HEADER_ROW;
    const seqVals = [];
    for (let i = 1; i <= count; i++) {
      seqVals.push([i]);
    }
    sopSheet.getRange(SUMMARY_DATA_START_ROW, 1, count, 1).setValues(seqVals);
    formatSummaryDataRows_(sopSheet, SUMMARY_DATA_START_ROW, count, 1);
  }
  const resetEnd = Math.min(sopSheet.getMaxRows(), Math.max(lastDataRow, SUMMARY_DATA_START_ROW + 12));
  if (resetEnd >= SUMMARY_DATA_START_ROW) {
    sopSheet.setRowHeights(SUMMARY_DATA_START_ROW, resetEnd - SUMMARY_HEADER_ROW, SUMMARY_DATA_ROW_HEIGHT);
  }

  SpreadsheetApp.flush();
  sopSheet.autoResizeColumns(1, SOP_SUMMARY_COL_COUNT);
  for (let c = 1; c <= SOP_SUMMARY_COL_COUNT; c++) {
    const w = sopSheet.getColumnWidth(c);
    const maxW = c === 1 ? 145 : (c === 2 || c === 14 ? 420 : 360);
    const bounded = Math.min(maxW, Math.max(minWidths[c - 1], w + 18));
    if (bounded !== w) {
      sopSheet.setColumnWidth(c, bounded);
    }
  }
}

function positionSheetAfter_(ss, targetSheet, anchorSheet) {
  if (!ss || !targetSheet || !anchorSheet || typeof ss.moveActiveSheet !== 'function') return;
  if (typeof targetSheet.getIndex !== 'function' || typeof anchorSheet.getIndex !== 'function') return;
  const anchorIdx = anchorSheet.getIndex();
  const targetIdx = targetSheet.getIndex();
  const desiredPos = targetIdx < anchorIdx ? anchorIdx : anchorIdx + 1;
  if (targetIdx !== desiredPos) {
    ss.setActiveSheet(targetSheet);
    ss.moveActiveSheet(desiredPos);
  }
}

function buildSopOrderedSummarySheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rekapSheet = ss.getSheetByName(SUMMARY_SHEET_NAME);
  if (!rekapSheet) {
    throw new Error('Tab Rekap_Pengujian belum tersedia. Jalankan "Bangun Ulang Indeks Rekap_Pengujian" terlebih dahulu.');
  }
  const rekapLastRow = rekapSheet.getLastRow();
  if (rekapLastRow < SUMMARY_HEADER_ROW + 1) {
    throw new Error('Data pengujian pada Rekap_Pengujian masih kosong.');
  }

  const scanRows = Math.min(Math.max(30, SUMMARY_HEADER_ROW + 5), rekapLastRow);
  const colA = rekapSheet.getRange(1, 1, scanRows, 1).getValues();
  let headerRow = 0;
  for (let r = 0; r < scanRows; r++) {
    if (String(colA[r][0] || '').trim() === 'Pengujian ke-') {
      headerRow = r + 1;
      break;
    }
  }
  if (headerRow <= 0 || rekapLastRow <= headerRow) {
    throw new Error('Header "Pengujian ke-" pada Rekap_Pengujian tidak ditemukan atau datanya kosong.');
  }

  const numSrcRows = rekapLastRow - headerRow;
  const hasLegacyEspN2 = String(rekapSheet.getRange(headerRow, 8).getValue() || '').trim() === 'N2 ESP32 (%)';
  const srcColCount = hasLegacyEspN2 ? 16 : SUMMARY_COL_COUNT;
  const rawRows = rekapSheet.getRange(headerRow + 1, 1, numSrcRows, srcColCount).getValues();
  const rawColBgs = typeof rekapSheet.getRange(headerRow + 1, 1, numSrcRows, 1).getBackgrounds === 'function'
    ? rekapSheet.getRange(headerRow + 1, 1, numSrcRows, 1).getBackgrounds()
    : [];
  const rawColFgs = typeof rekapSheet.getRange(headerRow + 1, 1, numSrcRows, 1).getFontColors === 'function'
    ? rekapSheet.getRange(headerRow + 1, 1, numSrcRows, 1).getFontColors()
    : [];

  const validRows = [];
  const validBgs = [];
  const validFgs = [];
  for (let i = 0; i < rawRows.length; i++) {
    if (!String(rawRows[i][1] || '').trim()) continue;
    const normalizedRow = hasLegacyEspN2
      ? rawRows[i].slice(0, 7).concat(rawRows[i].slice(8, 16))
      : rawRows[i].slice(0, SUMMARY_COL_COUNT);
    validRows.push(normalizedRow);
    validBgs.push(rawColBgs[i] || ['#ffffff']);
    validFgs.push(rawColFgs[i] || ['#000000']);
  }
  if (validRows.length === 0) {
    throw new Error('Belum ada baris pengujian yang valid pada Rekap_Pengujian.');
  }

  const colorBlocks = groupSummaryRowsIntoColorBlocks_(validRows, validBgs, validFgs);
  const buckets = [];
  colorBlocks.forEach((block) => {
    partitionBlockBySopLayer_(block).forEach((b) => buckets.push(b));
  });
  buckets.sort((a, b) => (a.sop.order - b.sop.order) || (a.blockIndex - b.blockIndex) || (a.firstRowIndex - b.firstRowIndex));

  const outRows = [];
  const outBgs = [];
  const outFgs = [];
  const outWeights = [];
  let mappedCount = 0;
  let unmappedCount = 0;
  const scenarioCounts = {};

  let seq = 0;
  for (let b = 0; b < buckets.length; b++) {
    const bucket = buckets[b];
    const sop = bucket.sop;
    const isFallback = sop.order === 99;
    const style = isFallback ? SOP_FALLBACK_STYLE : SOP_RAINBOW_PALETTE[(sop.order - 1) % SOP_RAINBOW_PALETTE.length];
    const bgRow = new Array(SOP_SUMMARY_COL_COUNT).fill(style.bg);
    const fgRow = new Array(SOP_SUMMARY_COL_COUNT).fill(style.fg);
    const weightRow = new Array(SOP_SUMMARY_COL_COUNT).fill('normal');
    weightRow[1] = 'bold';
    scenarioCounts[sop.label] = (scenarioCounts[sop.label] || 0) + bucket.items.length;

    for (let k = 0; k < bucket.items.length; k++) {
      seq++;
      const src = bucket.items[k].row;
      outRows.push([
        seq,
        sop.label,
        src[1], src[2], src[3], src[4], src[5], src[6], src[7], src[8],
        src[9], src[10], src[11], src[12], src[13], src[14],
      ]);
      outBgs.push(bgRow.slice());
      outFgs.push(fgRow.slice());
      outWeights.push(weightRow.slice());
      if (isFallback) unmappedCount++;
      else mappedCount++;
    }
  }

  let sopSheet = ss.getSheetByName(SOP_SUMMARY_SHEET_NAME);
  if (sopSheet) {
    sopSheet.clear();
  } else {
    sopSheet = ss.insertSheet(SOP_SUMMARY_SHEET_NAME);
  }
  positionSheetAfter_(ss, sopSheet, rekapSheet);

  const needRows = SUMMARY_DATA_START_ROW + Math.max(14, outRows.length);
  if (sopSheet.getMaxRows() < needRows) {
    sopSheet.insertRowsAfter(sopSheet.getMaxRows(), needRows - sopSheet.getMaxRows());
  }
  if (sopSheet.getMaxColumns() < SOP_SUMMARY_COL_COUNT) {
    sopSheet.insertColumnsAfter(sopSheet.getMaxColumns(), SOP_SUMMARY_COL_COUNT - sopSheet.getMaxColumns());
  }

  renderSummaryLegend_(sopSheet, {
    totalCols: SOP_SUMMARY_COL_COUNT,
    colShift: 1,
    titleText: '📖 LEGENDA RINGKAS & RUMUS REKAP_URUT_SOP (URUT SOP 4 GAS)',
  });
  sopSheet.getRange(SUMMARY_TITLE_ROW, 1)
    .setValue('REKAPITULASI PENGUJIAN TBD — TERURUT SESUAI SOP 4 GAS (SALINAN AMAN — ' + mappedCount + '/' + outRows.length + ' TERPETAKAN | ' + formatWib_(new Date()) + ')')
    .setFontSize(13)
    .setFontWeight('bold');

  const headers = [
    'Pengujian ke-', 'Skenario SOP', 'Nama Tab', 'Waktu Mulai (WIB)', 'Hardware ID', 'Measurement ID',
    'Sampel', 'Status ESP32', 'Status Sheet', 'Waktu Lock Sheet (s)',
    'N2 Lock Sheet (%)', '|N2 Lock − Tunak| (%)', 'Reset Timer', 'Jenis Gas',
    'Kelas / Tag Skenario', 'Kelayakan Noise Floor',
  ];
  sopSheet.getRange(SUMMARY_HEADER_ROW, 1, 1, SOP_SUMMARY_COL_COUNT)
    .setValues([headers])
    .setBackground('#0f172a')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setHorizontalAlignment('center');

  const dataRange = sopSheet.getRange(SUMMARY_DATA_START_ROW, 1, outRows.length, SOP_SUMMARY_COL_COUNT);
  dataRange.setValues(outRows);
  if (typeof dataRange.setBackgrounds === 'function') dataRange.setBackgrounds(outBgs);
  if (typeof dataRange.setFontColors === 'function') dataRange.setFontColors(outFgs);
  if (typeof dataRange.setFontWeights === 'function') dataRange.setFontWeights(outWeights);

  applySummaryTabLinks_(ss, sopSheet, SUMMARY_DATA_START_ROW, 3, outRows.length);
  sopSheet.setFrozenRows(0);
  autoAdjustSopSummaryColumns_(sopSheet);
  ss.setActiveSheet(sopSheet);
  SpreadsheetApp.flush();
  safeToast_(ss, 'Tab ' + SOP_SUMMARY_SHEET_NAME + ' selesai dibuat (' + mappedCount + '/' + outRows.length + ' tab terurut sesuai SOP 4 Gas).', 'Analisis TBD Purity', 6);
  return {
    ok: true,
    sheet_name: SOP_SUMMARY_SHEET_NAME,
    total: outRows.length,
    mapped: mappedCount,
    unmapped: unmappedCount,
    scenarios: scenarioCounts,
  };
}

function buildSheetIdMap_(ss) {
  const map = {};
  if (!ss || typeof ss.getSheets !== 'function') return map;
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    const sh = sheets[i];
    if (!sh || typeof sh.getSheetId !== 'function') continue;
    const id = sh.getSheetId();
    if (id !== undefined && id !== null) {
      map[sh.getName()] = id;
    }
  }
  return map;
}

function buildStyledLinkRichText_(text, url, fgColor, opts) {
  const cleanText = String(text === null || text === undefined ? '' : text);
  const builder = SpreadsheetApp.newRichTextValue().setText(cleanText);
  if (cleanText && url) {
    builder.setLinkUrl(String(url));
  }
  if (cleanText && typeof SpreadsheetApp.newTextStyle === 'function') {
    const options = opts || {};
    const styleBuilder = SpreadsheetApp.newTextStyle()
      .setForegroundColor(fgColor || '#000000')
      .setUnderline(options.underline !== undefined ? Boolean(options.underline) : Boolean(url));
    if (options.bold && typeof styleBuilder.setBold === 'function') {
      styleBuilder.setBold(true);
    }
    builder.setTextStyle(styleBuilder.build());
  }
  return builder.build();
}

function applySummaryTabLinks_(ss, summarySheet, startRow, nameCol, numRows, sheetIdMap) {
  if (!ss || !summarySheet || numRows < 1 || typeof SpreadsheetApp.newRichTextValue !== 'function') {
    return 0;
  }
  const idMap = sheetIdMap || buildSheetIdMap_(ss);
  const rng = summarySheet.getRange(startRow, nameCol, numRows, 1);
  const names = rng.getValues();
  const fgs = typeof rng.getFontColors === 'function' ? rng.getFontColors() : [];
  const richRows = [];
  let linkedCount = 0;

  for (let i = 0; i < names.length; i++) {
    const tabName = String(names[i][0] || '').trim();
    const fg = (fgs[i] && fgs[i][0]) || '#000000';
    const gid = tabName ? idMap[tabName] : null;
    if (tabName && gid !== undefined && gid !== null) {
      linkedCount++;
      richRows.push([buildStyledLinkRichText_(tabName, '#gid=' + gid, fg, { underline: true })]);
    } else {
      richRows.push([buildStyledLinkRichText_(tabName, null, fg, { underline: false })]);
    }
  }

  if (typeof rng.setRichTextValues === 'function') {
    rng.setRichTextValues(richRows);
  }
  return linkedCount;
}

function applyTrialBackLinks_(ss, trialSheet, rekapRow, sopRow, sysIds) {
  if (!ss || !trialSheet || typeof SpreadsheetApp.newRichTextValue !== 'function') {
    return false;
  }
  let ids = sysIds;
  if (!ids) {
    const getGid = (sheetName) => {
      const sh = ss.getSheetByName(sheetName);
      return sh && typeof sh.getSheetId === 'function' ? sh.getSheetId() : null;
    };
    ids = {
      rekapId: getGid(SUMMARY_SHEET_NAME),
      sopId: getGid(SOP_SUMMARY_SHEET_NAME),
      matrixId: getGid(MATRIX_SHEET_NAME),
    };
  }

  const rekapUrl = ids.rekapId !== undefined && ids.rekapId !== null
    ? '#gid=' + ids.rekapId + (rekapRow ? '&range=B' + rekapRow : '')
    : '';
  const sopUrl = ids.sopId !== undefined && ids.sopId !== null
    ? '#gid=' + ids.sopId + (sopRow ? '&range=C' + sopRow : '')
    : '';
  const matrixUrl = ids.matrixId !== undefined && ids.matrixId !== null
    ? '#gid=' + ids.matrixId + '&range=A1'
    : '';

  const activeFg = '#1d4ed8';
  const inactiveFg = '#64748b';
  const rtRekap = buildStyledLinkRichText_('⬅ Rekap', rekapUrl || null, rekapUrl ? activeFg : inactiveFg, { bold: true, underline: Boolean(rekapUrl) });
  const rtSop = buildStyledLinkRichText_('⬅ Urut SOP', sopUrl || null, sopUrl ? activeFg : inactiveFg, { bold: true, underline: Boolean(sopUrl) });
  const rtMatrix = buildStyledLinkRichText_('⬅ Matriks', matrixUrl || null, matrixUrl ? activeFg : inactiveFg, { bold: true, underline: Boolean(matrixUrl) });

  const navRng = trialSheet.getRange('K7:M7');
  if (typeof navRng.setRichTextValues === 'function') {
    navRng.setRichTextValues([[rtRekap, rtSop, rtMatrix]]);
  }
  navRng.setBackground('#eff6ff').setHorizontalAlignment('center').setWrap(false);
  if (typeof navRng.setVerticalAlignment === 'function') {
    navRng.setVerticalAlignment('middle');
  }

  const k7 = trialSheet.getRange('K7');
  const l7 = trialSheet.getRange('L7');
  const m7 = trialSheet.getRange('M7');
  if (typeof k7.setNote === 'function') k7.setNote('Klik untuk kembali ke baris pengujian ini di Rekap_Pengujian');
  if (typeof l7.setNote === 'function') l7.setNote('Klik untuk kembali ke baris pengujian ini di Rekap_Urut_SOP (jika sudah dibuat)');
  if (typeof m7.setNote === 'function') m7.setNote('Klik untuk membuka Matriks_TBD');
  return true;
}

function readTabRowMapFromSummary_(summarySheet, nameCol) {
  const rowMap = {};
  if (!summarySheet) return rowMap;
  const lastDataRow = getSummaryDataLastRow_(summarySheet, nameCol);
  if (lastDataRow < SUMMARY_DATA_START_ROW) return rowMap;
  const numRows = lastDataRow - SUMMARY_HEADER_ROW;
  const names = summarySheet.getRange(SUMMARY_DATA_START_ROW, nameCol, numRows, 1).getValues();
  for (let i = 0; i < names.length; i++) {
    const tabName = String(names[i][0] || '').trim();
    if (tabName) {
      rowMap[tabName] = SUMMARY_DATA_START_ROW + i;
    }
  }
  return rowMap;
}

function refreshAllNavigationLinks() {
  const startedMs = Date.now();
  const MAX_RUN_MS = 260000;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  safeToast_(ss, 'Memasang link navigasi 2 arah (Rekap ↔ Tab Uji) ke seluruh tab...', 'Analisis TBD Purity', 10);

  const idMap = buildSheetIdMap_(ss);
  const sysIds = {
    rekapId: idMap[SUMMARY_SHEET_NAME] !== undefined ? idMap[SUMMARY_SHEET_NAME] : null,
    sopId: idMap[SOP_SUMMARY_SHEET_NAME] !== undefined ? idMap[SOP_SUMMARY_SHEET_NAME] : null,
    matrixId: idMap[MATRIX_SHEET_NAME] !== undefined ? idMap[MATRIX_SHEET_NAME] : null,
  };

  let rekapLinks = 0;
  const rekapSheet = ss.getSheetByName(SUMMARY_SHEET_NAME);
  const rekapRowMap = readTabRowMapFromSummary_(rekapSheet, 2);
  if (rekapSheet) {
    const lastRekapRow = getSummaryDataLastRow_(rekapSheet, 2);
    if (lastRekapRow >= SUMMARY_DATA_START_ROW) {
      rekapLinks = applySummaryTabLinks_(ss, rekapSheet, SUMMARY_DATA_START_ROW, 2, lastRekapRow - SUMMARY_HEADER_ROW, idMap);
    }
  }

  let sopLinks = 0;
  const sopSheet = ss.getSheetByName(SOP_SUMMARY_SHEET_NAME);
  const sopRowMap = readTabRowMapFromSummary_(sopSheet, 3);
  if (sopSheet) {
    const lastSopRow = getSummaryDataLastRow_(sopSheet, 3);
    if (lastSopRow >= SUMMARY_DATA_START_ROW) {
      sopLinks = applySummaryTabLinks_(ss, sopSheet, SUMMARY_DATA_START_ROW, 3, lastSopRow - SUMMARY_HEADER_ROW, idMap);
    }
  }

  const tpl = ss.getSheetByName(TEMPLATE_SHEET_NAME);
  if (tpl) {
    applyTrialBackLinks_(ss, tpl, null, null, sysIds);
  }

  let trialUpdated = 0;
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (i > 0 && Date.now() - startedMs > MAX_RUN_MS) {
      safeToast_(ss, 'Pembaruan link dihentikan aman sebelum batas 6 menit setelah ' + trialUpdated + ' tab.', 'Analisis TBD Purity', 8);
      break;
    }
    const sh = sheets[i];
    const name = sh.getName();
    if (name === TEMPLATE_SHEET_NAME || name === MATRIX_SHEET_NAME || name === SUMMARY_SHEET_NAME || name === SOP_SUMMARY_SHEET_NAME || name.charAt(0) === '_') {
      continue;
    }
    if (String(sh.getRange(HEADER_ROW, 1).getValue()) !== 'idx') {
      continue;
    }
    if (applyTrialBackLinks_(ss, sh, rekapRowMap[name] || null, sopRowMap[name] || null, sysIds)) {
      trialUpdated++;
    }
  }

  SpreadsheetApp.flush();
  safeToast_(ss, 'Selesai! Link aktif di ' + rekapLinks + ' baris Rekap, ' + sopLinks + ' baris Urut SOP, & tombol kembali di ' + trialUpdated + ' tab uji.', 'Analisis TBD Purity', 6);
  return {
    ok: true,
    rekap_links: rekapLinks,
    sop_links: sopLinks,
    trial_sheets_updated: trialUpdated,
  };
}

function ensureFormulaCapacity_(sheet, requiredLastRow) {
  // Fast-path O(1): cek 1 sel target di kolom D sebelum memindai seluruh kolom
  if (requiredLastRow <= sheet.getMaxRows() && sheet.getRange(requiredLastRow, 4).getFormulas()[0][0]) {
    return;
  }
  const values = sheet.getRange(DATA_START_ROW, 4, sheet.getMaxRows() - HEADER_ROW, 1).getFormulas();
  let currentFormulaLast = HEADER_ROW;
  for (let i = 0; i < values.length; i++) {
    if (values[i][0]) currentFormulaLast = DATA_START_ROW + i;
  }
  if (requiredLastRow <= currentFormulaLast) return;

  const sep = getFormulaSep_(sheet.getParent ? sheet.getParent() : null);
  const targetLastRow = Math.max(requiredLastRow + 40, currentFormulaLast + 60);
  if (sheet.getMaxRows() < targetLastRow + 20) {
    sheet.insertRowsAfter(sheet.getMaxRows(), (targetLastRow + 20) - sheet.getMaxRows());
  }
  writeRowFormulasRange_(sheet, currentFormulaLast + 1, targetLastRow, sep);
  applyTopSummaryFormulas_(sheet, targetLastRow, sep);
  applyTemplateConditionalFormatting_(sheet, targetLastRow, sep);
}

function countDataSamples_(sheet) {
  const maxCheck = Math.max(1, sheet.getLastRow() - HEADER_ROW);
  const idxCol = sheet.getRange(DATA_START_ROW, 1, maxCheck, 1).getValues();
  let count = 0;
  for (let i = 0; i < idxCol.length; i++) {
    if (idxCol[i][0] === '' || idxCol[i][0] === null) break;
    count++;
  }
  return count;
}

function makeUniqueSheetName_(ss, dateObj, suffixTag) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const wib = new Date(dateObj.getTime() + 7 * 3600 * 1000);
  const dd = ('0' + wib.getUTCDate()).slice(-2);
  const mmm = months[wib.getUTCMonth()];
  const hh = ('0' + wib.getUTCHours()).slice(-2);
  const mm = ('0' + wib.getUTCMinutes()).slice(-2);
  const base = 'Uji_' + dd + mmm + '_' + hh + mm + '_' + suffixTag;
  if (!ss.getSheetByName(base)) return base;
  let seq = 2;
  while (ss.getSheetByName(base + '_' + seq)) seq++;
  return base + '_' + seq;
}

function formatWib_(dateObj) {
  const wib = new Date(dateObj.getTime() + 7 * 3600 * 1000);
  const yyyy = wib.getUTCFullYear();
  const mm = ('0' + (wib.getUTCMonth() + 1)).slice(-2);
  const dd = ('0' + wib.getUTCDate()).slice(-2);
  const hh = ('0' + wib.getUTCHours()).slice(-2);
  const mi = ('0' + wib.getUTCMinutes()).slice(-2);
  const ss = ('0' + wib.getUTCSeconds()).slice(-2);
  return yyyy + '-' + mm + '-' + dd + ' ' + hh + ':' + mi + ':' + ss + ' WIB';
}

function fmt_(val, decimals) {
  if (val === undefined || val === null || isNaN(Number(val))) return '-';
  return Number(val).toFixed(decimals);
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------------------
// 8. SIDEBAR ANALISIS OTOMATIS & PANDUAN MEMBACA KURVA 1-4
// ---------------------------------------------------------------------------

function showAnalysisSidebar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let target = ss.getActiveSheet();
  if (!target || target.getName() === MATRIX_SHEET_NAME || target.getName() === TEMPLATE_SHEET_NAME || target.getName() === SUMMARY_SHEET_NAME || target.getName() === SOP_SUMMARY_SHEET_NAME || String(target.getRange(HEADER_ROW, 1).getValue()) !== 'idx') {
    const sheets = ss.getSheets();
    for (let i = sheets.length - 1; i >= 0; i--) {
      const sh = sheets[i];
      const n = sh.getName();
      if (n !== MATRIX_SHEET_NAME && n !== TEMPLATE_SHEET_NAME && n !== SUMMARY_SHEET_NAME && n !== SOP_SUMMARY_SHEET_NAME && n.charAt(0) !== '_' && String(sh.getRange(HEADER_ROW, 1).getValue()) === 'idx') {
        target = sh;
        break;
      }
    }
  }
  const report = buildAnalysisReportData_(target);
  const html = buildAnalysisSidebarHtml_(report);
  const output = HtmlService.createHtmlOutput(html).setTitle('Analisis TBD & Panduan Kurva');
  SpreadsheetApp.getUi().showSidebar(output);
  return report;
}

function buildAnalysisReportData_(sheet) {
  if (!sheet || String(sheet.getRange(HEADER_ROW, 1).getValue()) !== 'idx') {
    return {
      hasTrialSheet: false,
      sheetName: sheet ? sheet.getName() : '-',
      sampleCount: 0,
      gasRegime: 'Belum ada tab Uji_* yang valid',
      isAmbientTest: false,
      statusText: 'BELUM ADA DATA',
      recommendations: ['Klik "Mulai pengukuran" di Dashboard atau jalankan "Buat Tab Uji Kosong Manual".'],
      curveGuides: [],
    };
  }

  const count = countDataSamples_(sheet);
  const cfg = {
    window_samples: Number(sheet.getRange('B1').getValue()) || DEFAULT_CONFIG.window_samples,
    min_stable_duration_ms: Number(sheet.getRange('B2').getValue()) || DEFAULT_CONFIG.min_stable_duration_ms,
    max_range_percent: Number(sheet.getRange('B3').getValue()) || DEFAULT_CONFIG.max_range_percent,
    max_stddev_percent: Number(sheet.getRange('B4').getValue()) || DEFAULT_CONFIG.max_stddev_percent,
    max_abs_slope_percent_per_s: Number(sheet.getRange('B5').getValue()) || DEFAULT_CONFIG.max_abs_slope_percent_per_s,
    calibration_factor: Number(sheet.getRange('B6').getValue()) || DEFAULT_CONFIG.calibration_factor,
    other_gases_percent: Number(sheet.getRange('D1').getValue()) || 0,
    timeout_s: Number(sheet.getRange('D2').getValue()) || DEFAULT_CONFIG.timeout_s,
  };

  const samples = [];
  if (count > 0) {
    const rawValues = sheet.getRange(DATA_START_ROW, 1, count, 3).getValues();
    for (let i = 0; i < rawValues.length; i++) {
      if (rawValues[i][0] === '' || rawValues[i][2] === '') continue;
      samples.push({ idx: Number(rawValues[i][0]), t_s: Number(rawValues[i][1]), o2_raw: Number(rawValues[i][2]) });
    }
  }

  const evalRes = evaluateStabilityWindow_(samples, cfg);
  const espStatus = String(sheet.getRange('I1').getValue() || '-');
  const espN2Raw = sheet.getRange('I2').getValue();
  const espN2 = espN2Raw !== '-' && espN2Raw !== '' && !isNaN(Number(espN2Raw)) ? Number(espN2Raw) : null;

  const firstRow = evalRes.rows.length ? evalRes.rows[0] : null;
  const lastRow = evalRes.rows.length ? evalRes.rows[evalRes.rows.length - 1] : null;
  const firstO2 = firstRow ? firstRow.o2_cal : null;
  const lastO2 = lastRow ? lastRow.o2_cal : null;
  let minO2Row = firstRow;
  let maxO2Row = firstRow;
  for (let i = 1; i < evalRes.rows.length; i++) {
    const r = evalRes.rows[i];
    if (r.o2_cal < minO2Row.o2_cal) minO2Row = r;
    if (r.o2_cal > maxO2Row.o2_cal) maxO2Row = r;
  }
  const totalO2Span = minO2Row && maxO2Row ? maxO2Row.o2_cal - minO2Row.o2_cal : null;
  const tailO2 = evalRes.rows.slice(Math.max(0, evalRes.rows.length - 25));
  const avgTailO2 = tailO2.length ? tailO2.reduce((a, b) => a + b.o2_cal, 0) / tailO2.length : null;
  const tailMinO2 = tailO2.length ? arrayMin_(tailO2.map((r) => r.o2_cal)) : null;
  const tailMaxO2 = tailO2.length ? arrayMax_(tailO2.map((r) => r.o2_cal)) : null;
  let zoomMin = 0;
  let zoomMax = 1.0;
  if (tailMinO2 !== null && tailMinO2 > 1.2) {
    zoomMin = Math.max(0, Number((tailMinO2 - 0.15).toFixed(2)));
    zoomMax = Number((tailMaxO2 + 0.15).toFixed(2));
  }

  const scenarioTag = String(sheet.getRange('B7').getValue() || '').trim();
  const classInfo = classifyRecording_({
    sheetName: sheet.getName(),
    scenario_tag: scenarioTag,
    calibration_factor: cfg.calibration_factor,
    other_gases_percent: cfg.other_gases_percent,
    timeout_s: cfg.timeout_s,
    sheet_config: cfg,
    samples: samples,
  }, evalRes);

  const gasRegime = samples.length > 0 ? classInfo.gasLabel : 'Belum terdeteksi';
  const isAmbientTest = samples.length > 0 && classInfo.gasGroup === 'O2_21';

  const validRows = evalRes.rows.filter((r) => r.win_range !== null);
  let maxRange = null;
  let maxStddev = null;
  let maxSlope = null;
  let maxStableMs = 0;
  let failRangeCount = 0;
  let failStdCount = 0;
  let failSlopeCount = 0;
  for (let i = 0; i < validRows.length; i++) {
    const r = validRows[i];
    if (maxRange === null || r.win_range > maxRange) maxRange = r.win_range;
    if (maxStddev === null || r.win_stddev > maxStddev) maxStddev = r.win_stddev;
    if (maxSlope === null || r.win_abs_slope > maxSlope) maxSlope = r.win_abs_slope;
    if (r.stable_ms > maxStableMs) maxStableMs = r.stable_ms;
    if (!r.pass_range) failRangeCount++;
    if (!r.pass_stddev) failStdCount++;
    if (!r.pass_slope) failSlopeCount++;
  }
  const nfTail = selectSteadyTailWindows_(validRows, 25);
  const summarizeMetric = (arr) => {
    if (!arr.length) return { min: null, p95: null, sug2x: null, sug25x: null, sug3x: null };
    const sorted = arr.slice().sort((a, b) => a - b);
    const p95 = percentile_(sorted, 0.95);
    return { min: sorted[0], p95: p95, sug2x: p95 * 2, sug25x: p95 * 2.5, sug3x: p95 * 3 };
  };
  const noiseFloor = {
    range: summarizeMetric(nfTail.map((r) => r.win_range)),
    stddev: summarizeMetric(nfTail.map((r) => r.win_stddev)),
    slope: summarizeMetric(nfTail.map((r) => r.win_abs_slope)),
  };

  const lockIdx = evalRes.lockInfo ? evalRes.lockInfo.idx : null;
  const lockTimeS = evalRes.lockInfo ? evalRes.lockInfo.tS : null;
  const n2Lock = evalRes.lockInfo ? evalRes.lockInfo.n2Lock : null;
  const deltaEsp32 = n2Lock !== null && espN2 !== null ? Math.abs(n2Lock - espN2) : null;
  const statusText = samples.length === 0 ? 'MENUNGGU SAMPEL' : (evalRes.locked ? 'LOCK BERHASIL' : 'TIMEOUT / GAGAL');

  const recommendations = [];
  if (classInfo.trialClass === 'NEG') {
    if (classInfo.negSubtype === 'SWITCH') {
      recommendations.push('Tab ini terdeteksi sebagai Kontrol Negatif Uji Switch (pindah gas di tengah). Ekspektasi yang benar: TIDAK lock saat gangguan tengah, dan hanya lock pada gas tujuan akhir.');
    } else {
      recommendations.push('Tab ini ditandai sebagai Kontrol Negatif (Uji Tolak / NEG). Ekspektasi yang benar adalah TIMEOUT / TIDAK LOCK selama gangguan berlangsung dan dipisah dari P95 Noise Floor.');
    }
  } else if (classInfo.clampedZero) {
    recommendations.push('Uji Nitrogen 0 ini berstatus Ekor Datar 0% (Valid POS) karena O2 mentah sudah datar di lantai 0,00% sensor. Data tetap penuh masuk uji akurasi & kelulusan POS, dan dipisah dari P95 Noise Floor agar batas TBD tidak menjadi terlalu ketat.');
  } else if (classInfo.trialClass === 'CAL') {
    recommendations.push('Tab ini ditandai sebagai uji Auto-Calibration (CAL) di udara ruangan diam. Evaluasi di Matriks_TBD otomatis memakai o2_raw (20,95 / mean_raw).');
  } else if (isAmbientTest) {
    recommendations.push('Uji ini memakai udara ruangan/Oksigen 21 (~20,8% O2). Cocok untuk mengukur Noise Floor tertinggi sensor serta transisi naik, namun penentuan akhir TBD tetap menggabungkan rekaman Nitrogen 2 & 13.');
  }
  if (!evalRes.locked && samples.length >= cfg.window_samples) {
    recommendations.push('Pengukuran gagal lock; penghambat terakhir adalah ' + evalRes.lastBlocker + '. Longgarkan batas terkait hingga 2x–3x P95 atau naikkan timeout_s.');
  }
  if (evalRes.deltaN2 !== null) {
    if (evalRes.deltaN2 <= 0.03) {
      recommendations.push('Kualitas lock sangat akurat: selisih |N2 Lock − Tunak| hanya ' + evalRes.deltaN2.toFixed(4) + '% (batas aman <= 0,03%).');
    } else {
      recommendations.push('Indikasi Premature Lock: selisih |N2 Lock − Tunak| sebesar ' + evalRes.deltaN2.toFixed(4) + '% (> 0,03%). Ketatkan B5 (max_abs_slope) atau perpanjang B2 (min_stable_duration_ms).');
    }
  }
  if (evalRes.resetCount > 0) {
    recommendations.push('Terjadi ' + evalRes.resetCount + 'x reset timer sebelum lock (pola gigi gergaji di Kurva 4). Cek apakah batas B3/B4 terlalu mepet terhadap P95 sensor.');
  }
  if (noiseFloor.range.p95 !== null) {
    recommendations.push('Saran rentang TBD (2x–3x P95) dari rekaman ini -> Range: ' + noiseFloor.range.sug2x.toFixed(4) + '–' + noiseFloor.range.sug3x.toFixed(4) + '%, Stddev: ' + noiseFloor.stddev.sug2x.toFixed(5) + '–' + noiseFloor.stddev.sug3x.toFixed(5) + '%, |Slope|: ' + noiseFloor.slope.sug2x.toFixed(5) + '–' + noiseFloor.slope.sug3x.toFixed(5) + ' %/s.');
  }

  const o2Summary = firstRow ? {
    first: Number(firstRow.o2_cal.toFixed(4)),
    firstIdx: firstRow.idx,
    last: Number(lastRow.o2_cal.toFixed(4)),
    lastIdx: lastRow.idx,
    min: Number(minO2Row.o2_cal.toFixed(4)),
    minIdx: minO2Row.idx,
    max: Number(maxO2Row.o2_cal.toFixed(4)),
    maxIdx: maxO2Row.idx,
  } : null;

  let kurva1Diag = 'Belum ada sampel.';
  if (firstRow) {
    const contextDesc = isAmbientTest
      ? 'Karena uji memakai udara ruangan, grafik datar di sekitar ~20,87% ini wajar (perubahan total hanya ' + totalO2Span.toFixed(4) + '%).'
      : 'O2 turun sebesar ' + (firstO2 - lastO2).toFixed(4) + '% dari awal sampai akhir.';
    kurva1Diag = 'Data kolom D (o2_cal): awal idx=' + firstRow.idx + ' (' + firstO2.toFixed(4) + '%) -> akhir idx=' + lastRow.idx + ' (' + lastO2.toFixed(4) + '%). Nilai terendah ' + minO2Row.o2_cal.toFixed(4) + '% (idx=' + minO2Row.idx + '), tertinggi ' + maxO2Row.o2_cal.toFixed(4) + '% (idx=' + maxO2Row.idx + '). ' + contextDesc + ' ' +
      (evalRes.locked ? 'Titik LOCK jatuh pada t=' + lockTimeS.toFixed(2) + 's (idx=' + lockIdx + ', N2=' + n2Lock.toFixed(4) + '%).' : 'Belum tercapai titik LOCK.') +
      (deltaEsp32 !== null ? ' Selisih hasil Sheet vs ESP32: ' + deltaEsp32.toFixed(4) + '%.' : '');
  }

  let kurva2Diag = 'Menunggu minimal 2 sampel untuk menampilkan zoom.';
  if (firstRow && evalRes.rows.length >= 2) {
    if (isAmbientTest) {
      kurva2Diag = 'Skala grafik diperbesar ke ' + zoomMin.toFixed(2) + '%–' + zoomMax.toFixed(2) + '% untuk melihat fluktuasi halus udara ruangan (' + minO2Row.o2_cal.toFixed(4) + '% s.d. ' + maxO2Row.o2_cal.toFixed(4) + '%). Garis datar dengan riak kecil menandakan sensor tidak berisik saat diam.';
    } else if (evalRes.deltaN2 !== null) {
      kurva2Diag = 'Skala grafik diperbesar ke ' + zoomMin.toFixed(2) + '%–' + zoomMax.toFixed(2) + '% (rentang O2 tab: ' + minO2Row.o2_cal.toFixed(4) + '%–' + maxO2Row.o2_cal.toFixed(4) + '%). Selisih akhir |N2 Lock − Tunak| = ' + evalRes.deltaN2.toFixed(4) + '% (' + (evalRes.deltaN2 <= 0.03 ? 'AMAN, tidak lock prematur' : 'WASPADA, lock terlalu cepat sebelum O2 benar-benar datar') + ').';
    } else {
      kurva2Diag = 'Skala grafik diperbesar ke ' + zoomMin.toFixed(2) + '%–' + zoomMax.toFixed(2) + '%. Menunggu minimal ' + cfg.window_samples + ' sampel atau status LOCK untuk menghitung |N2 Lock − Tunak|.';
    }
  }

  const curveGuides = [
    {
      title: 'Kurva 1: Grafik O2 Sepanjang Pengukuran (0–21%) & Titik LOCK',
      about: 'Menampilkan perjalanan kadar oksigen (O2) dari detik pertama sampai pengukuran berakhir dengan skala penuh 0–21%. "Titik LOCK" adalah detik saat alat menyimpulkan pembacaan sudah tenang dan mengunci nilai Nitrogen akhir.',
      purpose: 'Melihat gambaran besar proses pembilasan gas: apakah O2 benar-benar turun dari ~21% menuju ~0% (saat uji Nitrogen murni) atau tetap ~20,8% (saat uji udara ruangan), sekaligus melihat di detik keberapa alat mengunci hasil.',
      legend: 'Garis Biru = o2_cal (kolom D, O2 per detik) | Kuning putus-putus = win_mean (kolom E, rata-rata 10 sampel terakhir) | Titik Merah = titik_lock_o2 (kolom N, momen penguncian).',
      goodSign: 'Saat uji Nitrogen: kurva turun mulus dari ~21% ke bawah ~1%, lalu Titik Merah muncul di bagian yang sudah mendatar. Saat uji udara ruangan: garis lurus datar di ~20,8–20,9% adalah kondisi normal.',
      diagnosis: kurva1Diag,
    },
    {
      title: 'Kurva 2: Perbesaran (Zoom) Akhir O2 — Cek Lock Prematur',
      about: 'Kaca pembesar dari Kurva 1 khusus di area angka O2 paling akhir. Pada skala 0–21%, pergeseran kecil 0,05% tampak datar; dengan di-zoom, gerakan kecil pun terlihat jelas.',
      purpose: 'Mendeteksi "Premature Lock" (alat mengunci terlalu cepat padahal O2 sebenarnya masih turun pelan) serta melihat seberapa besar riak noise sensor ketika gas sudah diam.',
      legend: 'Garis Biru = o2_cal (kolom D) | Kuning putus-putus = win_mean (kolom E) | Titik Merah = titik_lock_o2 (kolom N).',
      goodSign: 'Titik Merah baru muncul setelah garis biru dan kuning benar-benar horizontal, dengan selisih akhir (|N2 Lock − Tunak|) <= 0,03%. Jika Titik Merah muncul saat garis masih menukik turun, berarti lock terlalu cepat.',
      diagnosis: kurva2Diag,
    },
    {
      title: 'Kurva 3: Guncangan O2 — Range (B3) & Stddev (B4)',
      about: 'Mengukur seberapa besar guncangan/naik-turun pembacaan O2 dalam 10 sampel terakhir: Range adalah selisih nilai tertinggi dikurangi terendah, sedangkan Stddev adalah simpangan baku rata-ratanya.',
      purpose: 'Menentukan nilai parameter B3 (max_range_percent) dan B4 (max_stddev_percent). Jika batas terlalu kecil, guncangan normal sensor dianggap tidak stabil sehingga pengukuran gagal lock; jika terlalu besar, angka yang masih goyang bisa lolos.',
      legend: 'Merah = win_range (kolom F) vs Kuning putus-putus = batas_range (B3 = ' + cfg.max_range_percent + '%) | Hijau = win_stddev (kolom G) vs Biru putus-putus = batas_stddev (B4 = ' + cfg.max_stddev_percent + '%).',
      goodSign: 'Garis Merah harus turun dan bertahan di BAWAH garis Kuning, dan garis Hijau harus di BAWAH garis Biru. Bermasalah jika garis data terus melampaui garis batas putus-putus saat gas seharusnya sudah diam.',
      diagnosis: validRows.length
        ? 'win_range: P95=' + noiseFloor.range.p95.toFixed(4) + '% & Maks=' + maxRange.toFixed(4) + '% vs batas B3=' + cfg.max_range_percent.toFixed(4) + '% (' + (failRangeCount === 0 ? 'semua ' + validRows.length + ' jendela lolos' : failRangeCount + '/' + validRows.length + ' jendela melewati batas') + '). win_stddev: P95=' + noiseFloor.stddev.p95.toFixed(5) + '% & Maks=' + maxStddev.toFixed(5) + '% vs batas B4=' + cfg.max_stddev_percent.toFixed(5) + '% (' + (failStdCount === 0 ? 'semua lolos' : failStdCount + '/' + validRows.length + ' melewati batas') + ').'
        : 'Belum ada jendela penuh (butuh minimal ' + cfg.window_samples + ' sampel).',
    },
    {
      title: 'Kurva 4: Kecepatan Perubahan O2 (|Slope|, B5) & Stopwatch Stabil (B2)',
      about: 'Grafik 2 sumbu: sumbu kiri mengukur kecepatan naik/turun O2 per detik (|Slope|), sedangkan sumbu kanan adalah stopwatch (stable_ms) yang hanya terus naik jika syarat B3, B4, dan B5 ketiganya terpenuhi sekaligus.',
      purpose: 'Menentukan B5 (max_abs_slope_percent_per_s) agar lock tidak terjadi saat O2 masih merosot pelan, dan menentukan B2 (min_stable_duration_ms) agar ketenangan sensor cukup teruji sebelum dikunci.',
      legend: 'Biru = win_abs_slope (kolom H) vs Kuning putus-putus = batas_slope (B5 = ' + cfg.max_abs_slope_percent_per_s + ' %/s) | Area Hijau = stopwatch stable_ms (kolom K) vs Merah putus-putus = target B2 (' + cfg.min_stable_duration_ms + ' ms).',
      goodSign: 'Garis Biru berada di BAWAH garis Kuning, lalu Area Hijau naik lurus tanpa patah sampai menembus garis Merah. Jika Area Hijau membentuk pola gigi gergaji (naik lalu jatuh ke 0 berulang kali), artinya timer sering ter-reset oleh B3, B4, atau B5.',
      diagnosis: validRows.length
        ? '|Slope|: P95=' + noiseFloor.slope.p95.toFixed(5) + ' %/s & Maks=' + maxSlope.toFixed(5) + ' %/s vs batas B5=' + cfg.max_abs_slope_percent_per_s.toFixed(5) + ' %/s (' + (failSlopeCount === 0 ? 'semua lolos' : failSlopeCount + '/' + validRows.length + ' melewati batas') + '). Stopwatch stable_ms mencapai ' + Math.round(maxStableMs) + ' ms (target B2=' + cfg.min_stable_duration_ms + ' ms), reset=' + evalRes.resetCount + 'x. ' + (evalRes.locked ? 'Target B2 ditembus pada t=' + lockTimeS.toFixed(2) + 's.' : 'Penghambat terakhir: ' + evalRes.lastBlocker + '.')
        : 'Belum ada jendela penuh (butuh minimal ' + cfg.window_samples + ' sampel).',
    },
  ];

  return {
    hasTrialSheet: true,
    sheetName: sheet.getName(),
    sampleCount: samples.length,
    gasRegime: gasRegime,
    isAmbientTest: isAmbientTest,
    o2Summary: o2Summary,
    statusText: statusText,
    lockIdx: lockIdx,
    lockTimeS: lockTimeS,
    n2Lock: n2Lock,
    n2Ref: evalRes.n2Ref,
    deltaN2: evalRes.deltaN2,
    espStatus: espStatus,
    espN2: espN2,
    deltaEsp32: deltaEsp32,
    resetCount: evalRes.resetCount,
    lastBlocker: evalRes.lastBlocker,
    noiseFloor: noiseFloor,
    config: cfg,
    recommendations: recommendations,
    curveGuides: curveGuides,
  };
}

function escHtml_(str) {
  return String(str === undefined || str === null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildAnalysisSidebarHtml_(report) {
  const badgeColor = report.statusText === 'LOCK BERHASIL' ? '#16a34a' : (report.statusText === 'TIMEOUT / GAGAL' ? '#dc2626' : '#475569');
  const recsHtml = (report.recommendations || []).map((r) => '<li>' + escHtml_(r) + '</li>').join('');
  const curvesHtml = (report.curveGuides || []).map((c) => {
    const legendItems = String(c.legend || '').split(' | ').filter(Boolean)
      .map((item) => '<li>' + escHtml_(item) + '</li>').join('');
    return (
      '<div class="card">' +
        '<div class="card-title">' + escHtml_(c.title) + '</div>' +
        '<div class="row-text"><b>Tentang kurva ini:</b> ' + escHtml_(c.about) + '</div>' +
        '<div class="row-text"><b>Tujuan:</b> ' + escHtml_(c.purpose) + '</div>' +
        '<div class="row-text"><b>Warna &amp; kolom:</b><ul class="legend-list">' + legendItems + '</ul></div>' +
        '<div class="row-text"><b>Bagus vs bermasalah:</b> ' + escHtml_(c.goodSign) + '</div>' +
        '<div class="diag-box"><b>Analisis tab ini:</b> ' + escHtml_(c.diagnosis) + '</div>' +
      '</div>'
    );
  }).join('');

  const o2Line = report.o2Summary
    ? '<br><b>O2 Cal (kol D):</b> ' + escHtml_(report.o2Summary.first.toFixed(4)) + '% &rarr; ' + escHtml_(report.o2Summary.last.toFixed(4)) + '% (Min ' + escHtml_(report.o2Summary.min.toFixed(4)) + '%, Maks ' + escHtml_(report.o2Summary.max.toFixed(4)) + '%)'
    : '';

  return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
    'body{font-family:Segoe UI,Arial,sans-serif;font-size:12px;color:#0f172a;margin:0;padding:12px;background:#f8fafc;line-height:1.45;}' +
    '.badge{display:inline-block;padding:4px 8px;border-radius:6px;color:#fff;font-weight:700;font-size:11px;margin-bottom:6px;}' +
    '.sub{font-size:11px;color:#475569;margin-bottom:10px;}' +
    '.btns{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;}' +
    'button{cursor:pointer;border:1px solid #cbd5e1;background:#fff;padding:6px 9px;border-radius:6px;font-size:11px;font-weight:600;color:#0f172a;}' +
    'button:hover{background:#e2e8f0;}' +
    '.card{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:10px;margin-bottom:10px;}' +
    '.card-title{font-weight:700;font-size:12px;color:#0f172a;margin-bottom:6px;}' +
    '.row-text{margin-bottom:5px;color:#334155;}' +
    '.legend-list{margin:3px 0 2px 16px;padding:0;}' +
    '.legend-list li{margin-bottom:2px;}' +
    '.diag-box{background:#eff6ff;border-left:3px solid #2563eb;padding:6px 8px;border-radius:4px;margin-top:6px;color:#1e3a8a;}' +
    'ul{margin:4px 0 0 16px;padding:0;} li{margin-bottom:5px;}' +
    '</style></head><body>' +
    '<div class="badge" style="background:' + badgeColor + '">' + escHtml_(report.statusText) + '</div>' +
    '<div class="sub"><b>Tab:</b> ' + escHtml_(report.sheetName) + ' &bull; <b>Sampel:</b> ' + escHtml_(report.sampleCount) + '<br><b>Jenis Gas:</b> ' + escHtml_(report.gasRegime) + o2Line + '</div>' +
    '<div class="btns">' +
      '<button onclick="runFn(\'showAnalysisSidebar\')">🔄 Analisis Tab Ini</button>' +
      '<button onclick="runFn(\'showCanvasAnimationStudio\')">🎬 Animasi Canvas</button>' +
      '<button onclick="runFn(\'autoGenerateActiveSheetCharts\')">📈 Refresh 4 Kurva</button>' +
      '<button onclick="runFn(\'runTbdMatrixActiveSheet\')">🎯 Matriks (Tab Ini)</button>' +
      '<button onclick="runFn(\'runTbdMatrixSimulation\')">🧪 Matriks (Semua Tab)</button>' +
    '</div>' +
    '<div class="card"><div class="card-title">Ringkasan & Rekomendasi Otomatis</div><ul>' + recsHtml + '</ul></div>' +
    curvesHtml +
    '<script>function runFn(name){google.script.run.withFailureHandler(function(e){alert(e.message);})[name]();}</script>' +
    '</body></html>';
}

// ---------------------------------------------------------------------------
// 8. STUDIO ANIMASI CANVAS INTERAKTIF (READ-ONLY)
// ---------------------------------------------------------------------------

function safeJsonForHtml_(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function computeTail30Regression_(samples, factor) {
  const arr = Array.isArray(samples) ? samples : [];
  const f = Number(factor) || 1.0;
  const fullSpanS = arr.length >= 2 ? Number(arr[arr.length - 1].t_s) - Number(arr[0].t_s) : 0;
  const tail30 = arr.slice(Math.max(0, arr.length - 30));
  const startGlobalIdx = Math.max(0, arr.length - tail30.length);
  const tailSpanS = tail30.length >= 2 ? Number(tail30[tail30.length - 1].t_s) - Number(tail30[0].t_s) : 0;

  let slopePerS = null;
  let absSlopePerS = null;
  let interceptO2Cal = null;
  let startLineO2Cal = null;
  let endLineO2Cal = null;
  if (tail30.length >= 10) {
    const t0 = Number(tail30[0].t_s);
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < tail30.length; i++) {
      sx += Number(tail30[i].t_s) - t0;
      sy += Number(tail30[i].o2_raw) * f;
    }
    const mx = sx / tail30.length;
    const my = sy / tail30.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < tail30.length; i++) {
      const dx = (Number(tail30[i].t_s) - t0) - mx;
      const dy = (Number(tail30[i].o2_raw) * f) - my;
      num += dx * dy;
      den += dx * dx;
    }
    slopePerS = den > 0 ? num / den : 0;
    absSlopePerS = Math.abs(slopePerS);
    interceptO2Cal = my - slopePerS * mx;
    startLineO2Cal = interceptO2Cal;
    endLineO2Cal = interceptO2Cal + slopePerS * (Number(tail30[tail30.length - 1].t_s) - t0);
  }

  return {
    count: tail30.length,
    startSamplePos: startGlobalIdx,
    endSamplePos: arr.length > 0 ? arr.length - 1 : 0,
    startIdx: tail30.length > 0 ? Number(tail30[0].idx) : null,
    endIdx: tail30.length > 0 ? Number(tail30[tail30.length - 1].idx) : null,
    startTS: tail30.length > 0 ? Number(tail30[0].t_s) : null,
    endTS: tail30.length > 0 ? Number(tail30[tail30.length - 1].t_s) : null,
    tailSpanS: tailSpanS,
    fullSpanS: fullSpanS,
    slopePerS: slopePerS,
    absSlopePerS: absSlopePerS,
    startLineO2Cal: startLineO2Cal,
    endLineO2Cal: endLineO2Cal,
    isFlat30: absSlopePerS === null ? null : absSlopePerS <= 0.0015,
    isSpan30s: fullSpanS >= 30,
  };
}

function buildCanvasCatalogItems_(ss) {
  const summarySheet = ss.getSheetByName(SUMMARY_SHEET_NAME);
  let summaryExists = false;
  let minRekapRow = null;
  let maxRekapRow = null;
  const items = [];
  const seenTabs = {};

  if (summarySheet && summarySheet.getLastRow() >= SUMMARY_DATA_START_ROW) {
    const h1 = String(summarySheet.getRange(SUMMARY_HEADER_ROW, 1).getValue() || '');
    const h2 = String(summarySheet.getRange(SUMMARY_HEADER_ROW, 2).getValue() || '');
    if (h1 === 'Pengujian ke-' && h2 === 'Nama Tab') {
      summaryExists = true;
      const lastRow = summarySheet.getLastRow();
      const numRows = lastRow - SUMMARY_HEADER_ROW;
      const hasLegacyEspN2 = String(summarySheet.getRange(SUMMARY_HEADER_ROW, 8).getValue() || '').trim() === 'N2 ESP32 (%)';
      const readCols = hasLegacyEspN2 ? 16 : SUMMARY_COL_COUNT;
      const off = hasLegacyEspN2 ? 1 : 0;
      const vals = summarySheet.getRange(SUMMARY_DATA_START_ROW, 1, numRows, readCols).getValues();
      for (let i = 0; i < vals.length; i++) {
        const r = vals[i];
        const tabName = String(r[1] || '').trim();
        if (!tabName) continue;
        const rekapRow = SUMMARY_DATA_START_ROW + i;
        if (minRekapRow === null) minRekapRow = rekapRow;
        maxRekapRow = rekapRow;
        seenTabs[tabName] = true;
        items.push({
          rekapRow: rekapRow,
          seq: Number(r[0]) || (items.length + 1),
          sheetName: tabName,
          startedWib: String(r[2] || '-'),
          hardwareId: String(r[3] || '-'),
          measurementId: String(r[4] || '-'),
          sampleCount: Number(r[5]) || 0,
          espStatus: String(r[6] || '-'),
          espN2: hasLegacyEspN2 && r[7] !== '-' && r[7] !== '' && !isNaN(Number(r[7])) ? Number(r[7]) : null,
          statusSheet: String(r[7 + off] || '-'),
          tLockS: r[8 + off] !== '-' && r[8 + off] !== '' && !isNaN(Number(r[8 + off])) ? Number(r[8 + off]) : null,
          n2Lock: r[9 + off] !== '-' && r[9 + off] !== '' && !isNaN(Number(r[9 + off])) ? Number(r[9 + off]) : null,
          deltaN2: r[10 + off] !== '-' && r[10 + off] !== '' && !isNaN(Number(r[10 + off])) ? Number(r[10 + off]) : null,
          resetCount: Number(r[11 + off]) || 0,
          gasLabel: String(r[12 + off] || '-'),
          tagDisplay: String(r[13 + off] || '-'),
          nfStatusLabel: String(r[14 + off] || '-'),
        });
      }
    }
  }

  // Sertakan tab uji yang mungkin belum terindeks di Rekap_Pengujian secara read-only
  const allSheets = ss.getSheets();
  for (let i = 0; i < allSheets.length; i++) {
    const sh = allSheets[i];
    const shName = sh.getName();
    if (seenTabs[shName]) continue;
    if (shName === TEMPLATE_SHEET_NAME || shName === MATRIX_SHEET_NAME || shName === SUMMARY_SHEET_NAME || shName === SOP_SUMMARY_SHEET_NAME || shName.charAt(0) === '_') continue;
    const rec = extractSheetRecording_(sh);
    if (!rec) continue;
    const rowArr = summarizeRecordingRow_(rec, items.length + 1);
    const virtualRow = summaryExists ? null : (SUMMARY_DATA_START_ROW + items.length);
    if (!summaryExists && virtualRow !== null) {
      if (minRekapRow === null) minRekapRow = virtualRow;
      maxRekapRow = virtualRow;
    }
    items.push({
      rekapRow: virtualRow,
      seq: Number(rowArr[0]) || (items.length + 1),
      sheetName: String(rowArr[1]),
      startedWib: String(rowArr[2] || '-'),
      hardwareId: String(rowArr[3] || '-'),
      measurementId: String(rowArr[4] || '-'),
      sampleCount: Number(rowArr[5]) || 0,
      espStatus: String(rowArr[6] || '-'),
      espN2: rec.esp_n2 !== null && rec.esp_n2 !== undefined && !isNaN(Number(rec.esp_n2)) ? Number(rec.esp_n2) : null,
      statusSheet: String(rowArr[7] || '-'),
      tLockS: rowArr[8] !== '-' && rowArr[8] !== '' && !isNaN(Number(rowArr[8])) ? Number(rowArr[8]) : null,
      n2Lock: rowArr[9] !== '-' && rowArr[9] !== '' && !isNaN(Number(rowArr[9])) ? Number(rowArr[9]) : null,
      deltaN2: rowArr[10] !== '-' && rowArr[10] !== '' && !isNaN(Number(rowArr[10])) ? Number(rowArr[10]) : null,
      resetCount: Number(rowArr[11]) || 0,
      gasLabel: String(rowArr[12] || '-'),
      tagDisplay: String(rowArr[13] || '-'),
      nfStatusLabel: String(rowArr[14] || '-'),
    });
  }

  let activeSheetName = '';
  let activeRow = null;
  try {
    const activeSh = ss.getActiveSheet();
    if (activeSh) {
      activeSheetName = activeSh.getName();
      const activeRange = activeSh.getActiveRange();
      if (activeRange && typeof activeRange.getRow === 'function') {
        activeRow = activeRange.getRow();
      }
    }
  } catch (e) {
    // Non-fatal pada konteks headless/trigger
  }

  let defaultItem = null;
  if ((activeSheetName === SUMMARY_SHEET_NAME || activeSheetName === SOP_SUMMARY_SHEET_NAME) && activeRow !== null && activeRow >= SUMMARY_DATA_START_ROW) {
    const nameCol = activeSheetName === SOP_SUMMARY_SHEET_NAME ? 3 : 2;
    let clickedTabName = '';
    try {
      clickedTabName = String(ss.getSheetByName(activeSheetName).getRange(activeRow, nameCol).getValue() || '').trim();
    } catch (e) {
      clickedTabName = '';
    }
    for (let i = 0; i < items.length; i++) {
      if (clickedTabName ? items[i].sheetName === clickedTabName : items[i].rekapRow === activeRow) {
        defaultItem = items[i];
        break;
      }
    }
  }
  if (!defaultItem && activeSheetName) {
    for (let i = 0; i < items.length; i++) {
      if (items[i].sheetName === activeSheetName) {
        defaultItem = items[i];
        break;
      }
    }
  }
  if (!defaultItem && items.length > 0) {
    defaultItem = items[0];
  }

  return {
    ok: true,
    summaryExists: summaryExists,
    minRekapRow: minRekapRow,
    maxRekapRow: maxRekapRow,
    activeSheetName: activeSheetName,
    activeRow: activeRow,
    defaultRekapRow: defaultItem ? defaultItem.rekapRow : null,
    defaultSheetName: defaultItem ? defaultItem.sheetName : null,
    items: items,
    presets: DEFAULT_TBD_PRESETS,
    defaultConfig: DEFAULT_CONFIG,
  };
}

function getCanvasTrialCatalog() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return buildCanvasCatalogItems_(ss);
}

function getCanvasTrialPayload(query) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const catalog = buildCanvasCatalogItems_(ss);
  const items = catalog.items || [];
  if (items.length === 0) {
    return { ok: false, message: 'Belum ada data pengujian valid (tab dengan kolom A..C terisi minimal 5 sampel).' };
  }

  let q = query;
  if (typeof q === 'number') {
    q = { rekapRow: q };
  } else if (typeof q === 'string') {
    const trimmed = q.trim();
    if (/^\d+$/.test(trimmed)) {
      q = { rekapRow: Number(trimmed) };
    } else {
      q = { sheetName: trimmed };
    }
  } else if (!q || typeof q !== 'object') {
    q = {};
  }

  let matched = null;
  if (q.sheetName) {
    const targetName = String(q.sheetName).trim();
    for (let i = 0; i < items.length; i++) {
      if (items[i].sheetName === targetName) {
        matched = items[i];
        break;
      }
    }
    if (!matched) {
      return { ok: false, message: 'Tab "' + targetName + '" tidak ditemukan atau belum memiliki >= 5 sampel valid.' };
    }
  } else if (q.rekapRow !== undefined && q.rekapRow !== null && q.rekapRow !== '') {
    const targetRow = Number(q.rekapRow);
    for (let i = 0; i < items.length; i++) {
      if (items[i].rekapRow === targetRow) {
        matched = items[i];
        break;
      }
    }
    if (!matched) {
      const rangeInfo = catalog.minRekapRow !== null
        ? ' (Baris Rekap tersedia: ' + catalog.minRekapRow + ' s.d. ' + catalog.maxRekapRow + ').'
        : ' (Indeks Rekap_Pengujian belum tersedia).';
      return {
        ok: false,
        message: 'Baris Rekap ' + targetRow + ' tidak ditemukan' + rangeInfo,
      };
    }
  } else if (q.seq !== undefined && q.seq !== null && q.seq !== '') {
    const targetSeq = Number(q.seq);
    for (let i = 0; i < items.length; i++) {
      if (items[i].seq === targetSeq) {
        matched = items[i];
        break;
      }
    }
    if (!matched) {
      return { ok: false, message: 'Pengujian ke-' + targetSeq + ' tidak ditemukan (total ' + items.length + ' tab).' };
    }
  } else {
    matched = items.find((it) => it.sheetName === catalog.defaultSheetName) || items[0];
  }

  const sh = ss.getSheetByName(matched.sheetName);
  const rec = extractSheetRecording_(sh);
  if (!rec) {
    return { ok: false, message: 'Tab "' + matched.sheetName + '" gagal diekstrak atau jumlah sampel < 5.' };
  }

  // Ambil pressure_mbar dari kolom S secara read-only bila tersedia
  let pressures = null;
  try {
    if (sh.getLastColumn() >= 19) {
      const pVals = sh.getRange(DATA_START_ROW, 19, rec.samples.length, 1).getValues();
      pressures = pVals.map((row) => (row[0] !== '' && row[0] !== null && !isNaN(Number(row[0])) ? Number(row[0]) : null));
    }
  } catch (e) {
    pressures = null;
  }

  const evalRes = evaluateStabilityWindow_(rec.samples, rec.sheet_config);
  const clsInfo = classifyRecording_(rec, evalRes);
  const tail30 = computeTail30Regression_(rec.samples, rec.calibration_factor);

  const validRows = evalRes.rows.filter((r) => r.win_range !== null);
  const nfTail = selectSteadyTailWindows_(validRows, 30);
  const summarizeStats = (arr) => {
    if (!arr.length) return { p95: null, max: null, median: null };
    const sorted = arr.slice().sort((a, b) => a - b);
    return {
      median: percentile_(sorted, 0.50),
      p95: percentile_(sorted, 0.95),
      max: sorted[sorted.length - 1],
    };
  };

  let tail25StartPos = 0;
  let tail25EndPos = rec.samples.length > 0 ? rec.samples.length - 1 : 0;
  const tailValid = selectSteadyTailWindows_(validRows, 25);
  if (tailValid.length > 0) {
    const startIdx = Number(tailValid[0].idx);
    const endIdx = Number(tailValid[tailValid.length - 1].idx);
    for (let i = 0; i < rec.samples.length; i++) {
      if (Number(rec.samples[i].idx) === startIdx) tail25StartPos = i;
      if (Number(rec.samples[i].idx) === endIdx) tail25EndPos = i;
    }
  }

  const compactSamples = rec.samples.map((s, idxPos) => {
    const o2Raw = Number(s.o2_raw);
    const o2Cal = o2Raw * rec.calibration_factor;
    const n2Inst = 100 - o2Cal - rec.other_gases_percent;
    return {
      idx: Number(s.idx),
      t_s: Number(s.t_s),
      o2_raw: o2Raw,
      o2_cal: o2Cal,
      n2_inst: n2Inst,
      pressure_mbar: pressures && pressures[idxPos] !== undefined ? pressures[idxPos] : null,
    };
  });

  return {
    ok: true,
    meta: matched,
    recording: {
      sheetName: rec.sheetName,
      hardware_id: rec.hardware_id,
      measurement_id: rec.measurement_id,
      started_at_wib: rec.started_at_wib,
      scenario_tag: rec.scenario_tag,
      env_notes: rec.env_notes,
      esp_status: rec.esp_status,
      esp_n2: rec.esp_n2,
      calibration_factor: rec.calibration_factor,
      other_gases_percent: rec.other_gases_percent,
      timeout_s: rec.timeout_s,
      sheet_config: rec.sheet_config,
      samples: compactSamples,
    },
    analysis: {
      evalSummary: {
        locked: evalRes.locked,
        lockInfo: evalRes.lockInfo,
        n2Ref: evalRes.n2Ref,
        valRef: evalRes.valRef,
        deltaN2: evalRes.deltaN2,
        resetCount: evalRes.resetCount,
        lastBlocker: evalRes.lastBlocker,
      },
      classification: {
        trialClass: clsInfo.trialClass,
        autoNegUnlocked: clsInfo.autoNegUnlocked,
        autoNegSwitch: clsInfo.autoNegSwitch,
        negSubtype: clsInfo.negSubtype,
        switchInfo: clsInfo.switchInfo,
        gasGroup: clsInfo.gasGroup,
        gasLabel: clsInfo.gasLabel,
        clampedZero: clsInfo.clampedZero,
        refLocked: clsInfo.refLocked,
        refO2Raw: clsInfo.refO2Raw,
        refO2Cal: clsInfo.refO2Cal,
        refN2: clsInfo.refN2,
        avgTailO2Raw: clsInfo.avgTailO2Raw,
        avgTailO2Cal: clsInfo.avgTailO2Cal,
        tailSlopeAbs: clsInfo.tailSlopeAbs,
        spanS: clsInfo.spanS,
        nfEligible: clsInfo.nfEligible,
        nfStatusLabel: clsInfo.nfStatusLabel,
      },
      tail30: tail30,
      tail25: {
        startSamplePos: tail25StartPos,
        endSamplePos: tail25EndPos,
        count: Math.min(25, validRows.length),
        n2Ref: evalRes.n2Ref,
        o2RefCal: evalRes.valRef,
      },
      nfStats: {
        sampleCount: nfTail.length,
        range: summarizeStats(nfTail.map((r) => r.win_range)),
        stddev: summarizeStats(nfTail.map((r) => r.win_stddev)),
        slope: summarizeStats(nfTail.map((r) => r.win_abs_slope)),
        stepQuantizationO2Cal: 0.01 * rec.calibration_factor,
      },
    },
  };
}

function showCanvasAnimationStudio() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const catalog = buildCanvasCatalogItems_(ss);
  if (!catalog.items || catalog.items.length === 0) {
    throw new Error('Belum ada tab uji valid (>= 5 sampel di kolom A–C) untuk dianimasikan.');
  }
  const initialQuery = catalog.defaultRekapRow !== null
    ? { rekapRow: catalog.defaultRekapRow }
    : { sheetName: catalog.defaultSheetName };
  const initialPayload = getCanvasTrialPayload(initialQuery);
  const html = buildCanvasStudioHtml_(catalog, initialPayload);
  const out = HtmlService.createHtmlOutput(html)
    .setWidth(1220)
    .setHeight(750);
  SpreadsheetApp.getUi().showModalDialog(out, '🎬 Studio Animasi Canvas TBD — Pembacaan Real-Time Sheet (Read-Only)');
}

function buildCanvasStudioHtml_(catalog, initialPayload) {
  const bootJson = safeJsonForHtml_({
    catalog: catalog,
    initialPayload: initialPayload,
  });

  const lines = [
    '<!DOCTYPE html>',
    '<html lang="id">',
    '<head>',
    '<meta charset="utf-8">',
    '<style>',
    '  :root{--bg:#0b1120;--panel:#111827;--card:#1e293b;--border:#334155;--text:#e2e8f0;--muted:#94a3b8;--cyan:#38bdf8;--emerald:#34d399;--amber:#fbbf24;--rose:#fb7185;--violet:#a78bfa;}',
    '  *{box-sizing:border-box;margin:0;padding:0;}',
    '  body{font-family:"Segoe UI",Roboto,Arial,sans-serif;background:var(--bg);color:var(--text);font-size:12px;line-height:1.4;overflow-y:auto;overflow-x:hidden;min-height:100vh;display:block;padding-bottom:16px;}',
    '  .topbar{display:flex;flex-wrap:wrap;gap:7px;align-items:center;padding:8px 12px;background:#0f172a;border-bottom:1px solid var(--border);}',
    '  .brand{font-weight:700;color:#fff;font-size:13px;display:flex;align-items:center;gap:6px;margin-right:4px;}',
    '  .ro-pill{font-size:10px;background:#064e3b;color:#6ee7b7;border:1px solid #059669;border-radius:999px;padding:1px 7px;font-weight:600;}',
    '  .grp{display:flex;align-items:center;gap:4px;background:var(--panel);border:1px solid var(--border);border-radius:7px;padding:3px 6px;}',
    '  .grp label{font-size:11px;color:var(--muted);white-space:nowrap;}',
    '  input[type="number"],select,input[type="text"]{background:#0b1120;color:#fff;border:1px solid #475569;border-radius:5px;padding:3px 6px;font-size:11.5px;outline:none;}',
    '  input[type="number"]:focus,select:focus,input[type="text"]:focus{border-color:var(--cyan);}',
    '  #inpRow{width:64px;text-align:center;font-weight:700;}',
    '  #selTrial{max-width:280px;}',
    '  #selPreset{max-width:190px;}',
    '  .btn{background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:5px;padding:3px 8px;font-size:11px;font-weight:600;cursor:pointer;transition:all .15s;white-space:nowrap;}',
    '  .btn:hover{background:#334155;border-color:#64748b;}',
    '  .btn.primary{background:#0284c7;border-color:#38bdf8;color:#fff;}',
    '  .btn.primary:hover{background:#0369a1;}',
    '  .btn.active{background:#0f766e;border-color:#2dd4bf;color:#fff;}',
    '  .filterbar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 12px;background:#0b1325;border-bottom:1px solid #1e293b;flex-wrap:wrap;}',
    '  .pills{display:flex;flex-wrap:wrap;gap:5px;align-items:center;}',
    '  .pill{background:#111827;color:#cbd5e1;border:1px solid #334155;border-radius:999px;padding:3px 9px;font-size:11px;cursor:pointer;font-weight:600;transition:all .15s;}',
    '  .pill:hover{border-color:#64748b;color:#fff;}',
    '  .pill.active{background:#0369a1;border-color:#38bdf8;color:#fff;box-shadow:0 0 0 1px rgba(56,189,248,.3);}',
    '  .fpill.active{background:#312e81;border-color:#818cf8;color:#fff;}',
    '  .err-banner{display:none;background:#450a0a;border-bottom:1px solid #dc2626;color:#fecaca;padding:5px 12px;font-size:11.5px;justify-content:space-between;align-items:center;}',
    '  .main-stack{display:flex;flex-direction:column;gap:8px;padding:8px 12px 14px;}',
    '  .id-strip{display:flex;flex-wrap:wrap;gap:6px;align-items:center;background:var(--panel);border:1px solid #1e293b;border-radius:8px;padding:6px 10px;font-size:11px;}',
    '  .badge{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:5px;font-weight:700;font-size:10.5px;}',
    '  .b-ok{background:#064e3b;color:#6ee7b7;border:1px solid #059669;}',
    '  .b-warn{background:#451a03;color:#fcd34d;border:1px solid #d97706;}',
    '  .b-bad{background:#4c0519;color:#fda4af;border:1px solid #e11d48;}',
    '  .b-info{background:#172554;color:#93c5fd;border:1px solid #2563eb;}',
    '  .b-mut{background:#1e293b;color:#cbd5e1;border:1px solid #475569;}',
    '  .top-cards{display:grid;grid-template-columns:310px 1fr 270px;gap:8px;align-items:stretch;}',
    '  @media (max-width:940px){.top-cards{grid-template-columns:1fr;}}',
    '  .card{background:var(--panel);border:1px solid #1e293b;border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;min-width:0;}',
    '  .card-h{font-size:11px;font-weight:700;color:#93c5fd;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0;}',
    '  #conceptBox{max-height:215px;overflow-y:auto;padding-right:3px;}',
    '  .timer-row{display:grid;grid-template-columns:108px 1fr;gap:8px;align-items:center;}',
    '  #cvTimer{width:108px;height:108px;display:block;}',
    '  .kv-grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;}',
    '  .kv{background:#0b1120;border:1px solid #1e293b;border-radius:5px;padding:3px 6px;}',
    '  .kv .k{font-size:9.5px;color:var(--muted);}',
    '  .kv .v{font-size:11.5px;font-weight:700;color:#f8fafc;font-variant-numeric:tabular-nums;}',
    '  .concept{border-left:3px solid #38bdf8;padding-left:7px;margin-bottom:7px;font-size:11px;color:#cbd5e1;}',
    '  .concept:last-child{margin-bottom:0;}',
    '  .concept b{color:#fff;}',
    '  .concept.ok{border-left-color:#34d399;}',
    '  .concept.warn{border-left-color:#fbbf24;}',
    '  .concept.bad{border-left-color:#fb7185;}',
    '  .check-list{list-style:none;display:flex;flex-direction:column;gap:3px;margin-top:4px;}',
    '  .check-list li{font-size:10.8px;color:#cbd5e1;}',
    '  .delta-table{width:100%;border-collapse:collapse;font-size:10.5px;margin-top:2px;}',
    '  .delta-table th,.delta-table td{border-bottom:1px solid #1e293b;padding:4px 4px;text-align:left;}',
    '  .delta-table th{color:#94a3b8;font-weight:600;}',
    '  .curve-section{display:flex;flex-direction:column;gap:6px;background:var(--panel);border:1px solid #1e293b;border-radius:10px;padding:8px 10px;}',
    '  .curve-header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:2px 4px;}',
    '  .cv-legend{display:flex;flex-wrap:wrap;gap:12px;align-items:center;font-size:11px;color:#cbd5e1;}',
    '  .curve-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center;}',
    '  .canvas-wrap{width:100%;height:560px;position:relative;background:#070d19;border:1px solid #1e293b;border-radius:9px;overflow:hidden;transition:height .18s ease;}',
    '  .canvas-wrap.tall{height:720px;}',
    '  #cvMain{width:100%;height:100%;display:block;cursor:crosshair;}',
    '  .cv-tooltip{position:absolute;display:none;pointer-events:none;background:rgba(15,23,42,.95);border:1px solid #38bdf8;border-radius:7px;padding:6px 8px;font-size:10.5px;color:#f8fafc;box-shadow:0 6px 18px rgba(0,0,0,.45);z-index:20;min-width:175px;}',
    '  .transport{display:flex;flex-wrap:wrap;align-items:center;gap:7px;background:#0b1120;border:1px solid #1e293b;border-radius:8px;padding:6px 9px;}',
    '  .scrubber-box{flex:1;min-width:220px;display:flex;flex-direction:column;gap:2px;}',
    '  #rngFrame{width:100%;accent-color:#38bdf8;cursor:pointer;}',
    '  #cvMarks{width:100%;height:8px;display:block;}',
    '  .loading{position:absolute;inset:0;background:rgba(7,13,25,.72);display:none;align-items:center;justify-content:center;color:#38bdf8;font-weight:700;font-size:13px;z-index:30;}',
    '</style>',
    '</head>',
    '<body>',
    '  <div class="topbar">',
    '    <div class="brand">🎬 Studio Animasi Canvas TBD <span class="ro-pill">100% READ-ONLY</span></div>',
    '    <div class="grp">',
    '      <label for="inpRow">Baris Rekap:</label>',
    '      <button class="btn" id="btnPrev" title="Baris sebelumnya">◀</button>',
    '      <input type="number" id="inpRow" min="13" step="1" placeholder="mis. 347">',
    '      <button class="btn" id="btnNext" title="Baris sesudahnya">▶</button>',
    '      <button class="btn primary" id="btnLoadRow">Muat</button>',
    '    </div>',
    '    <div class="grp">',
    '      <label for="selTrial">Tab:</label>',
    '      <select id="selTrial"></select>',
    '    </div>',
    '    <div class="grp">',
    '      <label for="selPreset">Simulasi:</label>',
    '      <select id="selPreset"></select>',
    '    </div>',
    '    <div class="grp">',
    '      <label for="selMode">Mode:</label>',
    '      <select id="selMode">',
    '        <option value="auto">Otomatis (Ikuti Tag)</option>',
    '        <option value="measurement">Measurement (o2_cal)</option>',
    '        <option value="auto_calibration">Auto-Cal (o2_raw)</option>',
    '      </select>',
    '    </div>',
    '    <button class="btn" id="btnJumpCurve" title="Gulir langsung ke kurva besar di bawah">⬇ Kurva Full</button>',
    '  </div>',
    '  <div class="filterbar">',
    '    <div class="pills" id="focusPills">',
    '      <button class="pill active" data-focus="all">🎯 Semua</button>',
    '      <button class="pill" data-focus="tunak">📏 Tunak &amp; Ekor</button>',
    '      <button class="pill" data-focus="delta">⚖️ |N2 Lock − Tunak|</button>',
    '      <button class="pill" data-focus="nf">📊 MASUK NF &amp; Noise Floor</button>',
    '      <button class="pill" data-focus="reset">🔄 Reset Timer</button>',
    '      <button class="pill" data-focus="clamp">🧱 Ekor Datar 0%</button>',
    '      <button class="pill" data-focus="neg">🚫 POS / CAL / NEG &amp; Switch</button>',
    '    </div>',
    '    <div class="pills" id="filterCatalog">',
    '      <span style="color:#94a3b8;font-size:10.5px;">Filter Daftar:</span>',
    '      <button class="pill fpill active" data-filter="ALL">Semua</button>',
    '      <button class="pill fpill" data-filter="NF_OK">MASUK NF</button>',
    '      <button class="pill fpill" data-filter="SHORT">Ekor &lt;30s</button>',
    '      <button class="pill fpill" data-filter="UNFLAT">Belum Datar</button>',
    '      <button class="pill fpill" data-filter="CLAMP0">Ekor 0%</button>',
    '      <button class="pill fpill" data-filter="NEG">NEG/Switch</button>',
    '      <button class="pill fpill" data-filter="UNLOCKED">Belum Lock</button>',
    '    </div>',
    '  </div>',
    '  <div class="err-banner" id="errBanner"><span id="errText"></span><button class="btn" onclick="document.getElementById(\'errBanner\').style.display=\'none\'">Tutup</button></div>',
    '  <div class="main-stack">',
    '    <div class="id-strip" id="idStrip">Memuat metadata baris...</div>',
    '    <div class="top-cards">',
    '      <div class="card">',
    '        <div class="card-h"><span>⏱️ Stopwatch &amp; Pembacaan Saat Ini</span><span id="frameLabel" style="color:#38bdf8;">0 / 0</span></div>',
    '        <div class="timer-row">',
    '          <canvas id="cvTimer"></canvas>',
    '          <div class="kv-grid">',
    '            <div class="kv"><div class="k">Waktu / idx</div><div class="v" id="kvTime">-</div></div>',
    '            <div class="kv"><div class="k">O2 Eval / N2</div><div class="v" id="kvGas">-</div></div>',
    '            <div class="kv"><div class="k">Range (≤B3)</div><div class="v" id="kvRange">-</div></div>',
    '            <div class="kv"><div class="k">Stddev (≤B4)</div><div class="v" id="kvStd">-</div></div>',
    '            <div class="kv"><div class="k">|Slope| (≤B5)</div><div class="v" id="kvSlope">-</div></div>',
    '            <div class="kv"><div class="k">Reset / Block</div><div class="v" id="kvReset">-</div></div>',
    '          </div>',
    '        </div>',
    '      </div>',
    '      <div class="card">',
    '        <div class="card-h"><span>📘 Penjelasan Data Baris Ini</span><span id="cardScope" style="color:#94a3b8;font-size:10px;">Live Sheet</span></div>',
    '        <div id="conceptBox"></div>',
    '      </div>',
    '      <div class="card">',
    '        <div class="card-h"><span>⚖️ Perbandingan Asli vs Simulasi Preset</span></div>',
    '        <div id="compareBox"></div>',
    '      </div>',
    '    </div>',
    '    <section class="curve-section" id="curveSection">',
    '      <div class="curve-header">',
    '        <div class="cv-legend" id="cvLegend"></div>',
    '        <div class="curve-actions">',
    '          <button class="btn" id="btnAxis">Sumbu: O2%</button>',
    '          <button class="btn" id="btnZoom">Skala: Auto</button>',
    '          <button class="btn" id="btnHeight" title="Ubah tinggi area kurva">Tinggi: 560px</button>',
    '        </div>',
    '      </div>',
    '      <div class="canvas-wrap" id="cvWrap">',
    '        <canvas id="cvMain"></canvas>',
    '        <div class="cv-tooltip" id="cvTip"></div>',
    '        <div class="loading" id="cvLoading">⏳ Mengambil data asli tab uji dari Spreadsheet...</div>',
    '      </div>',
    '      <div class="transport">',
    '        <button class="btn" id="btnFirst">⏮</button>',
    '        <button class="btn" id="btnStepBack">◀ -1</button>',
    '        <button class="btn primary" id="btnPlay">▶ Putar</button>',
    '        <button class="btn" id="btnStepFwd">+1 ▶</button>',
    '        <button class="btn" id="btnLast">⏭</button>',
    '        <button class="btn" id="btnJumpLock" title="Lompat ke titik LOCK atau Reset terakhir">🎯 LOCK</button>',
    '        <div class="scrubber-box">',
    '          <input type="range" id="rngFrame" min="0" max="10" value="0">',
    '          <canvas id="cvMarks"></canvas>',
    '        </div>',
    '        <select id="selSpeed" title="Kecepatan animasi">',
    '          <option value="0.5">0.5x</option>',
    '          <option value="1" selected>1x (Real)</option>',
    '          <option value="2">2x</option>',
    '          <option value="5">5x</option>',
    '          <option value="10">10x</option>',
    '        </select>',
    '      </div>',
    '    </section>',
    '  </div>',
    '<script>',
    'const BOOT = ' + bootJson + ';',
    'const STATE = {',
    '  catalog: BOOT.catalog || { items: [], presets: [] },',
    '  filteredItems: [],',
    '  payload: null,',
    '  evalBase: null,',
    '  evalActive: null,',
    '  presetCode: "ASLI",',
    '  evalModeOverride: "auto",',
    '  focusMode: "all",',
    '  filterType: "ALL",',
    '  yAxis: "o2",',
    '  zoomMode: "auto",',
    '  tallCanvas: false,',
    '  frameIdx: 0,',
    '  playing: false,',
    '  speed: 1,',
    '  lastRafMs: 0,',
    '  accMs: 0,',
    '  hoverPos: null,',
    '  cache: {}',
    '};',
    '',
    'function fmt(v, dec) {',
    '  if (v === null || v === undefined || isNaN(Number(v))) return "-";',
    '  return Number(v).toFixed(dec === undefined ? 2 : dec).replace(".", ",");',
    '}',
    '',
    'function esc(s) {',
    '  return String(s === null || s === undefined ? "" : s)',
    '    .replace(/&/g, "&amp;")',
    '    .replace(/</g, "&lt;")',
    '    .replace(/>/g, "&gt;")',
    '    .replace(/"/g, "&quot;");',
    '}',
    '',
    'function clampWindowN(n) {',
    '  const v = Math.round(Number(n) || 10);',
    '  return v < 5 ? 5 : (v > 30 ? 30 : v);',
    '}',
    '',
    'function evaluateStabilityClient(samples, cfg) {',
    '  const N = clampWindowN(cfg.window_samples);',
    '  const mode = cfg.mode === "auto_calibration" ? "auto_calibration" : "measurement";',
    '  const minStableMs = Number(cfg.min_stable_duration_ms) || 10000;',
    '  const maxRange = Number(cfg.max_range_percent);',
    '  const maxStd = Number(cfg.max_stddev_percent);',
    '  const maxSlope = Number(cfg.max_abs_slope_percent_per_s);',
    '  const factor = Number(cfg.calibration_factor) || 1.0;',
    '  const otherGases = Number(cfg.other_gases_percent) || 0.0;',
    '  const timeoutS = Number(cfg.timeout_s) || 120;',
    '',
    '  const ring = [];',
    '  let criteriaActive = false;',
    '  let criteriaStartedS = 0;',
    '  let resetCount = 0;',
    '  let lockedRow = null;',
    '  let lastBlocker = "-";',
    '  const validWinN2 = [];',
    '  const rows = [];',
    '  const resetEvents = [];',
    '',
    '  for (let i = 0; i < samples.length; i++) {',
    '    const s = samples[i];',
    '    const tS = Number(s.t_s);',
    '    const o2Raw = Number(s.o2_raw);',
    '    const o2Cal = o2Raw * factor;',
    '    const evalVal = mode === "auto_calibration" ? o2Raw : o2Cal;',
    '    ring.push({ tS: tS, o2Raw: o2Raw, o2Cal: o2Cal, val: evalVal });',
    '    if (ring.length > N) ring.shift();',
    '',
    '    const full = ring.length === N;',
    '    let winMean = null, winRange = null, winStd = null, winSlope = null, winAbsSlope = null;',
    '    let passRange = false, passStd = false, passSlope = false, criteria = false;',
    '    let stableMs = 0, n2Win = null;',
    '',
    '    if (full) {',
    '      const originS = ring[0].tS;',
    '      let minV = Infinity, maxV = -Infinity, sumY = 0, sumX = 0;',
    '      for (let j = 0; j < N; j++) {',
    '        const y = ring[j].val;',
    '        const x = ring[j].tS - originS;',
    '        if (y < minV) minV = y;',
    '        if (y > maxV) maxV = y;',
    '        sumY += y;',
    '        sumX += x;',
    '      }',
    '      const meanY = sumY / N;',
    '      const meanX = sumX / N;',
    '      let variance = 0, num = 0, den = 0;',
    '      for (let j = 0; j < N; j++) {',
    '        const dy = ring[j].val - meanY;',
    '        const dx = (ring[j].tS - originS) - meanX;',
    '        variance += dy * dy;',
    '        num += dx * dy;',
    '        den += dx * dx;',
    '      }',
    '      winMean = meanY;',
    '      winRange = maxV - minV;',
    '      winStd = Math.sqrt(variance / N);',
    '      winSlope = den > 0 ? num / den : 0;',
    '      winAbsSlope = Math.abs(winSlope);',
    '      passRange = winRange <= maxRange;',
    '      passStd = winStd <= maxStd;',
    '      passSlope = winAbsSlope <= maxSlope;',
    '      criteria = passRange && passStd && passSlope;',
    '',
    '      if (!criteria) {',
    '        const failed = [];',
    '        if (!passRange) failed.push("Range");',
    '        if (!passStd) failed.push("Stddev");',
    '        if (!passSlope) failed.push("Slope");',
    '        lastBlocker = failed.join("+");',
    '        if (criteriaActive && !lockedRow) {',
    '          resetCount++;',
    '          const prevMs = rows.length ? rows[rows.length - 1].stable_ms : 0;',
    '          resetEvents.push({',
    '            pos: i, idx: Number(s.idx || i + 1), t_s: tS,',
    '            resetNum: resetCount, prevStableMs: prevMs, blocker: lastBlocker,',
    '            range: winRange, stddev: winStd, absSlope: winAbsSlope',
    '          });',
    '        }',
    '        criteriaActive = false;',
    '        criteriaStartedS = 0;',
    '        stableMs = 0;',
    '      } else {',
    '        if (!criteriaActive) {',
    '          criteriaActive = true;',
    '          criteriaStartedS = tS;',
    '          stableMs = 0;',
    '        } else {',
    '          stableMs = Math.round((tS - criteriaStartedS) * 1000);',
    '        }',
    '      }',
    '',
    '      n2Win = 100 - (mode === "auto_calibration" ? winMean * factor : winMean) - otherGases;',
    '      validWinN2.push({ pos: i, tS: tS, n2: n2Win, winMeanVal: winMean, winRange: winRange, winStd: winStd, winAbsSlope: winAbsSlope });',
    '      if (!lockedRow && criteria && stableMs >= minStableMs && tS <= timeoutS) {',
    '        const candK = mode === "auto_calibration" && winMean > 0 ? 20.95 / winMean : null;',
    '        lockedRow = {',
    '          pos: i, idx: Number(s.idx || i + 1), tS: tS, n2Lock: n2Win,',
    '          o2CalMean: mode === "auto_calibration" ? winMean * factor : winMean,',
    '          o2RawMean: mode === "auto_calibration" ? winMean : (factor > 0 ? winMean / factor : winMean),',
    '          stableMs: stableMs, resetCountBeforeLock: resetCount, lastBlockerBeforeLock: lastBlocker,',
    '          autoCalFactor: candK',
    '        };',
    '      }',
    '    }',
    '',
    '    rows.push({',
    '      pos: i, idx: Number(s.idx || i + 1), t_s: tS, o2_raw: o2Raw, o2_cal: o2Cal,',
    '      eval_val: evalVal, n2_inst: 100 - o2Cal - otherGases,',
    '      win_mean: winMean, win_mean_cal: mode === "auto_calibration" && winMean !== null ? winMean * factor : winMean,',
    '      win_range: winRange, win_stddev: winStd, win_slope: winSlope, win_abs_slope: winAbsSlope,',
    '      pass_range: passRange, pass_stddev: passStd, pass_slope: passSlope, win_pass: criteria,',
    '      stable_ms: stableMs, n2_window: n2Win, blocker: full && !criteria ? lastBlocker : "-",',
    '      pressure_mbar: s.pressure_mbar',
    '    });',
    '  }',
    '',
    '  const startCap = Math.max(0, validWinN2.length - 25);',
    '  const minKeep = Math.min(5, validWinN2.length);',
    '  let calmStart = validWinN2.length;',
    '  for (let k = validWinN2.length - 1; k >= startCap; k--) {',
    '    const r = validWinN2[k];',
    '    const isCalm = r.winRange <= 0.08 && r.winAbsSlope <= 0.008;',
    '    if (isCalm) { calmStart = k; }',
    '    else if (validWinN2.length - 1 - k >= minKeep) { break; }',
    '  }',
    '  const effectiveStart = Math.max(startCap, Math.min(calmStart, validWinN2.length - minKeep));',
    '  const calmTailCount = validWinN2.length - effectiveStart;',
    '  let n2Ref = null, valRef = null;',
    '  if (calmTailCount > 0) {',
    '    let sN = 0, sV = 0;',
    '    for (let k = effectiveStart; k < validWinN2.length; k++) {',
    '      sN += validWinN2[k].n2;',
    '      sV += validWinN2[k].winMeanVal;',
    '    }',
    '    n2Ref = sN / calmTailCount;',
    '    valRef = sV / calmTailCount;',
    '  }',
    '  const calRef = valRef !== null ? (mode === "auto_calibration" ? valRef * factor : valRef) : null;',
    '',
    '  return {',
    '    cfg: Object.assign({}, cfg, { window_samples: N, mode: mode, min_stable_duration_ms: minStableMs, max_range_percent: maxRange, max_stddev_percent: maxStd, max_abs_slope_percent_per_s: maxSlope }),',
    '    locked: Boolean(lockedRow),',
    '    lockInfo: lockedRow,',
    '    n2Ref: n2Ref,',
    '    valRef: valRef,',
    '    o2RefCal: calRef,',
    '    deltaN2: lockedRow && n2Ref !== null ? Math.abs(lockedRow.n2Lock - n2Ref) : null,',
    '    resetCount: lockedRow ? lockedRow.resetCountBeforeLock : resetCount,',
    '    allResetEvents: resetEvents,',
    '    lastBlocker: lockedRow ? lockedRow.lastBlockerBeforeLock : lastBlocker,',
    '    rows: rows',
    '  };',
    '}',
    '',
    'function getActiveConfig() {',
    '  const rec = STATE.payload.recording;',
    '  const cls = STATE.payload.analysis.classification;',
    '  let cfg = Object.assign({}, rec.sheet_config);',
    '  if (STATE.presetCode !== "ASLI") {',
    '    const presets = STATE.catalog.presets || [];',
    '    for (let i = 0; i < presets.length; i++) {',
    '      if (presets[i].code === STATE.presetCode) {',
    '        cfg.window_samples = presets[i].window_samples;',
    '        cfg.min_stable_duration_ms = presets[i].min_stable_duration_ms;',
    '        cfg.max_range_percent = presets[i].max_range_percent;',
    '        cfg.max_stddev_percent = presets[i].max_stddev_percent;',
    '        cfg.max_abs_slope_percent_per_s = presets[i].max_abs_slope_percent_per_s;',
    '        break;',
    '      }',
    '    }',
    '  }',
    '  let mode = "measurement";',
    '  if (STATE.evalModeOverride === "auto") {',
    '    mode = cls.trialClass === "CAL" ? "auto_calibration" : "measurement";',
    '  } else {',
    '    mode = STATE.evalModeOverride;',
    '  }',
    '  cfg.mode = mode;',
    '  cfg.calibration_factor = rec.calibration_factor;',
    '  cfg.other_gases_percent = rec.other_gases_percent;',
    '  cfg.timeout_s = rec.timeout_s;',
    '  return cfg;',
    '}',
    '',
    'function recomputeActiveEval(preserveFrame) {',
    '  if (!STATE.payload || !STATE.payload.ok) return;',
    '  const rec = STATE.payload.recording;',
    '  const cls = STATE.payload.analysis.classification;',
    '  const baseCfg = Object.assign({}, rec.sheet_config, {',
    '    mode: cls.trialClass === "CAL" ? "auto_calibration" : "measurement",',
    '    calibration_factor: rec.calibration_factor,',
    '    other_gases_percent: rec.other_gases_percent,',
    '    timeout_s: rec.timeout_s',
    '  });',
    '  STATE.evalBase = evaluateStabilityClient(rec.samples, baseCfg);',
    '  STATE.evalActive = evaluateStabilityClient(rec.samples, getActiveConfig());',
    '  const slider = document.getElementById("rngFrame");',
    '  slider.max = String(Math.max(0, STATE.evalActive.rows.length - 1));',
    '  if (!preserveFrame) {',
    '    STATE.frameIdx = Math.max(0, STATE.evalActive.rows.length - 1);',
    '  } else if (STATE.frameIdx >= STATE.evalActive.rows.length) {',
    '    STATE.frameIdx = Math.max(0, STATE.evalActive.rows.length - 1);',
    '  }',
    '  slider.value = String(STATE.frameIdx);',
    '  renderAll();',
    '}',
    '',
    'function populatePresetDropdown() {',
    '  const sel = document.getElementById("selPreset");',
    '  sel.innerHTML = "";',
    '  const opt0 = document.createElement("option");',
    '  opt0.value = "ASLI";',
    '  opt0.textContent = "Tab Asli (B1..B5 Sheet)";',
    '  sel.appendChild(opt0);',
    '  const presets = STATE.catalog.presets || [];',
    '  for (let i = 0; i < presets.length; i++) {',
    '    const p = presets[i];',
    '    const o = document.createElement("option");',
    '    o.value = p.code;',
    '    o.textContent = p.code + " — " + p.label;',
    '    sel.appendChild(o);',
    '  }',
    '}',
    '',
    'function matchesFilter(item, filterType) {',
    '  const nf = String(item.nfStatusLabel || "");',
    '  const st = String(item.statusSheet || "");',
    '  const tag = String(item.tagDisplay || "");',
    '  if (filterType === "ALL") return true;',
    '  if (filterType === "NF_OK") return nf === "MASUK NF";',
    '  if (filterType === "SHORT") return nf.indexOf("Ekor Pendek") >= 0;',
    '  if (filterType === "UNFLAT") return nf.indexOf("Belum Datar") >= 0;',
    '  if (filterType === "CLAMP0") return nf.indexOf("Ekor Datar 0%") >= 0;',
    '  if (filterType === "NEG") return tag.indexOf("NEG") === 0 || nf.indexOf("Kontrol Negatif") >= 0;',
    '  if (filterType === "UNLOCKED") return st.indexOf("TIMEOUT") >= 0 || st.indexOf("GAGAL") >= 0;',
    '  return true;',
    '}',
    '',
    'function populateTrialSelect() {',
    '  const items = STATE.catalog.items || [];',
    '  STATE.filteredItems = items.filter((it) => matchesFilter(it, STATE.filterType));',
    '  const sel = document.getElementById("selTrial");',
    '  sel.innerHTML = "";',
    '  const list = STATE.filteredItems.length ? STATE.filteredItems : items;',
    '  for (let i = 0; i < list.length; i++) {',
    '    const it = list[i];',
    '    const o = document.createElement("option");',
    '    o.value = it.sheetName;',
    '    const rLabel = it.rekapRow ? ("Baris " + it.rekapRow) : ("#" + it.seq);',
    '    o.textContent = rLabel + " | " + it.sheetName + " | " + it.nfStatusLabel;',
    '    sel.appendChild(o);',
    '  }',
    '  if (STATE.payload && STATE.payload.meta) {',
    '    sel.value = STATE.payload.meta.sheetName;',
    '    document.getElementById("inpRow").value = STATE.payload.meta.rekapRow || "";',
    '  }',
    '}',
    '',
    'function showErr(msg) {',
    '  const el = document.getElementById("errBanner");',
    '  document.getElementById("errText").textContent = msg;',
    '  el.style.display = "flex";',
    '}',
    '',
    'function applyPayload(payload) {',
    '  document.getElementById("cvLoading").style.display = "none";',
    '  if (!payload || !payload.ok) {',
    '    showErr((payload && payload.message) || "Gagal memuat baris pengujian.");',
    '    return;',
    '  }',
    '  document.getElementById("errBanner").style.display = "none";',
    '  STATE.payload = payload;',
    '  STATE.cache[payload.meta.sheetName] = payload;',
    '  document.getElementById("inpRow").value = payload.meta.rekapRow || "";',
    '  const sel = document.getElementById("selTrial");',
    '  if (sel.querySelector(\'option[value="\' + payload.meta.sheetName.replace(/"/g, "") + \'"]\')) {',
    '    sel.value = payload.meta.sheetName;',
    '  }',
    '  STATE.playing = false;',
    '  document.getElementById("btnPlay").textContent = "▶ Putar";',
    '  recomputeActiveEval(false);',
    '}',
    '',
    'function requestPayload(query) {',
    '  if (query && query.sheetName && STATE.cache[query.sheetName]) {',
    '    applyPayload(STATE.cache[query.sheetName]);',
    '    return;',
    '  }',
    '  document.getElementById("cvLoading").style.display = "flex";',
    '  google.script.run',
    '    .withSuccessHandler(applyPayload)',
    '    .withFailureHandler(function(err) {',
    '      document.getElementById("cvLoading").style.display = "none";',
    '      showErr(err && err.message ? err.message : String(err));',
    '    })',
    '    .getCanvasTrialPayload(query);',
    '}',
    '',
    'function navigateDelta(step) {',
    '  const list = STATE.filteredItems.length ? STATE.filteredItems : (STATE.catalog.items || []);',
    '  if (!list.length || !STATE.payload) return;',
    '  const cur = STATE.payload.meta.sheetName;',
    '  let pos = 0;',
    '  for (let i = 0; i < list.length; i++) {',
    '    if (list[i].sheetName === cur) { pos = i; break; }',
    '  }',
    '  const nextPos = Math.max(0, Math.min(list.length - 1, pos + step));',
    '  if (nextPos !== pos) requestPayload({ sheetName: list[nextPos].sheetName });',
    '}',
    '',
    'function renderIdStrip() {',
    '  const m = STATE.payload.meta;',
    '  const rec = STATE.payload.recording;',
    '  const cls = STATE.payload.analysis.classification;',
    '  const ev = STATE.evalActive;',
    '  const nfCls = cls.nfStatusLabel === "MASUK NF" ? "b-ok" : (cls.nfEligible ? "b-warn" : (cls.trialClass === "NEG" ? "b-bad" : "b-info"));',
    '  const lockCls = ev.locked ? "b-ok" : "b-bad";',
    '  const clsBadge = cls.trialClass === "NEG" ? "b-bad" : (cls.trialClass === "CAL" ? "b-info" : "b-ok");',
    '  document.getElementById("idStrip").innerHTML =',
    '    \'<span class="badge b-mut">Baris \' + (m.rekapRow || "-") + \' · #\' + m.seq + \'</span>\' +',
    '    \'<span class="badge b-info">\' + esc(rec.sheetName) + \'</span>\' +',
    '    \'<span class="badge \' + clsBadge + \'">\' + esc(m.tagDisplay || cls.trialClass) + \'</span>\' +',
    '    \'<span class="badge \' + lockCls + \'">\' + (ev.locked ? ("LOCK " + fmt(ev.lockInfo.tS, 2) + "s · N2 " + fmt(ev.lockInfo.n2Lock, 4) + "%") : "[Belum Lock]") + \'</span>\' +',
    '    \'<span class="badge \' + nfCls + \'">\' + esc(cls.nfStatusLabel) + \'</span>\' +',
    '    \'<span style="color:#94a3b8;">\' + esc(cls.gasLabel) + \' · Faktor k=\' + fmt(rec.calibration_factor, 4) + \' · \' + rec.samples.length + \' sampel</span>\';',
    '}',
    '',
    'function renderConceptCards() {',
    '  const p = STATE.payload;',
    '  const cls = p.analysis.classification;',
    '  const tail30 = p.analysis.tail30;',
    '  const nfStats = p.analysis.nfStats;',
    '  const ev = STATE.evalActive;',
    '  const base = STATE.evalBase;',
    '  const focus = STATE.focusMode;',
    '  const cards = [];',
    '',
    '  // 1. Tunak, Ekor & |N2 Lock − Tunak|',
    '  const dVal = ev.deltaN2;',
    '  const dOk = dVal !== null && dVal <= 0.03;',
    '  cards.push(',
    '    \'<div class="concept \' + (ev.locked ? (dOk ? "ok" : "warn") : "bad") + \'">\' +',
    '    \'<b>1. Tunak, Ekor &amp; |N2 Lock − Tunak| (≤ 0,03%):</b><br>\' +',
    '    \'• <b>Ekor (Tail)</b> = \' + p.analysis.tail25.count + \' jendela akhir (t=\' + fmt(p.recording.samples[p.analysis.tail25.startSamplePos].t_s, 1) + \'–\' + fmt(p.recording.samples[p.analysis.tail25.endSamplePos].t_s, 1) + \'s). Rata-rata N2 Tunak = <b>\' + fmt(ev.n2Ref, 4) + \'%</b>.<br>\' +',
    '    (ev.locked',
    '      ? (\'• Saat <b>LOCK @ \' + fmt(ev.lockInfo.tS, 2) + \'s</b>, N2 = <b>\' + fmt(ev.lockInfo.n2Lock, 4) + \'%</b> → <b>|N2 Lock − Tunak| = \' + fmt(dVal, 4) + \'%</b> (\' + (dOk ? "✅ AMAN ≤ 0,03%, tepat di titik tunak" : "⚠️ &gt; 0,03%, lock terlalu cepat / gas masih bergeser") + \').\')',
    '      : \'• Karena status <b>[Belum Lock]</b>, tidak ada titik kunci sehingga |N2 Lock − Tunak| = "-", dan N2 Kolom N diambil dari rata-rata 10 sampel terakhir (\' + fmt(cls.refN2, 2) + \'%).\') +',
    '    \'</div>\'',
    '  );',
    '',
    '  // 2. MASUK NF vs Ekor Pendek vs Ekor Belum Datar vs Ekor 0%',
    '  const spanIcon = tail30.isSpan30s ? "✅" : "⚠️";',
    '  const flatIcon = tail30.isFlat30 === null ? "•" : (tail30.isFlat30 ? "✅" : "⚠️");',
    '  const nfTone = cls.nfStatusLabel === "MASUK NF" ? "ok" : (cls.nfEligible ? "warn" : "bad");',
    '  cards.push(',
    '    \'<div class="concept \' + nfTone + \'">\' +',
    '    \'<b>2. Status Noise Floor: \' + esc(cls.nfStatusLabel) + \'</b><br>\' +',
    '    \'<ul class="check-list">\' +',
    '      \'<li>\' + (cls.trialClass !== "NEG" ? "✅ Bukan kontrol negatif (kelas " + cls.trialClass + ")" : "🚫 Kelas NEG → tidak dihitung ke Noise Floor") + \'</li>\' +',
    '      \'<li>\' + (!cls.clampedZero ? "✅ Non-clamped (O2 akhir " + fmt(cls.avgTailO2Raw, 3) + "% ≥ 0,05%)" : "🧱 O2 menyentuh lantai 0% (&lt;0,05%) → <b>Ekor Datar 0% (Valid POS)</b>") + \'</li>\' +',
    '      \'<li>\' + spanIcon + \' Durasi rekaman = <b>\' + fmt(tail30.fullSpanS, 1) + \'s</b> (syarat penuh ≥ 30,0s)</li>\' +',
    '      \'<li>\' + flatIcon + \' |Slope| \' + tail30.count + \' sampel akhir = <b>\' + fmt(tail30.absSlopePerS, 5) + \' %/s</b> (syarat datar ≤ 0,00150 %/s)</li>\' +',
    '    \'</ul>\' +',
    '    (nfStats.range.p95 !== null',
    '      ? \'<div style="margin-top:4px;color:#93c5fd;">P95 baris ini: Range <b>\' + fmt(nfStats.range.p95, 4) + \'%</b> · Stddev <b>\' + fmt(nfStats.stddev.p95, 4) + \'%</b> · Step 0,01%×k = \' + fmt(nfStats.stepQuantizationO2Cal, 4) + \'%</div>\'',
    '      : \'\') +',
    '    \'</div>\'',
    '  );',
    '',
    '  // 3. Reset Timer & Kelas / Switch',
    '  const rst = ev.allResetEvents;',
    '  const rstDesc = rst.length === 0',
    '    ? \'Timer tidak pernah jatuh ke 0 sebelum akhir/lock (<b>Reset = 0</b>, sangat mulus).\'',
    '    : (\'Terjadi <b>\' + rst.length + \'x reset</b> sebelum lock/akhir: \' + rst.slice(0, 3).map((e) => \'t=\' + fmt(e.t_s, 1) + \'s (jatuh dari \' + (e.prevStableMs / 1000).toFixed(1) + \'s krn \' + e.blocker + \')\').join(\'; \'));',
    '  cards.push(',
    '    \'<div class="concept \' + (ev.resetCount <= 1 ? "ok" : "warn") + \'">\' +',
    '    \'<b>3. Reset Timer &amp; Kelas (\' + esc(cls.trialClass) + \'):</b><br>\' +',
    '    \'• \' + rstDesc + \'<br>\' +',
    '    (cls.switchInfo',
    '      ? \'• Terdeteksi ayunan gas besar (<b>Switch Gas \' + fmt(cls.switchInfo.swingPercent, 2) + \'% O2 @ t=\' + fmt(cls.switchInfo.excursionTimeS, 1) + \'s</b>). Syarat uji NEG Switch: tidak boleh lock di sekitar gangguan!\'',
    '      : \'• Kelas <b>\' + esc(cls.trialClass) + \'</b>: \' + (cls.trialClass === "CAL" ? "Auto-Cal mengevaluasi <b>o2_raw</b>." : (cls.trialClass === "NEG" ? "Kontrol negatif wajib <b>tidak mengunci</b>." : "Pengukuran normal mengevaluasi <b>o2_cal</b>."))) +',
    '    \'</div>\'',
    '  );',
    '',
    '  if (focus !== "all") {',
    '    const focusTips = {',
    '      tunak: "Fokus aktif menyorot zona Ekor 25 jendela terakhir & garis horizontal Tunak tempat kurva sudah berhenti meluncur.",',
    '      delta: "Fokus aktif menggambar kaliper jarak antara titik LOCK dan garis Tunak beserta pita akurasi ±0,03%.",',
    '      nf: "Fokus aktif menggambar garis regresi 30 sampel terakhir (dibandingkan 0,0015 %/s) serta penggaris durasi 30 detik & pita Noise Floor P95.",',
    '      reset: "Fokus aktif menyorot setiap lompatan gergaji Reset Timer pada panel bawah beserta penyebabnya (Range / Stddev / Slope).",',
    '      clamp: "Fokus aktif menyorot garis lantai 0,00% dan zona &lt;0,05% O2 tempat sensor LuminOx tidak punya variasi digit negatif.",',
    '      neg: "Fokus aktif menyorot status POS/CAL/NEG, batas excursion Switch Gas, dan tanda [Belum Lock] bila timer tak pernah penuh."',
    '    };',
    '    cards.unshift(\'<div class="concept" style="border-left-color:#a78bfa;background:#1e1b4b;padding:5px 7px;border-radius:5px;"><b>Mode Fokus Aktif:</b> \' + (focusTips[focus] || "") + \'</div>\');',
    '  }',
    '  document.getElementById("conceptBox").innerHTML = cards.join("");',
    '',
    '  // Perbandingan Asli vs Simulasi Preset',
    '  const curCfg = ev.cfg;',
    '  const samePreset = STATE.presetCode === "ASLI" && curCfg.mode === base.cfg.mode;',
    '  document.getElementById("compareBox").innerHTML =',
    '    \'<table class="delta-table">\' +',
    '      \'<tr><th>Metrik</th><th>Tab Asli</th><th>\' + (samePreset ? "Aktif" : esc(STATE.presetCode)) + \'</th></tr>\' +',
    '      \'<tr><td>Window / Durasi</td><td>\' + base.cfg.window_samples + \' / \' + (base.cfg.min_stable_duration_ms / 1000).toFixed(0) + \'s</td><td>\' + curCfg.window_samples + \' / \' + (curCfg.min_stable_duration_ms / 1000).toFixed(0) + \'s</td></tr>\' +',
    '      \'<tr><td>Batas R / SD / S</td><td>\' + fmt(base.cfg.max_range_percent, 3) + \' / \' + fmt(base.cfg.max_stddev_percent, 3) + \' / \' + fmt(base.cfg.max_abs_slope_percent_per_s, 4) + \'</td><td>\' + fmt(curCfg.max_range_percent, 3) + \' / \' + fmt(curCfg.max_stddev_percent, 3) + \' / \' + fmt(curCfg.max_abs_slope_percent_per_s, 4) + \'</td></tr>\' +',
    '      \'<tr><td>Status &amp; Waktu Lock</td><td>\' + (base.locked ? ("LOCK " + fmt(base.lockInfo.tS, 1) + "s") : "BELUM LOCK") + \'</td><td><b>\' + (ev.locked ? ("LOCK " + fmt(ev.lockInfo.tS, 1) + "s") : "BELUM LOCK") + \'</b></td></tr>\' +',
    '      \'<tr><td>|N2 Lock − Tunak|</td><td>\' + fmt(base.deltaN2, 4) + \'%</td><td><b>\' + fmt(ev.deltaN2, 4) + \'%</b></td></tr>\' +',
    '      \'<tr><td>Reset Timer</td><td>\' + base.resetCount + \'</td><td><b>\' + ev.resetCount + \'</b></td></tr>\' +',
    '    \'</table>\';',
    '}',
    '',
    'function drawStopwatchCanvas() {',
    '  const cv = document.getElementById("cvTimer");',
    '  const dpr = window.devicePixelRatio || 1;',
    '  const w = 108, h = 108;',
    '  if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }',
    '  const ctx = cv.getContext("2d");',
    '  ctx.save();',
    '  ctx.scale(dpr, dpr);',
    '  ctx.clearRect(0, 0, w, h);',
    '',
    '  const ev = STATE.evalActive;',
    '  const rows = ev.rows;',
    '  const row = rows[Math.min(STATE.frameIdx, rows.length - 1)] || {};',
    '  const targetMs = ev.cfg.min_stable_duration_ms || 10000;',
    '  const lockedBeforeOrNow = ev.locked && ev.lockInfo && STATE.frameIdx >= ev.lockInfo.pos;',
    '  const curMs = lockedBeforeOrNow ? targetMs : (row.stable_ms || 0);',
    '  const frac = Math.max(0, Math.min(1, curMs / targetMs));',
    '  const isResetHere = ev.allResetEvents.some((e) => e.pos === STATE.frameIdx);',
    '',
    '  const cx = w / 2, cy = h / 2, rad = 42;',
    '  ctx.beginPath();',
    '  ctx.arc(cx, cy, rad, 0, Math.PI * 2);',
    '  ctx.strokeStyle = "#1e293b";',
    '  ctx.lineWidth = 9;',
    '  ctx.stroke();',
    '',
    '  ctx.beginPath();',
    '  const startA = -Math.PI / 2;',
    '  ctx.arc(cx, cy, rad, startA, startA + Math.PI * 2 * frac);',
    '  ctx.strokeStyle = lockedBeforeOrNow ? "#34d399" : (isResetHere ? "#fb7185" : (row.win_pass ? "#38bdf8" : "#fbbf24"));',
    '  ctx.lineWidth = 9;',
    '  ctx.lineCap = "round";',
    '  ctx.stroke();',
    '',
    '  ctx.textAlign = "center";',
    '  ctx.fillStyle = lockedBeforeOrNow ? "#6ee7b7" : (isResetHere ? "#fda4af" : "#f8fafc");',
    '  ctx.font = "bold 15px Segoe UI, sans-serif";',
    '  ctx.fillText(lockedBeforeOrNow ? "LOCKED" : ((curMs / 1000).toFixed(1) + "s"), cx, cy + 2);',
    '  ctx.fillStyle = "#94a3b8";',
    '  ctx.font = "10px Segoe UI, sans-serif";',
    '  ctx.fillText(isResetHere ? "RESET!" : ("/ " + (targetMs / 1000).toFixed(0) + "s target"), cx, cy + 16);',
    '  ctx.restore();',
    '}',
    '',
    'function renderReadouts() {',
    '  const ev = STATE.evalActive;',
    '  const rows = ev.rows;',
    '  if (!rows.length) return;',
    '  const idx = Math.max(0, Math.min(rows.length - 1, STATE.frameIdx));',
    '  const r = rows[idx];',
    '  const cfg = ev.cfg;',
    '  document.getElementById("frameLabel").textContent = (idx + 1) + " / " + rows.length;',
    '  document.getElementById("kvTime").textContent = fmt(r.t_s, 1) + "s (#" + r.idx + ")";',
    '  document.getElementById("kvGas").textContent = fmt(r.eval_val, 2) + "% | " + fmt(r.n2_inst, 2) + "%";',
    '',
    '  const elR = document.getElementById("kvRange");',
    '  elR.textContent = fmt(r.win_range, 4) + "%";',
    '  elR.style.color = r.win_range === null ? "#94a3b8" : (r.pass_range ? "#34d399" : "#fb7185");',
    '',
    '  const elS = document.getElementById("kvStd");',
    '  elS.textContent = fmt(r.win_stddev, 4) + "%";',
    '  elS.style.color = r.win_stddev === null ? "#94a3b8" : (r.pass_stddev ? "#34d399" : "#fb7185");',
    '',
    '  const elSl = document.getElementById("kvSlope");',
    '  elSl.textContent = fmt(r.win_abs_slope, 5);',
    '  elSl.style.color = r.win_abs_slope === null ? "#94a3b8" : (r.pass_slope ? "#34d399" : "#fb7185");',
    '',
    '  let resetsSoFar = 0;',
    '  for (let k = 0; k < ev.allResetEvents.length; k++) {',
    '    if (ev.allResetEvents[k].pos <= idx) resetsSoFar++;',
    '  }',
    '  const elReset = document.getElementById("kvReset");',
    '  elReset.textContent = resetsSoFar + "x | " + (r.blocker || "-");',
    '  elReset.style.color = r.blocker && r.blocker !== "-" ? "#fbbf24" : "#34d399";',
    '}',
    '',
    'function drawScrubberMarks() {',
    '  const cv = document.getElementById("cvMarks");',
    '  const rect = cv.getBoundingClientRect();',
    '  const w = Math.max(120, Math.round(rect.width));',
    '  const h = 8;',
    '  const dpr = window.devicePixelRatio || 1;',
    '  if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }',
    '  const ctx = cv.getContext("2d");',
    '  ctx.save();',
    '  ctx.scale(dpr, dpr);',
    '  ctx.clearRect(0, 0, w, h);',
    '  const ev = STATE.evalActive;',
    '  const n = Math.max(2, ev.rows.length);',
    '  const p2x = (pos) => 4 + (pos / (n - 1)) * (w - 8);',
    '  const t25 = STATE.payload.analysis.tail25;',
    '  ctx.fillStyle = "rgba(56,189,248,0.22)";',
    '  const xT1 = p2x(t25.startSamplePos), xT2 = p2x(t25.endSamplePos);',
    '  ctx.fillRect(xT1, 2, Math.max(4, xT2 - xT1), 4);',
    '  for (let i = 0; i < ev.allResetEvents.length; i++) {',
    '    ctx.fillStyle = "#fbbf24";',
    '    ctx.fillRect(p2x(ev.allResetEvents[i].pos) - 1.5, 0, 3, h);',
    '  }',
    '  const sw = STATE.payload.analysis.classification.switchInfo;',
    '  if (sw) {',
    '    ctx.fillStyle = "#fb7185";',
    '    ctx.fillRect(p2x(sw.excursionIdx) - 2, 0, 4, h);',
    '  }',
    '  if (ev.locked && ev.lockInfo) {',
    '    ctx.fillStyle = "#34d399";',
    '    ctx.beginPath();',
    '    ctx.arc(p2x(ev.lockInfo.pos), 4, 4, 0, Math.PI * 2);',
    '    ctx.fill();',
    '  }',
    '  ctx.restore();',
    '}',
    '',
    'function drawPillLabel(ctx, text, x, y, opts) {',
    '  const o = opts || {};',
    '  const font = o.font || "bold 11px Segoe UI, sans-serif";',
    '  const padX = o.padX !== undefined ? o.padX : 6;',
    '  const boxH = o.boxH !== undefined ? o.boxH : 18;',
    '  const align = o.align || "left";',
    '  ctx.save();',
    '  ctx.font = font;',
    '  const tw = ctx.measureText(text).width;',
    '  const bw = tw + padX * 2;',
    '  let bx = x;',
    '  if (align === "center") bx = x - bw / 2;',
    '  else if (align === "right") bx = x - bw;',
    '  if (o.minX !== undefined && bx < o.minX) bx = o.minX;',
    '  if (o.maxX !== undefined && bx + bw > o.maxX) bx = o.maxX - bw;',
    '  const by = y - boxH / 2;',
    '  ctx.fillStyle = o.bg || "rgba(7,13,25,0.92)";',
    '  ctx.fillRect(bx, by, bw, boxH);',
    '  if (o.border) {',
    '    ctx.strokeStyle = o.border;',
    '    ctx.lineWidth = 1;',
    '    ctx.strokeRect(bx, by, bw, boxH);',
    '  }',
    '  ctx.fillStyle = o.color || "#f8fafc";',
    '  ctx.textAlign = "left";',
    '  ctx.fillText(text, bx + padX, y + 3.5);',
    '  ctx.restore();',
    '  return { x: bx, y: by, w: bw, h: boxH };',
    '}',
    '',
    'function drawMainCanvas() {',
    '  const cv = document.getElementById("cvMain");',
    '  const wrap = cv.parentElement;',
    '  const W = Math.max(520, wrap.clientWidth);',
    '  const H = Math.max(520, wrap.clientHeight);',
    '  const dpr = window.devicePixelRatio || 1;',
    '  if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; }',
    '  const ctx = cv.getContext("2d");',
    '  ctx.save();',
    '  ctx.scale(dpr, dpr);',
    '  ctx.clearRect(0, 0, W, H);',
    '',
    '  const p = STATE.payload;',
    '  const ev = STATE.evalActive;',
    '  const rows = ev.rows;',
    '  if (!rows.length) { ctx.restore(); return; }',
    '  const cfg = ev.cfg;',
    '  const cls = p.analysis.classification;',
    '  const tail25 = p.analysis.tail25;',
    '  const tail30 = p.analysis.tail30;',
    '  const focus = STATE.focusMode;',
    '  const curPos = Math.max(0, Math.min(rows.length - 1, STATE.frameIdx));',
    '',
    '  const padL = 68, padR = 28, padT = 20, padB = 26, gap1 = 18, gap2 = 16;',
    '  const plotW = W - padL - padR;',
    '  const midH = 84;',
    '  const botH = Math.max(115, Math.round(H * 0.21));',
    '  const topH = Math.max(240, H - padT - midH - botH - gap1 - gap2 - padB);',
    '  const midY = padT + topH + gap1;',
    '  const botY = midY + midH + gap2;',
    '',
    '  const tMin = rows[0].t_s;',
    '  const tMax = Math.max(tMin + 1, rows[rows.length - 1].t_s);',
    '  const t2x = (t) => padL + ((t - tMin) / (tMax - tMin)) * plotW;',
    '  const getYVal = (r) => STATE.yAxis === "n2" ? r.n2_inst : r.eval_val;',
    '  const refVal = STATE.yAxis === "n2" ? ev.n2Ref : (cfg.mode === "auto_calibration" ? ev.valRef : ev.o2RefCal);',
    '  const lockYVal = ev.locked && ev.lockInfo ? (STATE.yAxis === "n2" ? ev.lockInfo.n2Lock : (cfg.mode === "auto_calibration" ? ev.lockInfo.o2RawMean : ev.lockInfo.o2CalMean)) : null;',
    '',
    '  let minY = Infinity, maxY = -Infinity;',
    '  let sliceStart = 0;',
    '  if (STATE.zoomMode === "tail") sliceStart = Math.max(0, rows.length - 35);',
    '  for (let i = sliceStart; i < rows.length; i++) {',
    '    const v = getYVal(rows[i]);',
    '    if (v < minY) minY = v;',
    '    if (v > maxY) maxY = v;',
    '  }',
    '  if (STATE.zoomMode === "full") { minY = 0; maxY = STATE.yAxis === "n2" ? 100.2 : 22.5; }',
    '  if (refVal !== null && STATE.zoomMode !== "full") {',
    '    if (refVal < minY) minY = refVal;',
    '    if (refVal > maxY) maxY = refVal;',
    '  }',
    '  if (lockYVal !== null && STATE.zoomMode !== "full") {',
    '    if (lockYVal < minY) minY = lockYVal;',
    '    if (lockYVal > maxY) maxY = lockYVal;',
    '  }',
    '  const rawSpan = Math.max(0.06, maxY - minY);',
    '  const yPad = STATE.zoomMode === "full" ? 0 : rawSpan * 0.16;',
    '  const yLo = STATE.zoomMode === "full" ? minY : (minY - yPad);',
    '  const yHi = STATE.zoomMode === "full" ? maxY : (maxY + yPad);',
    '  const v2y = (v) => padT + topH - ((v - yLo) / Math.max(1e-6, yHi - yLo)) * topH;',
    '',
    '  // Kotak latar Panel 1 & Grid horisontal (6 garis) + grid vertikal waktu (6 garis)',
    '  ctx.fillStyle = "#080f1f";',
    '  ctx.fillRect(padL, padT, plotW, topH);',
    '  ctx.strokeStyle = "#1e293b";',
    '  ctx.lineWidth = 1;',
    '  ctx.strokeRect(padL, padT, plotW, topH);',
    '',
    '  ctx.font = "11px Segoe UI, sans-serif";',
    '  for (let g = 0; g <= 5; g++) {',
    '    const gy = padT + (topH * g) / 5;',
    '    const gv = yHi - ((yHi - yLo) * g) / 5;',
    '    ctx.strokeStyle = "#162033";',
    '    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + plotW, gy); ctx.stroke();',
    '    ctx.fillStyle = "#94a3b8";',
    '    ctx.textAlign = "right";',
    '    ctx.fillText(gv.toFixed(rawSpan < 0.4 ? 3 : 2) + "%", padL - 7, gy + 4);',
    '  }',
    '  for (let t = 0; t <= 5; t++) {',
    '    const tv = tMin + ((tMax - tMin) * t) / 5;',
    '    const gx = t2x(tv);',
    '    ctx.strokeStyle = "rgba(30,41,59,0.55)";',
    '    ctx.beginPath(); ctx.moveTo(gx, padT); ctx.lineTo(gx, padT + topH); ctx.stroke();',
    '    ctx.beginPath(); ctx.moveTo(gx, botY); ctx.lineTo(gx, botY + botH); ctx.stroke();',
    '  }',
    '',
    '  // Zona Ekor 25 (Tail)',
    '  if (rows.length >= 10) {',
    '    const xt1 = t2x(rows[tail25.startSamplePos].t_s);',
    '    const xt2 = t2x(rows[tail25.endSamplePos].t_s);',
    '    ctx.fillStyle = (focus === "tunak" || focus === "delta" || focus === "nf") ? "rgba(56,189,248,0.14)" : "rgba(56,189,248,0.06)";',
    '    ctx.fillRect(xt1, padT, Math.max(6, xt2 - xt1), topH);',
    '    drawPillLabel(ctx, "Ekor (" + tail25.count + " akhir)", (xt1 + xt2) / 2, padT + 14, {',
    '      align: "center", minX: padL + 6, maxX: padL + plotW - 6, color: "#7dd3fc", border: "rgba(56,189,248,0.35)"',
    '    });',
    '  }',
    '',
    '  let leftBadgeY = null;',
    '',
    '  // Overlay Fokus: Ekor 0% Clamp',
    '  if (STATE.yAxis === "o2" && (focus === "clamp" || cls.clampedZero) && yLo <= 0.08 && yHi >= -0.02) {',
    '    const yZero = Math.max(padT, Math.min(padT + topH, v2y(0)));',
    '    const yBand = Math.max(padT, Math.min(padT + topH, v2y(0.05)));',
    '    ctx.fillStyle = "rgba(167,139,250,0.13)";',
    '    ctx.fillRect(padL, yBand, plotW, Math.max(2, yZero - yBand));',
    '    ctx.strokeStyle = "#a78bfa"; ctx.lineWidth = 1.4; ctx.setLineDash([4, 4]);',
    '    ctx.beginPath(); ctx.moveTo(padL, yZero); ctx.lineTo(padL + plotW, yZero); ctx.stroke(); ctx.setLineDash([]);',
    '    const yClampLabel = Math.max(padT + 30, Math.min(padT + topH - 12, yZero - 12));',
    '    drawPillLabel(ctx, "Lantai Clamp 0,00% (<0,05% O2 Raw)", padL + 8, yClampLabel, {',
    '      align: "left", minX: padL + 6, maxX: padL + plotW - 6, color: "#ddd6fe", border: "rgba(167,139,250,0.5)"',
    '    });',
    '    leftBadgeY = yClampLabel;',
    '  }',
    '',
    '  // Garis Tunak & Pita ±0.03%',
    '  if (refVal !== null && refVal >= yLo && refVal <= yHi) {',
    '    const yRef = v2y(refVal);',
    '    if (focus === "delta" || focus === "tunak") {',
    '      const yBandHi = v2y(refVal + 0.03), yBandLo = v2y(refVal - 0.03);',
    '      ctx.fillStyle = "rgba(52,211,153,0.11)";',
    '      ctx.fillRect(padL, Math.max(padT, yBandHi), plotW, Math.max(2, Math.min(padT + topH, yBandLo) - Math.max(padT, yBandHi)));',
    '    }',
    '    ctx.strokeStyle = "#34d399"; ctx.lineWidth = 1.6; ctx.setLineDash([6, 4]);',
    '    ctx.beginPath(); ctx.moveTo(padL, yRef); ctx.lineTo(padL + plotW, yRef); ctx.stroke(); ctx.setLineDash([]);',
    '    let yTunakLabel = Math.max(padT + 28, Math.min(padT + topH - 12, yRef - 12));',
    '    if (leftBadgeY !== null && Math.abs(yTunakLabel - leftBadgeY) < 22) {',
    '      yTunakLabel = Math.max(padT + 28, leftBadgeY - 22);',
    '    }',
    '    drawPillLabel(ctx, "Tunak (Acuan): " + fmt(refVal, 4) + "%", padL + 8, yTunakLabel, {',
    '      align: "left", minX: padL + 6, maxX: padL + plotW - 6, color: "#6ee7b7", border: "rgba(52,211,153,0.45)"',
    '    });',
    '  }',
    '',
    '  // Overlay Fokus: NF (garis regresi 30 sampel + penggaris 30s)',
    '  if (focus === "nf") {',
    '    if (STATE.yAxis === "o2" && tail30.startLineO2Cal !== null && tail30.endLineO2Cal !== null && tail30.startTS !== null) {',
    '      const xR1 = t2x(tail30.startTS), xR2 = t2x(tail30.endTS);',
    '      const yR1 = v2y(tail30.startLineO2Cal), yR2 = v2y(tail30.endLineO2Cal);',
    '      ctx.strokeStyle = tail30.isFlat30 ? "#34d399" : "#fbbf24";',
    '      ctx.lineWidth = 2.6;',
    '      ctx.beginPath(); ctx.moveTo(xR1, yR1); ctx.lineTo(xR2, yR2); ctx.stroke();',
    '      drawPillLabel(ctx, "Regresi 30 akhir: |slope|=" + fmt(tail30.absSlopePerS, 5) + " %/s (≤0,00150)", xR2 - 4, Math.max(padT + 34, Math.min(padT + topH - 26, Math.min(yR1, yR2) - 14)), {',
    '        align: "right", minX: padL + 6, maxX: padL + plotW - 6, color: tail30.isFlat30 ? "#6ee7b7" : "#fcd34d", border: tail30.isFlat30 ? "rgba(52,211,153,0.5)" : "rgba(251,191,36,0.5)"',
    '      });',
    '    }',
    '    const x30 = t2x(Math.min(tMax, tMin + 30));',
    '    const yRuler = padT + topH - 6;',
    '    ctx.strokeStyle = tail30.isSpan30s ? "#34d399" : "#fb7185"; ctx.lineWidth = 3.5;',
    '    ctx.beginPath(); ctx.moveTo(padL, yRuler); ctx.lineTo(x30, yRuler); ctx.stroke();',
    '    drawPillLabel(ctx, "Durasi: " + fmt(tail30.fullSpanS, 1) + "s / 30,0s", padL + 8, yRuler - 14, {',
    '      align: "left", minX: padL + 6, maxX: padL + plotW - 6, color: tail30.isSpan30s ? "#6ee7b7" : "#fda4af"',
    '    });',
    '  }',
    '',
    '  // Overlay Switch Gas (NEG)',
    '  const sw = cls.switchInfo;',
    '  if (sw && sw.excursionIdx < rows.length) {',
    '    const xSw = t2x(sw.excursionTimeS);',
    '    ctx.strokeStyle = "#fb7185"; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);',
    '    ctx.beginPath(); ctx.moveTo(xSw, padT); ctx.lineTo(xSw, padT + topH); ctx.stroke(); ctx.setLineDash([]);',
    '    drawPillLabel(ctx, "⚡ SWITCH GAS (" + fmt(sw.swingPercent, 1) + "%)", xSw, padT + 34, {',
    '      align: "center", minX: padL + 6, maxX: padL + plotW - 6, color: "#fda4af", border: "rgba(251,113,133,0.55)"',
    '    });',
    '  }',
    '',
    '  // Kotak Sliding Window berjalan di frame curPos',
    '  const curRow = rows[curPos];',
    '  const winStartPos = Math.max(0, curPos - cfg.window_samples + 1);',
    '  const xWin1 = t2x(rows[winStartPos].t_s);',
    '  const xWin2 = t2x(curRow.t_s);',
    '  ctx.fillStyle = curRow.win_pass ? "rgba(52,211,153,0.15)" : (curRow.win_range !== null ? "rgba(251,191,36,0.15)" : "rgba(148,163,184,0.12)");',
    '  ctx.strokeStyle = curRow.win_pass ? "#34d399" : (curRow.win_range !== null ? "#fbbf24" : "#64748b");',
    '  ctx.lineWidth = 1.6;',
    '  ctx.fillRect(xWin1, padT, Math.max(6, xWin2 - xWin1), topH);',
    '  ctx.strokeRect(xWin1, padT, Math.max(6, xWin2 - xWin1), topH);',
    '',
    '  // Kurva penuh (redup di masa depan, terang + titik sampel hingga curPos)',
    '  ctx.strokeStyle = "rgba(56,189,248,0.24)"; ctx.lineWidth = 1.6;',
    '  ctx.beginPath();',
    '  for (let i = 0; i < rows.length; i++) {',
    '    const px = t2x(rows[i].t_s), py = Math.max(padT, Math.min(padT + topH, v2y(getYVal(rows[i]))));',
    '    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);',
    '  }',
    '  ctx.stroke();',
    '',
    '  ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2.6;',
    '  ctx.beginPath();',
    '  for (let i = 0; i <= curPos; i++) {',
    '    const px = t2x(rows[i].t_s), py = Math.max(padT, Math.min(padT + topH, v2y(getYVal(rows[i]))));',
    '    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);',
    '  }',
    '  ctx.stroke();',
    '',
    '  if (rows.length <= 120) {',
    '    ctx.fillStyle = "#7dd3fc";',
    '    for (let i = 0; i <= curPos; i++) {',
    '      const px = t2x(rows[i].t_s), py = Math.max(padT, Math.min(padT + topH, v2y(getYVal(rows[i]))));',
    '      ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.fill();',
    '    }',
    '  }',
    '',
    '  // Garis Win Mean hingga curPos',
    '  ctx.strokeStyle = "#fbbf24"; ctx.lineWidth = 1.6; ctx.setLineDash([4, 3]);',
    '  ctx.beginPath();',
    '  let startedMean = false;',
    '  for (let i = 0; i <= curPos; i++) {',
    '    if (rows[i].win_mean === null) continue;',
    '    const mv = STATE.yAxis === "n2" ? (100 - rows[i].win_mean_cal - p.recording.other_gases_percent) : rows[i].win_mean;',
    '    const px = t2x(rows[i].t_s), py = Math.max(padT, Math.min(padT + topH, v2y(mv)));',
    '    if (!startedMean) { ctx.moveTo(px, py); startedMean = true; } else ctx.lineTo(px, py);',
    '  }',
    '  ctx.stroke(); ctx.setLineDash([]);',
    '',
    '  // Titik LOCK & Kaliper |N2 Lock − Tunak| (flip otomatis ke kiri bila LOCK berada di dekat tepi kanan)',
    '  if (ev.locked && ev.lockInfo) {',
    '    const xL = t2x(ev.lockInfo.tS);',
    '    const yL = Math.max(padT + 4, Math.min(padT + topH - 4, v2y(lockYVal)));',
    '    ctx.strokeStyle = "rgba(52,211,153,0.48)"; ctx.lineWidth = 1.4; ctx.setLineDash([3, 3]);',
    '    ctx.beginPath(); ctx.moveTo(xL, padT); ctx.lineTo(xL, botY + botH); ctx.stroke(); ctx.setLineDash([]);',
    '    if (curPos >= ev.lockInfo.pos || focus === "delta") {',
    '      ctx.fillStyle = "#34d399";',
    '      ctx.beginPath(); ctx.arc(xL, yL, 6, 0, Math.PI * 2); ctx.fill();',
    '      ctx.strokeStyle = "#064e3b"; ctx.lineWidth = 1.8; ctx.stroke();',
    '      const nearRight = xL > padL + plotW - 185;',
    '      const lockAlign = nearRight ? "right" : "left";',
    '      const lockLabelX = nearRight ? (xL - 10) : (xL + 10);',
    '      const yLockPill = Math.max(padT + 30, Math.min(padT + topH - 28, yL - 14));',
    '      drawPillLabel(ctx, "★ LOCK (" + fmt(ev.lockInfo.tS, 1) + "s)", lockLabelX, yLockPill, {',
    '        align: lockAlign, minX: padL + 6, maxX: padL + plotW - 6, color: "#6ee7b7", border: "rgba(52,211,153,0.6)"',
    '      });',
    '      if (refVal !== null && ev.deltaN2 !== null) {',
    '        const yR = Math.max(padT + 4, Math.min(padT + topH - 4, v2y(refVal)));',
    '        const colDelta = ev.deltaN2 <= 0.03 ? "#34d399" : "#fb7185";',
    '        ctx.strokeStyle = colDelta; ctx.lineWidth = 2.8;',
    '        ctx.beginPath(); ctx.moveTo(xL + 2, yL); ctx.lineTo(xL + 2, yR); ctx.stroke();',
    '        let yDeltaPill = (yL + yR) / 2;',
    '        if (Math.abs(yDeltaPill - yLockPill) < 22) {',
    '          yDeltaPill = yLockPill + 22 <= padT + topH - 12 ? (yLockPill + 22) : (yLockPill - 22);',
    '        }',
    '        drawPillLabel(ctx, "|N2 Lock − Tunak| = " + fmt(ev.deltaN2, 4) + "%", lockLabelX, yDeltaPill, {',
    '          align: lockAlign, minX: padL + 6, maxX: padL + plotW - 6, color: colDelta, border: colDelta',
    '        });',
    '      }',
    '    }',
    '  }',
    '',
    '  // Titik hidup saat ini',
    '  const curX = t2x(curRow.t_s);',
    '  const curY = Math.max(padT + 4, Math.min(padT + topH - 4, v2y(getYVal(curRow))));',
    '  ctx.fillStyle = "#fff";',
    '  ctx.beginPath(); ctx.arc(curX, curY, 5, 0, Math.PI * 2); ctx.fill();',
    '  ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2.2; ctx.stroke();',
    '',
    '  // --- PANEL TENGAH: 3 Gerbang Range / Stddev / |Slope| terhadap batas B3..B5 ---',
    '  ctx.fillStyle = "#0b1220"; ctx.fillRect(padL, midY, plotW, midH);',
    '  ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 1; ctx.strokeRect(padL, midY, plotW, midH);',
    '  ctx.fillStyle = "#93c5fd"; ctx.textAlign = "left"; ctx.font = "bold 10.5px Segoe UI, sans-serif";',
    '  ctx.fillText("3 GERBANG JENDELA (Window " + cfg.window_samples + " sampel @ t=" + fmt(curRow.t_s, 1) + "s): semua bar wajib di kiri garis batas kuning (≤ 100%)", padL + 8, midY + 16);',
    '  const barSpecs = [',
    '    { label: "Range", val: curRow.win_range, max: cfg.max_range_percent, pass: curRow.pass_range, dec: 4 },',
    '    { label: "Stddev", val: curRow.win_stddev, max: cfg.max_stddev_percent, pass: curRow.pass_stddev, dec: 4 },',
    '    { label: "|Slope|", val: curRow.win_abs_slope, max: cfg.max_abs_slope_percent_per_s, pass: curRow.pass_slope, dec: 5 }',
    '  ];',
    '  const slotW = (plotW - 32) / 3;',
    '  for (let b = 0; b < 3; b++) {',
    '    const sp = barSpecs[b];',
    '    const bx = padL + 8 + b * (slotW + 8);',
    '    const by = midY + 26;',
    '    const bw = slotW;',
    '    const bh = 30;',
    '    ctx.fillStyle = "#111827"; ctx.fillRect(bx, by, bw, bh);',
    '    const ratio = sp.val !== null && sp.max > 0 ? Math.min(1.5, sp.val / sp.max) : 0;',
    '    const tickX = bx + bw * (1 / 1.5);',
    '    ctx.fillStyle = sp.val === null ? "#475569" : (sp.pass ? "rgba(16,185,129,0.75)" : "rgba(244,63,94,0.8)");',
    '    ctx.fillRect(bx, by, bw * (ratio / 1.5), bh);',
    '    ctx.strokeStyle = "#334155"; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, bh);',
    '    ctx.strokeStyle = "#fbbf24"; ctx.lineWidth = 2;',
    '    ctx.beginPath(); ctx.moveTo(tickX, by - 3); ctx.lineTo(tickX, by + bh + 3); ctx.stroke();',
    '    ctx.fillStyle = "#f8fafc"; ctx.textAlign = "left"; ctx.font = "bold 10.5px Segoe UI, sans-serif";',
    '    ctx.fillText(sp.label + ": " + fmt(sp.val, sp.dec) + " / " + fmt(sp.max, sp.dec), bx + 6, by + bh / 2 + 4);',
    '    ctx.fillStyle = sp.val === null ? "#94a3b8" : (sp.pass ? "#6ee7b7" : "#fda4af");',
    '    ctx.textAlign = "right"; ctx.font = "bold 10px Segoe UI, sans-serif";',
    '    ctx.fillText(sp.val === null ? "ISI..." : (sp.pass ? "✓ LOLOS" : "✖ LEWAT"), bx + bw - 6, by + bh / 2 + 4);',
    '  }',
    '  ctx.fillStyle = "#94a3b8"; ctx.textAlign = "left"; ctx.font = "10px Segoe UI, sans-serif";',
    '  ctx.fillText("Garis kuning vertikal = 100% batas aman | Melewati garis = memblokir / me-reset timer stabil", padL + 8, midY + midH - 8);',
    '',
    '  // --- PANEL BAWAH: Stopwatch Ketahanan stable_ms & Sawtooth Reset Timer ---',
    '  ctx.fillStyle = "#0b1220"; ctx.fillRect(padL, botY, plotW, botH);',
    '  ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 1; ctx.strokeRect(padL, botY, plotW, botH);',
    '  const targetMs = Math.max(1000, cfg.min_stable_duration_ms);',
    '  const topPadBot = 24;',
    '  const ms2y = (ms) => botY + botH - (Math.min(targetMs * 1.12, Math.max(0, ms)) / (targetMs * 1.12)) * (botH - topPadBot);',
    '  const yTarget = ms2y(targetMs);',
    '  ctx.strokeStyle = "#34d399"; ctx.lineWidth = 1.4; ctx.setLineDash([5, 4]);',
    '  ctx.beginPath(); ctx.moveTo(padL, yTarget); ctx.lineTo(padL + plotW, yTarget); ctx.stroke(); ctx.setLineDash([]);',
    '',
    '  // Label sumbu Y panel stopwatch',
    '  ctx.fillStyle = "#94a3b8"; ctx.textAlign = "right"; ctx.font = "10px Segoe UI, sans-serif";',
    '  ctx.fillText((targetMs / 1000).toFixed(0) + "s", padL - 7, yTarget + 3);',
    '  ctx.fillText("0s", padL - 7, botY + botH - 2);',
    '',
    '  ctx.fillStyle = "rgba(56,189,248,0.18)";',
    '  ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2.2;',
    '  ctx.beginPath();',
    '  ctx.moveTo(t2x(rows[0].t_s), botY + botH);',
    '  for (let i = 0; i <= curPos; i++) {',
    '    ctx.lineTo(t2x(rows[i].t_s), ms2y(rows[i].stable_ms));',
    '  }',
    '  ctx.lineTo(curX, botY + botH); ctx.closePath(); ctx.fill();',
    '  ctx.beginPath();',
    '  for (let i = 0; i <= curPos; i++) {',
    '    const px = t2x(rows[i].t_s), py = ms2y(rows[i].stable_ms);',
    '    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);',
    '  }',
    '  ctx.stroke();',
    '',
    '  // Tanda Reset Timer pada panel bawah dengan stagger vertikal anti-tabrakan',
    '  let resetStagger = 0;',
    '  for (let i = 0; i < ev.allResetEvents.length; i++) {',
    '    const re = ev.allResetEvents[i];',
    '    if (re.pos > curPos && focus !== "reset") continue;',
    '    const rx = t2x(re.t_s);',
    '    ctx.strokeStyle = "#fb7185"; ctx.lineWidth = 1.8;',
    '    ctx.beginPath(); ctx.moveTo(rx, botY + topPadBot); ctx.lineTo(rx, botY + botH); ctx.stroke();',
    '    const pillY = botY + 11 + (resetStagger % 2) * 16;',
    '    resetStagger++;',
    '    drawPillLabel(ctx, "✖R" + re.resetNum + " (" + re.blocker + ")", rx, pillY, {',
    '      align: "center", minX: padL + 6, maxX: padL + plotW - 6, color: "#fda4af", border: "rgba(251,113,133,0.55)", font: "bold 9.5px Segoe UI, sans-serif", boxH: 15',
    '    });',
    '  }',
    '  drawPillLabel(ctx, "STOPWATCH STABIL (target " + (targetMs / 1000).toFixed(0) + "s)", padL + 8, botY + 12, {',
    '    align: "left", color: "#6ee7b7", font: "bold 10px Segoe UI, sans-serif", boxH: 16',
    '  });',
    '',
    '  // Sumbu waktu bawah',
    '  ctx.fillStyle = "#94a3b8"; ctx.font = "11px Segoe UI, sans-serif"; ctx.textAlign = "center";',
    '  for (let t = 0; t <= 5; t++) {',
    '    const tv = tMin + ((tMax - tMin) * t) / 5;',
    '    ctx.fillText(tv.toFixed(1) + "s", t2x(tv), H - 7);',
    '  }',
    '',
    '  // Update legend eksternal di header kurva',
    '  document.getElementById("cvLegend").innerHTML =',
    '    \'<span>Kurva: <b>\' + (STATE.yAxis === "n2" ? "N2 %" : (cfg.mode === "auto_calibration" ? "O2 Raw %" : "O2 Cal %")) + \'</b> · Window <b>\' + cfg.window_samples + \'</b> sampel · Mode <b>\' + (cfg.mode === "auto_calibration" ? "Auto-Cal" : "Measurement") + \'</b></span>\' +',
    '    \'<span>Batas Aktif: R≤<b>\' + fmt(cfg.max_range_percent, 3) + \'</b> · SD≤<b>\' + fmt(cfg.max_stddev_percent, 3) + \'</b> · |Slope|≤<b>\' + fmt(cfg.max_abs_slope_percent_per_s, 4) + \'</b></span>\';',
    '',
    '  ctx.restore();',
    '}',
    '',
    'function renderAll() {',
    '  if (!STATE.payload || !STATE.evalActive) return;',
    '  renderIdStrip();',
    '  renderReadouts();',
    '  drawStopwatchCanvas();',
    '  drawScrubberMarks();',
    '  drawMainCanvas();',
    '  renderConceptCards();',
    '}',
    '',
    'function animTick(ts) {',
    '  if (STATE.playing && STATE.evalActive && STATE.evalActive.rows.length > 0) {',
    '    if (!STATE.lastRafMs) STATE.lastRafMs = ts;',
    '    const dt = ts - STATE.lastRafMs;',
    '    STATE.lastRafMs = ts;',
    '    STATE.accMs += dt * STATE.speed;',
    '    const stepMs = 450;',
    '    while (STATE.accMs >= stepMs) {',
    '      STATE.accMs -= stepMs;',
    '      if (STATE.frameIdx < STATE.evalActive.rows.length - 1) {',
    '        STATE.frameIdx++;',
    '      } else {',
    '        STATE.playing = false;',
    '        document.getElementById("btnPlay").textContent = "▶ Putar";',
    '        break;',
    '      }',
    '    }',
    '    document.getElementById("rngFrame").value = String(STATE.frameIdx);',
    '    renderReadouts();',
    '    drawStopwatchCanvas();',
    '    drawMainCanvas();',
    '  } else {',
    '    STATE.lastRafMs = ts;',
    '  }',
    '  requestAnimationFrame(animTick);',
    '}',
    '',
    'function bindEvents() {',
    '  document.getElementById("btnLoadRow").onclick = function() {',
    '    const r = Number(document.getElementById("inpRow").value);',
    '    if (!isNaN(r) && r > 0) requestPayload({ rekapRow: r });',
    '  };',
    '  document.getElementById("inpRow").onkeydown = function(e) {',
    '    if (e.key === "Enter") document.getElementById("btnLoadRow").click();',
    '  };',
    '  document.getElementById("btnPrev").onclick = function() { navigateDelta(-1); };',
    '  document.getElementById("btnNext").onclick = function() { navigateDelta(1); };',
    '  document.getElementById("selTrial").onchange = function() {',
    '    if (this.value) requestPayload({ sheetName: this.value });',
    '  };',
    '  document.getElementById("selPreset").onchange = function() {',
    '    STATE.presetCode = this.value;',
    '    recomputeActiveEval(true);',
    '  };',
    '  document.getElementById("selMode").onchange = function() {',
    '    STATE.evalModeOverride = this.value;',
    '    recomputeActiveEval(true);',
    '  };',
    '  document.getElementById("focusPills").onclick = function(e) {',
    '    const btn = e.target.closest("[data-focus]");',
    '    if (!btn) return;',
    '    STATE.focusMode = btn.getAttribute("data-focus");',
    '    document.querySelectorAll("#focusPills .pill").forEach((b) => b.classList.remove("active"));',
    '    btn.classList.add("active");',
    '    if (STATE.focusMode === "delta" || STATE.focusMode === "nf") { STATE.zoomMode = "tail"; document.getElementById("btnZoom").textContent = "Skala: Ekor"; }',
    '    renderAll();',
    '  };',
    '  document.getElementById("filterCatalog").onclick = function(e) {',
    '    const btn = e.target.closest("[data-filter]");',
    '    if (!btn) return;',
    '    STATE.filterType = btn.getAttribute("data-filter");',
    '    document.querySelectorAll("#filterCatalog .fpill").forEach((b) => b.classList.remove("active"));',
    '    btn.classList.add("active");',
    '    populateTrialSelect();',
    '  };',
    '  document.getElementById("btnPlay").onclick = function() {',
    '    if (!STATE.evalActive) return;',
    '    if (!STATE.playing && STATE.frameIdx >= STATE.evalActive.rows.length - 1) STATE.frameIdx = 0;',
    '    STATE.playing = !STATE.playing;',
    '    STATE.lastRafMs = 0;',
    '    this.textContent = STATE.playing ? "⏸ Jeda" : "▶ Putar";',
    '  };',
    '  document.getElementById("btnFirst").onclick = function() { STATE.playing = false; document.getElementById("btnPlay").textContent = "▶ Putar"; STATE.frameIdx = 0; document.getElementById("rngFrame").value = "0"; renderReadouts(); drawStopwatchCanvas(); drawMainCanvas(); };',
    '  document.getElementById("btnLast").onclick = function() { STATE.playing = false; document.getElementById("btnPlay").textContent = "▶ Putar"; STATE.frameIdx = Math.max(0, STATE.evalActive.rows.length - 1); document.getElementById("rngFrame").value = String(STATE.frameIdx); renderReadouts(); drawStopwatchCanvas(); drawMainCanvas(); };',
    '  document.getElementById("btnStepBack").onclick = function() { STATE.playing = false; document.getElementById("btnPlay").textContent = "▶ Putar"; STATE.frameIdx = Math.max(0, STATE.frameIdx - 1); document.getElementById("rngFrame").value = String(STATE.frameIdx); renderReadouts(); drawStopwatchCanvas(); drawMainCanvas(); };',
    '  document.getElementById("btnStepFwd").onclick = function() { STATE.playing = false; document.getElementById("btnPlay").textContent = "▶ Putar"; STATE.frameIdx = Math.min(STATE.evalActive.rows.length - 1, STATE.frameIdx + 1); document.getElementById("rngFrame").value = String(STATE.frameIdx); renderReadouts(); drawStopwatchCanvas(); drawMainCanvas(); };',
    '  document.getElementById("btnJumpLock").onclick = function() {',
    '    STATE.playing = false; document.getElementById("btnPlay").textContent = "▶ Putar";',
    '    const ev = STATE.evalActive;',
    '    STATE.frameIdx = ev.locked && ev.lockInfo ? ev.lockInfo.pos : (ev.allResetEvents.length ? ev.allResetEvents[ev.allResetEvents.length - 1].pos : Math.max(0, ev.rows.length - 1));',
    '    document.getElementById("rngFrame").value = String(STATE.frameIdx);',
    '    renderReadouts(); drawStopwatchCanvas(); drawMainCanvas();',
    '  };',
    '  document.getElementById("rngFrame").oninput = function() {',
    '    STATE.playing = false; document.getElementById("btnPlay").textContent = "▶ Putar";',
    '    STATE.frameIdx = Number(this.value) || 0;',
    '    renderReadouts(); drawStopwatchCanvas(); drawMainCanvas();',
    '  };',
    '  document.getElementById("selSpeed").onchange = function() { STATE.speed = Number(this.value) || 1; };',
    '  document.getElementById("btnAxis").onclick = function() {',
    '    STATE.yAxis = STATE.yAxis === "o2" ? "n2" : "o2";',
    '    this.textContent = "Sumbu: " + (STATE.yAxis === "o2" ? "O2%" : "N2%");',
    '    drawMainCanvas();',
    '  };',
    '  document.getElementById("btnZoom").onclick = function() {',
    '    const order = ["auto", "tail", "full"];',
    '    const labels = { auto: "Auto", tail: "Ekor", full: "Penuh" };',
    '    STATE.zoomMode = order[(order.indexOf(STATE.zoomMode) + 1) % order.length];',
    '    this.textContent = "Skala: " + labels[STATE.zoomMode];',
    '    drawMainCanvas();',
    '  };',
    '  document.getElementById("btnHeight").onclick = function() {',
    '    STATE.tallCanvas = !STATE.tallCanvas;',
    '    document.getElementById("cvWrap").classList.toggle("tall", STATE.tallCanvas);',
    '    this.textContent = "Tinggi: " + (STATE.tallCanvas ? "720px" : "560px");',
    '    drawMainCanvas();',
    '  };',
    '  document.getElementById("btnJumpCurve").onclick = function() {',
    '    const el = document.getElementById("curveSection");',
    '    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "start" });',
    '  };',
    '  const cv = document.getElementById("cvMain");',
    '  const tip = document.getElementById("cvTip");',
    '  cv.onmousemove = function(e) {',
    '    if (!STATE.evalActive || !STATE.evalActive.rows.length) return;',
    '    const rect = cv.getBoundingClientRect();',
    '    const mx = e.clientX - rect.left;',
    '    const my = e.clientY - rect.top;',
    '    const rows = STATE.evalActive.rows;',
    '    const padL = 68, padR = 28, plotW = Math.max(10, rect.width - padL - padR);',
    '    const frac = Math.max(0, Math.min(1, (mx - padL) / plotW));',
    '    const tTarget = rows[0].t_s + frac * (rows[rows.length - 1].t_s - rows[0].t_s);',
    '    let best = rows[0], bestD = Infinity;',
    '    for (let i = 0; i < rows.length; i++) {',
    '      const d = Math.abs(rows[i].t_s - tTarget);',
    '      if (d < bestD) { bestD = d; best = rows[i]; }',
    '    }',
    '    tip.style.display = "block";',
    '    tip.style.left = Math.min(rect.width - 190, Math.max(8, mx + 12)) + "px";',
    '    tip.style.top = Math.min(rect.height - 95, Math.max(12, my - 20)) + "px";',
    '    tip.innerHTML = "<b>#" + best.idx + " @ " + fmt(best.t_s, 1) + "s</b><br>" +',
    '      "O2 Cal: " + fmt(best.o2_cal, 2) + "% | Raw: " + fmt(best.o2_raw, 2) + "%<br>" +',
    '      "N2: " + fmt(best.n2_inst, 2) + "% | P: " + (best.pressure_mbar !== null ? fmt(best.pressure_mbar, 1) + " mbar" : "-") + "<br>" +',
    '      "Range: " + fmt(best.win_range, 4) + " | SD: " + fmt(best.win_stddev, 4) + "<br>" +',
    '      "|Slope|: " + fmt(best.win_abs_slope, 5) + " | Timer: " + (best.stable_ms / 1000).toFixed(1) + "s";',
    '  };',
    '  cv.onmouseleave = function() { tip.style.display = "none"; };',
    '  window.onresize = function() { renderAll(); };',
    '}',
    '',
    'populatePresetDropdown();',
    'populateTrialSelect();',
    'bindEvents();',
    'if (BOOT.initialPayload) { applyPayload(BOOT.initialPayload); }',
    'requestAnimationFrame(animTick);',
    '</script>',
    '</body>',
    '</html>'
  ];

  return lines.join('\n');
}


