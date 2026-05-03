(function () {
  const { formatBytes, showToast, setupDropzone, readImageMeta, filenameWithSuffix } =
    window.PixelStudio;

  const root = document.querySelector('[data-tool="crop"]');
  if (!root) return;

  const uploadStep = root.querySelector('[data-step="upload"]');
  const editorStep = root.querySelector('[data-step="editor"]');
  const stage = root.querySelector('[data-role="stage"]');
  const frame = root.querySelector('[data-role="frame"]');
  const imgEl = root.querySelector('[data-role="image"]');
  const box = root.querySelector('[data-role="box"]');

  const xIn = root.querySelector('[data-role="x"]');
  const yIn = root.querySelector('[data-role="y"]');
  const wIn = root.querySelector('[data-role="w"]');
  const hIn = root.querySelector('[data-role="h"]');

  const originSize = root.querySelector('[data-role="origin-size"]');
  const originBytes = root.querySelector('[data-role="origin-bytes"]');
  const resultSection = root.querySelector('[data-role="result"]');
  const resultSize = root.querySelector('[data-role="result-size"]');
  const resultBytes = root.querySelector('[data-role="result-bytes"]');

  const applyBtn = root.querySelector('[data-role="apply"]');
  const downloadBtn = root.querySelector('[data-role="download"]');
  const resetBtn = root.querySelector('[data-role="reset"]');

  // selection is stored in image pixel coordinates
  let state = {
    file: null,
    origin: null, // { width, height, format, size }
    imgUrl: null,
    sel: null, // { x, y, w, h } in pixel coords
    ratio: null, // null for free, or {rw, rh}
  };

  function resetUI() {
    if (state.imgUrl) URL.revokeObjectURL(state.imgUrl);
    state = { file: null, origin: null, imgUrl: null, sel: null, ratio: null };
    editorStep.hidden = true;
    uploadStep.hidden = false;
    imgEl.removeAttribute('src');
    downloadBtn.hidden = true;
    resultSection.hidden = true;
    uploadStep.querySelector('.dropzone__input').value = '';
    setActiveRatio('free');
  }

  function setActiveRatio(val) {
    root.querySelectorAll('[data-ratio]').forEach((b) =>
      b.classList.toggle('is-active', b.dataset.ratio === val),
    );
  }

  async function onFileReady(file) {
    try {
      const meta = await readImageMeta(file);
      state.file = file;
      state.origin = { ...meta };
      state.imgUrl = URL.createObjectURL(file);
      imgEl.src = state.imgUrl;

      originSize.textContent = `${meta.width} × ${meta.height}`;
      originBytes.textContent = formatBytes(meta.size);
      resultSection.hidden = true;
      downloadBtn.hidden = true;
      uploadStep.hidden = true;
      editorStep.hidden = false;

      await new Promise((resolve) => {
        if (imgEl.complete && imgEl.naturalWidth) return resolve();
        imgEl.addEventListener('load', resolve, { once: true });
      });
      // default selection: centered 80%
      const w = Math.round(meta.width * 0.8);
      const h = Math.round(meta.height * 0.8);
      setSelection({
        x: Math.round((meta.width - w) / 2),
        y: Math.round((meta.height - h) / 2),
        w,
        h,
      });
    } catch (e) {
      showToast(root, e.message || 'Could not process this file.', { error: true });
    }
  }

  function pixelsPerDisplayUnit() {
    return state.origin.width / imgEl.clientWidth;
  }

  function clampSel(sel) {
    const { width: W, height: H } = state.origin;
    let { x, y, w, h } = sel;
    w = Math.max(1, Math.min(W, Math.round(w)));
    h = Math.max(1, Math.min(H, Math.round(h)));
    x = Math.max(0, Math.min(W - w, Math.round(x)));
    y = Math.max(0, Math.min(H - h, Math.round(y)));
    return { x, y, w, h };
  }

  function setSelection(sel, { syncInputs = true } = {}) {
    state.sel = clampSel(sel);
    renderBox();
    if (syncInputs) {
      xIn.value = state.sel.x;
      yIn.value = state.sel.y;
      wIn.value = state.sel.w;
      hIn.value = state.sel.h;
    }
  }

  function renderBox() {
    if (!state.sel || !state.origin) return;
    const scale = imgEl.clientWidth / state.origin.width;
    box.style.left = `${state.sel.x * scale}px`;
    box.style.top = `${state.sel.y * scale}px`;
    box.style.width = `${state.sel.w * scale}px`;
    box.style.height = `${state.sel.h * scale}px`;
  }

  window.addEventListener('resize', renderBox);

  // Drag to move
  box.addEventListener('pointerdown', (e) => {
    if (e.target.classList.contains('crop-box__handle')) return;
    e.preventDefault();
    box.setPointerCapture(e.pointerId);
    const ppu = pixelsPerDisplayUnit();
    const startX = e.clientX;
    const startY = e.clientY;
    const start = { ...state.sel };

    function onMove(ev) {
      const dx = (ev.clientX - startX) * ppu;
      const dy = (ev.clientY - startY) * ppu;
      setSelection({ x: start.x + dx, y: start.y + dy, w: start.w, h: start.h });
    }
    function onUp(ev) {
      try { box.releasePointerCapture(ev.pointerId); } catch (_) {}
      box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerup', onUp);
      box.removeEventListener('pointercancel', onUp);
    }
    box.addEventListener('pointermove', onMove);
    box.addEventListener('pointerup', onUp);
    box.addEventListener('pointercancel', onUp);
  });

  // Handle resize
  box.querySelectorAll('.crop-box__handle').forEach((handle) => {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      const dir = handle.dataset.handle;
      const ppu = pixelsPerDisplayUnit();
      const startX = e.clientX;
      const startY = e.clientY;
      const start = { ...state.sel };

      function onMove(ev) {
        const dx = (ev.clientX - startX) * ppu;
        const dy = (ev.clientY - startY) * ppu;
        let { x, y, w, h } = start;
        if (dir.includes('e')) w = start.w + dx;
        if (dir.includes('s')) h = start.h + dy;
        if (dir.includes('w')) { x = start.x + dx; w = start.w - dx; }
        if (dir.includes('n')) { y = start.y + dy; h = start.h - dy; }
        if (w < 1) w = 1;
        if (h < 1) h = 1;

        if (state.ratio) {
          const r = state.ratio.rw / state.ratio.rh;
          // adjust h from w (or vice versa) depending on which side dominated
          if (dir === 'n' || dir === 's') {
            w = h * r;
            if (dir.includes('w')) x = start.x + (start.w - w);
          } else {
            h = w / r;
            if (dir.includes('n')) y = start.y + (start.h - h);
          }
        }
        setSelection({ x, y, w, h });
      }
      function onUp(ev) {
        try { handle.releasePointerCapture(ev.pointerId); } catch (_) {}
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
      }
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  });

  // Aspect ratio buttons
  root.querySelectorAll('[data-ratio]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.ratio;
      setActiveRatio(val);
      if (val === 'free') {
        state.ratio = null;
        return;
      }
      const [rw, rh] = val.split(':').map(Number);
      state.ratio = { rw, rh };
      // snap current selection to ratio, keeping center
      const s = state.sel;
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      const r = rw / rh;
      let w = s.w;
      let h = w / r;
      if (h > state.origin.height) { h = state.origin.height; w = h * r; }
      if (w > state.origin.width) { w = state.origin.width; h = w / r; }
      setSelection({ x: cx - w / 2, y: cy - h / 2, w, h });
    });
  });

  // Manual input
  [xIn, yIn, wIn, hIn].forEach((el) =>
    el.addEventListener('input', () => {
      if (!state.origin) return;
      setSelection(
        {
          x: parseInt(xIn.value, 10) || 0,
          y: parseInt(yIn.value, 10) || 0,
          w: parseInt(wIn.value, 10) || 1,
          h: parseInt(hIn.value, 10) || 1,
        },
        { syncInputs: false },
      );
    }),
  );

  async function apply() {
    if (!state.file || !state.sel) return;
    const { x, y, w, h } = state.sel;
    const fd = new FormData();
    fd.append('image', state.file);
    fd.append('x', String(x));
    fd.append('y', String(y));
    fd.append('w', String(w));
    fd.append('h', String(h));

    applyBtn.disabled = true;
    stage.classList.add('is-loading');
    try {
      const res = await fetch('/api/crop', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Request failed (${res.status})`);
      }
      const blob = await res.blob();
      const outW = parseInt(res.headers.get('X-Width'), 10) || w;
      const outH = parseInt(res.headers.get('X-Height'), 10) || h;
      const outSize = parseInt(res.headers.get('X-Size'), 10) || blob.size;

      resultSize.textContent = `${outW} × ${outH}`;
      resultBytes.textContent = formatBytes(outSize);
      resultSection.hidden = false;

      const url = URL.createObjectURL(blob);
      downloadBtn.href = url;
      downloadBtn.download = filenameWithSuffix(state.file.name, `crop_${outW}x${outH}`, state.origin.format);
      downloadBtn.hidden = false;
      showToast(root, 'Crop complete');
    } catch (e) {
      showToast(root, e.message || 'Something went wrong while processing.', { error: true });
    } finally {
      applyBtn.disabled = false;
      stage.classList.remove('is-loading');
    }
  }

  applyBtn.addEventListener('click', apply);
  resetBtn.addEventListener('click', resetUI);

  setupDropzone(uploadStep, (file, err) => {
    if (err) return showToast(root, err, { error: true });
    onFileReady(file);
  });
})();
