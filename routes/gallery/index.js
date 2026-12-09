// routes/gallery/index.js
'use strict';

const express                = require('express');
const AuthGuard              = require('../../middleware/auth');
const { galleryImageUpload } = require('../../middleware/multer');
const GalleryController      = require('../../controllers/GalleryController');

const router = express.Router();

// ── Escape hatch — let the sibling /public router handle /public paths ──
router.use((req, _res, next) => {
  if (req.path === '/public' || req.path.startsWith('/public/')) {
    return next('router');
  }
  next();
});

router.use(AuthGuard.authenticate(), AuthGuard.requireAdmin());

/* Static route first */
router.patch('/reorder', GalleryController.reorder);

router.post('/',      galleryImageUpload, GalleryController.create);
router.get('/',       GalleryController.list);
router.get('/:id',    GalleryController.getById);
router.patch('/:id',  galleryImageUpload, GalleryController.update);
router.delete('/:id', GalleryController.remove);
router.post('/:id/toggle-active',   GalleryController.toggleActive);
router.post('/:id/toggle-featured', GalleryController.toggleFeatured);

module.exports = router;