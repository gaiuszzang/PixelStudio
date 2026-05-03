const sharp = require('sharp');

async function cropImage(buffer, opts) {
  const x = toInt(opts.x);
  const y = toInt(opts.y);
  const w = toInt(opts.w);
  const h = toInt(opts.h);

  if ([x, y, w, h].some((v) => v == null)) {
    throw badRequest('x, y, w, h must all be specified as integers.');
  }
  if (x < 0 || y < 0 || w <= 0 || h <= 0) {
    throw badRequest('Invalid coordinate values.');
  }

  const meta = await sharp(buffer).metadata();
  if (x + w > meta.width || y + h > meta.height) {
    throw badRequest('Selection is outside the image bounds.');
  }

  const { data, info } = await sharp(buffer, { failOn: 'error' })
    .extract({ left: x, top: y, width: w, height: h })
    .toBuffer({ resolveWithObject: true });

  return { data, info };
}

function toInt(v) {
  if (v == null || v === '') return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

function badRequest(msg) {
  const err = new Error(msg);
  err.status = 400;
  return err;
}

module.exports = { cropImage };
