// services/brand/BrandService.js
'use strict';

const mongoose      = require('mongoose');
const Brand         = require('../../models/Brand');
const Product       = require('../../models/Product');
const UploadService = require('../upload/UploadService');
const HttpError     = require('../../middleware/HttpError');

const PUBLIC_FIELDS = '_id name logo website description isActive displayOrder showInFooter createdAt updatedAt';
const FOOTER_FIELDS = '_id name logo website displayOrder';

/* ── helpers ─────────────────────────────────────── */
function assertObjectId(id, field = 'id') {
  if (!mongoose.isValidObjectId(id))
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_ID', field });
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function assertString(v, field, { min = 1, max = 500, required = true } = {}) {
  const s = String(v ?? '').trim();
  if (!s && !required) return '';
  if (s.length < min || s.length > max)
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  return s;
}

function assertInt(v, field, { min = 0, max = 9999 } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max)
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  return Math.trunc(n);
}

function normalizeUrl(url) {
  const u = String(url ?? '').trim();
  if (!u) return '';
  try {
    const parsed = new URL(u, 'http://placeholder.local');
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('bad-protocol');
    return u.startsWith('http') ? parsed.toString() : u;
  } catch {
    throw new HttpError('Invalid URL.', 400, { code: 'INVALID_URL' });
  }
}

/* ── service ─────────────────────────────────────── */
class BrandService {
  /* ============================================================
   * CREATE — logo file is REQUIRED (schema requires url + publicId)
   * ============================================================ */
  static async create({ body = {}, files, req } = {}) {
    const name = assertString(body.name, 'name', { min: 2, max: 120 });

    const logoFile = files?.logo?.[0] || files?.file?.[0];
    if (!logoFile) {
      throw new HttpError('Brand logo is required.', 400, { code: 'LOGO_REQUIRED' });
    }

    const clash = await Brand.findOne({
      name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
    }).lean();
    if (clash) {
      throw new HttpError('A brand with this name already exists.', 409, {
        code: 'BRAND_NAME_TAKEN',
      });
    }

    const logo = await UploadService.uploadOne(logoFile, 'BRAND_LOGO', req);

    try {
      const doc = await Brand.create({
        name,
        logo:            { url: logo.url, publicId: logo.publicId },
        website:         body.website !== undefined ? normalizeUrl(body.website) || undefined : undefined,
        description:     assertString(body.description, 'description', { min: 0, max: 5000, required: false }) || undefined,
        isActive:        body.isActive     !== undefined ? Boolean(body.isActive)     : true,
        showInFooter:    body.showInFooter !== undefined ? Boolean(body.showInFooter) : true,
        displayOrder:    body.displayOrder !== undefined ? assertInt(body.displayOrder, 'displayOrder') : 0,
      });
      return doc.toObject();
    } catch (err) {
      await UploadService.deleteOne(logo);
      throw err;
    }
  }

  /* ============================================================
   * LIST (paginated, filterable)
   * ============================================================ */
  static async list({
    page = 1, limit = 20, search = '',
    isActive, showInFooter, sort = 'displayOrder name',
  } = {}) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const q = {};

    if (search) {
      const re = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      q.$or = [{ name: re }, { description: re }, { website: re }];
    }
    if (typeof isActive === 'string')           q.isActive     = isActive.toLowerCase() === 'true';
    else if (typeof isActive === 'boolean')     q.isActive     = isActive;
    if (typeof showInFooter === 'string')       q.showInFooter = showInFooter.toLowerCase() === 'true';
    else if (typeof showInFooter === 'boolean') q.showInFooter = showInFooter;

    const [items, total] = await Promise.all([
      Brand.find(q).select(PUBLIC_FIELDS).sort(sort).skip((p - 1) * l).limit(l).lean(),
      Brand.countDocuments(q),
    ]);

    return {
      items,
      pagination: {
        page: p, limit: l, total,
        pages: Math.ceil(total / l) || 1,
        hasNext: p * l < total, hasPrev: p > 1,
      },
    };
  }

  /* ============================================================
   * FOOTER (public)
   * ============================================================ */
  static async footer() {
    return Brand.find({ isActive: true, showInFooter: true })
      .select(FOOTER_FIELDS)
      .sort('displayOrder name')
      .lean();
  }

  /* ============================================================
   * GET BY ID
   * ============================================================ */
  static async getById(id) {
    assertObjectId(id);
    const brand = await Brand.findById(id).select(PUBLIC_FIELDS).lean();
    if (!brand) throw new HttpError('Brand not found.', 404, { code: 'BRAND_NOT_FOUND' });
    return brand;
  }

  /* ============================================================
   * UPDATE (logo is optional — only replaced when a new file arrives)
   * ============================================================ */
  static async update(id, { body = {}, files, req } = {}) {
    assertObjectId(id);
    const brand = await Brand.findById(id);
    if (!brand) throw new HttpError('Brand not found.', 404, { code: 'BRAND_NOT_FOUND' });

    if (body.name !== undefined) {
      const name = assertString(body.name, 'name', { min: 2, max: 120 });
      const clash = await Brand.findOne({
        _id: { $ne: id },
        name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
      }).lean();
      if (clash) throw new HttpError('A brand with this name already exists.', 409, { code: 'BRAND_NAME_TAKEN' });
      brand.name = name;
    }

    if (body.website !== undefined)      brand.website      = normalizeUrl(body.website) || undefined;
    if (body.description !== undefined)  brand.description  = assertString(body.description, 'description', { min: 0, max: 5000, required: false }) || undefined;
    if (body.isActive !== undefined)     brand.isActive     = Boolean(body.isActive);
    if (body.showInFooter !== undefined) brand.showInFooter = Boolean(body.showInFooter);
    if (body.displayOrder !== undefined) brand.displayOrder = assertInt(body.displayOrder, 'displayOrder');

    // Logo replace (only if a new file is present)
    const newLogoFile = files?.logo?.[0] || files?.file?.[0];
    if (newLogoFile) {
      const uploaded = await UploadService.replace(brand.logo, newLogoFile, 'BRAND_LOGO', req);
      if (uploaded) brand.logo = { url: uploaded.url, publicId: uploaded.publicId };
    }

    await brand.save();
    return brand.toObject();
  }

  /* ============================================================
   * TOGGLES
   * ============================================================ */
  static async toggleActive(id) {
    assertObjectId(id);
    const brand = await Brand.findById(id);
    if (!brand) throw new HttpError('Brand not found.', 404, { code: 'BRAND_NOT_FOUND' });
    brand.isActive = !brand.isActive;
    await brand.save();
    return brand.toObject();
  }

  static async toggleFooter(id) {
    assertObjectId(id);
    const brand = await Brand.findById(id);
    if (!brand) throw new HttpError('Brand not found.', 404, { code: 'BRAND_NOT_FOUND' });
    brand.showInFooter = !brand.showInFooter;
    await brand.save();
    return brand.toObject();
  }

  /* ============================================================
   * REORDER
   * ============================================================ */
  static async reorder(items = []) {
    if (!Array.isArray(items) || !items.length)
      throw new HttpError('Reorder payload required.', 400, { code: 'REORDER_EMPTY' });
    if (items.length > 500)
      throw new HttpError('Too many items in one reorder.', 400, { code: 'REORDER_TOO_LARGE' });

    const ops = items.map((it, idx) => {
      assertObjectId(it?.id, `items[${idx}].id`);
      const order = it.displayOrder !== undefined
        ? assertInt(it.displayOrder, `items[${idx}].displayOrder`)
        : idx;
      return {
        updateOne: { filter: { _id: it.id }, update: { $set: { displayOrder: order } } },
      };
    });

    await Brand.bulkWrite(ops, { ordered: false });
    return { reordered: items.length };
  }

  /* ============================================================
   * DELETE
   * ============================================================ */
  static async delete(id) {
    assertObjectId(id);
    const brand = await Brand.findById(id);
    if (!brand) throw new HttpError('Brand not found.', 404, { code: 'BRAND_NOT_FOUND' });

    // Optional guard: block deletion if products reference it
    const productCount = await Product.countDocuments({ brand: id });
    if (productCount > 0) {
      throw new HttpError(
        'Cannot delete a brand that still has products.',
        409,
        { code: 'BRAND_IN_USE', productCount }
      );
    }

    await Brand.deleteOne({ _id: id });
    if (brand.logo?.publicId) await UploadService.deleteOne(brand.logo);
    return { deleted: true };
  }
}

module.exports = BrandService;