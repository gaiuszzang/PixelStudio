const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { VIDEO_TMP_DIR } = require('../middlewares/upload');

// Uploads and conversions are driven by client requests (chunks, status polls). When those
// stop, the tab is gone and nobody can download the result, so stop the work and drop the files.
const IDLE_MS = 10 * 60 * 1000;
// Safety net for results nobody downloads (tab closed, list abandoned).
const RESULT_TTL_MS = 30 * 60 * 1000;

const jobs = new Map();

function create({ filename, size, options }) {
  const id = crypto.randomUUID();
  const job = {
    id,
    status: 'uploading',
    inputPath: path.join(VIDEO_TMP_DIR, `${id}.in`),
    outputPath: path.join(VIDEO_TMP_DIR, `${id}.mp4`),
    filename,
    size,
    options,
    received: 0,
    writing: false,
    abort: new AbortController(),
    timer: null,
  };
  // Chunks are written at their offset (flags r+) so a retried chunk overwrites instead of appending.
  fs.writeFileSync(job.inputPath, '');
  jobs.set(id, job);
  touch(job);
  return job;
}

function touch(job) {
  clearTimeout(job.timer);
  job.timer = setTimeout(() => remove(job.id), job.status === 'done' ? RESULT_TTL_MS : IDLE_MS);
  job.timer.unref();
}

function get(id) {
  return jobs.get(id) || null;
}

function remove(id) {
  const job = jobs.get(id);
  if (!job) return;
  jobs.delete(id);
  clearTimeout(job.timer);
  job.abort.abort();
  fs.rm(job.inputPath, { force: true }, () => {});
  fs.rm(job.outputPath, { force: true }, () => {});
}

// The registry is in memory, so anything on disk from a previous process is unreachable.
function purgeOrphans() {
  fs.mkdirSync(VIDEO_TMP_DIR, { recursive: true });
  for (const name of fs.readdirSync(VIDEO_TMP_DIR)) {
    fs.rm(path.join(VIDEO_TMP_DIR, name), { force: true }, () => {});
  }
}

module.exports = { create, touch, get, remove, purgeOrphans };
