(function () {
  const { formatBytes, showToast, setupDropzone, readImageMeta, filenameWithSuffix } =
    window.PixelStudio;

  const root = document.querySelector('[data-tool="compress"]');
  if (!root) return;

  const uploadStep = root.querySelector('[data-step="upload"]');
  const editorStep = root.querySelector('[data-step="editor"]');
  const previewWrap = root.querySelector('[data-role="compare"]');
  const beforeImg = root.querySelector('[data-role="preview-before"]');
  const afterImg = root.querySelector('[data-role="preview-after"]');
  const divider = root.querySelector('[data-role="divider"]');
  const slider = root.querySelector('[data-role="slider"]');
  const labels = root.querySelector('[data-role="compare-labels"]');

  const qualityInput = root.querySelector('[data-role="quality"]');
  const qualityValue = root.querySelector('[data-role="quality-value"]');
  const levelInput = root.querySelector('[data-role="level"]');
  const levelValue = root.querySelector('[data-role="level-value"]');
  const paletteInput = root.querySelector('[data-role="palette"]');

  const sourceSingle = root.querySelector('[data-role="source-single"]');
  const sourceMulti = root.querySelector('[data-role="source-multi"]');
  const fileCountEl = root.querySelector('[data-role="file-count"]');
  const fileListEl = root.querySelector('[data-role="file-list"]');

  const originSize = root.querySelector('[data-role="origin-size"]');
  const originBytes = root.querySelector('[data-role="origin-bytes"]');

  const resultSection = root.querySelector('[data-role="result"]');
  const resultSingle = root.querySelector('[data-role="result-single"]');
  const resultMulti = root.querySelector('[data-role="result-multi"]');
  const resultBytes = root.querySelector('[data-role="result-bytes"]');
  const resultSaving = root.querySelector('[data-role="result-saving"]');
  const resultCount = root.querySelector('[data-role="result-count"]');
  const resultTotalIn = root.querySelector('[data-role="result-total-in"]');
  const resultTotalOut = root.querySelector('[data-role="result-total-out"]');
  const resultMultiSaving = root.querySelector('[data-role="result-multi-saving"]');
  const savingHint = root.querySelector('[data-role="saving-hint"]');

  const applyBtn = root.querySelector('[data-role="apply"]');
  const downloadBtn = root.querySelector('[data-role="download"]');
  const resetBtn = root.querySelector('[data-role="reset"]');

  let state = {
    files: [],
    origins: [],
    beforeUrls: [],
    afterUrl: null,
    downloadUrl: null,
  };

  function resetUI() {
    state.beforeUrls.forEach((u) => URL.revokeObjectURL(u));
    if (state.afterUrl) URL.revokeObjectURL(state.afterUrl);
    if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
    state = { files: [], origins: [], beforeUrls: [], afterUrl: null, downloadUrl: null };
    editorStep.hidden = true;
    uploadStep.hidden = false;
    beforeImg.removeAttribute('src');
    afterImg.hidden = true;
    afterImg.removeAttribute('src');
    divider.hidden = true;
    slider.hidden = true;
    labels.hidden = true;
    resultSection.hidden = true;
    downloadBtn.hidden = true;
    savingHint.hidden = true;
    fileListEl.innerHTML = '';
    uploadStep.querySelector('.dropzone__input').value = '';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderFileList() {
    fileListEl.innerHTML = '';
    state.files.forEach((f, i) => {
      const o = state.origins[i];
      const li = document.createElement('li');
      li.className = 'file-list__item';
      li.dataset.idx = i;
      li.innerHTML = `
        <span class="file-list__name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
        <span class="file-list__meta">${formatBytes(o.size)}</span>
      `;
      fileListEl.appendChild(li);
    });
    fileCountEl.textContent = state.files.length;
  }

  async function onFilesReady(files) {
    try {
      const origins = await Promise.all(files.map((f) => readImageMeta(f)));
      const bad = origins.find((m) => m.format !== 'png');
      if (bad) return showToast(root, 'Only PNG files are supported.', { error: true });

      state.beforeUrls.forEach((u) => URL.revokeObjectURL(u));
      state.files = files;
      state.origins = origins;
      state.beforeUrls = files.map((f) => URL.createObjectURL(f));
      beforeImg.src = state.beforeUrls[0];

      if (files.length === 1) {
        sourceSingle.hidden = false;
        sourceMulti.hidden = true;
        originSize.textContent = `${origins[0].width} × ${origins[0].height}`;
        originBytes.textContent = formatBytes(origins[0].size);
      } else {
        sourceSingle.hidden = true;
        sourceMulti.hidden = false;
        renderFileList();
      }

      resultSection.hidden = true;
      downloadBtn.hidden = true;
      afterImg.hidden = true;
      divider.hidden = true;
      slider.hidden = true;
      labels.hidden = true;
      savingHint.hidden = true;

      uploadStep.hidden = true;
      editorStep.hidden = false;
    } catch (e) {
      showToast(root, e.message || 'Could not process the files.', { error: true });
    }
  }

  qualityInput.addEventListener('input', () => (qualityValue.textContent = qualityInput.value));
  levelInput.addEventListener('input', () => (levelValue.textContent = levelInput.value));

  function syncQualityEnabled() {
    const on = paletteInput.checked;
    qualityInput.disabled = !on;
    qualityInput.closest('.field').classList.toggle('is-disabled', !on);
  }
  paletteInput.addEventListener('change', syncQualityEnabled);
  syncQualityEnabled();

  function updateSliderPosition() {
    const pct = slider.value;
    divider.style.left = `${pct}%`;
    afterImg.style.clipPath = `inset(0 0 0 ${pct}%)`;
  }
  slider.addEventListener('input', updateSliderPosition);

  function pctStr(v) {
    return v > 0 ? `-${v.toFixed(1)}%` : `+${Math.abs(v).toFixed(1)}%`;
  }

  async function apply() {
    if (!state.files.length) return;
    const fd = new FormData();
    state.files.forEach((f) => fd.append('image', f));
    fd.append('quality', qualityInput.value);
    fd.append('compressionLevel', levelInput.value);
    fd.append('palette', paletteInput.checked ? 'true' : 'false');

    applyBtn.disabled = true;
    previewWrap.classList.add('is-loading');
    try {
      const res = await fetch('/api/compress', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Request failed (${res.status})`);
      }
      const blob = await res.blob();
      if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
      state.downloadUrl = URL.createObjectURL(blob);

      if (state.files.length === 1) {
        const compressedSize = parseInt(res.headers.get('X-Size'), 10) || blob.size;
        const originalSize = parseInt(res.headers.get('X-Original-Size'), 10) || state.origins[0].size;
        const usedOriginal = res.headers.get('X-Used-Original') === '1';
        const savedPct = ((originalSize - compressedSize) / originalSize) * 100;

        if (state.afterUrl) URL.revokeObjectURL(state.afterUrl);
        state.afterUrl = URL.createObjectURL(blob);
        afterImg.src = state.afterUrl;
        afterImg.hidden = false;
        divider.hidden = false;
        slider.hidden = false;
        labels.hidden = false;
        slider.value = 50;
        updateSliderPosition();

        resultSingle.hidden = false;
        resultMulti.hidden = true;
        resultBytes.textContent = formatBytes(compressedSize);
        if (usedOriginal) {
          resultSaving.innerHTML = `<span class="saving-badge saving-badge--none">no change</span>`;
          savingHint.textContent =
            'Re-encoding would make this file larger. Original returned. Try enabling 8-bit palette for more aggressive compression.';
          savingHint.hidden = false;
        } else {
          const badgeClass = savedPct >= 5 ? 'saving-badge' : 'saving-badge saving-badge--none';
          resultSaving.innerHTML = `<span class="${badgeClass}">${pctStr(savedPct)}</span>`;
          if (savedPct < 5) {
            savingHint.textContent = 'This file may already be optimized.';
            savingHint.hidden = false;
          } else {
            savingHint.hidden = true;
          }
        }
        downloadBtn.href = state.downloadUrl;
        downloadBtn.download = filenameWithSuffix(state.files[0].name, 'compressed', 'png');
        showToast(root, 'Compression complete');
      } else {
        const totalIn = parseInt(res.headers.get('X-Total-Original-Size'), 10) || 0;
        const totalOut = parseInt(res.headers.get('X-Total-Compressed-Size'), 10) || 0;
        const savedPct = totalIn > 0 ? ((totalIn - totalOut) / totalIn) * 100 : 0;

        // multi mode: hide compare slider
        afterImg.hidden = true;
        divider.hidden = true;
        slider.hidden = true;
        labels.hidden = true;

        resultSingle.hidden = true;
        resultMulti.hidden = false;
        resultCount.textContent = String(state.files.length);
        resultTotalIn.textContent = formatBytes(totalIn);
        resultTotalOut.textContent = formatBytes(totalOut);
        const badgeClass = savedPct >= 5 ? 'saving-badge' : 'saving-badge saving-badge--none';
        resultMultiSaving.innerHTML = `<span class="${badgeClass}">${pctStr(savedPct)}</span>`;
        savingHint.hidden = true;
        downloadBtn.href = state.downloadUrl;
        downloadBtn.download = 'pixelstudio_compressed.zip';
        showToast(root, `Compression complete · ${state.files.length} files`);
      }
      resultSection.hidden = false;
      downloadBtn.hidden = false;
    } catch (e) {
      showToast(root, e.message || 'Something went wrong while processing.', { error: true });
    } finally {
      applyBtn.disabled = false;
      previewWrap.classList.remove('is-loading');
    }
  }

  applyBtn.addEventListener('click', apply);
  resetBtn.addEventListener('click', resetUI);

  setupDropzone(
    uploadStep,
    (files, err) => {
      if (err) return showToast(root, err, { error: true });
      onFilesReady(files);
    },
    { multiple: true },
  );
})();
