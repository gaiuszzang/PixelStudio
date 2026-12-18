const path = require('path');
const fs = require('fs');
const { pipeline } = require('stream/promises');
const express = require('express');
const sharp = require('sharp');
const archiver = require('archiver');

const { createUploader, MAX_FILES, VIDEO_MAX_BYTES, VIDEO_EXTS } = require('../middlewares/upload');
const { resizeImage } = require('../services/resizeService');
const { compressPng } = require('../services/compressService');
const { cropImage } = require('../services/cropService');
const { convertImage } = require('../services/convertService');
const { convertToMp4, parseOptions } = require('../services/videoService');
const videoJobs = require('../services/videoJobStore');

const router = express.Router();

const upload = createUploader();
const uploadPng = createUploader({ allowed: new Set(['image/png']) });

router.get('/health', (req, res) => {
  res.json({ ok: true });
});

router.post('/metadata', upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file) {
      const err = new Error('Image file is required.');
      err.status = 400;
      throw err;
    }
    const meta = await sharp(req.file.buffer).metadata();
    res.json({
      width: meta.width,
      height: meta.height,
      format: meta.format,
      size: req.file.size,
      mimetype: req.file.mimetype,
    });
  } catch (e) {
    next(e);
  }
});

router.post('/resize', upload.array('image', MAX_FILES), async (req, res, next) => {
  try {
    const files = req.files || [];
    if (files.length === 0) {
      const err = new Error('Image file is required.');
      err.status = 400;
      throw err;
    }
    if (files.length === 1) {
      const { data, info } = await resizeImage(files[0].buffer, req.body);
      res.setHeader('Content-Type', `image/${info.format}`);
      res.setHeader('X-Width', info.width);
      res.setHeader('X-Height', info.height);
      res.setHeader('X-Size', data.length);
      return res.send(data);
    }

    const results = await Promise.all(
      files.map(async (f) => {
        const { data, info } = await resizeImage(f.buffer, req.body);
        return { name: zipName(f.originalname, 'resized', info.format), buffer: data, size: data.length };
      }),
    );
    streamZip(res, results, 'pixelstudio_resized.zip');
  } catch (e) {
    next(e);
  }
});

router.post('/crop', upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file) {
      const err = new Error('Image file is required.');
      err.status = 400;
      throw err;
    }
    const { data, info } = await cropImage(req.file.buffer, req.body);
    res.setHeader('Content-Type', `image/${info.format}`);
    res.setHeader('X-Width', info.width);
    res.setHeader('X-Height', info.height);
    res.setHeader('X-Size', data.length);
    res.send(data);
  } catch (e) {
    next(e);
  }
});

router.post('/compress', uploadPng.array('image', MAX_FILES), async (req, res, next) => {
  try {
    const files = req.files || [];
    if (files.length === 0) {
      const err = new Error('PNG file is required.');
      err.status = 400;
      throw err;
    }
    if (files.length === 1) {
      const result = await compressPng(files[0].buffer, req.body);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('X-Width', result.info.width);
      res.setHeader('X-Height', result.info.height);
      res.setHeader('X-Size', result.compressedSize);
      res.setHeader('X-Original-Size', result.originalSize);
      if (result.usedOriginal) res.setHeader('X-Used-Original', '1');
      return res.send(result.data);
    }

    let totalOriginal = 0;
    let totalOut = 0;
    const results = await Promise.all(
      files.map(async (f) => {
        const r = await compressPng(f.buffer, req.body);
        totalOriginal += r.originalSize;
        totalOut += r.compressedSize;
        return { name: zipName(f.originalname, 'compressed', 'png'), buffer: r.data, size: r.compressedSize };
      }),
    );
    res.setHeader('X-File-Count', files.length);
    res.setHeader('X-Total-Original-Size', totalOriginal);
    res.setHeader('X-Total-Compressed-Size', totalOut);
    streamZip(res, results, 'pixelstudio_compressed.zip');
  } catch (e) {
    next(e);
  }
});

router.post('/convert', upload.array('image', MAX_FILES), async (req, res, next) => {
  try {
    const files = req.files || [];
    if (files.length === 0) {
      const err = new Error('Image file is required.');
      err.status = 400;
      throw err;
    }

    // File extension follows the user's chosen format label (jpg, not jpeg).
    const ext = outputExt(req.body.format);

    if (files.length === 1) {
      const { data, info } = await convertImage(files[0].buffer, req.body);
      res.setHeader('Content-Type', `image/${info.format}`);
      res.setHeader('X-Width', info.width);
      res.setHeader('X-Height', info.height);
      res.setHeader('X-Size', data.length);
      res.setHeader('X-Format', ext);
      return res.send(data);
    }

    const results = await Promise.all(
      files.map(async (f) => {
        const { data } = await convertImage(f.buffer, req.body);
        return { name: zipName(f.originalname, 'converted', ext), buffer: data, size: data.length };
      }),
    );
    streamZip(res, results, 'pixelstudio_converted.zip');
  } catch (e) {
    next(e);
  }
});

// Videos are uploaded in chunks and converted in the background because the site sits behind
// Cloudflare, which rejects request bodies over 100MB and gives up on responses after 100s.
const VIDEO_CHUNK_BYTES = 50 * 1024 * 1024;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function findVideoJob(req) {
  const job = videoJobs.get(req.params.id);
  if (!job) throw httpError(404, 'This file has expired or was already downloaded.');
  return job;
}

router.post('/video/jobs', express.json({ limit: '10kb' }), (req, res, next) => {
  try {
    const name = String(req.body?.name || '');
    const size = Number(req.body?.size);
    const ext = path.extname(name).slice(1).toLowerCase();
    if (!VIDEO_EXTS.has(ext)) throw httpError(400, `Unsupported file type: .${ext || '?'}`);
    if (!Number.isSafeInteger(size) || size <= 0) throw httpError(400, 'Invalid file size.');
    if (size > VIDEO_MAX_BYTES) throw httpError(400, `File is too large. Maximum ${VIDEO_MAX_BYTES / 1024 ** 3}GB allowed.`);

    const options = parseOptions(req.body?.options);

    const job = videoJobs.create({ filename: mp4Filename(name), size, options });
    res.json({ id: job.id, chunkSize: VIDEO_CHUNK_BYTES });
  } catch (e) {
    next(e);
  }
});

router.put('/video/jobs/:id/chunk', async (req, res, next) => {
  try {
    const job = findVideoJob(req);
    if (job.status !== 'uploading' || job.writing) throw httpError(409, 'Upload is not accepting data.');
    const offset = Number(req.query.offset);
    const length = Number(req.headers['content-length']);
    if (
      offset !== job.received ||
      !Number.isSafeInteger(length) || length <= 0 || length > VIDEO_CHUNK_BYTES ||
      offset + length > job.size
    ) {
      throw httpError(400, 'Invalid chunk.');
    }

    job.writing = true;
    videoJobs.touch(job);
    const out = fs.createWriteStream(job.inputPath, { flags: 'r+', start: offset });
    try {
      await pipeline(req, out);
    } finally {
      job.writing = false;
    }
    if (out.bytesWritten !== length) throw httpError(400, 'Incomplete chunk.');

    job.received = offset + length;
    if (job.received === job.size) startVideoConversion(job);
    res.json({ received: job.received, status: job.status });
  } catch (e) {
    next(e);
  }
});

function startVideoConversion(job) {
  job.status = 'converting';
  convertToMp4(job.inputPath, job.outputPath, { signal: job.abort.signal, options: job.options })
    .then(async ({ mode }) => {
      const { size } = await fs.promises.stat(job.outputPath);
      Object.assign(job, { status: 'done', mode, resultSize: size });
    })
    .catch((e) => {
      if (e.name === 'AbortError') return;
      if (!e.status || e.status >= 500) console.error(e);
      Object.assign(job, { status: 'error', error: e.status ? e.message : 'Video conversion failed.' });
      fs.rm(job.outputPath, { force: true }, () => {});
    })
    .finally(() => {
      fs.rm(job.inputPath, { force: true }, () => {});
      if (videoJobs.get(job.id) === job) videoJobs.touch(job);
    });
}

router.get('/video/jobs/:id', (req, res, next) => {
  try {
    const job = findVideoJob(req);
    videoJobs.touch(job);
    const { status, received, size, resultSize, mode, error } = job;
    res.json({ status, received, size, resultSize, mode, error });
  } catch (e) {
    next(e);
  }
});

router.get('/video/download/:id', (req, res, next) => {
  const job = videoJobs.get(req.params.id);
  if (!job || job.status !== 'done') return next(httpError(404, 'This file has expired or was already downloaded.'));
  res.download(job.outputPath, job.filename, (err) => {
    // Only delete once the whole file was sent; an interrupted download can be retried.
    if (!err) return videoJobs.remove(req.params.id);
    if (!res.headersSent) next(err);
  });
});

router.delete('/video/:id', (req, res) => {
  videoJobs.remove(req.params.id);
  res.status(204).end();
});

// The extension change already distinguishes the result, except for MP4 sources where the
// same name would collide with the original in the user's download folder.
function mp4Filename(originalName) {
  const safe = path.basename(originalName || 'video').replace(/[\\/]/g, '_');
  const ext = path.extname(safe);
  const base = ext ? safe.slice(0, -ext.length) : safe;
  return ext.toLowerCase() === '.mp4' ? `${base}_converted.mp4` : `${base}.mp4`;
}

function outputExt(format) {
  const f = String(format || '').toLowerCase();
  if (f === 'jpg' || f === 'jpeg') return 'jpg';
  if (f === 'webp') return 'webp';
  return 'png';
}

function zipName(originalName, suffix, format) {
  const safe = path.basename(originalName || 'image').replace(/[\\/]/g, '_');
  const ext = path.extname(safe);
  const base = ext ? safe.slice(0, -ext.length) : safe;
  const outExt = format ? `.${format}` : ext || '.png';
  return `${base}_${suffix}${outExt}`;
}

function streamZip(res, items, filename) {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  // Inputs are already compressed image formats; STORE mode avoids redundant deflate work.
  const archive = archiver('zip', { store: true });
  archive.on('error', (err) => res.destroy(err));
  archive.pipe(res);
  const seen = new Map();
  for (const item of items) {
    let name = item.name;
    const n = (seen.get(name) || 0) + 1;
    if (n > 1) {
      const ext = path.extname(name);
      name = `${name.slice(0, -ext.length)}_${n}${ext}`;
    }
    seen.set(item.name, n);
    archive.append(item.buffer, { name });
  }
  archive.finalize();
}

module.exports = router;
