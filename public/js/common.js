/* PixelStudio shared client utils */
(function (global) {
  const MAX_BYTES = 20 * 1024 * 1024;
  const MAX_FILES = 10;

  function formatBytes(n) {
    if (n == null || Number.isNaN(n)) return '—';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
    return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
  }

  function showToast(root, message, { error = false, duration = 3000 } = {}) {
    const el = root.querySelector('[data-role="toast"]');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('is-error', error);
    el.hidden = false;
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
      el.hidden = true;
    }, duration);
  }

  function setupDropzone(dropzone, callback, { multiple = false, maxFiles = MAX_FILES, maxBytes = MAX_BYTES } = {}) {
    const input = dropzone.querySelector('.dropzone__input');
    const accept = (input.accept || '').split(',').map((s) => s.trim()).filter(Boolean);

    function validate(file) {
      if (!file) return 'No file selected.';
      const ext = file.name.includes('.') ? `.${file.name.split('.').pop().toLowerCase()}` : '';
      if (accept.length && !accept.includes(file.type) && !accept.includes(ext)) {
        return `Unsupported file type (${file.type || ext || 'unknown'}).`;
      }
      if (file.size > maxBytes) {
        return `File is too large. Maximum ${formatBytes(maxBytes)} allowed.`;
      }
      return null;
    }

    function handleFiles(rawFiles) {
      const files = Array.from(rawFiles || []);
      if (files.length === 0) return;
      if (multiple && files.length > maxFiles) {
        return emit(null, `Too many files. Up to ${maxFiles} at a time.`);
      }
      for (const f of files) {
        const err = validate(f);
        if (err) return emit(null, err);
      }
      emit(multiple ? files : files[0], null);
    }

    function emit(payload, err) {
      if (err) return callback(multiple ? [] : null, err);
      callback(payload, null);
    }

    input.addEventListener('change', () => handleFiles(input.files));

    ['dragenter', 'dragover'].forEach((ev) =>
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      }),
    );
    ['dragleave', 'drop'].forEach((ev) =>
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
      }),
    );
    dropzone.addEventListener('drop', (e) => handleFiles(e.dataTransfer?.files));
  }

  async function readImageMeta(file) {
    const fd = new FormData();
    fd.append('image', file);
    const res = await fetch('/api/metadata', { method: 'POST', body: fd });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to read metadata (${res.status})`);
    }
    return res.json();
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function filenameWithSuffix(original, suffix, format) {
    const dot = original.lastIndexOf('.');
    const base = dot > 0 ? original.slice(0, dot) : original;
    const ext = format || (dot > 0 ? original.slice(dot + 1) : 'png');
    return `${base}_${suffix}.${ext}`;
  }

  global.PixelStudio = {
    MAX_BYTES,
    MAX_FILES,
    formatBytes,
    showToast,
    setupDropzone,
    readImageMeta,
    downloadBlob,
    filenameWithSuffix,
  };
})(window);
