# PixelStudio

Browser-based image editing tool. Crop, resize, and compress PNGs without
leaving your browser — no install, no sign-up, no server-side storage.

> Self-hosted Node.js + Express app with a dark-themed UI. Powered by
> [`sharp`](https://sharp.pixelplumbing.com/) under the hood.

## Features

- **Crop** — drag a selection box with 8 resize handles, snap to common
  aspect ratios (Free / 1:1 / 4:3 / 16:9), or type exact `x, y, w, h` values.
- **Resize** — change width/height with optional aspect-ratio lock, quick
  presets (50% / 75% / Original), and five resampling kernels (Lanczos3,
  Lanczos2, Cubic, Mitchell, Nearest).
- **Compress PNG** — 8-bit palette quantization (recommended, default on),
  quality slider, before/after compare slider, and aggressive zlib settings.
  Returns the original file if re-encoding would make it larger.
- **Batch mode** — Resize and Compress accept up to 10 files at once and
  return a single ZIP. Crop stays single-file (per-file coordinates needed).

## Tech stack

- Node.js (>= 18) · Express 4 · EJS (with `express-ejs-layouts`)
- `sharp` for all image transforms
- `multer` for multipart uploads (`memoryStorage`, no disk writes)
- `archiver` for streaming ZIPs in batch mode
- Vanilla JS / CSS on the frontend (no framework, no build step)

## Quickstart

Requires Node.js 18 or newer.

Copy the example config and set your accounts before the first start:

```bash
cp configuration.example.json configuration.json
```

```json
{
  "port": 3000,
  "sessionTtl": "12h",
  "users": [
    { "account": "admin", "password": "change-me" }
  ]
}
```

- `port`: listening port (`PORT` env var overrides it)
- `sessionTtl`: how long a sign-in lasts — `"30m"`, `"12h"`, `"7d"`, or seconds
- `users`: one or more accounts; every page and API requires sign-in

`configuration.json` is git-ignored. Restart the server after editing it.

```bash
npm install
npm start                 # runs in the background → http://localhost:3000
npm run logs              # follow logs/server.log (Ctrl+C to exit)
npm run status            # is it running?
npm stop                  # stop the background server
```

To run in the foreground instead (e.g. in Docker): `npm run serve`.

For development with auto-reload:

```bash
npm run dev               # nodemon
```

You can override the configured port via `PORT=8080 npm start`.

## How files are handled

- Uploads are kept **in process memory only** (`multer.memoryStorage`).
  Nothing is written to disk at any point — not by multer, not by sharp,
  not by archiver.
- After the response is sent, the buffers are dereferenced and reclaimed by
  the V8 garbage collector within seconds.
- There is no database, no logging of file contents, and no temp directory.
- Limits: **20 MB per file**, **10 files per request**.

If you ever deploy this publicly, note that any reverse proxy / CDN sitting
in front of the app may have its own logging or caching behavior — that's
outside this codebase's control.

## Project structure

```
src/
├── server.js              entry point
├── app.js                 Express app, middlewares, error handler
├── routes/
│   ├── pages.js           GET /, /crop, /resize, /compress
│   └── api.js             POST /api/{metadata, crop, resize, compress}
├── services/              sharp pipelines (crop, resize, compress)
├── middlewares/upload.js  multer + size/MIME limits
└── views/                 EJS templates (layout + pages + partials)

public/
├── css/                   theme.css (dark palette), app.css (components)
└── js/                    common.js + per-feature client scripts
```

## API

All endpoints accept `multipart/form-data` with field name `image` (one or
more files for `/api/resize` and `/api/compress`).

| Endpoint            | Body fields                                            | Response                                  |
| ------------------- | ------------------------------------------------------ | ----------------------------------------- |
| `POST /api/metadata`| `image`                                                | JSON: `{ width, height, format, size }`   |
| `POST /api/crop`    | `image`, `x`, `y`, `w`, `h`                            | image binary + `X-Width/Height/Size`      |
| `POST /api/resize`  | `image[]`, `width`, `height`, `keepRatio`, `kernel`    | image binary (1 file) or `application/zip`|
| `POST /api/compress`| `image[]`, `quality`, `compressionLevel`, `palette`    | PNG binary (1 file) or `application/zip`  |

Batch responses (≥ 2 files) include `X-File-Count` and total-size headers.

## Limits and known caveats

- PNG compression is **lossless by default**. The `quality` slider only has
  an effect when the **8-bit palette** option is enabled (uses libimagequant
  under the hood). The UI reflects this — the slider is disabled when
  palette mode is off.
- If a re-encoded PNG ends up larger than the source, the server returns
  the original bytes unchanged (`X-Used-Original: 1`).
- This project is intended for local / personal use. For public deployment
  you'll want HTTPS, rate limiting, and request-size enforcement at the
  reverse-proxy layer (none of which are bundled).

## License

[MIT](./LICENSE) © 2026 Mincheol Shin
