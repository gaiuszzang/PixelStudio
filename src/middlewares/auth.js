const crypto = require('crypto');

const config = require('../config');

const COOKIE = 'ps_session';
const FAILED_LOGIN_DELAY_MS = 1000;

// token -> { account, expiresAt }. In memory: a server restart signs everyone out.
const sessions = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [token, s] of sessions) if (s.expiresAt <= now) sessions.delete(token);
}, 10 * 60 * 1000).unref();

function digest(s) {
  return crypto.createHash('sha256').update(String(s)).digest();
}

// Compare fixed-length digests so neither password length nor account existence leaks via timing.
function verify(account, password) {
  const expected = config.users.get(account);
  const ok = crypto.timingSafeEqual(digest(password), digest(expected ?? crypto.randomUUID()));
  return ok && expected !== undefined;
}

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function getSession(req) {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (s.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token, ...s };
}

function setSessionCookie(res, token, maxAgeMs) {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  );
}

// Only same-site relative paths, so ?next= can't be used as an open redirect.
function safeNext(next) {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')
    ? next
    : '/';
}

async function login(req, res) {
  const account = String(req.body.account || '');
  const password = String(req.body.password || '');
  const next = safeNext(req.body.next);

  if (!verify(account, password)) {
    await new Promise((r) => setTimeout(r, FAILED_LOGIN_DELAY_MS));
    return res.status(401).render('login', {
      title: 'Sign in · PixelStudio',
      active: null,
      error: 'Invalid account or password.',
      account,
      next,
    });
  }

  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { account, expiresAt: Date.now() + config.sessionTtlMs });
  setSessionCookie(res, token, config.sessionTtlMs);
  res.redirect(303, next);
}

function logout(req, res) {
  const s = getSession(req);
  if (s) sessions.delete(s.token);
  setSessionCookie(res, '', 0);
  res.redirect(303, '/login');
}

function requireAuth(req, res, next) {
  const s = getSession(req);
  if (s) {
    req.user = { account: s.account };
    res.locals.user = req.user;
    return next();
  }
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Please sign in again.' });
  const target = req.method === 'GET' ? `?next=${encodeURIComponent(req.originalUrl)}` : '';
  res.redirect(303, `/login${target}`);
}

module.exports = { login, logout, requireAuth, getSession, safeNext };
