window.addEventListener('DOMContentLoaded', async () => {
  if (typeof lucide !== 'undefined') lucide.createIcons();

  const annotationLayer = document.getElementById('annotationLayer');
  const dropZone = document.getElementById('dropZone');
  const fileInput = document.getElementById('fileInput');
  const imageFileInput = document.getElementById('imageFileInput');
  const externalPdfInput = document.getElementById('externalPdfInput');
  const loadSampleBtn = document.getElementById('loadSampleBtn');
  const downloadBtn = document.getElementById('downloadBtn');

  // --- Pointer Interaction on PDF Overlay (Pan / Move / Whiteout / Add Text) ---
  annotationLayer.addEventListener('pointerdown', (e) => {
    if (e.target !== annotationLayer) return;

    // 1) Hand / Pan Mode: Drag to scroll the stage smoothly
    if (state.toolMode === 'pan') {
      e.preventDefault();
      annotationLayer.setPointerCapture(e.pointerId);
      annotationLayer.classList.add('panning');
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const startScrollLeft = dropZone.scrollLeft;
      const startScrollTop = dropZone.scrollTop;

      function onPanMove(ev) {
        dropZone.scrollLeft = startScrollLeft - (ev.clientX - startClientX);
        dropZone.scrollTop = startScrollTop - (ev.clientY - startClientY);
      }

      function onPanEnd() {
        annotationLayer.classList.remove('panning');
        annotationLayer.removeEventListener('pointermove', onPanMove);
        annotationLayer.removeEventListener('pointerup', onPanEnd);
        annotationLayer.removeEventListener('pointercancel', onPanEnd);
      }

      annotationLayer.addEventListener('pointermove', onPanMove);
      annotationLayer.addEventListener('pointerup', onPanEnd);
      annotationLayer.addEventListener('pointercancel', onPanEnd);
      return;
    }

    // 2) Move / Select Mode: Clicking empty canvas deselects without creating new text
    if (state.toolMode === 'move') {
      if (state.selectedId !== null) {
        state.selectedId = null;
        renderAnnotationsOverlay();
        renderAnnotationSidebar();
      }
      return;
    }

    const rect = annotationLayer.getBoundingClientRect();
    const startX = e.clientX - rect.left;
    const startY = e.clientY - rect.top;

    // 3) Whiteout Mode: Drag rectangle
    if (state.toolMode === 'whiteout') {
      e.preventDefault();
      annotationLayer.setPointerCapture(e.pointerId);
      const preview = document.createElement('div');
      preview.className = 'whiteout-preview';
      preview.style.left = `${startX}px`;
      preview.style.top = `${startY}px`;
      preview.style.width = '0px';
      preview.style.height = '0px';
      annotationLayer.appendChild(preview);

      let curW = 0;
      let curH = 0;
      let left = startX;
      let top = startY;

      function onDrag(ev) {
        const curX = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
        const curY = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
        left = Math.min(startX, curX);
        top = Math.min(startY, curY);
        curW = Math.abs(curX - startX);
        curH = Math.abs(curY - startY);
        preview.style.left = `${left}px`;
        preview.style.top = `${top}px`;
        preview.style.width = `${curW}px`;
        preview.style.height = `${curH}px`;
      }

      function onEnd() {
        annotationLayer.removeEventListener('pointermove', onDrag);
        annotationLayer.removeEventListener('pointerup', onEnd);
        annotationLayer.removeEventListener('pointercancel', onEnd);
        preview.remove();

        if (curW >= 8 && curH >= 8) {
          const id = 'wo_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
          state.whiteouts.push({
            id,
            page: state.currentPage,
            pdfX: left / state.scale,
            pdfY: top / state.scale,
            pdfWidth: curW / state.scale,
            pdfHeight: curH / state.scale,
          });
          state.selectedId = id;
          renderAnnotationsOverlay();
          renderAnnotationSidebar();
          scheduleSaveWorkspace();
        }
      }

      annotationLayer.addEventListener('pointermove', onDrag);
      annotationLayer.addEventListener('pointerup', onEnd);
      annotationLayer.addEventListener('pointercancel', onEnd);
      return;
    }

    // 4) Text Mode: Tap/Click to insert text box (aligning effective baseline & snapping if near line)
    if (state.toolMode === 'text') {
      const clickPdfX = startX / state.scale;
      const clickPdfY = startY / state.scale;
      const effPt = getEffectiveFontPt(state.activeFontFamily, state.activeFontSize);
      const rawTopY = Math.max(0, clickPdfY - effPt * BASELINE_RATIO);
      const snapRes = snapBaselineY(rawTopY, effPt, null);

      const id = 'ann_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const newAnn = {
        id,
        page: state.currentPage,
        text: 'ข้อความใหม่',
        pdfX: clickPdfX,
        pdfY: snapRes.pdfY,
        fontSize: state.activeFontSize,
        color: state.activeColor,
        fontFamily: state.activeFontFamily,
        bold: state.activeBold,
      };

      state.annotations.push(newAnn);
      state.selectedId = id;
      renderAnnotationsOverlay();
      renderAnnotationSidebar();
      scheduleSaveWorkspace();

      const inputs = annotationLayer.querySelectorAll('.annotation-input');
      const lastInput = inputs[inputs.length - 1];
      if (lastInput) {
        lastInput.focus();
        lastInput.select();
      }
    }
  });

  // --- Tool Mode Buttons ---
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setToolMode(btn.dataset.mode);
    });
  });

  // --- Toggle Guideline & Baseline Snap Buttons ---
  document.querySelectorAll('.toggle-guideline-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.showGuidelines = !state.showGuidelines;
      syncAllControlsUI();
      renderAnnotationsOverlay();
      showToast(state.showGuidelines ? 'เปิดเส้นไกด์ไลน์และดูดบรรทัดอัตโนมัติแล้ว' : 'ปิดเส้นไกด์ไลน์แล้ว');
    });
  });

  // --- Fine Font Size Step Buttons (-0.5 / +0.5 pt) ---
  document.querySelectorAll('.font-size-step-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dsize = Number(btn.dataset.dsize) || 0;
      stepFontSize(dsize);
    });
  });

  // --- Fine Micro-Nudge Alignment Buttons (0.5 pt step) ---
  document.querySelectorAll('.nudge-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dx = Number(btn.dataset.dx) || 0;
      const dy = Number(btn.dataset.dy) || 0;
      nudgeSelectedItem(dx, dy);
    });
  });

  // --- Insert Image Buttons & File Input ---
  document.querySelectorAll('.insert-image-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      imageFileInput.click();
    });
  });

  imageFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      insertImageFromFile(file);
    }
    imageFileInput.value = '';
  });

  // --- Page Manager Modal & Cross-File Page Copy ---
  document.querySelectorAll('.open-page-manager-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await togglePageManagerModal(true);
    });
  });

  document.getElementById('closePageManagerBtn')?.addEventListener('click', () => {
    togglePageManagerModal(false);
  });

  document.getElementById('donePageManagerBtn')?.addEventListener('click', () => {
    togglePageManagerModal(false);
  });

  document.getElementById('pmAddBlankPageBtn')?.addEventListener('click', async () => {
    await addNewBlankPage();
    await renderPageManagerGrid();
  });

  document.getElementById('pmImportExternalBtn')?.addEventListener('click', () => {
    externalPdfInput.click();
  });

  externalPdfInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) {
      const ok = await loadExternalPdfForMerge(file);
      if (ok) {
        await renderExternalPagesGrid();
      }
    }
    externalPdfInput.value = '';
  });

  document.getElementById('extSelectAllBtn')?.addEventListener('click', async () => {
    const doc = state.externalPdf.docProxy;
    if (!doc) return;
    if (state.externalPdf.selectedPages.size === doc.numPages) {
      state.externalPdf.selectedPages.clear();
    } else {
      for (let p = 1; p <= doc.numPages; p++) {
        state.externalPdf.selectedPages.add(p);
      }
    }
    await renderExternalPagesGrid();
  });

  document.getElementById('extClosePickerBtn')?.addEventListener('click', () => {
    state.externalPdf.bytes = null;
    state.externalPdf.docProxy = null;
    state.externalPdf.selectedPages.clear();
    document.getElementById('externalPickerSection')?.classList.add('hidden');
  });

  document.getElementById('extConfirmCopyBtn')?.addEventListener('click', async () => {
    const btn = document.getElementById('extConfirmCopyBtn');
    if (btn) btn.disabled = true;
    await importPagesFromExternalPdf();
    state.externalPdf.bytes = null;
    state.externalPdf.docProxy = null;
    state.externalPdf.selectedPages.clear();
    document.getElementById('externalPickerSection')?.classList.add('hidden');
    await renderPageManagerGrid();
  });

  // --- Keyboard Shortcuts for Notebook (H, V/M, T, G, Spacebar, Arrow Nudge, Delete) ---
  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

    if (e.code === 'Space' && !e.repeat && state.toolMode !== 'pan') {
      e.preventDefault();
      state.prevModeBeforeSpace = state.toolMode;
      setToolMode('pan');
    } else if (e.key === 'h' || e.key === 'H') {
      setToolMode('pan');
    } else if (e.key === 'v' || e.key === 'V' || e.key === 'm' || e.key === 'M') {
      setToolMode('move');
    } else if (e.key === 't' || e.key === 'T') {
      setToolMode('text');
    } else if (e.key === 'g' || e.key === 'G') {
      state.showGuidelines = !state.showGuidelines;
      syncAllControlsUI();
      renderAnnotationsOverlay();
      showToast(state.showGuidelines ? 'เปิดเส้นไกด์ไลน์แล้ว' : 'ปิดเส้นไกด์ไลน์แล้ว');
    } else if (state.selectedId && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      const step = e.shiftKey ? 2.0 : 0.5;
      if (e.key === 'ArrowUp') nudgeSelectedItem(0, -step);
      if (e.key === 'ArrowDown') nudgeSelectedItem(0, step);
      if (e.key === 'ArrowLeft') nudgeSelectedItem(-step, 0);
      if (e.key === 'ArrowRight') nudgeSelectedItem(step, 0);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedId) {
      if (state.annotations.some((a) => a.id === state.selectedId)) {
        deleteAnnotation(state.selectedId);
      } else if (state.whiteouts.some((w) => w.id === state.selectedId)) {
        deleteWhiteout(state.selectedId);
      } else if (state.images.some((img) => img.id === state.selectedId)) {
        deleteImageItem(state.selectedId);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && state.prevModeBeforeSpace) {
      setToolMode(state.prevModeBeforeSpace);
      state.prevModeBeforeSpace = null;
    }
  });

  // --- Typography Controls (Font Family, Size, Bold, Color) ---
  document.querySelectorAll('.font-family-select').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      applyFontAndSizeSelection(e.target.value, state.activeBold);
    });
  });

  document.querySelectorAll('.font-size-select').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      applyFontAndSizeSelection(state.activeFontFamily, state.activeBold, Number(e.target.value));
    });
  });

  document.querySelectorAll('.bold-toggle-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyFontAndSizeSelection(state.activeFontFamily, !state.activeBold);
    });
  });

  document.querySelectorAll('.color-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const color = btn.dataset.color;
      state.activeColor = color;
      const sel = state.annotations.find((a) => a.id === state.selectedId);
      if (sel) {
        sel.color = color;
        renderAnnotationsOverlay();
        scheduleSaveWorkspace();
      }
      syncAllControlsUI();
    });
  });

  // --- Auto Match Original PDF Font ---
  document.getElementById('autoMatchFontDesktopBtn')?.addEventListener('click', () => {
    detectFontFromCurrentPage(true);
  });

  document.getElementById('autoMatchFontMobileBtn')?.addEventListener('click', () => {
    detectFontFromCurrentPage(true);
    toggleBottomSheet(document.getElementById('styleBottomSheet'), false);
  });

  // --- Mobile Bottom Sheets ---
  document.getElementById('openStyleSheetBtn')?.addEventListener('click', () => {
    toggleBottomSheet(document.getElementById('styleBottomSheet'), true);
  });

  document.getElementById('openLayersSheetBtn')?.addEventListener('click', () => {
    toggleBottomSheet(document.getElementById('layersBottomSheet'), true);
  });

  document.querySelectorAll('.sheet-backdrop, .close-sheet-btn').forEach((closer) => {
    closer.addEventListener('click', () => {
      toggleBottomSheet(document.getElementById('styleBottomSheet'), false);
      toggleBottomSheet(document.getElementById('layersBottomSheet'), false);
    });
  });

  // --- AI Font & Size Analysis Modal + Local IndexedDB API Key Storage ---
  const geminiKeyInput = document.getElementById('geminiKeyInput');
  const rememberApiKeyCheckbox = document.getElementById('rememberApiKeyCheckbox');
  const apiKeySavedStatus = document.getElementById('apiKeySavedStatus');
  const clearApiKeyBtn = document.getElementById('clearApiKeyBtn');

  function updateApiKeySavedBadge(isSaved) {
    if (!apiKeySavedStatus) return;
    apiKeySavedStatus.classList.toggle('hidden', !isSaved);
  }

  geminiKeyInput?.addEventListener('change', async () => {
    const val = geminiKeyInput.value.trim();
    if (val && rememberApiKeyCheckbox?.checked) {
      await saveGeminiApiKey(val);
      updateApiKeySavedBadge(true);
    }
  });

  rememberApiKeyCheckbox?.addEventListener('change', async () => {
    const val = geminiKeyInput?.value.trim() || '';
    if (rememberApiKeyCheckbox.checked && val) {
      await saveGeminiApiKey(val);
      updateApiKeySavedBadge(true);
      showToast('บันทึก API Key ไว้ในเครื่องนี้แล้ว');
    } else if (!rememberApiKeyCheckbox.checked) {
      await clearGeminiApiKey();
      updateApiKeySavedBadge(false);
      showToast('ยกเลิกการจำ API Key ในเครื่องแล้ว');
    }
  });

  clearApiKeyBtn?.addEventListener('click', async () => {
    await clearGeminiApiKey();
    if (geminiKeyInput) geminiKeyInput.value = '';
    updateApiKeySavedBadge(false);
    showToast('ลบ API Key ออกจากเครื่องนี้เรียบร้อย');
  });

  document.getElementById('aiFontDesktopBtn')?.addEventListener('click', () => toggleAiModal(true));
  document.getElementById('openAiSheetBtn')?.addEventListener('click', () => toggleAiModal(true));
  document.getElementById('closeAiModalBtn')?.addEventListener('click', () => toggleAiModal(false));
  document.getElementById('cancelAiModalBtn')?.addEventListener('click', () => toggleAiModal(false));

  const runAiFontBtn = document.getElementById('runAiFontBtn');
  const aiResultBox = document.getElementById('aiResultBox');

  runAiFontBtn?.addEventListener('click', async () => {
    const apiKey = geminiKeyInput?.value.trim() || '';
    const targetContext = document.getElementById('aiTargetContextInput').value.trim();
    if (!apiKey) {
      showToast('กรุณากรอก Gemini API Key ก่อนวิเคราะห์ครับ');
      return;
    }

    if (rememberApiKeyCheckbox?.checked) {
      await saveGeminiApiKey(apiKey);
      updateApiKeySavedBadge(true);
    } else {
      await clearGeminiApiKey();
      updateApiKeySavedBadge(false);
    }

    runAiFontBtn.disabled = true;
    runAiFontBtn.textContent = 'กำลังวิเคราะห์...';
    aiResultBox.classList.remove('hidden');
    aiResultBox.textContent = `กำลังส่งภาพหน้า ${state.currentPage} และค่าสเกลตัวอักษรให้ gemini-3.5-flash-lite วิเคราะห์...`;

    try {
      const result = await analyzeFontWithGemini(apiKey, targetContext);
      applyFontAndSizeSelection(result.chosenFont, result.isBold, result.chosenSize);
      aiResultBox.innerHTML = `<div class="font-semibold text-emerald-700">แนะนำ: ${escapeHtml(result.chosenFont)}${result.isBold ? ' (ตัวหนา)' : ''} &bull; ขนาด ${result.chosenSize} pt</div><div class="mt-0.5 text-slate-600">${escapeHtml(result.reason)}</div>`;
      showToast(`AI เลือกฟอนต์ ${result.chosenFont} ขนาด ${result.chosenSize} pt ให้แล้ว`);
    } catch (err) {
      aiResultBox.innerHTML = `<span class="text-rose-600 font-medium">ไม่สามารถวิเคราะห์ได้: ${escapeHtml(err.message || 'Unknown error')}</span>`;
    } finally {
      runAiFontBtn.disabled = false;
      runAiFontBtn.textContent = 'วิเคราะห์หน้าปัจจุบัน';
    }
  });

  // --- Page Navigation & Zoom ---
  document.querySelectorAll('.prev-page-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (state.currentPage > 1) {
        state.currentPage--;
        await renderCurrentPage();
      }
    });
  });

  document.querySelectorAll('.next-page-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (state.currentPage < state.totalPages) {
        state.currentPage++;
        await renderCurrentPage();
      }
    });
  });

  document.querySelectorAll('.zoom-in-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (state.scale < 2.6) {
        state.scale = Math.round((state.scale + 0.15) * 100) / 100;
        await renderCurrentPage();
      }
    });
  });

  document.querySelectorAll('.zoom-out-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (state.scale > 0.4) {
        state.scale = Math.round((state.scale - 0.15) * 100) / 100;
        await renderCurrentPage();
      }
    });
  });

  document.querySelectorAll('.fit-width-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.scale = await computeFitWidthScale();
      await renderCurrentPage();
      showToast(`ปรับขนาดพอดีหน้าจอ (${Math.round(state.scale * 100)}%)`);
    });
  });

  // --- Clear All Items ---
  document.querySelectorAll('.clear-all-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.annotations = [];
      state.whiteouts = [];
      state.images = [];
      state.selectedId = null;
      renderAnnotationsOverlay();
      renderAnnotationSidebar();
      scheduleSaveWorkspace();
      showToast('ล้างรายการแก้ไขทั้งหมดแล้ว');
    });
  });

  // --- File Upload & Drag-Drop (PDF or Image) ---
  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const bytes = await file.arrayBuffer();
    await loadPdfFromBytes(bytes, file.name);
    showToast(`เปิดไฟล์ ${file.name} แล้ว`);
    fileInput.value = '';
  });

  dropZone.addEventListener('dragover', (e) => e.preventDefault());

  dropZone.addEventListener('drop', async (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (file.type === 'application/pdf') {
      const bytes = await file.arrayBuffer();
      await loadPdfFromBytes(bytes, file.name);
      showToast(`เปิดไฟล์ ${file.name} แล้ว`);
    } else if (file.type.startsWith('image/')) {
      insertImageFromFile(file);
    }
  });

  loadSampleBtn.addEventListener('click', async () => {
    const bytes = await createSamplePdfBytes();
    await loadPdfFromBytes(bytes, 'sample-document.pdf');
    showToast('โหลดไฟล์ตัวอย่างเรียบร้อย');
  });

  // --- Export Edited PDF ---
  downloadBtn.addEventListener('click', async () => {
    await exportEditedPdf();
  });

  // --- App Startup & Workspace + Local API Key Restore ---
  preloadThaiFont();
  setToolMode('text');
  syncAllControlsUI();

  const storedApiKey = await loadGeminiApiKey();
  if (storedApiKey && geminiKeyInput) {
    geminiKeyInput.value = storedApiKey;
    if (rememberApiKeyCheckbox) rememberApiKeyCheckbox.checked = true;
    updateApiKeySavedBadge(true);
  }

  const saved = await loadSavedWorkspace();
  if (saved && saved.pdfBytes) {
    await loadPdfFromBytes(
      saved.pdfBytes,
      saved.fileName || 'restored.pdf',
      saved.annotations || [],
      saved.whiteouts || [],
      saved.images || []
    );
    showToast('กู้คืนงานล่าสุดให้อัตโนมัติแล้ว');
  } else {
    const sampleBytes = await createSamplePdfBytes();
    await loadPdfFromBytes(sampleBytes, 'sample-document.pdf');
  }
});
