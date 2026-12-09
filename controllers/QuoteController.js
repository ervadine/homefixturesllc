// controllers/QuoteController.js
'use strict';

const QuoteService = require('../services/quote/QuoteService');

const ok = (res, data = null, status = 200, meta = null) => {
  const body = { success: true };
  if (data !== null) body.data = data;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
};

class QuoteController {
  /* ── PUBLIC ───────────────────────────────────────── */

  // POST /api/v1/quote/public   (multipart: field `attachments` up to 10)
  static async submit(req, res, next) {
    try {
      const quote = await QuoteService.submit({
        body: req.body,
        files: req.files,
        req,
      });
      return ok(res, { quote }, 201);
    } catch (err) { return next(err); }
  }

  // GET /api/v1/quote/public/:referenceNumber
  static async getByReference(req, res, next) {
    try {
      const quote = await QuoteService.getByReference(req.params.referenceNumber);
      return ok(res, { quote });
    } catch (err) { return next(err); }
  }

  /* ── ADMIN ────────────────────────────────────────── */

  // GET /api/v1/admin/quote?page=&limit=&search=&status=&projectType=&hasResponse=&from=&to=&sort=
  static async list(req, res, next) {
    try {
      const { items, pagination } = await QuoteService.list(req.query);
      return ok(res, items, 200, pagination);
    } catch (err) { return next(err); }
  }

  // GET /api/v1/admin/quote/counts
  static async counts(req, res, next) {
    try {
      return ok(res, await QuoteService.counts());
    } catch (err) { return next(err); }
  }

  // GET /api/v1/admin/quote/:id
  static async getById(req, res, next) {
    try {
      return ok(res, { quote: await QuoteService.getById(req.params.id) });
    } catch (err) { return next(err); }
  }

  // POST /api/v1/admin/quote/:id/respond   body: { quotedPrice, adminResponse }
  static async respond(req, res, next) {
    try {
      const quote = await QuoteService.respond(
        req.params.id,
        req.userId,
        {
          quotedPrice:   req.body?.quotedPrice,
          adminResponse: req.body?.adminResponse,
        }
      );
      return ok(res, { quote });
    } catch (err) { return next(err); }
  }

  // PATCH /api/v1/admin/quote/:id/status   body: { status }
  static async setStatus(req, res, next) {
    try {
      const quote = await QuoteService.setStatus(
        req.params.id, req.userId, req.body?.status
      );
      return ok(res, { quote });
    } catch (err) { return next(err); }
  }

  // POST /api/v1/admin/quote/:id/attachments   (multipart: `attachments` up to 10)
  static async addAttachments(req, res, next) {
    try {
      const quote = await QuoteService.addAttachments(
        req.params.id, req.files, req
      );
      return ok(res, { quote });
    } catch (err) { return next(err); }
  }

  // DELETE /api/v1/admin/quote/:id/attachments/:publicId
  static async removeAttachment(req, res, next) {
    try {
      // publicId is URL-safe base64 style — decode the path segment
      const publicId = decodeURIComponent(req.params.publicId);
      const quote = await QuoteService.removeAttachment(req.params.id, publicId);
      return ok(res, { quote });
    } catch (err) { return next(err); }
  }

  // DELETE /api/v1/admin/quote/:id
  static async remove(req, res, next) {
    try {
      return ok(res, await QuoteService.delete(req.params.id));
    } catch (err) { return next(err); }
  }

  // POST /api/v1/admin/quote/bulk   body: { ids: [...], action: 'reviewing'|'rejected'|'delete' }
  static async bulk(req, res, next) {
    try {
      return ok(res, await QuoteService.bulk(req.body));
    } catch (err) { return next(err); }
  }
}

module.exports = QuoteController;