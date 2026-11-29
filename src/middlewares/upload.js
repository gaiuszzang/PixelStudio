const os = require('os');
const path = require('path');
const multer = require('multer');

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 10;

const VIDEO_MAX_BYTES = 2 * 1024 * 1024 * 1024;
const VIDEO_TMP_DIR = path.join(os.tmpdir(), 'pixelstudio-video');

const ALLOWED_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

// Matched by extension: browsers report MKV/FLV/TS etc. with inconsistent or empty MIME types.
// Whether the content is really a video is decided later by ffprobe.
const VIDEO_EXTS = new Set([
  'mov', 'mp4', 'm4v', '3gp', '3g2',
  'webm', 'mkv',
  'flv', 'avi', 'wmv', 'asf',
  'ts', 'mts', 'm2ts',
  'mpg', 'mpeg', 'vob',
  'ogv', 'rm', 'rmvb', 'dv',
]);

function mimeFilter(allowed) {
  return (req, file, cb) => {
    if (!allowed.has(file.mimetype)) {
      const err = new Error(`Unsupported file type: ${file.mimetype}`);
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  };
}

function createUploader({ allowed = ALLOWED_MIME, maxFiles = MAX_FILES } = {}) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: maxFiles },
    fileFilter: mimeFilter(allowed),
  });
}

module.exports = {
  createUploader,
  MAX_BYTES,
  MAX_FILES,
  VIDEO_MAX_BYTES,
  VIDEO_TMP_DIR,
  VIDEO_EXTS,
};
