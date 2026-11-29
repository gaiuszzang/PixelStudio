const config = require('./config');
const app = require('./app');
const videoResults = require('./services/videoResultStore');

const PORT = process.env.PORT || config.port;

videoResults.purgeOrphans();

const server = app.listen(PORT, () => {
  console.log(`PixelStudio listening on http://localhost:${PORT}`);
});

// Node's default 5-minute requestTimeout would cut off multi-GB video uploads on ordinary
// connections. Upload size is already capped by multer, so allow slow uploads to finish.
server.requestTimeout = 60 * 60 * 1000;
