// routes/gallery/public.js
'use strict';

const express           = require('express');
const GalleryController = require('../../controllers/GalleryController');

const router = express.Router();

// Mounted at /api/v1/gallery/public
router.get('/',       GalleryController.listPublic);       // GET /api/v1/gallery/public
router.get('/:slug',  GalleryController.getPublicBySlug);  // GET /api/v1/gallery/public/:slug

module.exports = router;