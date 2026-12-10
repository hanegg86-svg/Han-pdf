// Configure PDF.js worker
if (typeof pdfjsLib !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
}

const AVAILABLE_FONTS = [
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

const AVAILABLE_FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64];

const state = {
  pdfBytes: null,
  pdfDocProxy: null,
  fileName: 'sample-document.pdf',
  currentPage: 1,
  totalPages: 1,
  scale: 1.2,
  toolMode: 'text',        // 'pan' | 'text' | 'whiteout'
  prevModeBeforeSpace: null,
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
};

const FONT_URLS = {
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

// --- IndexedDB Persistence ---
const DB_NAME = 'PDFStudioWorkspaceDB';
const DB_STORE = 'workspace';

function openWorkspaceDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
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
  if (lower.includes('charmonman') || lower.includes('script') || lower.includes('cursive')) return 'Charmonman';
  if (lower.includes('sriracha') || lower.includes('hand')) return 'Sriracha';
  if (lower.includes('chakra') || lower.includes('mono') || lower.includes('courier') || lower.includes('tech')) return 'Chakra Petch';
  if (lower.includes('ibm') || lower.includes('plex') || lower.includes('roboto') || lower.includes('inter')) return 'IBM Plex Sans Thai';
  if (lower.includes('mitr')) return 'Mitr';
  if (lower.includes('serif') || lower.includes('angsana') || lower.includes('cordia') || lower.includes('times') || lower.includes('browallia')) return 'Noto Serif Thai';
  if (lower.includes('prompt') || lower.includes('arial') || lower.includes('helvetica') || lower.includes('tahoma') || lower.includes('sans')) return 'Prompt';
  if (lower.includes('kanit')) return 'Kanit';
  return 'Sarabun';
}

async function detectFontFromCurrentPage(applySelection = false) {
  if (!state.pdfDocProxy) return;
  try {
    const page = await state.pdfDocProxy.getPage(state.currentPage);
    const textContent = await page.getTextContent();
    const styles = textContent.styles || {};
    const items = textContent.items || [];
    const fontNames = Object.values(styles).map((st) => st.fontFamily).filter(Boolean);

    const sizeCounts = {};
    for (const item of items) {
      if (!item.str || !item.str.trim() || !Array.isArray(item.transform)) continue;
      const ptHeight = Math.hypot(item.transform[2], item.transform[3]) || Math.abs(item.transform[0]);
      if (ptHeight >= 6 && ptHeight <= 72) {
        const snapped = snapToNearestFontSize(ptHeight);
        sizeCounts[snapped] = (sizeCounts[snapped] || 0) + item.str.trim().length;
      }
    }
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
  page1.drawText('Page 1 of 2 | Add text, insert images, whiteout text, or insert blank pages.', {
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
  page2.drawText('Works seamlessly on both Smartphone touchscreens and Notebook browsers.', {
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

async function loadPdfFromBytes(bytes, fileName, restoredAnnotations = [], restoredWhiteouts = [], restoredImages = []) {
  try {
    state.pdfBytes = new Uint8Array(bytes);
    state.fileName = fileName;
    state.annotations = restoredAnnotations;
    state.whiteouts = restoredWhiteouts;
    state.images = restoredImages;
    state.selectedId = null;
    state.currentPage = 1;

    const loadingTask = pdfjsLib.getDocument({ data: state.pdfBytes.slice(0) });
    state.pdfDocProxy = await loadingTask.promise;
    state.totalPages = state.pdfDocProxy.numPages;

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

async function addNewBlankPage() {
  if (!state.pdfBytes) return;
  try {
    const { PDFDocument } = PDFLib;
    const pdfDoc = await PDFDocument.load(state.pdfBytes);
    const pages = pdfDoc.getPages();
    const insertIndex = Math.min(Math.max(0, state.currentPage), pages.length);

    // Match size of current page, fallback to A4 (595 x 842 pt)
    const refPage = pages[state.currentPage - 1] || pages[pages.length - 1];
    const { width, height } = refPage ? refPage.getSize() : { width: 595, height: 842 };

    pdfDoc.insertPage(insertIndex, [width, height]);
    const updatedBytes = await pdfDoc.save();
    const newPageNumber = insertIndex + 1;

    // Shift page numbers for existing items located after the inserted page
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
    const loadingTask = pdfjsLib.getDocument({ data: state.pdfBytes.slice(0) });
    state.pdfDocProxy = await loadingTask.promise;
    state.totalPages = state.pdfDocProxy.numPages;
    state.currentPage = newPageNumber;
    state.selectedId = null;

    await renderCurrentPage();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
    showToast(`เพิ่มหน้าใหม่ (หน้า ${newPageNumber} / ${state.totalPages}) เรียบร้อย`);
  } catch (err) {
    console.error(err);
    showToast('เกิดข้อผิดพลาดในการเพิ่มหน้ากระดาษ');
  }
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

// Convert any browser image DataURL (PNG/JPG/WebP) to normalized PNG/JPEG bytes for pdf-lib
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

  const contextNote = targetContext
    ? `User target text context: "${targetContext}". Match font style and point size specifically for this purpose on the page.`
    : 'Match the dominant body/form text style and point size on this page so newly added text blends naturally.';

  const promptText = `Analyze the typography and visual scale of text in this PDF page image (standard page height ~842 pt).
${contextNote}
1) Choose the closest Thai Google Font from ONLY these 9 exact names:
"Sarabun" (standard Thai document with loops),
"Noto Serif Thai" (formal serif),
"Charmonman" (calligraphic/ornate header),
"Prompt" (clean modern loopless),
"Kanit" (bold modern geometric),
"IBM Plex Sans Thai" (corporate/technical clean),
"Mitr" (friendly rounded),
"Sriracha" (neat handwriting/form fill),
"Chakra Petch" (angular/technical spec).
2) Choose the most appropriate font size in points (pt) from ONLY these 15 exact numbers: [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64].
Reply ONLY valid JSON: {"recommendedFont":"Sarabun","recommendedSize":16,"isBold":false,"reason":"short explanation in Thai explaining both font choice and size"}`;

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
    chosenSize: snapToNearestFontSize(parsed.recommendedSize || 16),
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

    // Layer 3: Text Annotations on top
    for (const ann of state.annotations) {
      if (!ann.text.trim()) continue;
      const page = pages[ann.page - 1];
      if (!page) continue;

      const { height: pageHeight } = page.getSize();
      const pdfY = pageHeight - ann.pdfY - ann.fontSize;
      const fontToUse = await resolveEmbeddedFont(ann.fontFamily || 'Sarabun', Boolean(ann.bold));

      try {
        page.drawText(ann.text, {
          x: ann.pdfX,
          y: pdfY,
          size: ann.fontSize,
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
