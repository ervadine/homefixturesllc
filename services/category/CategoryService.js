// services/category/CategoryService.js
'use strict';

const mongoose      = require('mongoose');
const Category      = require('../../models/Category');
const Product       = require('../../models/Product');
const UploadService = require('../upload/UploadService');
const HttpError     = require('../../middleware/HttpError');

const ALLOWED_NAMES = ['Vanities', 'Tiles', 'Countertops', 'Sinks', 'Kitchen Cabinets'];
const PUBLIC_FIELDS = '_id name slug description image isActive displayOrder metaTitle metaDescription createdAt updatedAt';

/* ── helpers ─────────────────────────────────────── */
function assertObjectId(id, field = 'id') {
  if (!mongoose.isValidObjectId(id))
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_ID', field });
}

function slugify(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function assertEnumName(name) {
  const n = String(name || '').trim();
  if (!ALLOWED_NAMES.includes(n)) {
    throw new HttpError(
      `Name must be one of: ${ALLOWED_NAMES.join(', ')}.`,
      400,
      { code: 'INVALID_CATEGORY_NAME', allowed: ALLOWED_NAMES }
    );
  }
  return n;
}

function assertInt(v, field, { min = 0, max = 9999 } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max)
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  return Math.trunc(n);
}

function assertString(v, field, { min = 0, max = 2000, required = false } = {}) {
  const s = String(v ?? '').trim();
  if (required && !s) throw new HttpError(`Missing ${field}.`, 400, { code: 'MISSING_FIELD', field });
  if (s && (s.length < min || s.length > max))
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  return s;
}

/* ── service ─────────────────────────────────────── */
class CategoryService {
  /* ============================================================
   * CREATE
   * ============================================================ */
  static async create({ body = {}, files, req } = {}) {
    const name = assertEnumName(body.name);
    const slug = body.slug ? slugify(body.slug) : slugify(name);

    // Pre-check unique constraints (name + slug)
    const clash = await Category.findOne({
      $or: [{ name }, { slug }],
    }).lean();
    if (clash) {
      throw new HttpError('Category with this name or slug already exists.', 409, {
        code: 'CATEGORY_EXISTS',
      });
    }

    const imageFile = files?.image?.[0] || files?.file?.[0];
    const image = imageFile
      ? await UploadService.uploadOne(imageFile, 'CATEGORY_IMAGE', req)
      : null;

    try {
      const doc = await Category.create({
        name,
        slug,
        description:     assertString(body.description, 'description', { max: 5000 }) || undefined,
        image:           image ? { url: image.url, publicId: image.publicId } : undefined,
        isActive:        body.isActive ?? true,
        displayOrder:    body.displayOrder !== undefined ? assertInt(body.displayOrder, 'displayOrder') : 0,
        metaTitle:       assertString(body.metaTitle, 'metaTitle', { max: 200 }) || undefined,
        metaDescription: assertString(body.metaDescription, 'metaDescription', { max: 500 }) || undefined,
      });
      return doc.toObject();
    } catch (err) {
      if (image) await UploadService.deleteOne(image);
      if (err.code === 11000)
        throw new HttpError('Category already exists.', 409, { code: 'DUPLICATE_KEY' });
      throw err;
    }
  }

  /* ============================================================
   * LIST
   * ============================================================ */
  static async list({ page = 1, limit = 50, search = '', isActive, sort = 'displayOrder name' } = {}) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const q = {};

    if (search) {
      const re = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      q.$or = [{ name: re }, { description: re }];
    }
    if (typeof isActive === 'boolean') q.isActive = isActive;
    else if (typeof isActive === 'string') q.isActive = isActive.toLowerCase() === 'true';

    const [items, total] = await Promise.all([
      Category.find(q).select(PUBLIC_FIELDS).sort(sort).skip((p - 1) * l).limit(l).lean(),
      Category.countDocuments(q),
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
   * PUBLIC LIST (active only, no admin meta)
   * ============================================================ */
  static async listPublic() {
    return Category.find({ isActive: true })
      .select('_id name slug description image displayOrder')
      .sort('displayOrder name')
      .lean();
  }

  /* ============================================================
   * GET BY ID / SLUG
   * ============================================================ */
  static async getById(id) {
    assertObjectId(id);
    const doc = await Category.findById(id).select(PUBLIC_FIELDS).lean();
    if (!doc) throw new HttpError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' });
    return doc;
  }

  static async getBySlug(slug) {
    const s = slugify(slug);
    const doc = await Category.findOne({ slug: s }).select(PUBLIC_FIELDS).lean();
    if (!doc) throw new HttpError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' });
    return doc;
  }

  /* ============================================================
   * UPDATE
   * ============================================================ */
  static async update(id, { body = {}, files, req } = {}) {
    assertObjectId(id);
    const category = await Category.findById(id);
    if (!category) throw new HttpError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' });

    if (body.name !== undefined) {
      const name = assertEnumName(body.name);
      const clash = await Category.findOne({ _id: { $ne: id }, name }).lean();
      if (clash) throw new HttpError('Another category uses this name.', 409, { code: 'CATEGORY_EXISTS' });
      category.name = name;
    }

    if (body.slug !== undefined) {
      const slug = slugify(body.slug);
      const clash = await Category.findOne({ _id: { $ne: id }, slug }).lean();
      if (clash) throw new HttpError('Another category uses this slug.', 409, { code: 'SLUG_EXISTS' });
      category.slug = slug;
    } else if (body.name && body.name !== category.name) {
      category.slug = slugify(body.name);
    }

    if (body.description !== undefined)
      category.description = assertString(body.description, 'description', { max: 5000 }) || undefined;
    if (body.isActive !== undefined)      category.isActive     = Boolean(body.isActive);
    if (body.displayOrder !== undefined)  category.displayOrder = assertInt(body.displayOrder, 'displayOrder');
    if (body.metaTitle !== undefined)
      category.metaTitle = assertString(body.metaTitle, 'metaTitle', { max: 200 }) || undefined;
    if (body.metaDescription !== undefined)
      category.metaDescription = assertString(body.metaDescription, 'metaDescription', { max: 500 }) || undefined;

    // Image replace
    const newFile = files?.image?.[0] || files?.file?.[0];
    if (newFile) {
      const uploaded = await UploadService.replace(
        category.image, newFile, 'CATEGORY_IMAGE', req
      );
      if (uploaded) category.image = { url: uploaded.url, publicId: uploaded.publicId };
    } else if (body.removeImage === true && category.image?.publicId) {
      await UploadService.deleteOne(category.image);
      category.image = undefined;
    }

    await category.save();
    return category.toObject();
  }

  /* ============================================================
   * DELETE (guard: no products attached)
   * ============================================================ */
  static async delete(id) {
    assertObjectId(id);
    const category = await Category.findById(id);
    if (!category) throw new HttpError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' });

    const productsCount = await Product.countDocuments({ category: id });
    if (productsCount > 0) {
      throw new HttpError(
        'Cannot delete a category that still has products. Reassign or delete them first.',
        409,
        { code: 'CATEGORY_IN_USE', productsCount }
      );
    }

    await Category.deleteOne({ _id: id });
    if (category.image?.publicId) await UploadService.deleteOne(category.image);
    return { deleted: true };
  }

  /* ============================================================
   * TOGGLE ACTIVE
   * ============================================================ */
  static async toggleActive(id) {
    assertObjectId(id);
    const category = await Category.findById(id);
    if (!category) throw new HttpError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' });
    category.isActive = !category.isActive;
    await category.save();
    return category.toObject();
  }
}

module.exports = CategoryService;