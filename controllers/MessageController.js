// controllers/MessageController.js
'use strict';

const MessageService = require('../services/message/MessageService');

const ok = (res, data = null, status = 200, meta = null) => {
  const body = { success: true };
  if (data !== null) body.data = data;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
};

class MessageController {
  /* ── PUBLIC ───────────────────────────────────────── */

  // POST /api/messages
  static async submit(req, res, next) {
    try {
      const message = await MessageService.submit(req.body, req);
      return ok(res, { message }, 201);
    } catch (err) { return next(err); }
  }

  /* ── ADMIN ────────────────────────────────────────── */

  // GET /api/admin/messages?page=&limit=&search=&status=&relatedProduct=&hasReply=&sort=
  static async list(req, res, next) {
    try {
      const { items, pagination } = await MessageService.list(req.query);
      return ok(res, items, 200, pagination);
    } catch (err) { return next(err); }
  }

  // GET /api/admin/messages/counts
  static async counts(req, res, next) {
    try {
      const counts = await MessageService.counts();
      return ok(res, counts);
    } catch (err) { return next(err); }
  }

  // GET /api/admin/messages/:id
  static async getById(req, res, next) {
    try {
      const message = await MessageService.getById(req.params.id);
      return ok(res, { message });
    } catch (err) { return next(err); }
  }

  // POST /api/admin/messages/:id/read
  static async markRead(req, res, next) {
    try {
      const message = await MessageService.markRead(req.params.id);
      return ok(res, { message });
    } catch (err) { return next(err); }
  }

  // POST /api/admin/messages/:id/reply   body: { reply: '...' }
  static async reply(req, res, next) {
    try {
      const message = await MessageService.reply(
        req.params.id,
        req.userId,
        req.body?.reply
      );
      return ok(res, { message });
    } catch (err) { return next(err); }
  }

  // PATCH /api/admin/messages/:id/status   body: { status }
  static async setStatus(req, res, next) {
    try {
      const message = await MessageService.setStatus(
        req.params.id,
        req.body?.status
      );
      return ok(res, { message });
    } catch (err) { return next(err); }
  }

  // POST /api/admin/messages/:id/archive
  static async archive(req, res, next) {
    try {
      const message = await MessageService.archive(req.params.id);
      return ok(res, { message });
    } catch (err) { return next(err); }
  }

  // POST /api/admin/messages/:id/unarchive
  static async unarchive(req, res, next) {
    try {
      const message = await MessageService.unarchive(req.params.id);
      return ok(res, { message });
    } catch (err) { return next(err); }
  }

  // DELETE /api/admin/messages/:id
  static async remove(req, res, next) {
    try {
      const result = await MessageService.delete(req.params.id);
      return ok(res, result);
    } catch (err) { return next(err); }
  }

  // POST /api/admin/messages/bulk   body: { ids: [...], action: 'read'|'archive'|'delete' }
  static async bulk(req, res, next) {
    try {
      const result = await MessageService.bulk(req.body);
      return ok(res, result);
    } catch (err) { return next(err); }
  }
}

module.exports = MessageController;