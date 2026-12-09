// controllers/HeroSlideController.js
'use strict';

const HeroSlideService = require('../services/hero/HeroSlideService');

const ok = (res, data = null, status = 200, meta = null) => {
  const body = { success: true };
  if (data !== null) body.data = data;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
};

class HeroSlideController {
  /* ── PUBLIC ───────────────────────────────────────── */

  // GET /api/hero
  static async listPublic(req, res, next) {
    try {
      const items = await HeroSlideService.listActive();
      return ok(res, items);
    } catch (err) { return next(err); }
  }

  /* ── ADMIN ────────────────────────────────────────── */

static async create(req, res, next) {
  try {
    const slide = await HeroSlideService.create({
      body:  req.body,
      files: req.file ? { image: [req.file] } : {},
      req,
    });
    return ok(res, { slide }, 201);
  } catch (err) { return next(err); }
}

// PATCH /api/admin/hero/:id   (multipart: field `image` optional)
static async update(req, res, next) {
  try {
    const slide = await HeroSlideService.update(req.params.id, {
      body:  req.body,
      files: req.file ? { image: [req.file] } : {},
      req,
    });
    return ok(res, { slide });
  } catch (err) { return next(err); }
}

  // GET /api/admin/hero?page=&limit=&isActive=&sort=
  static async list(req, res, next) {
    try {
      const { items, pagination } = await HeroSlideService.list(req.query);
      return ok(res, items, 200, pagination);
    } catch (err) { return next(err); }
  }

  // GET /api/admin/hero/:id
  static async getById(req, res, next) {
    try {
      const slide = await HeroSlideService.getById(req.params.id);
      return ok(res, { slide });
    } catch (err) { return next(err); }
  }



  // DELETE /api/admin/hero/:id
  static async remove(req, res, next) {
    try {
      const result = await HeroSlideService.delete(req.params.id);
      return ok(res, result);
    } catch (err) { return next(err); }
  }

  // POST /api/admin/hero/:id/toggle-active
  static async toggleActive(req, res, next) {
    try {
      const slide = await HeroSlideService.toggleActive(req.params.id);
      return ok(res, { slide });
    } catch (err) { return next(err); }
  }

  // PATCH /api/admin/hero/reorder   body: { items: [{ id, displayOrder }] }
  static async reorder(req, res, next) {
    try {
      const result = await HeroSlideService.reorder(req.body?.items);
      return ok(res, result);
    } catch (err) { return next(err); }
  }
}

module.exports = HeroSlideController;