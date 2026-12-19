const config = require('./config');
const app = require('./app');
const videoJobs = require('./services/videoJobStore');

const PORT = process.env.PORT || config.port;

videoJobs.purgeOrphans();

// Binding to loopback keeps other machines from reaching the server at all, rather than filtering them per request.
const HOST = config.localOnly ? '127.0.0.1' : undefined;

const server = app.listen(PORT, HOST, () => {
  const scope = config.localOnly ? ' (localOnly: this machine only)' : '';
  console.log(`PixelStudio listening on http://localhost:${PORT}${scope}`);
});

// Node's default 5-minute requestTimeout can cut off a 50MB video chunk on a slow connection.
server.requestTimeout = 60 * 60 * 1000;
