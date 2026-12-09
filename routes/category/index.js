// routes/category/index.js
'use strict';

const express           = require('express');
const AuthGuard         = require('../../middleware/auth');
const { uploadCategoryImg } = require('../../middleware/multer');
const CategoryController = require('../../controllers/CategoryController');

const router = express.Router();

// ── Escape hatch: let the sibling /public router handle /public paths ──
router.use((req, _res, next) => {
  if (req.path === '/public' || req.path.startsWith('/public/')) {
    return next('router'); // skip this router entirely
  }
  next();
});

router.use(AuthGuard.authenticate(), AuthGuard.requireAdmin());

router.post('/',    uploadCategoryImg, CategoryController.create);
router.get('/',     CategoryController.list);
router.get('/:id',  CategoryController.getById);
router.patch('/:id', uploadCategoryImg, CategoryController.update);
router.delete('/:id', CategoryController.remove);
router.post('/:id/toggle-active', CategoryController.toggleActive);

module.exports = router;