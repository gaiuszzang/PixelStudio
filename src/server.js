const config = require('./config');
const app = require('./app');
const videoJobs = require('./services/videoJobStore');

const PORT = process.env.PORT || config.port;

videoJobs.purgeOrphans();

const server = app.listen(PORT, () => {
  console.log(`PixelStudio listening on http://localhost:${PORT}`);
});

// Node's default 5-minute requestTimeout can cut off a 50MB video chunk on a slow connection.
server.requestTimeout = 60 * 60 * 1000;
