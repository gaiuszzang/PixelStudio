const { spawn } = require('child_process');

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

// Without this, ffmpeg auto-detects formats like concat/HLS from file content, letting an
// uploaded text file make ffmpeg read other files on the server (e.g. other users' uploads).
const INPUT_FORMATS = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,flv,avi,asf,mpegts,mpeg,ogg,rm,dv';

// Codecs the MP4 container can hold as-is and browsers can generally play.
const MP4_VIDEO_COPY = new Set(['h264', 'hevc']);
const MP4_AUDIO_COPY = new Set(['aac', 'mp3']);

function run(bin, args, { signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { signal, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let errTail = '';
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => {
      errTail = (errTail + d.toString()).slice(-4000);
    });
    child.on('error', (e) => {
      if (e.code === 'ENOENT') {
        const err = new Error(`${bin} is not installed on the server.`);
        err.status = 500;
        return reject(err);
      }
      reject(e);
    });
    child.on('close', (code) => {
      if (code === 0) return resolve(Buffer.concat(out).toString());
      const err = new Error(`${bin} exited with code ${code}`);
      err.stderr = errTail;
      reject(err);
    });
  });
}

async function probe(inputPath, { signal } = {}) {
  let raw;
  try {
    raw = await run(
      FFPROBE,
      ['-v', 'error', '-format_whitelist', INPUT_FORMATS, '-show_entries', 'stream=codec_type,codec_name:format=duration', '-of', 'json', inputPath],
      { signal },
    );
  } catch (e) {
    if (e.name === 'AbortError' || e.status) throw e;
    const err = new Error('Could not read the video. The file may be corrupted.');
    err.status = 400;
    throw err;
  }
  const json = JSON.parse(raw);
  const streams = json.streams || [];
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  if (!video) {
    const err = new Error('No video stream found in the file.');
    err.status = 400;
    throw err;
  }
  return {
    videoCodec: video.codec_name,
    audioCodec: audio ? audio.codec_name : null,
    duration: parseFloat(json.format?.duration) || null,
  };
}

// Re-encoding is skipped only for 'original' at full size; 'original' still needs a CRF when the
// source codec can't be copied or the frame is resized, so it uses a near-transparent one.
const QUALITY = {
  original: { crf: 18, audioBitrate: '192k', copyAudio: true },
  high: { crf: 23, audioBitrate: '128k', copyAudio: true },
  balanced: { crf: 28, audioBitrate: '128k', copyAudio: false },
  small: { crf: 32, audioBitrate: '96k', copyAudio: false },
};
const SCALES = new Set([100, 75, 50, 25]);
const DEFAULT_OPTIONS = { quality: 'high', scale: 100, audio: true };

function scaleFilter(scale) {
  const f = scale / 100;
  // yuv420p requires even dimensions; max(2,…) keeps tiny sources from collapsing to 0.
  return `scale=w='max(2,trunc(iw*${f}/2)*2)':h='max(2,trunc(ih*${f}/2)*2)'`;
}

async function convertToMp4(inputPath, outputPath, { signal, options = DEFAULT_OPTIONS } = {}) {
  const src = await probe(inputPath, { signal });
  const q = QUALITY[options.quality];
  const keepAudio = options.audio && !!src.audioCodec;

  const copyVideo = options.quality === 'original' && options.scale === 100 && MP4_VIDEO_COPY.has(src.videoCodec);
  const copyAudio = q.copyAudio && MP4_AUDIO_COPY.has(src.audioCodec);

  // Only the first video/audio stream: MOV often carries timecode/data tracks MP4 rejects.
  const args = ['-hide_banner', '-y', '-format_whitelist', INPUT_FORMATS, '-i', inputPath, '-map', '0:v:0'];
  if (keepAudio) args.push('-map', '0:a:0');

  if (copyVideo) {
    args.push('-c:v', 'copy');
    // Apple players refuse HEVC in MP4 unless tagged hvc1 (ffmpeg defaults to hev1).
    if (src.videoCodec === 'hevc') args.push('-tag:v', 'hvc1');
  } else {
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(q.crf), '-pix_fmt', 'yuv420p', '-vf', scaleFilter(options.scale));
  }

  if (keepAudio) {
    if (copyAudio) args.push('-c:a', 'copy');
    else args.push('-c:a', 'aac', '-b:a', q.audioBitrate);
  }

  args.push('-movflags', '+faststart', outputPath);

  try {
    await run(FFMPEG, args, { signal });
  } catch (e) {
    if (e.name === 'AbortError' || e.status) throw e;
    console.error(e.stderr);
    const err = new Error('Video conversion failed.');
    err.status = 422;
    throw err;
  }

  return {
    mode: copyVideo && (!keepAudio || copyAudio) ? 'remux' : 'transcode',
    source: src,
  };
}

function parseOptions(raw = {}) {
  const quality = raw.quality ?? DEFAULT_OPTIONS.quality;
  const scale = Number(raw.scale ?? DEFAULT_OPTIONS.scale);
  const audio = raw.audio ?? DEFAULT_OPTIONS.audio;
  if (!Object.hasOwn(QUALITY, quality) || !SCALES.has(scale) || typeof audio !== 'boolean') {
    const err = new Error('Invalid conversion options.');
    err.status = 400;
    throw err;
  }
  return { quality, scale, audio };
}

module.exports = { convertToMp4, parseOptions };
