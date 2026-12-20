(function () {
  const { formatBytes, showToast, setupDropzone } = window.PixelStudio;

  const MAX_VIDEO_BYTES = 4 * 1024 * 1024 * 1024;
  const MAX_VIDEO_FILES = 100;
  const POLL_MS = 2000;
  // Network blips (e.g. through the Cloudflare tunnel) shouldn't fail a long upload or conversion.
  const MAX_RETRIES = 3;

  const root = document.querySelector('[data-tool="video"]');
  if (!root) return;

  const dropzone = root.querySelector('[data-step="upload"]');
  const queueEl = root.querySelector('[data-role="queue"]');
  const listEl = root.querySelector('[data-role="list"]');
  const summaryEl = root.querySelector('[data-role="summary"]');
  const clearBtn = root.querySelector('[data-role="clear"]');
  const qualityEl = root.querySelector('[data-role="quality"]');
  const scaleEl = root.querySelector('[data-role="scale"]');
  const audioEl = root.querySelector('[data-role="audio"]');

  const QUALITY_LABELS = { original: 'Original quality', high: 'High', balanced: 'Balanced', small: 'Small file' };

  // Each job: { file, options, status: waiting|uploading|converting|done|downloaded|error, progress, id, chunkSize, size, mode, error, xhr, cancelled, el }
  let jobs = [];
  let running = false;

  function createRow(job) {
    const li = document.createElement('li');
    li.className = 'video-job';
    li.innerHTML = `
      <div class="video-job__info">
        <span class="video-job__name"></span>
        <span class="video-job__meta"></span>
      </div>
      <span class="video-job__status"></span>
      <div class="video-job__action"></div>
      <div class="progress video-job__progress"><div class="progress__bar"></div></div>
    `;
    li.querySelector('.video-job__name').textContent = job.file.name;
    li.querySelector('.video-job__name').title = job.file.name;
    const { quality, scale, audio } = job.options;
    li.querySelector('.video-job__meta').textContent = [
      job.file.name.split('.').pop().toUpperCase(),
      formatBytes(job.file.size),
      QUALITY_LABELS[quality],
      scale === 100 ? null : `${scale}%`,
      audio ? null : 'No audio',
    ].filter(Boolean).join(' · ');
    return li;
  }

  function render(job) {
    const el = job.el;
    const status = el.querySelector('.video-job__status');
    const bar = el.querySelector('.progress__bar');
    const progress = el.querySelector('.video-job__progress');
    const action = el.querySelector('.video-job__action');

    el.dataset.status = job.status;
    progress.hidden = job.status !== 'uploading' && job.status !== 'converting';
    bar.classList.toggle('is-indeterminate', job.status === 'converting');
    bar.style.width = job.status === 'uploading' ? `${Math.round(job.progress * 100)}%` : '';

    if (job.status === 'waiting') status.textContent = 'Waiting';
    else if (job.status === 'uploading') status.textContent = `Uploading ${Math.round(job.progress * 100)}%`;
    else if (job.status === 'converting') status.textContent = 'Converting…';
    else if (job.status === 'done' || job.status === 'downloaded') {
      status.textContent = `${formatBytes(job.size)} · ${job.mode === 'remux' ? 'Repackaged' : 'Re-encoded'}`;
    } else if (job.status === 'error') {
      status.textContent = job.error;
      status.title = job.error;
    }

    if (job.status === 'done' && !action.firstChild) {
      const a = document.createElement('a');
      a.className = 'btn btn--secondary btn--sm';
      a.href = `/api/video/download/${encodeURIComponent(job.id)}`;
      a.download = '';
      a.textContent = 'Download';
      // The server deletes the file once it is fully sent, so the link is single-use.
      a.addEventListener('click', () => {
        setTimeout(() => {
          job.status = 'downloaded';
          render(job);
        }, 0);
      });
      action.appendChild(a);
    } else if (job.status === 'downloaded') {
      action.innerHTML = '<span class="video-job__done">Downloaded</span>';
    }
    renderSummary();
  }

  function renderSummary() {
    const done = jobs.filter((j) => j.status === 'done' || j.status === 'downloaded').length;
    const failed = jobs.filter((j) => j.status === 'error').length;
    summaryEl.textContent = `${done}/${jobs.length} done${failed ? ` · ${failed} failed` : ''}`;
    queueEl.hidden = jobs.length === 0;
    dropzone.classList.toggle('is-compact', jobs.length > 0);
  }

  function addFiles(files) {
    const room = MAX_VIDEO_FILES - jobs.length;
    if (room <= 0) return showToast(root, `Up to ${MAX_VIDEO_FILES} files. Clear the list to add more.`, { error: true });
    if (files.length > room) showToast(root, `Only the first ${room} file(s) were added (max ${MAX_VIDEO_FILES}).`, { error: true });

    // Captured per file at add time: changing the controls later must not affect queued files.
    const options = { quality: qualityEl.value, scale: Number(scaleEl.value), audio: audioEl.checked };
    for (const file of files.slice(0, room)) {
      const job = { file, options, status: 'waiting', progress: 0 };
      job.el = createRow(job);
      listEl.appendChild(job.el);
      jobs.push(job);
      render(job);
    }
    processQueue();
  }

  // One file at a time: keeps upload bandwidth and server CPU focused on the current item,
  // so each row finishes (and becomes downloadable) as early as possible.
  async function processQueue() {
    if (running) return;
    running = true;
    let job;
    while ((job = jobs.find((j) => j.status === 'waiting'))) {
      await convert(job);
    }
    running = false;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const jobUrl = (job) => `/api/video/jobs/${encodeURIComponent(job.id)}`;

  function requestError(message, status) {
    const err = new Error(message);
    err.retryable = !status || status >= 500;
    return err;
  }

  async function api(method, url, body) {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw requestError('Network error');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw requestError(data.error || `Request failed (${res.status})`, res.status);
    return data;
  }

  async function withRetry(job, fn, onRetry) {
    for (let failures = 0; ; ) {
      try {
        return await fn();
      } catch (e) {
        if (job.cancelled || !e.retryable || ++failures > MAX_RETRIES) throw e;
        await sleep(1000 * failures);
        if (onRetry) await onRetry();
      }
    }
  }

  // XHR rather than fetch: fetch can't report upload progress.
  function sendChunk(job, offset) {
    const blob = job.file.slice(offset, Math.min(offset + job.chunkSize, job.file.size));
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      job.xhr = xhr;
      xhr.open('PUT', `${jobUrl(job)}/chunk?offset=${offset}`);
      xhr.responseType = 'json';
      xhr.upload.onprogress = (e) => {
        job.progress = (offset + e.loaded) / job.file.size;
        render(job);
      };
      xhr.onload = () => {
        job.xhr = null;
        if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response);
        else reject(requestError(xhr.response?.error || `Request failed (${xhr.status})`, xhr.status));
      };
      xhr.onerror = () => {
        job.xhr = null;
        reject(requestError('Network error'));
      };
      xhr.onabort = () => {
        job.xhr = null;
        reject(new Error('Cancelled'));
      };
      xhr.send(blob);
    });
  }

  async function upload(job) {
    let offset = 0;
    while (offset < job.file.size && !job.cancelled) {
      // A chunk whose response was lost may still have landed, so resync the offset before retrying.
      const r = await withRetry(job, () => (offset < job.file.size ? sendChunk(job, offset) : { received: offset }), async () => {
        offset = (await api('GET', jobUrl(job))).received;
      });
      offset = r.received;
    }
  }

  async function waitForResult(job) {
    while (!job.cancelled) {
      await sleep(POLL_MS);
      if (job.cancelled) break;
      const s = await withRetry(job, () => api('GET', jobUrl(job)));
      if (s.status === 'done') return s;
      if (s.status === 'error') throw new Error(s.error);
    }
    return null;
  }

  function discard(job) {
    if (job.id) fetch(`/api/video/${encodeURIComponent(job.id)}`, { method: 'DELETE' });
  }

  async function convert(job) {
    job.status = 'uploading';
    render(job);
    try {
      const { id, chunkSize } = await api('POST', '/api/video/jobs', { name: job.file.name, size: job.file.size, options: job.options });
      job.id = id;
      job.chunkSize = chunkSize;
      if (job.cancelled) return discard(job);

      await upload(job);
      if (job.cancelled) return;
      job.status = 'converting';
      render(job);

      const result = await waitForResult(job);
      if (!result) return;
      job.size = result.resultSize;
      job.mode = result.mode;
      job.status = 'done';
    } catch (e) {
      if (job.cancelled) return;
      job.status = 'error';
      job.error = e.message;
      discard(job);
    }
    render(job);
  }

  function clearAll() {
    const old = jobs;
    jobs = [];
    old.forEach((j) => {
      j.cancelled = true;
      if (j.xhr) j.xhr.abort();
      if (j.status !== 'downloaded') discard(j);
    });
    listEl.innerHTML = '';
    renderSummary();
  }

  clearBtn.addEventListener('click', clearAll);

  setupDropzone(
    dropzone,
    (files, err) => {
      if (err) return showToast(root, err, { error: true });
      dropzone.querySelector('.dropzone__input').value = '';
      addFiles(files);
    },
    // The 20-file cap is enforced against the whole queue in addFiles, not per drop.
    { multiple: true, maxFiles: Infinity, maxBytes: MAX_VIDEO_BYTES },
  );
})();
