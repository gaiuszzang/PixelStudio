const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 10;

const VIDEO_MAX_BYTES = 2 * 1024 * 1024 * 1024;
const VIDEO_FIELD = 'video';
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

// Videos go to disk: they are too large to buffer per request, and ffmpeg needs a
// seekable input because MOV/MP4 often store the moov atom at the end of the file.
function createVideoUploader() {
  fs.mkdirSync(VIDEO_TMP_DIR, { recursive: true });
  return multer({
    storage: multer.diskStorage({
      destination: VIDEO_TMP_DIR,
      filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.in`),
    }),
    limits: { fileSize: VIDEO_MAX_BYTES, files: 1 },
    // Browsers send raw UTF-8 filenames; the default latin1 garbles non-ASCII (e.g. Korean)
    // names, which matter here because the server builds the download filename.
    defParamCharset: 'utf8',
    fileFilter: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').slice(1).toLowerCase();
      if (!VIDEO_EXTS.has(ext)) {
        const err = new Error(`Unsupported file type: .${ext || '?'}`);
        err.status = 400;
        return cb(err);
      }
      cb(null, true);
    },
  });
}

module.exports = {
  createUploader,
  createVideoUploader,
  MAX_BYTES,
  MAX_FILES,
  VIDEO_MAX_BYTES,
  VIDEO_FIELD,
  VIDEO_TMP_DIR,
  VIDEO_EXTS,
};
