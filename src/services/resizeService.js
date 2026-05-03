const sharp = require('sharp');

const MAX_DIMENSION = 8000;
const ALLOWED_KERNELS = new Set(['lanczos3', 'lanczos2', 'cubic', 'mitchell', 'nearest']);

async function resizeImage(buffer, opts) {
  const width = opts.width ? parseInt(opts.width, 10) : null;
  const height = opts.height ? parseInt(opts.height, 10) : null;
  const kernel = ALLOWED_KERNELS.has(opts.kernel) ? opts.kernel : 'lanczos3';
  const fit = opts.keepRatio === 'false' ? 'fill' : 'inside';

  if (!width && !height) {
    const err = new Error('Either width or height must be specified.');
    err.status = 400;
    throw err;
  }
  if (
    (width && (width <= 0 || width > MAX_DIMENSION)) ||
    (height && (height <= 0 || height > MAX_DIMENSION))
  ) {
    const err = new Error(`Width/height must be between 1 and ${MAX_DIMENSION}px.`);
    err.status = 400;
    throw err;
  }

  const pipeline = sharp(buffer, { failOn: 'error' }).resize({
    width: width || undefined,
    height: height || undefined,
    fit,
    kernel,
    withoutEnlargement: false,
  });

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  return { data, info };
}

module.exports = { resizeImage, MAX_DIMENSION };
