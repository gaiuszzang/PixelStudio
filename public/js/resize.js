(function () {
  const { formatBytes, showToast, setupDropzone, readImageMeta, filenameWithSuffix } =
    window.PixelStudio;

  const root = document.querySelector('[data-tool="resize"]');
  if (!root) return;

  const uploadStep = root.querySelector('[data-step="upload"]');
  const editorStep = root.querySelector('[data-step="editor"]');
  const previewImg = root.querySelector('[data-role="preview"]');
  const previewWrap = root.querySelector('.editor__preview');

  const widthInput = root.querySelector('[data-role="width"]');
  const heightInput = root.querySelector('[data-role="height"]');
  const keepRatio = root.querySelector('[data-role="keep-ratio"]');
  const kernelSel = root.querySelector('[data-role="kernel"]');
  const upscaleWarn = root.querySelector('[data-role="upscale-warn"]');

  const sourceSingle = root.querySelector('[data-role="source-single"]');
  const sourceMulti = root.querySelector('[data-role="source-multi"]');
  const fileCountEl = root.querySelector('[data-role="file-count"]');
  const fileListEl = root.querySelector('[data-role="file-list"]');

  const originSize = root.querySelector('[data-role="origin-size"]');
  const originFormat = root.querySelector('[data-role="origin-format"]');
  const originBytes = root.querySelector('[data-role="origin-bytes"]');

  const resultSection = root.querySelector('[data-role="result"]');
  const resultSingle = root.querySelector('[data-role="result-single"]');
  const resultMulti = root.querySelector('[data-role="result-multi"]');
  const resultSize = root.querySelector('[data-role="result-size"]');
  const resultBytes = root.querySelector('[data-role="result-bytes"]');
  const resultCount = root.querySelector('[data-role="result-count"]');
  const resultZipBytes = root.querySelector('[data-role="result-zip-bytes"]');

  const applyBtn = root.querySelector('[data-role="apply"]');
  const downloadBtn = root.querySelector('[data-role="download"]');
  const resetBtn = root.querySelector('[data-role="reset"]');

  let state = {
    files: [],
    origins: [], // metadata per file
    previewUrls: [],
    downloadUrl: null,
  };

  function resetUI() {
    state.previewUrls.forEach((u) => URL.revokeObjectURL(u));
    if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
    state = { files: [], origins: [], previewUrls: [], downloadUrl: null };
    editorStep.hidden = true;
    uploadStep.hidden = false;
    previewImg.removeAttribute('src');
    resultSection.hidden = true;
    downloadBtn.hidden = true;
    downloadBtn.removeAttribute('href');
    fileListEl.innerHTML = '';
    uploadStep.querySelector('.dropzone__input').value = '';
  }

  function renderFileList() {
    fileListEl.innerHTML = '';
    state.files.forEach((f, i) => {
      const o = state.origins[i];
      const li = document.createElement('li');
      li.className = 'file-list__item';
      li.innerHTML = `
        <span class="file-list__name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
        <span class="file-list__meta">${o.width}×${o.height} · ${formatBytes(o.size)}</span>
      `;
      fileListEl.appendChild(li);
    });
    fileCountEl.textContent = state.files.length;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function onFilesReady(files) {
    try {
      const origins = await Promise.all(files.map((f) => readImageMeta(f)));
      state.previewUrls.forEach((u) => URL.revokeObjectURL(u));
      state.files = files;
      state.origins = origins;
      state.previewUrls = files.map((f) => URL.createObjectURL(f));

      previewImg.src = state.previewUrls[0];

      const first = origins[0];
      if (files.length === 1) {
        sourceSingle.hidden = false;
        sourceMulti.hidden = true;
        originSize.textContent = `${first.width} × ${first.height}`;
        originFormat.textContent = (first.format || '').toUpperCase();
        originBytes.textContent = formatBytes(first.size);
      } else {
        sourceSingle.hidden = true;
        sourceMulti.hidden = false;
        renderFileList();
      }

      widthInput.value = first.width;
      heightInput.value = first.height;
      widthInput.max = 8000;
      heightInput.max = 8000;

      resultSection.hidden = true;
      downloadBtn.hidden = true;
      uploadStep.hidden = true;
      editorStep.hidden = false;
      updateUpscaleWarn();
    } catch (e) {
      showToast(root, e.message || 'Could not process the files.', { error: true });
    }
  }

  function aspectRatio() {
    const o = state.origins[0];
    return o ? o.width / o.height : 1;
  }

  function updateUpscaleWarn() {
    if (!state.origins.length) return;
    const w = parseInt(widthInput.value, 10) || 0;
    const h = parseInt(heightInput.value, 10) || 0;
    const up = state.origins.some((o) => w > o.width || h > o.height);
    upscaleWarn.hidden = !up;
  }

  widthInput.addEventListener('input', () => {
    if (keepRatio.checked && state.origins.length) {
      const w = parseInt(widthInput.value, 10);
      if (w > 0) heightInput.value = Math.round(w / aspectRatio());
    }
    updateUpscaleWarn();
  });

  heightInput.addEventListener('input', () => {
    if (keepRatio.checked && state.origins.length) {
      const h = parseInt(heightInput.value, 10);
      if (h > 0) widthInput.value = Math.round(h * aspectRatio());
    }
    updateUpscaleWarn();
  });

  root.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const o = state.origins[0];
      if (!o) return;
      const ratio = parseFloat(btn.dataset.preset);
      widthInput.value = Math.round(o.width * ratio);
      heightInput.value = Math.round(o.height * ratio);
      updateUpscaleWarn();
    });
  });

  async function apply() {
    if (!state.files.length) return;
    const w = parseInt(widthInput.value, 10);
    const h = parseInt(heightInput.value, 10);
    if (!w || !h || w <= 0 || h <= 0) {
      showToast(root, 'Please enter valid width/height values.', { error: true });
      return;
    }

    const fd = new FormData();
    state.files.forEach((f) => fd.append('image', f));
    fd.append('width', String(w));
    fd.append('height', String(h));
    fd.append('keepRatio', keepRatio.checked ? 'true' : 'false');
    fd.append('kernel', kernelSel.value);

    applyBtn.disabled = true;
    previewWrap.classList.add('is-loading');
    try {
      const res = await fetch('/api/resize', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Request failed (${res.status})`);
      }
      const blob = await res.blob();
      if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
      state.downloadUrl = URL.createObjectURL(blob);

      if (state.files.length === 1) {
        const outW = parseInt(res.headers.get('X-Width'), 10) || w;
        const outH = parseInt(res.headers.get('X-Height'), 10) || h;
        const outSize = parseInt(res.headers.get('X-Size'), 10) || blob.size;
        previewImg.src = state.downloadUrl;
        resultSingle.hidden = false;
        resultMulti.hidden = true;
        resultSize.textContent = `${outW} × ${outH}`;
        resultBytes.textContent = formatBytes(outSize);
        downloadBtn.href = state.downloadUrl;
        downloadBtn.download = filenameWithSuffix(state.files[0].name, `${outW}x${outH}`, state.origins[0].format);
        showToast(root, 'Resize complete');
      } else {
        resultSingle.hidden = true;
        resultMulti.hidden = false;
        resultCount.textContent = String(state.files.length);
        resultZipBytes.textContent = formatBytes(blob.size);
        downloadBtn.href = state.downloadUrl;
        downloadBtn.download = 'pixelstudio_resized.zip';
        showToast(root, `Resize complete · ${state.files.length} files`);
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
