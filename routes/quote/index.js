// routes/quote/index.js
'use strict';

const express         = require('express');
const AuthGuard       = require('../../middleware/auth');
const multer          = require('../../middleware/multer');
const QuoteController = require('../../controllers/QuoteController');

const router = express.Router();
router.use(AuthGuard.authenticate(), AuthGuard.requireAdmin());

/* Static routes must be declared before /:id */
router.get('/counts', QuoteController.counts);
router.post('/bulk',  QuoteController.bulk);

/* CRUD */
router.get('/',       QuoteController.list);
router.get('/:id',    QuoteController.getById);
router.delete('/:id', QuoteController.remove);

/* Respond / status transitions */
router.post('/:id/respond',  QuoteController.respond);
router.patch('/:id/status',  QuoteController.setStatus);

/* Attachments */
router.post(
  '/:id/attachments',
  multer.uploadQuoteAttachments,
  QuoteController.addAttachments
);
router.delete('/:id/attachments/:publicId', QuoteController.removeAttachment);

module.exports = router;