(function () {
  const { formatBytes, showToast, setupDropzone, readImageMeta, filenameWithSuffix } =
    window.PixelStudio;

  const root = document.querySelector('[data-tool="convert"]');
  if (!root) return;

  const uploadStep = root.querySelector('[data-step="upload"]');
  const editorStep = root.querySelector('[data-step="editor"]');
  const previewImg = root.querySelector('[data-role="preview"]');
  const previewWrap = root.querySelector('.editor__preview');

  const formatSel = root.querySelector('[data-role="format"]');
  const qualityField = root.querySelector('[data-role="quality-field"]');
  const qualityInput = root.querySelector('[data-role="quality"]');
  const qualityValue = root.querySelector('[data-role="quality-value"]');
  const bgField = root.querySelector('[data-role="bg-field"]');
  const bgInput = root.querySelector('[data-role="background"]');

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
  const resultFormat = root.querySelector('[data-role="result-format"]');
  const resultBytes = root.querySelector('[data-role="result-bytes"]');
  const resultCount = root.querySelector('[data-role="result-count"]');
  const resultZipBytes = root.querySelector('[data-role="result-zip-bytes"]');

  const applyBtn = root.querySelector('[data-role="apply"]');
  const downloadBtn = root.querySelector('[data-role="download"]');
  const resetBtn = root.querySelector('[data-role="reset"]');

  let state = {
    files: [],
    origins: [],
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

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderFileList() {
    fileListEl.innerHTML = '';
    state.files.forEach((f, i) => {
      const o = state.origins[i];
      const li = document.createElement('li');
      li.className = 'file-list__item';
      li.innerHTML = `
        <span class="file-list__name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
        <span class="file-list__meta">${(o.format || '').toUpperCase()} · ${formatBytes(o.size)}</span>
      `;
      fileListEl.appendChild(li);
    });
    fileCountEl.textContent = state.files.length;
  }

  function syncOptions() {
    const fmt = formatSel.value;
    const lossy = fmt === 'jpg' || fmt === 'webp';
    qualityField.hidden = !lossy;
    bgField.hidden = fmt !== 'jpg';
    applyBtn.textContent = `Convert to ${fmt.toUpperCase()}`;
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

      resultSection.hidden = true;
      downloadBtn.hidden = true;
      uploadStep.hidden = true;
      editorStep.hidden = false;
      syncOptions();
    } catch (e) {
      showToast(root, e.message || 'Could not process the files.', { error: true });
    }
  }

  qualityInput.addEventListener('input', () => (qualityValue.textContent = qualityInput.value));
  formatSel.addEventListener('change', syncOptions);

  async function apply() {
    if (!state.files.length) return;
    const fmt = formatSel.value;

    const fd = new FormData();
    state.files.forEach((f) => fd.append('image', f));
    fd.append('format', fmt);
    fd.append('quality', qualityInput.value);
    fd.append('background', bgInput.value);

    applyBtn.disabled = true;
    previewWrap.classList.add('is-loading');
    try {
      const res = await fetch('/api/convert', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Request failed (${res.status})`);
      }
      const blob = await res.blob();
      if (state.downloadUrl) URL.revokeObjectURL(state.downloadUrl);
      state.downloadUrl = URL.createObjectURL(blob);

      if (state.files.length === 1) {
        const ext = res.headers.get('X-Format') || fmt;
        const outSize = parseInt(res.headers.get('X-Size'), 10) || blob.size;
        previewImg.src = state.downloadUrl;
        resultSingle.hidden = false;
        resultMulti.hidden = true;
        resultFormat.textContent = ext.toUpperCase();
        resultBytes.textContent = formatBytes(outSize);
        downloadBtn.href = state.downloadUrl;
        downloadBtn.download = filenameWithSuffix(state.files[0].name, 'converted', ext);
        showToast(root, 'Conversion complete');
      } else {
        resultSingle.hidden = true;
        resultMulti.hidden = false;
        resultCount.textContent = String(state.files.length);
        resultZipBytes.textContent = formatBytes(blob.size);
        downloadBtn.href = state.downloadUrl;
        downloadBtn.download = 'pixelstudio_converted.zip';
        showToast(root, `Conversion complete · ${state.files.length} files`);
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
