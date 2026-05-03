const sharp = require('sharp');

async function compressPng(buffer, opts) {
  const quality = clamp(parseInt(opts.quality, 10), 20, 100, 80);
  const compressionLevel = clamp(parseInt(opts.compressionLevel, 10), 0, 9, 9);
  const palette = opts.palette === 'true';

  const originalSize = buffer.length;

  const { data, info } = await sharp(buffer, { failOn: 'error' })
    .png({
      quality,
      compressionLevel,
      palette,
      effort: 7,
      adaptiveFiltering: true,
    })
    .toBuffer({ resolveWithObject: true });

  // PNG is lossless: if re-encoding made the file larger (or equal), keep the original.
  // Sharp's zlib params can differ from whatever produced the source, so a naive recompress
  // can grow already-optimized files. We never want to hand back a larger file.
  if (data.length >= originalSize) {
    const meta = await sharp(buffer).metadata();
    return {
      data: buffer,
      info: { width: meta.width, height: meta.height, format: 'png' },
      originalSize,
      compressedSize: originalSize,
      usedOriginal: true,
    };
  }

  return {
    data,
    info,
    originalSize,
    compressedSize: data.length,
    usedOriginal: false,
  };
}

function clamp(v, min, max, fallback) {
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

module.exports = { compressPng };
