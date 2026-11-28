const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { VIDEO_TMP_DIR } = require('../middlewares/upload');

// Safety net for results nobody downloads (tab closed, list abandoned).
const TTL_MS = 30 * 60 * 1000;

const results = new Map();

function remove(id) {
  const entry = results.get(id);
  if (!entry) return;
  results.delete(id);
  clearTimeout(entry.timer);
  fs.rm(entry.path, { force: true }, () => {});
}

function save(outputPath, filename) {
  const id = crypto.randomUUID();
  const finalPath = path.join(VIDEO_TMP_DIR, `${id}.mp4`);
  fs.renameSync(outputPath, finalPath);
  const timer = setTimeout(() => remove(id), TTL_MS);
  timer.unref();
  results.set(id, { path: finalPath, filename, timer });
  return id;
}

function get(id) {
  return results.get(id) || null;
}

// The registry is in memory, so anything on disk from a previous process is unreachable.
function purgeOrphans() {
  fs.mkdirSync(VIDEO_TMP_DIR, { recursive: true });
  for (const name of fs.readdirSync(VIDEO_TMP_DIR)) {
    fs.rm(path.join(VIDEO_TMP_DIR, name), { force: true }, () => {});
  }
}

module.exports = { save, get, remove, purgeOrphans, TTL_MS };
