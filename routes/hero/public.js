// routes/hero/public.js
'use strict';

const express             = require('express');
const HeroSlideController = require('../../controllers/HeroSlideController');

const router = express.Router();

// Mounted at /api/v1/hero/public
router.get('/', HeroSlideController.listPublic);

module.exports = router;