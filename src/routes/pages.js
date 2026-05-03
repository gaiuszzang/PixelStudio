const express = require('express');

const router = express.Router();

router.get('/', (req, res) => {
  res.render('index', { title: 'PixelStudio', active: 'home' });
});

router.get('/crop', (req, res) => {
  res.render('crop', { title: 'Crop · PixelStudio', active: 'crop' });
});

router.get('/resize', (req, res) => {
  res.render('resize', { title: 'Resize · PixelStudio', active: 'resize' });
});

router.get('/compress', (req, res) => {
  res.render('compress', { title: 'Compress PNG · PixelStudio', active: 'compress' });
});

module.exports = router;
