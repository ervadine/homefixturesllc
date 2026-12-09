// routes/hero/index.js
'use strict';

const express             = require('express');
const AuthGuard           = require('../../middleware/auth');
const { uploadHeroImage } = require('../../middleware/multer');
const HeroSlideController = require('../../controllers/HeroSlideController');

const router = express.Router();

// ── Escape hatch — let the sibling /public router handle /public paths ──
router.use((req, _res, next) => {
  if (req.path === '/public' || req.path.startsWith('/public/')) {
    return next('router');
  }
  next();
});

router.use(AuthGuard.authenticate(), AuthGuard.requireAdmin());

/* Static routes must be declared before /:id */
router.patch('/reorder', HeroSlideController.reorder);

/* CRUD */
router.post('/',      uploadHeroImage, HeroSlideController.create);
router.get('/',       HeroSlideController.list);
router.get('/:id',    HeroSlideController.getById);
router.patch('/:id',  uploadHeroImage, HeroSlideController.update);
router.delete('/:id', HeroSlideController.remove);
router.post('/:id/toggle-active', HeroSlideController.toggleActive);

module.exports = router;