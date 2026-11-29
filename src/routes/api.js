const path = require('path');
const fs = require('fs');
const express = require('express');
const sharp = require('sharp');
const archiver = require('archiver');

const { createUploader, createVideoUploader, MAX_FILES, VIDEO_FIELD } = require('../middlewares/upload');
const { resizeImage } = require('../services/resizeService');
const { compressPng } = require('../services/compressService');
const { cropImage } = require('../services/cropService');
const { convertImage } = require('../services/convertService');
const { convertToMp4 } = require('../services/videoService');
const videoResults = require('../services/videoResultStore');

const router = express.Router();

const upload = createUploader();
const uploadPng = createUploader({ allowed: new Set(['image/png']) });
const uploadVideo = createVideoUploader();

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

router.post('/video/mp4', uploadVideo.single(VIDEO_FIELD), async (req, res, next) => {
  if (!req.file) {
    const err = new Error('Video file is required.');
    err.status = 400;
    return next(err);
  }

  const inputPath = req.file.path;
  const outputPath = `${inputPath}.mp4`;
  let resultId = null;

  // Stop ffmpeg if the client goes away mid-conversion instead of burning CPU for nothing.
  // If the response never reached the client, nobody can download the result, so drop it too.
  const abort = new AbortController();
  res.on('close', () => {
    fs.rm(inputPath, { force: true }, () => {});
    if (res.writableFinished) return;
    abort.abort();
    fs.rm(outputPath, { force: true }, () => {});
    if (resultId) videoResults.remove(resultId);
  });

  try {
    const { mode } = await convertToMp4(inputPath, outputPath, { signal: abort.signal });
    const { size } = await fs.promises.stat(outputPath);
    resultId = videoResults.save(outputPath, mp4Filename(req.file.originalname));
    res.json({ id: resultId, size, originalSize: req.file.size, mode });
  } catch (e) {
    if (e.name === 'AbortError') return;
    fs.rm(outputPath, { force: true }, () => {});
    next(e);
  }
});

router.get('/video/download/:id', (req, res, next) => {
  const entry = videoResults.get(req.params.id);
  if (!entry) {
    const err = new Error('This file has expired or was already downloaded.');
    err.status = 404;
    return next(err);
  }
  res.download(entry.path, entry.filename, (err) => {
    // Only delete once the whole file was sent; an interrupted download can be retried.
    if (!err) return videoResults.remove(req.params.id);
    if (!res.headersSent) next(err);
  });
});

router.delete('/video/:id', (req, res) => {
  videoResults.remove(req.params.id);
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
