#!/usr/bin/env node
// Background process control for `npm start` / `npm stop` / `npm run logs` / `npm run status`,
// without pulling in a process manager dependency.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PID_FILE = path.join(ROOT, '.run', 'server.pid');
const LOG_FILE = path.join(ROOT, 'logs', 'server.log');
const SERVER = path.join(ROOT, 'src', 'server.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function readPid() {
  try {
    const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8'), 10);
    return Number.isInteger(pid) && isAlive(pid) ? pid : null;
  } catch {
    return null;
  }
}

function tail(file, lines) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').slice(-lines - 1).join('\n');
  } catch {
    return '';
  }
}

async function start() {
  // Validate before spawning so config mistakes show up here, not buried in the log.
  const config = require('../src/config');
  const running = readPid();
  if (running) {
    console.log(`PixelStudio is already running (pid ${running}).`);
    return;
  }

  fs.mkdirSync(path.dirname(PID_FILE), { recursive: true });
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  const logStart = fs.existsSync(LOG_FILE) ? fs.statSync(LOG_FILE).size : 0;
  fs.appendFileSync(LOG_FILE, `\n===== start ${new Date().toISOString()} =====\n`);
  const out = fs.openSync(LOG_FILE, 'a');

  const child = spawn(process.execPath, [SERVER], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', out, out],
    env: process.env,
  });
  child.unref();
  fs.writeFileSync(PID_FILE, String(child.pid));

  // Catch immediate failures (port in use, syntax error) instead of reporting a false success.
  await sleep(1000);
  if (!isAlive(child.pid)) {
    fs.rmSync(PID_FILE, { force: true });
    const log = fs.readFileSync(LOG_FILE, 'utf8').slice(logStart);
    console.error('PixelStudio failed to start:\n');
    console.error(log.trim());
    process.exit(1);
  }

  const port = process.env.PORT || config.port;
  console.log(`PixelStudio started (pid ${child.pid}) → http://localhost:${port}`);
  console.log('Logs: npm run logs · Stop: npm stop');
}

async function stop() {
  const pid = readPid();
  if (!pid) {
    fs.rmSync(PID_FILE, { force: true });
    console.log('PixelStudio is not running.');
    return;
  }

  process.kill(pid, 'SIGTERM');
  for (let i = 0; i < 50 && isAlive(pid); i++) await sleep(100);
  if (isAlive(pid)) process.kill(pid, 'SIGKILL');

  fs.rmSync(PID_FILE, { force: true });
  console.log(`PixelStudio stopped (pid ${pid}).`);
}

function status() {
  const pid = readPid();
  console.log(pid ? `PixelStudio is running (pid ${pid}).` : 'PixelStudio is not running.');
}

function logs() {
  if (!fs.existsSync(LOG_FILE)) {
    console.log('No logs yet. Start the server with: npm start');
    return;
  }
  process.stdout.write(tail(LOG_FILE, 50));

  let pos = fs.statSync(LOG_FILE).size;
  setInterval(() => {
    let size;
    try {
      size = fs.statSync(LOG_FILE).size;
    } catch {
      return;
    }
    if (size < pos) pos = 0;
    if (size === pos) return;
    const fd = fs.openSync(LOG_FILE, 'r');
    const buf = Buffer.alloc(size - pos);
    fs.readSync(fd, buf, 0, buf.length, pos);
    fs.closeSync(fd);
    process.stdout.write(buf);
    pos = size;
  }, 300);
}

const commands = { start, stop, status, logs };
const cmd = commands[process.argv[2]];
if (!cmd) {
  console.error('Usage: node scripts/daemon.js <start|stop|status|logs>');
  process.exit(1);
}
cmd();
