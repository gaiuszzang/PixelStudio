const multer = require('multer');

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 10;

const ALLOWED_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

function createUploader({ allowed = ALLOWED_MIME, maxFiles = MAX_FILES } = {}) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: maxFiles },
    fileFilter: (req, file, cb) => {
      if (!allowed.has(file.mimetype)) {
        const err = new Error(`Unsupported file type: ${file.mimetype}`);
        err.status = 400;
        return cb(err);
      }
      cb(null, true);
    },
  });
}

module.exports = {
  createUploader,
  MAX_BYTES,
  MAX_FILES,
};
