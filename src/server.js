const app = require('./app');
const videoResults = require('./services/videoResultStore');

const PORT = process.env.PORT || 3000;

videoResults.purgeOrphans();

app.listen(PORT, () => {
  console.log(`PixelStudio listening on http://localhost:${PORT}`);
});
