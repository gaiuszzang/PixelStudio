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

async function convertToMp4(inputPath, outputPath, { signal } = {}) {
  const src = await probe(inputPath, { signal });

  const copyVideo = MP4_VIDEO_COPY.has(src.videoCodec);
  const copyAudio = !src.audioCodec || MP4_AUDIO_COPY.has(src.audioCodec);

  // Only the first video/audio stream: MOV often carries timecode/data tracks MP4 rejects.
  const args = ['-hide_banner', '-y', '-format_whitelist', INPUT_FORMATS, '-i', inputPath, '-map', '0:v:0', '-map', '0:a:0?'];

  if (copyVideo) {
    args.push('-c:v', 'copy');
    // Apple players refuse HEVC in MP4 unless tagged hvc1 (ffmpeg defaults to hev1).
    if (src.videoCodec === 'hevc') args.push('-tag:v', 'hvc1');
  } else {
    args.push(
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
      // yuv420p requires even dimensions.
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    );
  }

  if (src.audioCodec) {
    if (copyAudio) args.push('-c:a', 'copy');
    else args.push('-c:a', 'aac', '-b:a', '128k');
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
    mode: copyVideo && copyAudio ? 'remux' : 'transcode',
    source: src,
  };
}

module.exports = { convertToMp4 };
