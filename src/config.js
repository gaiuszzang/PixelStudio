const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, '..', 'configuration.json');
const EXAMPLE_NAME = 'configuration.example.json';

const UNITS = { s: 1, m: 60, h: 3600, d: 86400 };

function fail(message) {
  console.error(`[config] ${message}`);
  process.exit(1);
}

// "30m", "12h", "7d" — or a bare number of seconds.
function parseDuration(value) {
  if (typeof value === 'number' && value > 0) return value * 1000;
  const m = /^(\d+)\s*([smhd])$/.exec(String(value || '').trim());
  if (!m || Number(m[1]) <= 0) return null;
  return Number(m[1]) * UNITS[m[2]] * 1000;
}

function load() {
  if (!fs.existsSync(CONFIG_PATH)) {
    fail(`configuration.json not found. Copy ${EXAMPLE_NAME} to configuration.json and edit it.`);
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (e) {
    fail(`configuration.json is not valid JSON: ${e.message}`);
  }

  const port = raw.port == null ? 3000 : Number(raw.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('"port" must be an integer between 1 and 65535.');

  if (raw.localOnly != null && typeof raw.localOnly !== 'boolean') fail('"localOnly" must be true or false.');
  const localOnly = raw.localOnly === true;

  const sessionTtlMs = parseDuration(raw.sessionTtl ?? '12h');
  if (!sessionTtlMs) fail('"sessionTtl" must look like "30m", "12h", "7d" or a number of seconds.');

  if (!Array.isArray(raw.users) || raw.users.length === 0) fail('"users" must be a non-empty array.');
  const users = new Map();
  for (const [i, u] of raw.users.entries()) {
    if (!u || typeof u.account !== 'string' || !u.account.trim() || typeof u.password !== 'string' || !u.password) {
      fail(`users[${i}] needs a non-empty "account" and "password".`);
    }
    if (users.has(u.account)) fail(`Duplicate account "${u.account}" in users.`);
    users.set(u.account, u.password);
  }

  return { port, localOnly, sessionTtlMs, users };
}

module.exports = load();
