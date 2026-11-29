(function () {
  const { formatBytes, showToast, setupDropzone } = window.PixelStudio;

  const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;
  const MAX_VIDEO_FILES = 100;

  const root = document.querySelector('[data-tool="video"]');
  if (!root) return;

  const dropzone = root.querySelector('[data-step="upload"]');
  const queueEl = root.querySelector('[data-role="queue"]');
  const listEl = root.querySelector('[data-role="list"]');
  const summaryEl = root.querySelector('[data-role="summary"]');
  const clearBtn = root.querySelector('[data-role="clear"]');

  // Each job: { file, status: waiting|uploading|converting|done|downloaded|error, progress, id, size, mode, error, xhr, el }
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
    li.querySelector('.video-job__meta').textContent =
      `${job.file.name.split('.').pop().toUpperCase()} · ${formatBytes(job.file.size)}`;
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

    for (const file of files.slice(0, room)) {
      const job = { file, status: 'waiting', progress: 0 };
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

  function convert(job) {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      job.xhr = xhr;
      job.status = 'uploading';
      render(job);

      xhr.open('POST', '/api/video/mp4');
      xhr.responseType = 'json';
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        job.progress = e.loaded / e.total;
        render(job);
      };
      xhr.upload.onload = () => {
        job.status = 'converting';
        render(job);
      };
      xhr.onload = () => {
        job.xhr = null;
        const body = xhr.response || {};
        if (xhr.status >= 200 && xhr.status < 300) {
          job.id = body.id;
          job.size = body.size;
          job.mode = body.mode;
          job.status = 'done';
        } else {
          job.status = 'error';
          job.error = body.error || `Request failed (${xhr.status})`;
        }
        render(job);
        resolve();
      };
      xhr.onerror = () => {
        job.xhr = null;
        job.status = 'error';
        job.error = 'Network error';
        render(job);
        resolve();
      };
      xhr.onabort = () => {
        job.xhr = null;
        resolve();
      };

      const fd = new FormData();
      fd.append('video', job.file);
      xhr.send(fd);
    });
  }

  function clearAll() {
    const old = jobs;
    jobs = [];
    old.forEach((j) => {
      if (j.xhr) j.xhr.abort();
      if (j.status === 'done') fetch(`/api/video/${encodeURIComponent(j.id)}`, { method: 'DELETE' });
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
