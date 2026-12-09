// controllers/GalleryController.js
'use strict';

const GalleryService = require('../services/gallery/GalleryService');

const ok = (res, data = null, status = 200, meta = null) => {
  const body = { success: true };
  if (data !== null) body.data = data;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
};

class GalleryController {
  /* ── PUBLIC ───────────────────────────────────────── */

  // GET /api/gallery?page=&limit=&category=&projectType=&isFeatured=&sort=
  static async listPublic(req, res, next) {
    try {
      const q = { ...req.query, isActive: true };
      const { items, pagination } = await GalleryService.list(q);
      return ok(res, items, 200, pagination);
    } catch (err) { return next(err); }
  }

  // GET /api/gallery/:slug
  static async getPublicBySlug(req, res, next) {
    try {
      const gallery = await GalleryService.getBySlug(req.params.slug);
      return ok(res, { gallery });
    } catch (err) { return next(err); }
  }

  /* ── ADMIN ────────────────────────────────────────── */

  // POST /api/admin/gallery   (multipart: `coverImage` (1), `images` (up to 30))
  static async create(req, res, next) {
    try {
      const gallery = await GalleryService.create({
        body: req.body,
        files: req.files,
        req,
      });
      return ok(res, { gallery }, 201);
    } catch (err) { return next(err); }
  }

  // GET /api/admin/gallery?...
  static async list(req, res, next) {
    try {
      const { items, pagination } = await GalleryService.list(req.query);
      return ok(res, items, 200, pagination);
    } catch (err) { return next(err); }
  }

  // GET /api/admin/gallery/:id
  static async getById(req, res, next) {
    try {
      const gallery = await GalleryService.getById(req.params.id);
      return ok(res, { gallery });
    } catch (err) { return next(err); }
  }

  // PATCH /api/admin/gallery/:id   (multipart: `coverImage` optional, `images` optional)
  static async update(req, res, next) {
    try {
      const gallery = await GalleryService.update(req.params.id, {
        body: req.body,
        files: req.files,
        req,
      });
      return ok(res, { gallery });
    } catch (err) { return next(err); }
  }

  // DELETE /api/admin/gallery/:id
  static async remove(req, res, next) {
    try {
      const result = await GalleryService.delete(req.params.id);
      return ok(res, result);
    } catch (err) { return next(err); }
  }

  // POST /api/admin/gallery/:id/toggle-active
  static async toggleActive(req, res, next) {
    try {
      const gallery = await GalleryService.toggleActive(req.params.id);
      return ok(res, { gallery });
    } catch (err) { return next(err); }
  }

  // POST /api/admin/gallery/:id/toggle-featured
  static async toggleFeatured(req, res, next) {
    try {
      const gallery = await GalleryService.toggleFeatured(req.params.id);
      return ok(res, { gallery });
    } catch (err) { return next(err); }
  }

  // PATCH /api/admin/gallery/reorder   body: { items: [{ id, displayOrder }] }
  static async reorder(req, res, next) {
    try {
      const result = await GalleryService.reorder(req.body?.items);
      return ok(res, result);
    } catch (err) { return next(err); }
  }
}

module.exports = GalleryController;