// routes/message/index.js
'use strict';

const express           = require('express');
const AuthGuard         = require('../../middleware/auth');
const MessageController = require('../../controllers/MessageController');

const router = express.Router();
router.use(AuthGuard.authenticate(), AuthGuard.requireAdmin());

/* Static routes must be declared before /:id */
router.get('/counts', MessageController.counts);
router.post('/bulk',  MessageController.bulk);

/* CRUD / thread actions */
router.get('/',      MessageController.list);
router.get('/:id',   MessageController.getById);
router.delete('/:id', MessageController.remove);

/* State transitions */
router.post('/:id/read',       MessageController.markRead);
router.post('/:id/reply',      MessageController.reply);
router.patch('/:id/status',    MessageController.setStatus);
router.post('/:id/archive',    MessageController.archive);
router.post('/:id/unarchive',  MessageController.unarchive);

module.exports = router;