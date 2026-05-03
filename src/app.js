const path = require('path');
const express = require('express');
const expressLayouts = require('express-ejs-layouts');
const multer = require('multer');

const pagesRouter = require('./routes/pages');
const apiRouter = require('./routes/api');
const { MAX_BYTES, MAX_FILES } = require('./middlewares/upload');

const app = express();

app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');
app.use(expressLayouts);
app.set('layout', 'layout');

app.use(express.static(path.join(__dirname, '..', 'public')));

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
      const mb = (MAX_BYTES / 1024 / 1024).toFixed(0);
      message = `File is too large. Maximum ${mb}MB allowed.`;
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
