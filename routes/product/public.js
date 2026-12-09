// routes/product/public.js
'use strict';

const express           = require('express');
const ProductController = require('../../controllers/ProductController');

const router = express.Router();

// Mounted at /api/v1/product/public
router.get('/',       ProductController.listPublic);
router.get('/:slug',  ProductController.getPublicBySlug);

module.exports = router;