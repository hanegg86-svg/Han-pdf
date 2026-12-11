// Configure PDF.js worker
if (typeof pdfjsLib !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
}

const AVAILABLE_FONTS = [
  'Angsana New',
  'Cordia New',
  'Sarabun',
  'Noto Serif Thai',
  'Charmonman',
  'Prompt',
  'Kanit',
  'IBM Plex Sans Thai',
  'Mitr',
  'Sriracha',
  'Chakra Petch',
];

const AVAILABLE_FONT_SIZES = [8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32, 36, 48, 64];

// Baseline ratio calibrated for Thai fonts (Ascent from top of 1.0 line-height box to text baseline)
const BASELINE_RATIO = 0.80;

// Angsana New and Cordia New have smaller x-height/cap-height per pt (~0.74x) compared to modern Thai web fonts
const FONT_VISUAL_SCALE = {
  'Angsana New': 0.74,
  'Cordia New': 0.74,
};

function getEffectiveFontPt(family, nominalPt) {
  const ratio = FONT_VISUAL_SCALE[family] || 1.0;
  return Math.round(nominalPt * ratio * 100) / 100;
}

function getCssFontStack(family) {
  if (family === 'Angsana New') {
    return "'Angsana New', 'Noto Serif Thai', 'Sarabun', serif";
  }
  if (family === 'Cordia New') {
    return "'Cordia New', 'Sarabun', 'Prompt', sans-serif";
  }
  return `'${family || 'Sarabun'}', 'Inter', sans-serif`;
}

const state = {
  pdfBytes: null,
  pdfDocProxy: null,
  fileName: 'sample-document.pdf',
  currentPage: 1,
  totalPages: 1,
  scale: 1.2,
  toolMode: 'text',        // 'pan' | 'move' | 'text' | 'whiteout'
  prevModeBeforeSpace: null,
  showGuidelines: true,    // Toggle for live alignment guidelines & baseline snap
  pageTextBaselines: [],   // Sorted unique Y coordinates (in top-down PDF pt) of original text baselines
  pageTextSamples: [],     // Extracted { text, fontSize, fontFamily, y } from PDF.js for AI calibration
  activeColor: '#111827',
  activeFontSize: 16,
  activeFontFamily: 'Sarabun',
  activeBold: false,
  annotations: [],         // { id, page, text, pdfX, pdfY, fontSize, color, fontFamily, bold }
  whiteouts: [],           // { id, page, pdfX, pdfY, pdfWidth, pdfHeight }
  images: [],              // { id, page, dataUrl, pdfX, pdfY, pdfWidth, pdfHeight, aspectRatio }
  selectedId: null,
  fontCache: {},
  renderTask: null,
  externalPdf: {
    bytes: null,
    docProxy: null,
    fileName: '',
    selectedPages: new Set(),
  },
};

const FONT_URLS = {
  'Angsana New|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/notoserifthai/NotoSerifThai%5Bwdth%2Cwght%5D.ttf',
  'Angsana New|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/notoserifthai/NotoSerifThai%5Bwdth%2Cwght%5D.ttf',
  'Cordia New|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/sarabun/Sarabun-Regular.ttf',
  'Cordia New|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/sarabun/Sarabun-Bold.ttf',
  'Sarabun|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/sarabun/Sarabun-Regular.ttf',
  'Sarabun|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/sarabun/Sarabun-Bold.ttf',
  'Noto Serif Thai|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/notoserifthai/NotoSerifThai%5Bwdth%2Cwght%5D.ttf',
  'Noto Serif Thai|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/notoserifthai/NotoSerifThai%5Bwdth%2Cwght%5D.ttf',
  'Charmonman|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/charmonman/Charmonman-Regular.ttf',
  'Charmonman|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/charmonman/Charmonman-Bold.ttf',
  'Prompt|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/prompt/Prompt-Regular.ttf',
  'Prompt|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/prompt/Prompt-Bold.ttf',
  'Kanit|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/kanit/Kanit-Regular.ttf',
  'Kanit|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/kanit/Kanit-Bold.ttf',
  'IBM Plex Sans Thai|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/ibmplexsansthai/IBMPlexSansThai-Regular.ttf',
  'IBM Plex Sans Thai|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/ibmplexsansthai/IBMPlexSansThai-Bold.ttf',
  'Mitr|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/mitr/Mitr-Regular.ttf',
  'Mitr|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/mitr/Mitr-Bold.ttf',
  'Sriracha|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/sriracha/Sriracha-Regular.ttf',
  'Sriracha|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/sriracha/Sriracha-Regular.ttf',
  'Chakra Petch|regular': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/chakrapetch/ChakraPetch-Regular.ttf',
  'Chakra Petch|bold': 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/chakrapetch/ChakraPetch-Bold.ttf',
};

// --- IndexedDB Persistence (Workspace & Local Settings) ---
const DB_NAME = 'PDFStudioWorkspaceDB';
const DB_VERSION = 2;
const DB_STORE = 'workspace';
const SETTINGS_STORE = 'settings';

function openWorkspaceDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE);
      }
      if (!db.objectStoreNames.contains(SETTINGS_STORE)) {
        db.createObjectStore(SETTINGS_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveGeminiApiKey(apiKey) {
  try {
    const db = await openWorkspaceDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(SETTINGS_STORE, 'readwrite');
      tx.objectStore(SETTINGS_STORE).put(apiKey, 'geminiApiKey');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (_) {}
}

async function loadGeminiApiKey() {
  try {
    const db = await openWorkspaceDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(SETTINGS_STORE, 'readonly');
      const req = tx.objectStore(SETTINGS_STORE).get('geminiApiKey');
      req.onsuccess = () => resolve(req.result || '');
      req.onerror = () => resolve('');
    });
  } catch (_) {
    return '';
  }
}

async function clearGeminiApiKey() {
  try {
    const db = await openWorkspaceDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(SETTINGS_STORE, 'readwrite');
      tx.objectStore(SETTINGS_STORE).delete('geminiApiKey');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (_) {}
}

let saveTimer = null;
function scheduleSaveWorkspace() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (!state.pdfBytes) return;
    try {
      const db = await openWorkspaceDB();
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put({
        pdfBytes: state.pdfBytes,
        fileName: state.fileName,
        annotations: state.annotations,
        whiteouts: state.whiteouts,
        images: state.images,
        updatedAt: Date.now(),
      }, 'current');
      const badge = document.getElementById('saveStateBadge');
      if (badge) badge.textContent = 'บันทึกแล้ว';
    } catch (_) {}
  }, 400);
}

async function loadSavedWorkspace() {
  try {
    const db = await openWorkspaceDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get('current');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (_) {
    return null;
  }
}

function showToast(msg, duration = 2400) {
  const toastEl = document.getElementById('toast');
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.remove('opacity-0');
  toastEl.classList.add('opacity-100');
  clearTimeout(toastEl._timer);
  toastEl._timer = setTimeout(() => {
    toastEl.classList.remove('opacity-100');
    toastEl.classList.add('opacity-0');
  }, duration);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m]));
}

function hexToRgbNorm(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return PDFLib.rgb(r, g, b);
}

function snapToNearestFontSize(rawSize) {
  const target = Number(rawSize) || 16;
  return AVAILABLE_FONT_SIZES.reduce((prev, curr) =>
    Math.abs(curr - target) < Math.abs(prev - target) ? curr : prev
  );
}

function normalizeFontSizeValue(rawSize) {
  const num = Number(rawSize);
  if (Number.isNaN(num)) return 16;
  const clamped = Math.min(72, Math.max(6, num));
  return Math.round(clamped * 2) / 2; // allows 0.5pt increments
}

async function getFontBytes(family, isBold) {
  const weight = isBold ? 'bold' : 'regular';
  const key = `${family}|${weight}`;
  if (state.fontCache[key]) return state.fontCache[key];

  const url = FONT_URLS[key] || FONT_URLS['Sarabun|regular'];
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Font fetch failed');
    const bytes = new Uint8Array(await res.arrayBuffer());
    state.fontCache[key] = bytes;
    document.querySelectorAll('.font-status-badge').forEach((b) => {
      b.textContent = `${family} พร้อมใช้`;
      b.className = 'font-status-badge font-medium text-emerald-600';
    });
    return bytes;
  } catch (err) {
    return null;
  }
}

async function preloadThaiFont() {
  const bytes = await getFontBytes('Sarabun', false);
  if (!bytes) {
    document.querySelectorAll('.font-status-badge').forEach((b) => {
      b.textContent = 'โหมดพื้นฐาน (EN)';
      b.className = 'font-status-badge font-medium text-slate-500';
    });
  }
}

function mapPdfFontToThaiFamily(rawName) {
  const lower = (rawName || '').toLowerCase();
  if (lower.includes('angsana')) return 'Angsana New';
  if (lower.includes('cordia')) return 'Cordia New';
  if (lower.includes('charmonman') || lower.includes('script') || lower.includes('cursive')) return 'Charmonman';
  if (lower.includes('sriracha') || lower.includes('hand')) return 'Sriracha';
  if (lower.includes('chakra') || lower.includes('mono') || lower.includes('courier') || lower.includes('tech')) return 'Chakra Petch';
  if (lower.includes('ibm') || lower.includes('plex') || lower.includes('roboto') || lower.includes('inter')) return 'IBM Plex Sans Thai';
  if (lower.includes('mitr')) return 'Mitr';
  if (lower.includes('serif') || lower.includes('times') || lower.includes('browallia')) return 'Noto Serif Thai';
  if (lower.includes('prompt') || lower.includes('arial') || lower.includes('helvetica') || lower.includes('tahoma') || lower.includes('sans')) return 'Prompt';
  if (lower.includes('kanit')) return 'Kanit';
  return 'Sarabun';
}

async function detectFontFromCurrentPage(applySelection = false) {
  if (!state.pdfDocProxy) return;
  try {
    const page = await state.pdfDocProxy.getPage(state.currentPage);
    const baseViewport = page.getViewport({ scale: 1.0 });
    const textContent = await page.getTextContent();
    const styles = textContent.styles || {};
    const items = textContent.items || [];
    const fontNames = Object.values(styles).map((st) => st.fontFamily).filter(Boolean);

    const rawBaselines = [];
    const sizeCounts = {};
    const extractedSamples = [];

    for (const item of items) {
      if (!item.str || !item.str.trim() || !Array.isArray(item.transform)) continue;
      const ptHeight = Math.hypot(item.transform[2], item.transform[3]) || Math.abs(item.transform[0]);
      const rawFontName = (styles[item.fontName]?.fontFamily || item.fontName || '').trim();

      if (ptHeight >= 6 && ptHeight <= 72) {
        const roundedPt = Math.round(ptHeight * 2) / 2;
        sizeCounts[roundedPt] = (sizeCounts[roundedPt] || 0) + item.str.trim().length;

        if (extractedSamples.length < 25 && item.str.trim().length >= 2) {
          extractedSamples.push({
            text: item.str.trim().slice(0, 40),
            fontSize: roundedPt,
            rawFont: rawFontName,
            y: Math.round(baseViewport.height - item.transform[5]),
          });
        }
      }

      const pdfBottomUpY = item.transform[5];
      if (typeof pdfBottomUpY === 'number') {
        const topDownBaselineY = baseViewport.height - pdfBottomUpY;
        if (topDownBaselineY > 0 && topDownBaselineY < baseViewport.height) {
          rawBaselines.push(Math.round(topDownBaselineY * 10) / 10);
        }
      }
    }

    state.pageTextSamples = extractedSamples;

    rawBaselines.sort((a, b) => a - b);
    const deduped = [];
    for (const y of rawBaselines) {
      if (deduped.length === 0 || Math.abs(y - deduped[deduped.length - 1]) > 1.5) {
        deduped.push(y);
      }
    }
    state.pageTextBaselines = deduped;

    const detectedSizeEntry = Object.entries(sizeCounts).sort((a, b) => b[1] - a[1])[0];
    const detectedSize = detectedSizeEntry ? Number(detectedSizeEntry[0]) : 16;

    if (fontNames.length === 0) {
      document.querySelectorAll('.detected-font-badge').forEach((b) => (b.textContent = 'ไฟล์สแกน / หน้าว่าง'));
      if (applySelection) showToast('หน้านี้ไม่มี Text Layer ลองใช้ปุ่ม AI ฟอนต์แทนครับ');
      return;
    }

    const primaryRaw = fontNames[0];
    document.querySelectorAll('.detected-font-badge').forEach((b) => (b.textContent = `${primaryRaw} (${detectedSize}pt)`));

    if (applySelection) {
      const matched = mapPdfFontToThaiFamily(primaryRaw);
      const isBold = /bold|black|heavy/i.test(primaryRaw);
      applyFontAndSizeSelection(matched, isBold, detectedSize);
      showToast(`จับคู่: ${matched}${isBold ? ' (หนา)' : ''} ขนาด ${detectedSize} pt`);
    }
  } catch (err) {
    console.error(err);
  }
}

async function createSamplePdfBytes() {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.create();
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await doc.embedFont(StandardFonts.Helvetica);

  const page1 = doc.addPage([595, 842]);
  page1.drawRectangle({ x: 40, y: 740, width: 515, height: 64, color: rgb(0.94, 0.96, 1) });
  page1.drawText('PDF Studio - Sample Document', {
    x: 56, y: 774, size: 20, font: fontBold, color: rgb(0.12, 0.25, 0.65)
  });
  page1.drawText('Page 1 of 2 | Supports Angsana New, Cordia New, and 9 Thai Google Fonts.', {
    x: 56, y: 752, size: 11, font: fontReg, color: rgb(0.35, 0.42, 0.55)
  });

  const fields = [
    { label: 'Document Title:', y: 680 },
    { label: 'Prepared By:', y: 635 },
    { label: 'Date:', y: 590 },
    { label: 'Notes / Comments:', y: 545 },
  ];
  for (const f of fields) {
    page1.drawText(f.label, { x: 56, y: f.y, size: 12, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
    page1.drawLine({
      start: { x: 185, y: f.y - 3 },
      end: { x: 535, y: f.y - 3 },
      thickness: 1,
      color: rgb(0.8, 0.84, 0.9),
    });
  }

  page1.drawRectangle({
    x: 56, y: 360, width: 480, height: 140,
    borderColor: rgb(0.8, 0.84, 0.9), borderWidth: 1, color: rgb(0.99, 0.99, 1)
  });
  page1.drawText('Signature / Image / Stamp Area', {
    x: 70, y: 478, size: 11, font: fontReg, color: rgb(0.55, 0.6, 0.7)
  });

  const page2 = doc.addPage([595, 842]);
  page2.drawText('Page 2 - Additional Notes', {
    x: 56, y: 770, size: 18, font: fontBold, color: rgb(0.12, 0.25, 0.65)
  });
  page2.drawText('Use the Page Manager to delete, duplicate, reorder, or copy pages from another PDF.', {
    x: 56, y: 742, size: 11, font: fontReg, color: rgb(0.35, 0.42, 0.55)
  });

  return await doc.save();
}

async function computeFitWidthScale() {
  if (!state.pdfDocProxy) return 1.0;
  const dropZone = document.getElementById('dropZone');
  const page = await state.pdfDocProxy.getPage(state.currentPage);
  const baseViewport = page.getViewport({ scale: 1.0 });
  const padding = window.innerWidth < 1024 ? 28 : 64;
  const availW = Math.max(240, (dropZone ? dropZone.clientWidth : window.innerWidth) - padding);
  const rawScale = availW / baseViewport.width;
  return Math.min(2.2, Math.max(0.45, Math.round(rawScale * 100) / 100));
}

async function reloadPdfProxyFromStateBytes() {
  const loadingTask = pdfjsLib.getDocument({ data: state.pdfBytes.slice(0) });
  state.pdfDocProxy = await loadingTask.promise;
  state.totalPages = state.pdfDocProxy.numPages;
  if (state.currentPage > state.totalPages) state.currentPage = state.totalPages;
  if (state.currentPage < 1) state.currentPage = 1;
}

async function loadPdfFromBytes(bytes, fileName, restoredAnnotations = [], restoredWhiteouts = [], restoredImages = []) {
  try {
    state.pdfBytes = new Uint8Array(bytes);
    state.fileName = fileName;
    state.annotations = restoredAnnotations;
    state.whiteouts = restoredWhiteouts;
    state.images = restoredImages;
    state.selectedId = null;
    state.currentPage = 1;

    await reloadPdfProxyFromStateBytes();

    const label = document.getElementById('fileNameLabel');
    if (label) label.textContent = fileName;

    state.scale = await computeFitWidthScale();
    await renderCurrentPage();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
  } catch (err) {
    console.error(err);
    showToast('ไม่สามารถเปิดไฟล์ PDF นี้ได้ กรุณาตรวจสอบไฟล์อีกครั้ง');
  }
}

// --- Page Manipulation & Cross-File Merging ---

async function addNewBlankPage() {
  if (!state.pdfBytes) return;
  try {
    const { PDFDocument } = PDFLib;
    const pdfDoc = await PDFDocument.load(state.pdfBytes);
    const pages = pdfDoc.getPages();
    const insertIndex = Math.min(Math.max(0, state.currentPage), pages.length);

    const refPage = pages[state.currentPage - 1] || pages[pages.length - 1];
    const { width, height } = refPage ? refPage.getSize() : { width: 595, height: 842 };

    pdfDoc.insertPage(insertIndex, [width, height]);
    const updatedBytes = await pdfDoc.save();
    const newPageNumber = insertIndex + 1;

    for (const ann of state.annotations) {
      if (ann.page >= newPageNumber) ann.page += 1;
    }
    for (const w of state.whiteouts) {
      if (w.page >= newPageNumber) w.page += 1;
    }
    for (const img of state.images) {
      if (img.page >= newPageNumber) img.page += 1;
    }

    state.pdfBytes = new Uint8Array(updatedBytes);
    await reloadPdfProxyFromStateBytes();
    state.currentPage = newPageNumber;
    state.selectedId = null;

    await renderCurrentPage();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
    showToast(`เพิ่มหน้าเปล่า (หน้า ${newPageNumber} / ${state.totalPages}) เรียบร้อย`);
  } catch (err) {
    console.error(err);
    showToast('เกิดข้อผิดพลาดในการเพิ่มหน้ากระดาษ');
  }
}

async function deletePdfPage(pageNumber) {
  if (!state.pdfBytes) return;
  if (state.totalPages <= 1) {
    showToast('ไม่สามารถลบหน้าสุดท้ายได้ (ต้องมีอย่างน้อย 1 หน้า)');
    return;
  }
  try {
    const { PDFDocument } = PDFLib;
    const pdfDoc = await PDFDocument.load(state.pdfBytes);
    pdfDoc.removePage(pageNumber - 1);
    const updatedBytes = await pdfDoc.save();

    state.annotations = state.annotations
      .filter((a) => a.page !== pageNumber)
      .map((a) => (a.page > pageNumber ? { ...a, page: a.page - 1 } : a));

    state.whiteouts = state.whiteouts
      .filter((w) => w.page !== pageNumber)
      .map((w) => (w.page > pageNumber ? { ...w, page: w.page - 1 } : w));

    state.images = state.images
      .filter((img) => img.page !== pageNumber)
      .map((img) => (img.page > pageNumber ? { ...img, page: img.page - 1 } : img));

    state.pdfBytes = new Uint8Array(updatedBytes);
    state.selectedId = null;
    await reloadPdfProxyFromStateBytes();

    await renderCurrentPage();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
    showToast(`ลบหน้าที่ ${pageNumber} เรียบร้อยแล้ว`);
  } catch (err) {
    console.error(err);
    showToast('เกิดข้อผิดพลาดในการลบหน้ากระดาษ');
  }
}

async function duplicatePdfPage(pageNumber) {
  if (!state.pdfBytes) return;
  try {
    const { PDFDocument } = PDFLib;
    const pdfDoc = await PDFDocument.load(state.pdfBytes);
    const [copiedPage] = await pdfDoc.copyPages(pdfDoc, [pageNumber - 1]);
    const insertIndex = pageNumber;
    pdfDoc.insertPage(insertIndex, copiedPage);
    const updatedBytes = await pdfDoc.save();
    const newPageNum = insertIndex + 1;

    const clonedAnns = [];
    for (const a of state.annotations) {
      if (a.page > pageNumber) a.page += 1;
      else if (a.page === pageNumber) {
        clonedAnns.push({ ...a, id: 'ann_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), page: newPageNum });
      }
    }
    state.annotations.push(...clonedAnns);

    const clonedWhiteouts = [];
    for (const w of state.whiteouts) {
      if (w.page > pageNumber) w.page += 1;
      else if (w.page === pageNumber) {
        clonedWhiteouts.push({ ...w, id: 'wo_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), page: newPageNum });
      }
    }
    state.whiteouts.push(...clonedWhiteouts);

    const clonedImages = [];
    for (const img of state.images) {
      if (img.page > pageNumber) img.page += 1;
      else if (img.page === pageNumber) {
        clonedImages.push({ ...img, id: 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), page: newPageNum });
      }
    }
    state.images.push(...clonedImages);

    state.pdfBytes = new Uint8Array(updatedBytes);
    await reloadPdfProxyFromStateBytes();
    state.currentPage = newPageNum;

    await renderCurrentPage();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
    showToast(`ทำซ้ำหน้าที่ ${pageNumber} เป็นหน้าที่ ${newPageNum} แล้ว`);
  } catch (err) {
    console.error(err);
    showToast('เกิดข้อผิดพลาดในการทำซ้ำหน้ากระดาษ');
  }
}

async function movePdfPage(pageNumber, direction) {
  const targetPage = pageNumber + direction;
  if (!state.pdfBytes || targetPage < 1 || targetPage > state.totalPages) return;

  try {
    const { PDFDocument } = PDFLib;
    const srcDoc = await PDFDocument.load(state.pdfBytes);
    const newDoc = await PDFDocument.create();

    const order = Array.from({ length: state.totalPages }, (_, i) => i + 1);
    const idxA = pageNumber - 1;
    const idxB = targetPage - 1;
    [order[idxA], order[idxB]] = [order[idxB], order[idxA]];

    const copiedPages = await newDoc.copyPages(srcDoc, order.map((p) => p - 1));
    copiedPages.forEach((p) => newDoc.addPage(p));

    const updatedBytes = await newDoc.save();

    const swapPageNum = (p) => {
      if (p === pageNumber) return targetPage;
      if (p === targetPage) return pageNumber;
      return p;
    };

    state.annotations.forEach((a) => (a.page = swapPageNum(a.page)));
    state.whiteouts.forEach((w) => (w.page = swapPageNum(w.page)));
    state.images.forEach((img) => (img.page = swapPageNum(img.page)));

    state.pdfBytes = new Uint8Array(updatedBytes);
    await reloadPdfProxyFromStateBytes();
    state.currentPage = targetPage;

    await renderCurrentPage();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
    showToast(`สลับหน้าที่ ${pageNumber} ไปเป็นหน้าที่ ${targetPage} แล้ว`);
  } catch (err) {
    console.error(err);
    showToast('เกิดข้อผิดพลาดในการสลับลำดับหน้า');
  }
}

async function loadExternalPdfForMerge(file) {
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const loadingTask = pdfjsLib.getDocument({ data: bytes.slice(0) });
    const docProxy = await loadingTask.promise;

    state.externalPdf.bytes = bytes;
    state.externalPdf.docProxy = docProxy;
    state.externalPdf.fileName = file.name;
    state.externalPdf.selectedPages = new Set([1]);
    return true;
  } catch (err) {
    console.error(err);
    showToast('ไม่สามารถอ่านไฟล์ PDF ที่เลือกได้');
    return false;
  }
}

async function importPagesFromExternalPdf() {
  const { bytes, selectedPages, fileName } = state.externalPdf;
  if (!state.pdfBytes || !bytes || selectedPages.size === 0) return;

  try {
    const { PDFDocument } = PDFLib;
    const targetDoc = await PDFDocument.load(state.pdfBytes);
    const externalDoc = await PDFDocument.load(bytes);

    const sortedSelected = Array.from(selectedPages).sort((a, b) => a - b);
    const zeroBasedIndices = sortedSelected.map((p) => p - 1);
    const copiedPages = await targetDoc.copyPages(externalDoc, zeroBasedIndices);

    const insertStartIndex = Math.min(Math.max(0, state.currentPage), targetDoc.getPageCount());
    const count = copiedPages.length;

    copiedPages.forEach((p, idx) => {
      targetDoc.insertPage(insertStartIndex + idx, p);
    });

    const firstInsertedPageNum = insertStartIndex + 1;

    for (const a of state.annotations) {
      if (a.page >= firstInsertedPageNum) a.page += count;
    }
    for (const w of state.whiteouts) {
      if (w.page >= firstInsertedPageNum) w.page += count;
    }
    for (const img of state.images) {
      if (img.page >= firstInsertedPageNum) img.page += count;
    }

    const updatedBytes = await targetDoc.save();
    state.pdfBytes = new Uint8Array(updatedBytes);
    await reloadPdfProxyFromStateBytes();
    state.currentPage = firstInsertedPageNum;
    state.selectedId = null;

    await renderCurrentPage();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
    showToast(`คัดลอก ${count} หน้าจาก "${fileName}" มาแทรกเรียบร้อย!`);
  } catch (err) {
    console.error(err);
    showToast('เกิดข้อผิดพลาดในการคัดลอกหน้าจากไฟล์อื่น');
  }
}

async function renderPageThumbnailToCanvas(docProxy, pageNum, canvasEl, maxWidth = 150) {
  const page = await docProxy.getPage(pageNum);
  const baseVp = page.getViewport({ scale: 1.0 });
  const thumbScale = maxWidth / baseVp.width;
  const viewport = page.getViewport({ scale: thumbScale });

  canvasEl.width = Math.floor(viewport.width);
  canvasEl.height = Math.floor(viewport.height);
  const ctx = canvasEl.getContext('2d');
  await page.render({ canvasContext: ctx, viewport }).promise;
}

async function renderCurrentPage() {
  if (!state.pdfDocProxy) return;

  if (state.renderTask) {
    try { state.renderTask.cancel(); } catch (_) {}
  }

  const pdfCanvas = document.getElementById('pdfCanvas');
  const annotationLayer = document.getElementById('annotationLayer');
  const page = await state.pdfDocProxy.getPage(state.currentPage);
  const viewport = page.getViewport({ scale: state.scale });

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  pdfCanvas.width = Math.floor(viewport.width * dpr);
  pdfCanvas.height = Math.floor(viewport.height * dpr);
  pdfCanvas.style.width = `${viewport.width}px`;
  pdfCanvas.style.height = `${viewport.height}px`;
  annotationLayer.style.width = `${viewport.width}px`;
  annotationLayer.style.height = `${viewport.height}px`;

  const ctx = pdfCanvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  state.renderTask = page.render({ canvasContext: ctx, viewport });

  try {
    await state.renderTask.promise;
  } catch (err) {
    if (err && err.name !== 'RenderingCancelledException') console.error(err);
  }

  updatePageControls();
  renderAnnotationsOverlay();
  detectFontFromCurrentPage(false);
}

function updatePageControls() {
  document.querySelectorAll('.page-indicator').forEach((p) => {
    p.textContent = `${state.currentPage} / ${state.totalPages}`;
  });
  document.querySelectorAll('.prev-page-btn').forEach((b) => {
    b.disabled = state.currentPage <= 1;
  });
  document.querySelectorAll('.next-page-btn').forEach((b) => {
    b.disabled = state.currentPage >= state.totalPages;
  });
  document.querySelectorAll('.zoom-label').forEach((z) => {
    z.textContent = `${Math.round(state.scale * 100)}%`;
  });
}

async function prepareImageBytesForPdf(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const isJpeg = /^data:image\/jpe?g/i.test(dataUrl);
      const outType = isJpeg ? 'image/jpeg' : 'image/png';
      canvas.toBlob(async (blob) => {
        if (!blob) return reject(new Error('Image conversion failed'));
        const buffer = await blob.arrayBuffer();
        resolve({ bytes: new Uint8Array(buffer), isJpeg });
      }, outType, 0.92);
    };
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = dataUrl;
  });
}

async function analyzeFontWithGemini(apiKey, targetContext) {
  const modelId = 'gemini-3.5-flash-lite';
  const pdfCanvas = document.getElementById('pdfCanvas');
  const dataUrl = pdfCanvas.toDataURL('image/jpeg', 0.85);
  const base64Img = dataUrl.split(',')[1];
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  // Get exact page dimensions and extracted PDF.js text layer metrics to calibrate AI size estimation
  let pageDimensionsInfo = '595 x 842 pt (A4)';
  if (state.pdfDocProxy) {
    const page = await state.pdfDocProxy.getPage(state.currentPage);
    const vp = page.getViewport({ scale: 1.0 });
    pageDimensionsInfo = `${Math.round(vp.width)} x ${Math.round(vp.height)} pt`;
  }

  const samplesInfo = (state.pageTextSamples && state.pageTextSamples.length > 0)
    ? `Measured PDF Text Layer samples on this page (exact PDF points): ${JSON.stringify(state.pageTextSamples.slice(0, 15))}`
    : 'No embedded text layer found (scanned image PDF). Estimate visually using the page dimensions above.';

  const contextNote = targetContext
    ? `User target text context: "${targetContext}". Match the exact font family and point size of the surrounding text for this context.`
    : 'Match the dominant body/form text family and exact point size on this page so newly added text blends seamlessly.';

  const promptText = `You are a Thai typography and PDF layout specialist. Analyze this PDF page image (${pageDimensionsInfo}).
${samplesInfo}
${contextNote}

IMPORTANT CALIBRATION RULES FOR THAI FONTS:
- If the document uses classic Thai office fonts (Angsana New or Cordia New), their nominal point size in Microsoft Word is typically 14–16 pt (which visually equals ~10.5–12 pt in modern fonts like Sarabun/Prompt). If you select "Angsana New" or "Cordia New", output its true Word nominal pt (e.g. 14, 15, or 16).
- If you select modern fonts ("Sarabun", "Prompt", "Noto Serif Thai", "Kanit", "IBM Plex Sans Thai", "Mitr", "Charmonman", "Sriracha", "Chakra Petch"), output the exact matching visual pt (typically 10, 11, 12, or 13 pt for body text).
- Rely strongly on the measured PDF Text Layer samples if available!

1) Choose the closest font from ONLY these 11 exact names:
"Angsana New", "Cordia New", "Sarabun", "Noto Serif Thai", "Charmonman", "Prompt", "Kanit", "IBM Plex Sans Thai", "Mitr", "Sriracha", "Chakra Petch".
2) Choose the exact font size in points (pt) between 8 and 64 (0.5 pt increments allowed, e.g., 11, 11.5, 12, 12.5, 13, 14, 15, 16).

Reply ONLY valid JSON: {"recommendedFont":"Angsana New","recommendedSize":15,"isBold":false,"reason":"short explanation in Thai citing the measured size and font style"}`;

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: promptText },
          { inline_data: { mime_type: 'image/jpeg', data: base64Img } }
        ]
      }],
      generationConfig: { responseMimeType: 'application/json' }
    })
  });

  if (!resp.ok) {
    const errData = await resp.json().catch(() => ({}));
    throw new Error(errData?.error?.message || `HTTP ${resp.status}`);
  }

  const data = await resp.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = JSON.parse(rawText);
  return {
    chosenFont: AVAILABLE_FONTS.includes(parsed.recommendedFont) ? parsed.recommendedFont : 'Sarabun',
    chosenSize: normalizeFontSizeValue(parsed.recommendedSize || 16),
    isBold: Boolean(parsed.isBold),
    reason: parsed.reason || '',
  };
}

async function exportEditedPdf() {
  if (!state.pdfBytes) return;
  const downloadBtn = document.getElementById('downloadBtn');
  if (downloadBtn) downloadBtn.disabled = true;

  try {
    const { PDFDocument, StandardFonts } = PDFLib;
    const pdfDoc = await PDFDocument.load(state.pdfBytes);
    if (typeof fontkit !== 'undefined') {
      pdfDoc.registerFontkit(fontkit);
    }

    const embeddedFontsMap = {};
    const fallbackFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fallbackBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    async function resolveEmbeddedFont(family, isBold) {
      const key = `${family}|${isBold ? 'bold' : 'regular'}`;
      if (embeddedFontsMap[key]) return embeddedFontsMap[key];
      if (typeof fontkit !== 'undefined') {
        const bytes = await getFontBytes(family, isBold);
        if (bytes) {
          embeddedFontsMap[key] = await pdfDoc.embedFont(bytes);
          return embeddedFontsMap[key];
        }
      }
      return isBold ? fallbackBold : fallbackFont;
    }

    const pages = pdfDoc.getPages();
    let skippedNonAscii = false;

    // Layer 1: Whiteout rectangles
    for (const w of state.whiteouts) {
      const page = pages[w.page - 1];
      if (!page) continue;
      const { height: pageHeight } = page.getSize();
      const pdfY = pageHeight - w.pdfY - w.pdfHeight;
      page.drawRectangle({
        x: w.pdfX,
        y: pdfY,
        width: w.pdfWidth,
        height: w.pdfHeight,
        color: PDFLib.rgb(1, 1, 1),
      });
    }

    // Layer 2: Embedded Images
    for (const imgItem of state.images) {
      const page = pages[imgItem.page - 1];
      if (!page || !imgItem.dataUrl) continue;
      try {
        const { bytes, isJpeg } = await prepareImageBytesForPdf(imgItem.dataUrl);
        const embeddedImg = isJpeg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
        const { height: pageHeight } = page.getSize();
        const pdfY = pageHeight - imgItem.pdfY - imgItem.pdfHeight;
        page.drawImage(embeddedImg, {
          x: imgItem.pdfX,
          y: pdfY,
          width: imgItem.pdfWidth,
          height: imgItem.pdfHeight,
        });
      } catch (imgErr) {
        console.error('Image embed error:', imgErr);
      }
    }

    // Layer 3: Text Annotations with exact Baseline alignment and Angsana/Cordia visual scale parity
    for (const ann of state.annotations) {
      if (!ann.text.trim()) continue;
      const page = pages[ann.page - 1];
      if (!page) continue;

      const family = ann.fontFamily || 'Sarabun';
      const effectivePt = getEffectiveFontPt(family, ann.fontSize);
      const { height: pageHeight } = page.getSize();
      const baselineTopDownY = ann.pdfY + effectivePt * BASELINE_RATIO;
      const pdfY = pageHeight - baselineTopDownY;
      const fontToUse = await resolveEmbeddedFont(family, Boolean(ann.bold));

      try {
        page.drawText(ann.text, {
          x: ann.pdfX,
          y: pdfY,
          size: effectivePt,
          font: fontToUse,
          color: hexToRgbNorm(ann.color),
        });
      } catch (drawErr) {
        skippedNonAscii = true;
      }
    }

    const outBytes = await pdfDoc.save();
    const blob = new Blob([outBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const outName = state.fileName.replace(/\.pdf$/i, '') + '_edited.pdf';
    a.href = url;
    a.download = outName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    if (skippedNonAscii) {
      showToast('ดาวน์โหลดแล้ว (บางข้อความภาษาไทยอาจข้ามเพราะโหลดฟอนต์ไม่สำเร็จ)', 3500);
    } else {
      showToast(`ดาวน์โหลด ${outName} สำเร็จ!`);
    }
  } catch (err) {
    console.error(err);
    showToast('เกิดข้อผิดพลาดในการสร้างไฟล์ PDF');
  } finally {
    if (downloadBtn) downloadBtn.disabled = false;
  }
}
