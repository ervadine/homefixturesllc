// routes/product/index.js
'use strict';

const express               = require('express');
const AuthGuard             = require('../../middleware/auth');
const { productImageUpload } = require('../../middleware/multer');
const ProductController     = require('../../controllers/ProductController');

const router = express.Router();

// ── Escape hatch — let the sibling /public router handle /public paths ──
router.use((req, _res, next) => {
  if (req.path === '/public' || req.path.startsWith('/public/')) {
    return next('router');
  }
  next();
});

router.use(AuthGuard.authenticate(), AuthGuard.requireAdmin());

/*
 * productImageUpload = imageUploader.fields([
 *   { name: 'thumbnail', maxCount: 1 },
 *   { name: 'images',    maxCount: 20 },
 * ])
 */

router.post('/',      productImageUpload, ProductController.create);
router.get('/',       ProductController.list);
router.get('/:id',    ProductController.getById);
router.patch('/:id',  productImageUpload, ProductController.update);
router.delete('/:id', ProductController.remove);
router.post('/:id/toggle-active',   ProductController.toggleActive);
router.post('/:id/toggle-featured', ProductController.toggleFeatured);

module.exports = router;