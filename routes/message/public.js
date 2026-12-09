// routes/message/public.js
'use strict';

const express           = require('express');
const MessageController = require('../../controllers/MessageController');

const router = express.Router();

/* POST /api/messages — contact form submission */
router.post('/', MessageController.submit);

module.exports = router;