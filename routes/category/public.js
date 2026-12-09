// routes/category/public.js
'use strict';

const express            = require('express');
const CategoryController = require('../../controllers/CategoryController');

const router = express.Router();

router.get('/',       CategoryController.listPublic);
router.get('/:slug',  CategoryController.getPublicBySlug);

module.exports = router;