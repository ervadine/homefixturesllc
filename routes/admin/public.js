// routes/admin/public.js
'use strict';

const express         = require('express');
const AdminController = require('../../controllers/AdminController');

const router = express.Router();

router.get('/profile', AdminController.getProfile);

module.exports = router;