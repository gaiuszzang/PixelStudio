const path = require('path');
const express = require('express');
const expressLayouts = require('express-ejs-layouts');
const multer = require('multer');

const pagesRouter = require('./routes/pages');
const apiRouter = require('./routes/api');
const { MAX_BYTES, MAX_FILES } = require('./middlewares/upload');
const auth = require('./middlewares/auth');

const app = express();

app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');
app.use(expressLayouts);
app.set('layout', 'layout');

// Cloudflare tells browsers to cache static files for hours, so without a changing URL a
// restart with new JS/CSS keeps serving the old copies to returning users.
const ASSET_VERSION = Date.now().toString(36);

app.use(express.static(path.join(__dirname, '..', 'public')));
app.use((req, res, next) => {
  res.locals.user = null;
  res.locals.v = ASSET_VERSION;
  next();
});

app.get('/login', (req, res) => {
  const next = auth.safeNext(req.query.next);
  if (auth.getSession(req)) return res.redirect(303, next);
  res.render('login', { title: 'Sign in · PixelStudio', active: null, error: null, account: '', next });
});
app.post('/login', express.urlencoded({ extended: false, limit: '10kb' }), auth.login);
app.post('/logout', auth.logout);

app.use(auth.requireAuth);

app.use('/', pagesRouter);
app.use('/api', apiRouter);

app.use((req, res) => {
  res.status(404).render('404', { title: 'Page not found', active: null });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  let status = err.status || 500;
  let message = err.message || 'Internal error';

  if (err instanceof multer.MulterError) {
    status = 400;
    if (err.code === 'LIMIT_FILE_SIZE') {
      message = `File is too large. Maximum ${MAX_BYTES / 1024 / 1024}MB allowed.`;
    } else if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      message = `Too many files. Maximum ${MAX_FILES} per request.`;
    }
  }

  if (status >= 500) console.error(err);
  res.status(status);
  if (req.path.startsWith('/api/')) {
    res.json({ error: message });
  } else {
    res.render('error', { title: 'Error', active: null, message });
  }
});

module.exports = app;
