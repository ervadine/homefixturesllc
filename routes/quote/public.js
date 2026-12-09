// routes/quote/public.js
'use strict';

const express         = require('express');
const multer          = require('../../middleware/multer');
const QuoteController = require('../../controllers/QuoteController');

const router = express.Router();

/* POST /api/v1/quote/public — guest quote request (multipart) */
router.post(
  '/',
  multer.uploadQuoteAttachments,   // field: `attachments`, up to 10 files, 20MB each
  QuoteController.submit
);

/* GET /api/v1/quote/public/:referenceNumber — track your quote */
router.get('/:referenceNumber', QuoteController.getByReference);

module.exports = router;