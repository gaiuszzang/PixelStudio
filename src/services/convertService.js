const sharp = require('sharp');

// UI/확장자 표기(jpg) → sharp 인코더 이름(jpeg) 매핑. 출력은 3종으로 제한한다.
const TARGETS = {
  png: 'png',
  jpg: 'jpeg',
  jpeg: 'jpeg',
  webp: 'webp',
};

const HEX_COLOR = /^#([0-9a-fA-F]{6})$/;

async function convertImage(buffer, opts) {
  const target = TARGETS[String(opts.format || '').toLowerCase()];
  if (!target) {
    const err = new Error('Unsupported output format. Choose png, jpg, or webp.');
    err.status = 400;
    throw err;
  }

  const quality = clamp(parseInt(opts.quality, 10), 20, 100, 80);

  let pipeline = sharp(buffer, { failOn: 'error' });

  if (target === 'jpeg') {
    // JPEG has no alpha channel; flatten transparency onto the chosen background
    // so semi/fully transparent pixels don't render as black.
    const background = HEX_COLOR.test(opts.background || '') ? opts.background : '#ffffff';
    pipeline = pipeline.flatten({ background });
    pipeline = pipeline.jpeg({ quality, mozjpeg: true });
  } else if (target === 'webp') {
    pipeline = pipeline.webp({ quality });
  } else {
    // PNG is lossless; quality only tunes the palette quantizer when enabled downstream.
    pipeline = pipeline.png({ compressionLevel: 9, effort: 7 });
  }

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  return { data, info, targetFormat: target };
}

function clamp(v, min, max, fallback) {
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

module.exports = { convertImage };
