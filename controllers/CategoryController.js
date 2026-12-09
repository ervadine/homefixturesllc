// controllers/CategoryController.js
'use strict';

const CategoryService = require('../services/category/CategoryService');

function normalizeFiles(req) {
  if (req.files) return req.files;            // .fields()/.array()/.any()
  if (req.file)  return { [req.file.fieldname]: [req.file] }; // .single()
  return {};
}

const ok = (res, data = null, status = 200, meta = null) => {
  const body = { success: true };
  if (data !== null) body.data = data;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
};

class CategoryController {
  /* ── PUBLIC ───────────────────────────────────────── */

  // GET /api/categories
  static async listPublic(req, res, next) {
    try {
      const items = await CategoryService.listPublic();
      return ok(res, items);
    } catch (err) { return next(err); }
  }

  // GET /api/categories/:slug
  static async getPublicBySlug(req, res, next) {
    try {
      const category = await CategoryService.getBySlug(req.params.slug);
      return ok(res, { category });
    } catch (err) { return next(err); }
  }

  /* ── ADMIN ────────────────────────────────────────── */

  // POST /api/admin/categories   (multipart: field `image`)


  // GET /api/admin/categories?page=&limit=&search=&isActive=&sort=
  static async list(req, res, next) {
    try {
      const { items, pagination } = await CategoryService.list(req.query);
      return ok(res, items, 200, pagination);
    } catch (err) { return next(err); }
  }

  // GET /api/admin/categories/:id
  static async getById(req, res, next) {
    try {
      const category = await CategoryService.getById(req.params.id);
      return ok(res, { category });
    } catch (err) { return next(err); }
  }

  // PATCH /api/admin/categories/:id   (multipart: field `image`)
  static async create(req, res, next) {
  try {
    const category = await CategoryService.create({
      body: req.body,
      files: normalizeFiles(req),   // 👈
      req,
    });
    return ok(res, { category }, 201);
  } catch (err) { return next(err); }
}

static async update(req, res, next) {
  try {
    const category = await CategoryService.update(req.params.id, {
      body: req.body,
      files: normalizeFiles(req),   // 👈
      req,
    });
    return ok(res, { category });
  } catch (err) { return next(err); }
}

  // DELETE /api/admin/categories/:id
  static async remove(req, res, next) {
    try {
      const result = await CategoryService.delete(req.params.id);
      return ok(res, result);
    } catch (err) { return next(err); }
  }

  // POST /api/admin/categories/:id/toggle-active
  static async toggleActive(req, res, next) {
    try {
      const category = await CategoryService.toggleActive(req.params.id);
      return ok(res, { category });
    } catch (err) { return next(err); }
  }
}

module.exports = CategoryController;