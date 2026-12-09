// controllers/ProductController.js
'use strict';

const ProductService = require('../services/product/ProductService');

const ok = (res, data = null, status = 200, meta = null) => {
  const body = { success: true };
  if (data !== null) body.data = data;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
};

class ProductController {
  /* ── PUBLIC ───────────────────────────────────────── */

  // GET /api/products?page=&limit=&search=&category=&brand=&sort=
  static async listPublic(req, res, next) {
    try {
      const q = { ...req.query, isActive: true };
      const { items, pagination } = await ProductService.list(q);
      return ok(res, items, 200, pagination);
    } catch (err) { return next(err); }
  }

  // GET /api/products/:slug
  static async getPublicBySlug(req, res, next) {
    try {
      const product = await ProductService.getBySlug(req.params.slug);
      // Best-effort view counter — do not block the response
      ProductService.incrementViews(product._id).catch(() => {});
      return ok(res, { product });
    } catch (err) { return next(err); }
  }

  /* ── ADMIN ────────────────────────────────────────── */

  // POST /api/admin/products   (multipart: `thumbnail` (1), `images` (up to 20))
  static async create(req, res, next) {
    try {
      const product = await ProductService.create({
        body: req.body,
        files: req.files,
        req,
      });
      return ok(res, { product }, 201);
    } catch (err) { return next(err); }
  }

  // GET /api/admin/products?...
  static async list(req, res, next) {
    try {
      const { items, pagination } = await ProductService.list(req.query);
      return ok(res, items, 200, pagination);
    } catch (err) { return next(err); }
  }

  // GET /api/admin/products/:id
  static async getById(req, res, next) {
    try {
      const product = await ProductService.getById(req.params.id);
      return ok(res, { product });
    } catch (err) { return next(err); }
  }

  // PATCH /api/admin/products/:id   (multipart: `thumbnail` optional, `images` optional)
  static async update(req, res, next) {
    try {
      const product = await ProductService.update(req.params.id, {
        body: req.body,
        files: req.files,
        req,
      });
      return ok(res, { product });
    } catch (err) { return next(err); }
  }

  // DELETE /api/admin/products/:id
  static async remove(req, res, next) {
    try {
      const result = await ProductService.delete(req.params.id);
      return ok(res, result);
    } catch (err) { return next(err); }
  }

  // POST /api/admin/products/:id/toggle-active
  static async toggleActive(req, res, next) {
    try {
      const product = await ProductService.toggleActive(req.params.id);
      return ok(res, { product });
    } catch (err) { return next(err); }
  }

  // POST /api/admin/products/:id/toggle-featured
  static async toggleFeatured(req, res, next) {
    try {
      const product = await ProductService.toggleFeatured(req.params.id);
      return ok(res, { product });
    } catch (err) { return next(err); }
  }
}

module.exports = ProductController;