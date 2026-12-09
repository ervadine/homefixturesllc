// controllers/BrandController.js
'use strict';

const BrandService = require('../services/brand/BrandService');

const ok = (res, data = null, status = 200, meta = null) => {
  const body = { success: true };
  if (data !== null) body.data = data;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
};


function normalizeFiles(req) {
  if (req.files) return req.files;            // .fields()/.array()/.any()
  if (req.file)  return { [req.file.fieldname]: [req.file] }; // .single()
  return {};
}

class BrandController {
  /* ── PUBLIC ───────────────────────────────────────── */

  // GET /api/brands/footer
  static async footer(req, res, next) {
    try {
      const items = await BrandService.footer();
      return ok(res, items);
    } catch (err) { return next(err); }
  }

  // GET /api/brands/:id
  static async getPublic(req, res, next) {
    try {
      const brand = await BrandService.getById(req.params.id);
      const { isActive, showInFooter, ...publicView } = brand;
      return ok(res, { brand: publicView });
    } catch (err) { return next(err); }
  }

  /* ── ADMIN ────────────────────────────────────────── */

  // POST /api/admin/brands   (multipart: field `logo`)
  static async create(req, res, next) {
    try {
      const brand = await BrandService.create({
        body: req.body,
        files:  normalizeFiles(req),
        req,
      });
      return ok(res, { brand }, 201);
    } catch (err) { return next(err); }
  }

  // GET /api/admin/brands?page=&limit=&search=&isActive=&showInFooter=&sort=
  static async list(req, res, next) {
    try {
      const { items, pagination } = await BrandService.list(req.query);
      return ok(res, items, 200, pagination);
    } catch (err) { return next(err); }
  }

  // GET /api/admin/brands/:id
  static async getById(req, res, next) {
    try {
      const brand = await BrandService.getById(req.params.id);
      return ok(res, { brand });
    } catch (err) { return next(err); }
  }

  // PATCH /api/admin/brands/:id   (multipart: field `logo` optional)
  static async update(req, res, next) {
    try {
      const brand = await BrandService.update(req.params.id, {
        body: req.body,
        files:  normalizeFiles(req) ,
        req,
      });
      return ok(res, { brand });
    } catch (err) { return next(err); }
  }

  // DELETE /api/admin/brands/:id
  static async remove(req, res, next) {
    try {
      const result = await BrandService.delete(req.params.id);
      return ok(res, result);
    } catch (err) { return next(err); }
  }

  // POST /api/admin/brands/:id/toggle-active
  static async toggleActive(req, res, next) {
    try {
      const brand = await BrandService.toggleActive(req.params.id);
      return ok(res, { brand });
    } catch (err) { return next(err); }
  }

  // POST /api/admin/brands/:id/toggle-footer
  static async toggleFooter(req, res, next) {
    try {
      const brand = await BrandService.toggleFooter(req.params.id);
      return ok(res, { brand });
    } catch (err) { return next(err); }
  }

  // PATCH /api/admin/brands/reorder   body: { items: [{ id, displayOrder }] }
  static async reorder(req, res, next) {
    try {
      const result = await BrandService.reorder(req.body?.items);
      return ok(res, result);
    } catch (err) { return next(err); }
  }
}

module.exports = BrandController;