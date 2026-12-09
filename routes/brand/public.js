// routes/brand/public.js
'use strict';

const express         = require('express');
const BrandController = require('../../controllers/BrandController');

const router = express.Router();

// Mounted at /api/v1/brand/public
router.get('/footer', BrandController.footer);   // GET /api/v1/brand/public/footer
router.get('/:id',    BrandController.getPublic); // GET /api/v1/brand/public/:id

module.exports = router;