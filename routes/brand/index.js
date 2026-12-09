// routes/brand/index.js
'use strict';

const express             = require('express');
const AuthGuard           = require('../../middleware/auth');
const { uploadBrandLogo } = require('../../middleware/multer');
const BrandController     = require('../../controllers/BrandController');

const router = express.Router();

// ── Escape hatch — let the sibling /public router handle /public paths ──
router.use((req, _res, next) => {
  if (req.path === '/public' || req.path.startsWith('/public/')) {
    return next('router');
  }
  next();
});

router.use(AuthGuard.authenticate(), AuthGuard.requireAdmin());

/* Static routes MUST come before /:id */
router.patch('/reorder', BrandController.reorder);

router.post('/',      uploadBrandLogo, BrandController.create);
router.get('/',       BrandController.list);
router.get('/:id',    BrandController.getById);
router.patch('/:id',  uploadBrandLogo, BrandController.update);
router.delete('/:id', BrandController.remove);
router.post('/:id/toggle-active', BrandController.toggleActive);
router.post('/:id/toggle-footer', BrandController.toggleFooter);

module.exports = router;