function syncAllControlsUI() {
  document.querySelectorAll('.font-family-select').forEach((s) => (s.value = state.activeFontFamily));

  document.querySelectorAll('.font-size-select').forEach((s) => {
    const strVal = String(state.activeFontSize);
    let existingOpt = Array.from(s.options).find((o) => Number(o.value) === Number(state.activeFontSize));
    if (!existingOpt) {
      const customOpt = document.createElement('option');
      customOpt.value = strVal;
      customOpt.textContent = `${strVal} pt`;
      s.insertBefore(customOpt, s.firstChild);
    }
    s.value = strVal;
  });

  document.querySelectorAll('.bold-toggle-btn').forEach((btn) => {
    const isDesktop = btn.closest('aside') !== null;
    if (isDesktop) {
      btn.className = state.activeBold
        ? 'bold-toggle-btn w-full py-1.5 rounded-lg border border-blue-600 bg-blue-600 text-white text-xs font-bold shadow-xs transition'
        : 'bold-toggle-btn w-full py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 transition';
    } else {
      btn.className = state.activeBold
        ? 'bold-toggle-btn w-full py-2.5 rounded-xl border border-blue-600 bg-blue-600 text-white text-sm font-bold shadow-xs transition'
        : 'bold-toggle-btn w-full py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-slate-700 transition';
    }
  });

  document.querySelectorAll('.color-btn').forEach((b) => {
    const active = b.dataset.color === state.activeColor;
    b.classList.toggle('ring-2', active);
    b.classList.toggle('ring-offset-2', active);
    b.classList.toggle('ring-blue-500', active);
  });

  document.querySelectorAll('.toggle-guideline-btn').forEach((btn) => {
    const isMobilePill = btn.closest('.fixed') !== null;
    if (isMobilePill) {
      btn.className = state.showGuidelines
        ? 'toggle-guideline-btn lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-500 text-white text-[11px] font-bold transition'
        : 'toggle-guideline-btn lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/10 text-slate-300 text-[11px] font-medium transition';
    } else {
      btn.className = state.showGuidelines
        ? 'toggle-guideline-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition bg-amber-500 text-white shadow-xs'
        : 'toggle-guideline-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition text-slate-700 hover:bg-white/70';
    }
  });

  const badgeDesktop = document.getElementById('selectedBadgeDesktop');
  if (badgeDesktop) {
    const hasSelText = state.annotations.some((a) => a.id === state.selectedId);
    badgeDesktop.textContent = hasSelText ? 'กำลังแก้ไขกล่องที่เลือก' : 'ค่าเริ่มต้น';
    badgeDesktop.className = hasSelText
      ? 'text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full'
      : 'text-[11px] font-medium text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full';
  }
}

// --- Alignment Guidelines & Magnetic Baseline Snap ---

function getBaselineCandidatesForCurrentPage(excludeId = null) {
  const candidates = [...(state.pageTextBaselines || [])];
  for (const ann of state.annotations) {
    if (ann.page === state.currentPage && ann.id !== excludeId) {
      const effPt = getEffectiveFontPt(ann.fontFamily || 'Sarabun', ann.fontSize);
      candidates.push(ann.pdfY + effPt * BASELINE_RATIO);
    }
  }
  return candidates;
}

function snapBaselineY(rawTopPdfY, effectiveFontPt, excludeId = null) {
  const rawBaseline = rawTopPdfY + effectiveFontPt * BASELINE_RATIO;
  if (!state.showGuidelines) {
    return { pdfY: Math.max(0, rawTopPdfY), baselineY: rawBaseline, snapped: false };
  }

  const candidates = getBaselineCandidatesForCurrentPage(excludeId);
  const snapThresholdPt = 3.5;
  let closestBaseline = null;
  let minDiff = Infinity;

  for (const cand of candidates) {
    const diff = Math.abs(rawBaseline - cand);
    if (diff <= snapThresholdPt && diff < minDiff) {
      minDiff = diff;
      closestBaseline = cand;
    }
  }

  if (closestBaseline !== null) {
    return {
      pdfY: Math.max(0, closestBaseline - effectiveFontPt * BASELINE_RATIO),
      baselineY: closestBaseline,
      snapped: true,
    };
  }

  return {
    pdfY: Math.max(0, rawTopPdfY),
    baselineY: rawBaseline,
    snapped: false,
  };
}

function updateLiveGuidelines(pdfX, baselinePdfY, snapped = false, labelText = '') {
  const layer = document.getElementById('guidelineLayer');
  const lineH = document.getElementById('guideLineH');
  const lineV = document.getElementById('guideLineV');
  const badge = document.getElementById('guideBadge');
  if (!layer || !lineH || !lineV) return;

  if (!state.showGuidelines || baselinePdfY === null) {
    layer.classList.add('hidden');
    lineH.classList.add('hidden');
    lineV.classList.add('hidden');
    return;
  }

  layer.classList.remove('hidden');
  lineH.classList.remove('hidden');
  lineH.style.top = `${baselinePdfY * state.scale}px`;
  lineH.classList.toggle('snapped', Boolean(snapped));

  if (badge) {
    badge.textContent = labelText || (snapped ? 'ตรงระดับบรรทัดแล้ว ✓' : `ฐาน ${baselinePdfY.toFixed(1)} pt`);
  }

  if (typeof pdfX === 'number') {
    lineV.classList.remove('hidden');
    lineV.style.left = `${pdfX * state.scale}px`;
  } else {
    lineV.classList.add('hidden');
  }
}

function hideLiveGuidelines() {
  updateLiveGuidelines(null, null, false);
}

function refreshGuidelineForSelected() {
  if (!state.showGuidelines || !state.selectedId) {
    hideLiveGuidelines();
    return;
  }
  const selAnn = state.annotations.find((a) => a.id === state.selectedId && a.page === state.currentPage);
  if (selAnn) {
    const effPt = getEffectiveFontPt(selAnn.fontFamily || 'Sarabun', selAnn.fontSize);
    const baseY = selAnn.pdfY + effPt * BASELINE_RATIO;
    const candidates = getBaselineCandidatesForCurrentPage(selAnn.id);
    const isAligned = candidates.some((c) => Math.abs(c - baseY) < 0.6);
    updateLiveGuidelines(selAnn.pdfX, baseY, isAligned);
    return;
  }
  hideLiveGuidelines();
}

function nudgeSelectedItem(dxPt, dyPt) {
  if (!state.selectedId) {
    showToast('แตะเลือกข้อความ รูปภาพ หรือกรอบปิดทับก่อนขยับครับ');
    return;
  }

  const ann = state.annotations.find((a) => a.id === state.selectedId);
  if (ann) {
    ann.pdfX = Math.max(0, Math.round((ann.pdfX + dxPt) * 10) / 10);
    ann.pdfY = Math.max(0, Math.round((ann.pdfY + dyPt) * 10) / 10);
    renderAnnotationsOverlay();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
    return;
  }

  const img = state.images.find((i) => i.id === state.selectedId);
  if (img) {
    img.pdfX = Math.max(0, Math.round((img.pdfX + dxPt) * 10) / 10);
    img.pdfY = Math.max(0, Math.round((img.pdfY + dyPt) * 10) / 10);
    renderAnnotationsOverlay();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
    return;
  }

  const wo = state.whiteouts.find((w) => w.id === state.selectedId);
  if (wo) {
    wo.pdfX = Math.max(0, Math.round((wo.pdfX + dxPt) * 10) / 10);
    wo.pdfY = Math.max(0, Math.round((wo.pdfY + dyPt) * 10) / 10);
    renderAnnotationsOverlay();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
  }
}

function applyFontAndSizeSelection(family, isBold, fontSize = null) {
  const validFamily = AVAILABLE_FONTS.includes(family) ? family : 'Sarabun';
  state.activeFontFamily = validFamily;
  state.activeBold = Boolean(isBold);

  if (fontSize !== null && !Number.isNaN(Number(fontSize))) {
    state.activeFontSize = normalizeFontSizeValue(fontSize);
  }

  const sel = state.annotations.find((a) => a.id === state.selectedId);
  if (sel) {
    const oldEffPt = getEffectiveFontPt(sel.fontFamily || 'Sarabun', sel.fontSize);
    const oldBaselineY = sel.pdfY + oldEffPt * BASELINE_RATIO;

    sel.fontFamily = validFamily;
    sel.bold = state.activeBold;
    if (fontSize !== null && !Number.isNaN(Number(fontSize))) {
      sel.fontSize = state.activeFontSize;
    }

    const newEffPt = getEffectiveFontPt(sel.fontFamily, sel.fontSize);
    sel.pdfY = Math.max(0, oldBaselineY - newEffPt * BASELINE_RATIO);

    renderAnnotationsOverlay();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
  }
  syncAllControlsUI();
}

function stepFontSize(deltaPt) {
  const nextSize = normalizeFontSizeValue(state.activeFontSize + deltaPt);
  applyFontAndSizeSelection(state.activeFontFamily, state.activeBold, nextSize);
  showToast(`ขนาดตัวอักษร: ${nextSize} pt`);
}

function syncStyleControlsToSelected(ann) {
  state.activeFontSize = normalizeFontSizeValue(ann.fontSize);
  state.activeColor = ann.color;
  state.activeFontFamily = AVAILABLE_FONTS.includes(ann.fontFamily) ? ann.fontFamily : 'Sarabun';
  state.activeBold = Boolean(ann.bold);
  syncAllControlsUI();
}

function insertImageFromFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('กรุณาเลือกไฟล์รูปภาพ (PNG, JPG หรือ WebP)');
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = reader.result;
    const probeImg = new Image();
    probeImg.onload = async () => {
      const natW = probeImg.naturalWidth || 200;
      const natH = probeImg.naturalHeight || 200;
      const aspectRatio = natW / Math.max(1, natH);

      let pageWidth = 595;
      let pageHeight = 842;
      if (state.pdfDocProxy) {
        const page = await state.pdfDocProxy.getPage(state.currentPage);
        const vp = page.getViewport({ scale: 1.0 });
        pageWidth = vp.width;
        pageHeight = vp.height;
      }

      const defaultWidth = Math.min(180, Math.round(pageWidth * 0.32));
      const defaultHeight = Math.max(24, Math.round(defaultWidth / aspectRatio));
      const pdfX = Math.max(16, Math.round((pageWidth - defaultWidth) / 2));
      const pdfY = Math.max(16, Math.round((pageHeight - defaultHeight) / 2));

      const id = 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      state.images.push({
        id,
        page: state.currentPage,
        dataUrl,
        pdfX,
        pdfY,
        pdfWidth: defaultWidth,
        pdfHeight: defaultHeight,
        aspectRatio,
      });

      state.selectedId = id;
      renderAnnotationsOverlay();
      renderAnnotationSidebar();
      scheduleSaveWorkspace();
      showToast('เพิ่มรูปภาพแล้ว ลากย้ายหรือดึงมุมขวาล่างเพื่อปรับขนาดได้');
    };
    probeImg.src = dataUrl;
  };
  reader.readAsDataURL(file);
}

function deleteAnnotation(id) {
  state.annotations = state.annotations.filter((a) => a.id !== id);
  if (state.selectedId === id) state.selectedId = null;
  renderAnnotationsOverlay();
  renderAnnotationSidebar();
  scheduleSaveWorkspace();
}

function deleteWhiteout(id) {
  state.whiteouts = state.whiteouts.filter((w) => w.id !== id);
  if (state.selectedId === id) state.selectedId = null;
  renderAnnotationsOverlay();
  renderAnnotationSidebar();
  scheduleSaveWorkspace();
}

function deleteImageItem(id) {
  state.images = state.images.filter((img) => img.id !== id);
  if (state.selectedId === id) state.selectedId = null;
  renderAnnotationsOverlay();
  renderAnnotationSidebar();
  scheduleSaveWorkspace();
  showToast('ลบรูปภาพเรียบร้อย');
}

function renderAnnotationsOverlay() {
  const annotationLayer = document.getElementById('annotationLayer');
  if (!annotationLayer) return;
  annotationLayer.innerHTML = '';

  const isMoveMode = state.toolMode === 'move';

  // Layer 1: Whiteout boxes (bottom)
  const pageWhiteouts = state.whiteouts.filter((w) => w.page === state.currentPage);
  for (const w of pageWhiteouts) {
    const wBox = document.createElement('div');
    wBox.className = `whiteout-box ${w.id === state.selectedId ? 'selected' : ''}`;
    wBox.style.left = `${w.pdfX * state.scale}px`;
    wBox.style.top = `${w.pdfY * state.scale}px`;
    wBox.style.width = `${w.pdfWidth * state.scale}px`;
    wBox.style.height = `${w.pdfHeight * state.scale}px`;

    const delWBtn = document.createElement('button');
    delWBtn.type = 'button';
    delWBtn.innerHTML = '&times;';
    delWBtn.title = 'ลบกรอบปิดทับนี้';
    delWBtn.className = 'absolute -top-3.5 -right-3.5 w-7 h-7 rounded-full bg-rose-600 text-white text-sm font-bold leading-none flex items-center justify-center shadow-md hover:bg-rose-700';
    delWBtn.style.display = w.id === state.selectedId ? 'flex' : 'none';
    delWBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    delWBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteWhiteout(w.id);
    });

    wBox.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      state.selectedId = w.id;
      wBox.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = w.pdfX;
      const origY = w.pdfY;

      function onMove(ev) {
        w.pdfX = Math.max(0, origX + (ev.clientX - startX) / state.scale);
        w.pdfY = Math.max(0, origY + (ev.clientY - startY) / state.scale);
        wBox.style.left = `${w.pdfX * state.scale}px`;
        wBox.style.top = `${w.pdfY * state.scale}px`;
      }
      function onUp() {
        wBox.removeEventListener('pointermove', onMove);
        wBox.removeEventListener('pointerup', onUp);
        wBox.removeEventListener('pointercancel', onUp);
        renderAnnotationsOverlay();
        renderAnnotationSidebar();
        scheduleSaveWorkspace();
      }
      wBox.addEventListener('pointermove', onMove);
      wBox.addEventListener('pointerup', onUp);
      wBox.addEventListener('pointercancel', onUp);
    });

    wBox.appendChild(delWBtn);
    annotationLayer.appendChild(wBox);
  }

  // Layer 2: Embedded Images (middle)
  const pageImages = state.images.filter((img) => img.page === state.currentPage);
  for (const imgItem of pageImages) {
    const imgBox = document.createElement('div');
    imgBox.className = `image-box ${imgItem.id === state.selectedId ? 'selected' : ''}`;
    imgBox.style.left = `${imgItem.pdfX * state.scale}px`;
    imgBox.style.top = `${imgItem.pdfY * state.scale}px`;
    imgBox.style.width = `${imgItem.pdfWidth * state.scale}px`;
    imgBox.style.height = `${imgItem.pdfHeight * state.scale}px`;

    const imgEl = document.createElement('img');
    imgEl.src = imgItem.dataUrl;
    imgEl.alt = 'รูปภาพที่แทรก';
    imgEl.draggable = false;
    imgEl.className = 'w-full h-full object-fill pointer-events-none block';

    const delImgBtn = document.createElement('button');
    delImgBtn.type = 'button';
    delImgBtn.innerHTML = '&times;';
    delImgBtn.title = 'ลบรูปภาพนี้';
    delImgBtn.className = 'absolute -top-3.5 -right-3.5 w-7 h-7 rounded-full bg-rose-600 text-white text-sm font-bold leading-none flex items-center justify-center shadow-md hover:bg-rose-700';
    delImgBtn.style.display = imgItem.id === state.selectedId ? 'flex' : 'none';
    delImgBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    delImgBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteImageItem(imgItem.id);
    });

    const resizeHandle = document.createElement('div');
    resizeHandle.className = 'image-resize-handle';
    resizeHandle.title = 'ลากเพื่อย่อ-ขยายรูปภาพ';
    resizeHandle.innerHTML = '&#8690;';
    resizeHandle.style.display = imgItem.id === state.selectedId ? 'flex' : 'none';

    resizeHandle.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      resizeHandle.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const origWidth = imgItem.pdfWidth;
      const ratio = imgItem.aspectRatio || (origWidth / Math.max(1, imgItem.pdfHeight));

      function onResizeMove(ev) {
        const deltaPdfX = (ev.clientX - startX) / state.scale;
        const newWidth = Math.max(24, origWidth + deltaPdfX);
        const newHeight = Math.max(24, newWidth / ratio);
        imgItem.pdfWidth = newWidth;
        imgItem.pdfHeight = newHeight;
        imgBox.style.width = `${newWidth * state.scale}px`;
        imgBox.style.height = `${newHeight * state.scale}px`;
      }

      function onResizeUp() {
        resizeHandle.removeEventListener('pointermove', onResizeMove);
        resizeHandle.removeEventListener('pointerup', onResizeUp);
        resizeHandle.removeEventListener('pointercancel', onResizeUp);
        renderAnnotationsOverlay();
        renderAnnotationSidebar();
        scheduleSaveWorkspace();
      }

      resizeHandle.addEventListener('pointermove', onResizeMove);
      resizeHandle.addEventListener('pointerup', onResizeUp);
      resizeHandle.addEventListener('pointercancel', onResizeUp);
    });

    imgBox.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      state.selectedId = imgItem.id;
      imgBox.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = imgItem.pdfX;
      const origY = imgItem.pdfY;

      function onMove(ev) {
        imgItem.pdfX = Math.max(0, origX + (ev.clientX - startX) / state.scale);
        imgItem.pdfY = Math.max(0, origY + (ev.clientY - startY) / state.scale);
        imgBox.style.left = `${imgItem.pdfX * state.scale}px`;
        imgBox.style.top = `${imgItem.pdfY * state.scale}px`;
      }

      function onUp() {
        imgBox.removeEventListener('pointermove', onMove);
        imgBox.removeEventListener('pointerup', onUp);
        imgBox.removeEventListener('pointercancel', onUp);
        renderAnnotationsOverlay();
        renderAnnotationSidebar();
        scheduleSaveWorkspace();
      }

      imgBox.addEventListener('pointermove', onMove);
      imgBox.addEventListener('pointerup', onUp);
      imgBox.addEventListener('pointercancel', onUp);
    });

    imgBox.appendChild(imgEl);
    imgBox.appendChild(delImgBtn);
    imgBox.appendChild(resizeHandle);
    annotationLayer.appendChild(imgBox);
  }

  // Layer 3: Text annotations (top) — 1:1 WYSIWYG scale matching exported PDF
  const pageAnns = state.annotations.filter((a) => a.page === state.currentPage);
  for (const ann of pageAnns) {
    const isSelected = ann.id === state.selectedId;
    const family = ann.fontFamily || 'Sarabun';
    const effPt = getEffectiveFontPt(family, ann.fontSize);

    const box = document.createElement('div');
    box.className = `annotation-box rounded-xs ${isSelected ? 'selected' : ''} ${isMoveMode ? 'move-mode-active' : ''}`;
    box.style.left = `${ann.pdfX * state.scale}px`;
    box.style.top = `${ann.pdfY * state.scale}px`;

    const input = document.createElement('input');
    input.type = 'text';
    input.value = ann.text;
    input.placeholder = 'พิมพ์ข้อความ...';
    input.className = 'annotation-input';
    input.style.fontFamily = getCssFontStack(family);
    input.style.fontWeight = ann.bold ? '700' : '400';
    input.style.fontSize = `${effPt * state.scale}px`;
    input.style.height = `${effPt * state.scale}px`;
    input.style.color = ann.color;
    input.style.width = `${Math.max(6, ann.text.length + 2)}ch`;

    input.addEventListener('input', (e) => {
      ann.text = e.target.value;
      input.style.width = `${Math.max(6, ann.text.length + 2)}ch`;
      renderAnnotationSidebar();
      scheduleSaveWorkspace();
    });

    input.addEventListener('focus', () => {
      state.selectedId = ann.id;
      syncStyleControlsToSelected(ann);
      renderAnnotationSidebar();
      document.querySelectorAll('.annotation-box').forEach((b) => b.classList.remove('selected'));
      box.classList.add('selected');
      refreshGuidelineForSelected();
    });

    box.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (state.toolMode === 'move') {
        setToolMode('text');
        renderAnnotationsOverlay();
        const targetBox = annotationLayer.querySelector(`.annotation-box.selected .annotation-input`);
        if (targetBox) {
          targetBox.focus();
          targetBox.select();
        }
      }
    });

    const baselineTick = document.createElement('div');
    baselineTick.className = 'annotation-baseline-tick';
    baselineTick.style.top = `${effPt * BASELINE_RATIO * state.scale}px`;
    baselineTick.style.display = isSelected && state.showGuidelines ? 'block' : 'none';

    const dragHandle = document.createElement('button');
    dragHandle.type = 'button';
    dragHandle.className = 'annotation-drag-handle';
    dragHandle.title = 'กดค้างแล้วลากเพื่อย้ายข้อความ';
    dragHandle.innerHTML = '&#10021; ลากย้าย';
    dragHandle.style.display = isSelected ? 'flex' : 'none';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.innerHTML = '&times;';
    delBtn.title = 'ลบข้อความนี้';
    delBtn.className = 'absolute -top-7 -right-3 w-6 h-6 rounded-full bg-rose-600 text-white text-xs font-bold leading-none flex items-center justify-center shadow-md hover:bg-rose-700 z-30';
    delBtn.style.display = isSelected ? 'flex' : 'none';
    delBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteAnnotation(ann.id);
    });

    function startDraggingBox(e, captureTarget) {
      e.stopPropagation();
      e.preventDefault();
      state.selectedId = ann.id;
      syncStyleControlsToSelected(ann);

      captureTarget.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startY = e.clientY;
      const origPdfX = ann.pdfX;
      const origPdfY = ann.pdfY;
      const currentEffPt = getEffectiveFontPt(ann.fontFamily || 'Sarabun', ann.fontSize);

      function onPointerMove(ev) {
        const dx = (ev.clientX - startX) / state.scale;
        const dy = (ev.clientY - startY) / state.scale;
        const rawX = Math.max(0, origPdfX + dx);
        const rawY = Math.max(0, origPdfY + dy);

        const snapRes = snapBaselineY(rawY, currentEffPt, ann.id);
        ann.pdfX = rawX;
        ann.pdfY = snapRes.pdfY;

        box.style.left = `${ann.pdfX * state.scale}px`;
        box.style.top = `${ann.pdfY * state.scale}px`;
        updateLiveGuidelines(ann.pdfX, snapRes.baselineY, snapRes.snapped);
      }

      function onPointerUp() {
        captureTarget.removeEventListener('pointermove', onPointerMove);
        captureTarget.removeEventListener('pointerup', onPointerUp);
        captureTarget.removeEventListener('pointercancel', onPointerUp);
        renderAnnotationsOverlay();
        renderAnnotationSidebar();
        scheduleSaveWorkspace();
      }

      captureTarget.addEventListener('pointermove', onPointerMove);
      captureTarget.addEventListener('pointerup', onPointerUp);
      captureTarget.addEventListener('pointercancel', onPointerUp);
    }

    dragHandle.addEventListener('pointerdown', (e) => {
      startDraggingBox(e, dragHandle);
    });

    box.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      state.selectedId = ann.id;
      syncStyleControlsToSelected(ann);

      if (state.toolMode === 'move') {
        startDraggingBox(e, box);
        return;
      }

      if (e.target === input) {
        refreshGuidelineForSelected();
        return;
      }

      startDraggingBox(e, box);
    });

    box.appendChild(dragHandle);
    box.appendChild(input);
    box.appendChild(baselineTick);
    box.appendChild(delBtn);
    annotationLayer.appendChild(box);
  }

  refreshGuidelineForSelected();
}

function buildLayersListDOM(containerEl, closeSheetOnSelect = false) {
  if (!containerEl) return;
  const totalItems = state.annotations.length + state.whiteouts.length + state.images.length;

  if (totalItems === 0) {
    containerEl.innerHTML = `
      <div class="text-center py-8 text-xs text-slate-400 leading-relaxed">
        ยังไม่มีรายการแก้ไข<br />เพิ่ม <b>ข้อความ</b>, <b>รูปภาพ</b> หรือ <b>ปิดทับ</b> เพื่อเริ่มต้น
      </div>`;
    return;
  }

  containerEl.innerHTML = '';

  // 1) Whiteouts
  for (const w of state.whiteouts) {
    const card = document.createElement('div');
    card.className = `p-2.5 rounded-xl border text-xs cursor-pointer transition flex items-center justify-between gap-2 ${
      w.id === state.selectedId ? 'border-blue-500 bg-blue-50/70' : 'border-slate-200 hover:bg-slate-50'
    }`;
    const info = document.createElement('div');
    info.className = 'min-w-0 flex-1';
    info.innerHTML = `
      <div class="font-semibold text-slate-800 truncate flex items-center gap-1.5">
        <span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">ปิดทับ</span>
        <span>กรอบสีขาว</span>
      </div>
      <div class="text-[11px] text-slate-500 mt-0.5">หน้า ${w.page} &bull; ${Math.round(w.pdfWidth)}&times;${Math.round(w.pdfHeight)} pt</div>
    `;
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0 text-base';
    del.innerHTML = '&times;';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteWhiteout(w.id);
    });
    card.addEventListener('click', async () => {
      state.selectedId = w.id;
      if (state.currentPage !== w.page) {
        state.currentPage = w.page;
        await renderCurrentPage();
      } else {
        renderAnnotationsOverlay();
      }
      renderAnnotationSidebar();
      if (closeSheetOnSelect) toggleBottomSheet(document.getElementById('layersBottomSheet'), false);
    });
    card.appendChild(info);
    card.appendChild(del);
    containerEl.appendChild(card);
  }

  // 2) Images
  for (const imgItem of state.images) {
    const card = document.createElement('div');
    card.className = `p-2.5 rounded-xl border text-xs cursor-pointer transition flex items-center justify-between gap-2 ${
      imgItem.id === state.selectedId ? 'border-sky-500 bg-sky-50/70' : 'border-slate-200 hover:bg-slate-50'
    }`;
    const thumb = document.createElement('img');
    thumb.src = imgItem.dataUrl;
    thumb.className = 'w-8 h-8 rounded object-cover border border-slate-200 shrink-0 bg-slate-100';

    const info = document.createElement('div');
    info.className = 'min-w-0 flex-1';
    info.innerHTML = `
      <div class="font-semibold text-slate-800 truncate flex items-center gap-1.5">
        <span class="px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 text-[10px] font-bold">รูปภาพ</span>
        <span>รูปภาพแทรก</span>
      </div>
      <div class="text-[11px] text-slate-500 mt-0.5">หน้า ${imgItem.page} &bull; ${Math.round(imgItem.pdfWidth)}&times;${Math.round(imgItem.pdfHeight)} pt</div>
    `;
    const del = document.createElement('button');
    del.type = 'button';
    del.title = 'ลบรูปภาพนี้';
    del.className = 'w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0 text-base';
    del.innerHTML = '&times;';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteImageItem(imgItem.id);
    });
    card.addEventListener('click', async () => {
      state.selectedId = imgItem.id;
      if (state.currentPage !== imgItem.page) {
        state.currentPage = imgItem.page;
        await renderCurrentPage();
      } else {
        renderAnnotationsOverlay();
      }
      renderAnnotationSidebar();
      if (closeSheetOnSelect) toggleBottomSheet(document.getElementById('layersBottomSheet'), false);
    });
    card.appendChild(thumb);
    card.appendChild(info);
    card.appendChild(del);
    containerEl.appendChild(card);
  }

  // 3) Text Annotations
  for (const ann of state.annotations) {
    const card = document.createElement('div');
    card.className = `p-2.5 rounded-xl border text-xs cursor-pointer transition flex items-center justify-between gap-2 ${
      ann.id === state.selectedId ? 'border-blue-500 bg-blue-50/70' : 'border-slate-200 hover:bg-slate-50'
    }`;

    const info = document.createElement('div');
    info.className = 'min-w-0 flex-1';
    info.innerHTML = `
      <div class="font-semibold text-slate-800 truncate flex items-center gap-1.5">
        <span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 text-[10px] font-bold">ข้อความ</span>
        <span class="truncate">${escapeHtml(ann.text || '(ข้อความว่าง)')}</span>
      </div>
      <div class="text-[11px] text-slate-500 mt-0.5">หน้า ${ann.page} &bull; ${escapeHtml(ann.fontFamily || 'Sarabun')} ${ann.fontSize}pt</div>
    `;

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0 text-base';
    del.innerHTML = '&times;';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteAnnotation(ann.id);
    });

    card.addEventListener('click', async () => {
      state.selectedId = ann.id;
      syncStyleControlsToSelected(ann);
      if (state.currentPage !== ann.page) {
        state.currentPage = ann.page;
        await renderCurrentPage();
      } else {
        renderAnnotationsOverlay();
      }
      renderAnnotationSidebar();
      if (closeSheetOnSelect) toggleBottomSheet(document.getElementById('layersBottomSheet'), false);
    });

    card.appendChild(info);
    card.appendChild(del);
    containerEl.appendChild(card);
  }
}

function renderAnnotationSidebar() {
  const totalItems = state.annotations.length + state.whiteouts.length + state.images.length;
  document.querySelectorAll('.ann-count').forEach((c) => (c.textContent = String(totalItems)));
  document.querySelectorAll('.ann-count-badge').forEach((b) => {
    b.textContent = String(totalItems);
    b.classList.toggle('hidden', totalItems === 0);
  });
  document.querySelectorAll('.clear-all-btn').forEach((btn) => (btn.disabled = totalItems === 0));

  buildLayersListDOM(document.getElementById('annotationListDesktop'), false);
  buildLayersListDOM(document.getElementById('annotationListMobile'), true);
  syncAllControlsUI();
}

function setToolMode(mode) {
  state.toolMode = mode;

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    const isTarget = btn.dataset.mode === mode;
    const isMobileNav = btn.closest('nav') !== null;

    const activeBg =
      mode === 'whiteout' ? 'bg-rose-600' :
      mode === 'pan' ? 'bg-slate-800' :
      mode === 'move' ? 'bg-sky-600' :
      'bg-blue-600';

    if (isMobileNav) {
      if (isTarget) {
        btn.className = `mode-btn flex flex-col items-center justify-center gap-0.5 py-1.5 px-1.5 rounded-xl ${activeBg} text-white shadow-xs transition min-w-[42px]`;
      } else {
        btn.className = 'mode-btn flex flex-col items-center justify-center gap-0.5 py-1.5 px-1.5 rounded-xl text-slate-600 transition min-w-[42px]';
      }
    } else {
      if (isTarget) {
        btn.className = `mode-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition ${activeBg} text-white shadow-xs`;
      } else {
        btn.className = 'mode-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition text-slate-700 hover:bg-white/70';
      }
    }
  });

  const annotationLayer = document.getElementById('annotationLayer');
  const modeHintText = document.getElementById('modeHintText');
  if (annotationLayer && modeHintText) {
    annotationLayer.classList.remove('cursor-crosshair-add', 'cursor-hand-pan', 'cursor-move-select', 'panning');

    if (mode === 'pan') {
      annotationLayer.classList.add('cursor-hand-pan');
      modeHintText.textContent = 'โหมดรูปมือ: ลากนิ้วหรือเมาส์เพื่อเลื่อนหน้ากระดาษได้อิสระ';
    } else if (mode === 'move') {
      annotationLayer.classList.add('cursor-move-select');
      modeHintText.textContent = 'โหมดย้ายข้อความ: กดลากที่ข้อความได้ทั้งกล่อง (ดับเบิลคลิกเพื่อแก้คำ)';
    } else if (mode === 'whiteout') {
      annotationLayer.classList.add('cursor-crosshair-add');
      modeHintText.textContent = 'โหมดปิดทับ: ลากคลุมข้อความเดิมเพื่อสร้างกรอบสีขาวปิดทับ';
    } else {
      annotationLayer.classList.add('cursor-crosshair-add');
      modeHintText.textContent = 'โหมดเพิ่มข้อความ: แตะหรือคลิกบนกระดาษเพื่อพิมพ์ข้อความใหม่';
    }
  }

  renderAnnotationsOverlay();
}

// --- Page Manager Modal UI ---

async function renderPageManagerGrid() {
  const grid = document.getElementById('currentPagesGrid');
  const totalLabel = document.getElementById('pmTotalPagesLabel');
  const insertAfterLabel = document.getElementById('extInsertAfterLabel');
  if (!grid || !state.pdfDocProxy) return;

  if (totalLabel) totalLabel.textContent = String(state.totalPages);
  if (insertAfterLabel) insertAfterLabel.textContent = String(state.currentPage);

  grid.innerHTML = '';

  for (let p = 1; p <= state.totalPages; p++) {
    const isCurrent = p === state.currentPage;
    const itemCount =
      state.annotations.filter((a) => a.page === p).length +
      state.whiteouts.filter((w) => w.page === p).length +
      state.images.filter((img) => img.page === p).length;

    const card = document.createElement('div');
    card.className = `rounded-2xl border-2 p-2.5 flex flex-col gap-2 transition bg-white ${
      isCurrent ? 'border-blue-600 ring-2 ring-blue-100' : 'border-slate-200 hover:border-slate-300'
    }`;

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'relative bg-slate-100 rounded-xl overflow-hidden flex items-center justify-center aspect-[3/4] cursor-pointer border border-slate-200';
    const canvas = document.createElement('canvas');
    canvas.className = 'max-w-full max-h-full object-contain shadow-2xs';
    thumbWrap.appendChild(canvas);

    const pageBadge = document.createElement('span');
    pageBadge.className = `absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold shadow-xs ${
      isCurrent ? 'bg-blue-600 text-white' : 'bg-slate-900/80 text-white'
    }`;
    pageBadge.textContent = `หน้า ${p}`;
    thumbWrap.appendChild(pageBadge);

    if (itemCount > 0) {
      const editBadge = document.createElement('span');
      editBadge.className = 'absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-semibold shadow-xs';
      editBadge.textContent = `${itemCount} แก้ไข`;
      thumbWrap.appendChild(editBadge);
    }

    thumbWrap.addEventListener('click', async () => {
      state.currentPage = p;
      await renderCurrentPage();
      togglePageManagerModal(false);
    });

    const actionsRow = document.createElement('div');
    actionsRow.className = 'flex items-center justify-between gap-1 pt-0.5';

    const moveGroup = document.createElement('div');
    moveGroup.className = 'flex items-center gap-1';

    const moveLeftBtn = document.createElement('button');
    moveLeftBtn.type = 'button';
    moveLeftBtn.title = 'ย้ายไปหน้าก่อนหน้า';
    moveLeftBtn.disabled = p <= 1;
    moveLeftBtn.className = 'p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 text-xs font-bold';
    moveLeftBtn.innerHTML = '&larr;';
    moveLeftBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await movePdfPage(p, -1);
      await renderPageManagerGrid();
    });

    const moveRightBtn = document.createElement('button');
    moveRightBtn.type = 'button';
    moveRightBtn.title = 'ย้ายไปหน้าถัดไป';
    moveRightBtn.disabled = p >= state.totalPages;
    moveRightBtn.className = 'p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 text-xs font-bold';
    moveRightBtn.innerHTML = '&rarr;';
    moveRightBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await movePdfPage(p, 1);
      await renderPageManagerGrid();
    });

    moveGroup.appendChild(moveLeftBtn);
    moveGroup.appendChild(moveRightBtn);

    const editGroup = document.createElement('div');
    editGroup.className = 'flex items-center gap-1';

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.title = 'ทำซ้ำหน้านี้';
    dupBtn.className = 'px-2 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 text-[11px] font-semibold';
    dupBtn.textContent = 'ทำซ้ำ';
    dupBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await duplicatePdfPage(p);
      await renderPageManagerGrid();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.title = 'ลบหน้านี้ทิ้ง';
    delBtn.disabled = state.totalPages <= 1;
    delBtn.className = 'px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-[11px] font-semibold disabled:opacity-35';
    delBtn.textContent = 'ลบ';
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await deletePdfPage(p);
      await renderPageManagerGrid();
    });

    editGroup.appendChild(dupBtn);
    editGroup.appendChild(delBtn);

    actionsRow.appendChild(moveGroup);
    actionsRow.appendChild(editGroup);

    card.appendChild(thumbWrap);
    card.appendChild(actionsRow);
    grid.appendChild(card);

    renderPageThumbnailToCanvas(state.pdfDocProxy, p, canvas, 150).catch(() => {});
  }
}

function updateExternalSelectionUI() {
  const countEl = document.getElementById('extSelectedCount');
  const confirmBtn = document.getElementById('extConfirmCopyBtn');
  const count = state.externalPdf.selectedPages.size;
  if (countEl) countEl.textContent = String(count);
  if (confirmBtn) confirmBtn.disabled = count === 0;
}

async function renderExternalPagesGrid() {
  const section = document.getElementById('externalPickerSection');
  const grid = document.getElementById('externalPagesGrid');
  const nameLabel = document.getElementById('extFileNameLabel');
  const { docProxy, fileName, selectedPages } = state.externalPdf;
  if (!section || !grid || !docProxy) return;

  section.classList.remove('hidden');
  if (nameLabel) nameLabel.textContent = `${fileName} (${docProxy.numPages} หน้า)`;
  grid.innerHTML = '';

  for (let p = 1; p <= docProxy.numPages; p++) {
    const isSelected = selectedPages.has(p);
    const card = document.createElement('div');
    card.className = `rounded-xl border-2 p-2 cursor-pointer transition flex flex-col gap-1.5 bg-white ${
      isSelected ? 'border-indigo-600 ring-2 ring-indigo-200' : 'border-slate-200 hover:border-indigo-300'
    }`;

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'relative bg-slate-100 rounded-lg overflow-hidden flex items-center justify-center aspect-[3/4] border border-slate-200';
    const canvas = document.createElement('canvas');
    canvas.className = 'max-w-full max-h-full object-contain';
    thumbWrap.appendChild(canvas);

    const checkBadge = document.createElement('span');
    checkBadge.className = `absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shadow-xs ${
      isSelected ? 'bg-indigo-600 text-white' : 'bg-white/90 text-slate-400 border border-slate-300'
    }`;
    checkBadge.innerHTML = isSelected ? '&#10003;' : '';
    thumbWrap.appendChild(checkBadge);

    const label = document.createElement('div');
    label.className = 'text-center text-[11px] font-semibold text-slate-700';
    label.textContent = `หน้า ${p}`;

    card.addEventListener('click', () => {
      if (state.externalPdf.selectedPages.has(p)) {
        state.externalPdf.selectedPages.delete(p);
      } else {
        state.externalPdf.selectedPages.add(p);
      }
      renderExternalPagesGrid();
    });

    card.appendChild(thumbWrap);
    card.appendChild(label);
    grid.appendChild(card);

    renderPageThumbnailToCanvas(docProxy, p, canvas, 130).catch(() => {});
  }

  updateExternalSelectionUI();
}

async function togglePageManagerModal(open) {
  const modal = document.getElementById('pageManagerModal');
  if (!modal) return;
  modal.classList.toggle('hidden', !open);
  modal.classList.toggle('flex', open);
  if (open) {
    await renderPageManagerGrid();
  }
}

function toggleBottomSheet(sheetEl, open) {
  if (!sheetEl) return;
  sheetEl.classList.toggle('hidden', !open);
}

function toggleAiModal(open) {
  const aiModal = document.getElementById('aiModal');
  if (!aiModal) return;
  aiModal.classList.toggle('hidden', !open);
  aiModal.classList.toggle('flex', open);
}
