function syncAllControlsUI() {
  document.querySelectorAll('.font-family-select').forEach((s) => (s.value = state.activeFontFamily));
  document.querySelectorAll('.font-size-select').forEach((s) => (s.value = String(state.activeFontSize)));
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

  const badgeDesktop = document.getElementById('selectedBadgeDesktop');
  if (badgeDesktop) {
    const hasSelText = state.annotations.some((a) => a.id === state.selectedId);
    badgeDesktop.textContent = hasSelText ? 'กำลังแก้ไขกล่องที่เลือก' : 'ค่าเริ่มต้น';
    badgeDesktop.className = hasSelText
      ? 'text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full'
      : 'text-[11px] font-medium text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full';
  }
}

function applyFontAndSizeSelection(family, isBold, fontSize = null) {
  const validFamily = AVAILABLE_FONTS.includes(family) ? family : 'Sarabun';
  state.activeFontFamily = validFamily;
  state.activeBold = Boolean(isBold);

  if (fontSize !== null && !Number.isNaN(Number(fontSize))) {
    state.activeFontSize = snapToNearestFontSize(fontSize);
  }

  const sel = state.annotations.find((a) => a.id === state.selectedId);
  if (sel) {
    sel.fontFamily = validFamily;
    sel.bold = state.activeBold;
    if (fontSize !== null && !Number.isNaN(Number(fontSize))) {
      sel.fontSize = state.activeFontSize;
    }
    renderAnnotationsOverlay();
    renderAnnotationSidebar();
    scheduleSaveWorkspace();
  }
  syncAllControlsUI();
}

function syncStyleControlsToSelected(ann) {
  const snappedSize = snapToNearestFontSize(ann.fontSize);
  state.activeFontSize = snappedSize;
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

  // Layer 3: Text annotations (top)
  const pageAnns = state.annotations.filter((a) => a.page === state.currentPage);
  for (const ann of pageAnns) {
    const box = document.createElement('div');
    box.className = `annotation-box rounded-md px-1.5 py-0.5 ${ann.id === state.selectedId ? 'selected' : ''}`;
    box.style.left = `${ann.pdfX * state.scale}px`;
    box.style.top = `${ann.pdfY * state.scale}px`;

    const input = document.createElement('input');
    input.type = 'text';
    input.value = ann.text;
    input.placeholder = 'พิมพ์ข้อความ...';
    input.className = 'annotation-input';
    input.style.fontFamily = `'${ann.fontFamily || 'Sarabun'}', 'Inter', sans-serif`;
    input.style.fontWeight = ann.bold ? '700' : '400';
    input.style.fontSize = `${ann.fontSize * state.scale}px`;
    input.style.color = ann.color;
    input.style.width = `${Math.max(8, ann.text.length + 2)}ch`;

    input.addEventListener('input', (e) => {
      ann.text = e.target.value;
      input.style.width = `${Math.max(8, ann.text.length + 2)}ch`;
      renderAnnotationSidebar();
      scheduleSaveWorkspace();
    });

    input.addEventListener('focus', () => {
      state.selectedId = ann.id;
      syncStyleControlsToSelected(ann);
      renderAnnotationSidebar();
      document.querySelectorAll('.annotation-box').forEach((b) => b.classList.remove('selected'));
      box.classList.add('selected');
    });

    const dragPill = document.createElement('span');
    dragPill.className = 'absolute -top-3.5 -left-1 px-1.5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-semibold flex items-center gap-0.5 shadow-sm pointer-events-none';
    dragPill.innerHTML = '&#10021; ย้าย';
    dragPill.style.display = ann.id === state.selectedId ? 'flex' : 'none';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.innerHTML = '&times;';
    delBtn.title = 'ลบข้อความนี้';
    delBtn.className = 'absolute -top-3.5 -right-3.5 w-7 h-7 rounded-full bg-rose-600 text-white text-sm font-bold leading-none flex items-center justify-center shadow-md hover:bg-rose-700';
    delBtn.style.display = ann.id === state.selectedId ? 'flex' : 'none';
    delBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteAnnotation(ann.id);
    });

    box.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      state.selectedId = ann.id;
      syncStyleControlsToSelected(ann);

      if (e.target === input) return;

      box.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startY = e.clientY;
      const origPdfX = ann.pdfX;
      const origPdfY = ann.pdfY;

      function onPointerMove(ev) {
        const dx = (ev.clientX - startX) / state.scale;
        const dy = (ev.clientY - startY) / state.scale;
        ann.pdfX = Math.max(0, origPdfX + dx);
        ann.pdfY = Math.max(0, origPdfY + dy);
        box.style.left = `${ann.pdfX * state.scale}px`;
        box.style.top = `${ann.pdfY * state.scale}px`;
      }

      function onPointerUp() {
        box.removeEventListener('pointermove', onPointerMove);
        box.removeEventListener('pointerup', onPointerUp);
        box.removeEventListener('pointercancel', onPointerUp);
        renderAnnotationsOverlay();
        renderAnnotationSidebar();
        scheduleSaveWorkspace();
      }

      box.addEventListener('pointermove', onPointerMove);
      box.addEventListener('pointerup', onPointerUp);
      box.addEventListener('pointercancel', onPointerUp);
    });

    box.appendChild(dragPill);
    box.appendChild(input);
    box.appendChild(delBtn);
    annotationLayer.appendChild(box);
  }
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

    if (isMobileNav) {
      if (isTarget) {
        const bgClass = mode === 'whiteout' ? 'bg-rose-600' : mode === 'pan' ? 'bg-slate-800' : 'bg-blue-600';
        btn.className = `mode-btn flex flex-col items-center justify-center gap-0.5 py-1.5 px-2 rounded-xl ${bgClass} text-white shadow-xs transition min-w-[46px]`;
      } else {
        btn.className = 'mode-btn flex flex-col items-center justify-center gap-0.5 py-1.5 px-2 rounded-xl text-slate-600 transition min-w-[46px]';
      }
    } else {
      if (isTarget) {
        const bgClass = mode === 'whiteout' ? 'bg-rose-600' : mode === 'pan' ? 'bg-slate-800' : 'bg-blue-600';
        btn.className = `mode-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition ${bgClass} text-white shadow-xs`;
      } else {
        btn.className = 'mode-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition text-slate-700 hover:bg-white/70';
      }
    }
  });

  const annotationLayer = document.getElementById('annotationLayer');
  const modeHintText = document.getElementById('modeHintText');
  if (!annotationLayer || !modeHintText) return;

  annotationLayer.classList.remove('cursor-crosshair-add', 'cursor-hand-pan', 'panning');

  if (mode === 'pan') {
    annotationLayer.classList.add('cursor-hand-pan');
    modeHintText.textContent = 'โหมดรูปมือ: ลากนิ้วหรือเมาส์เพื่อเลื่อนหน้ากระดาษได้อิสระ';
  } else if (mode === 'whiteout') {
    annotationLayer.classList.add('cursor-crosshair-add');
    modeHintText.textContent = 'โหมดปิดทับ: ลากคลุมข้อความเดิมเพื่อสร้างกรอบสีขาวปิดทับ';
  } else {
    annotationLayer.classList.add('cursor-crosshair-add');
    modeHintText.textContent = 'โหมดข้อความ: แตะหรือคลิกบนกระดาษเพื่อพิมพ์ข้อความ';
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
