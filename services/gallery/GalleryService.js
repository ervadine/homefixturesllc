// services/gallery/GalleryService.js
'use strict';

const mongoose      = require('mongoose');
const Gallery       = require('../../models/Gallery');
const Category      = require('../../models/Category');
const Product       = require('../../models/Product');
const UploadService = require('../upload/UploadService');
const HttpError     = require('../../middleware/HttpError');

const PUBLIC_FIELDS =
  '_id title slug description category products location projectType completionDate ' +
  'coverImage images isActive isFeatured displayOrder createdAt updatedAt';

/* ── helpers ─────────────────────────────────────── */
function assertObjectId(id, field = 'id') {
  if (!mongoose.isValidObjectId(id))
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_ID', field });
}

function slugify(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function assertInt(v, field, { min = 0, max = 9999 } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max)
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  return Math.trunc(n);
}

function toAsset(uploaded) {
  return uploaded ? { url: uploaded.url, publicId: uploaded.publicId } : undefined;
}

function toGalleryImage(uploaded, alt) {
  return uploaded
    ? { url: uploaded.url, publicId: uploaded.publicId, alt: alt || uploaded.originalName }
    : null;
}

function asObjectIdArray(v) {
  if (!v) return [];
  const arr = Array.isArray(v) ? v : (typeof v === 'string' && v.startsWith('[') ? JSON.parse(v) : [v]);
  arr.forEach((x, i) => assertObjectId(x, `products[${i}]`));
  return arr;
}

/* ── service ─────────────────────────────────────── */
class GalleryService {
  /* ============================================================
   * CREATE — coverImage is required by schema
   * ============================================================ */
  static async create({ body = {}, files, req } = {}) {
    const title = String(body.title || '').trim();
    if (title.length < 2)
      throw new HttpError('Title is required.', 400, { code: 'TITLE_REQUIRED' });
    assertObjectId(body.category, 'category');
    const category = await Category.findById(body.category).lean();
    if (!category) throw new HttpError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' });

    const slug = body.slug ? slugify(body.slug) : slugify(title);
    const clash = await Gallery.findOne({ slug }).lean();
    if (clash) throw new HttpError('Slug already in use.', 409, { code: 'SLUG_TAKEN' });

    const coverFile   = files?.coverImage?.[0] || files?.file?.[0];
    if (!coverFile) throw new HttpError('Cover image is required.', 400, { code: 'COVER_REQUIRED' });

    const productIds = asObjectIdArray(body.products);
    if (productIds.length) {
      const count = await Product.countDocuments({ _id: { $in: productIds } });
      if (count !== productIds.length) {
        throw new HttpError('One or more referenced products do not exist.', 400, {
          code: 'PRODUCT_NOT_FOUND',
        });
      }
    }

    // Upload assets
    const cover = await UploadService.uploadOne(coverFile, 'GALLERY_COVER', req);
    const galleryFiles = files?.images || [];
    const images = galleryFiles.length
      ? await UploadService.uploadMany(galleryFiles, 'GALLERY_IMAGES', req)
      : [];

    try {
      const doc = await Gallery.create({
        title,
        slug,
        description:     body.description ? String(body.description).trim() : undefined,
        category:        body.category,
        products:        productIds,
        location:        body.location ? String(body.location).trim() : undefined,
        projectType:     body.projectType || undefined,
        completionDate:  body.completionDate ? new Date(body.completionDate) : undefined,
        coverImage:      { url: cover.url, publicId: cover.publicId },
        images:          images.map((i) => toGalleryImage(i)).filter(Boolean),
        isActive:        body.isActive   !== undefined ? Boolean(body.isActive)   : true,
        isFeatured:      body.isFeatured !== undefined ? Boolean(body.isFeatured) : false,
        displayOrder:    body.displayOrder !== undefined ? assertInt(body.displayOrder, 'displayOrder') : 0,
      });
      return doc.toObject();
    } catch (err) {
      await UploadService.deleteMany([cover, ...images].filter(Boolean));
      if (err.code === 11000)
        throw new HttpError('Duplicate key.', 409, { code: 'DUPLICATE_KEY' });
      throw err;
    }
  }

  /* ============================================================
   * LIST
   * ============================================================ */
  static async list({
    page = 1, limit = 20, search = '',
    category, projectType, isActive, isFeatured, sort = 'displayOrder -createdAt',
  } = {}) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const q = {};

    if (search) {
      const re = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      q.$or = [{ title: re }, { description: re }, { location: re }];
    }
    if (category)    { assertObjectId(category, 'category'); q.category = category; }
    if (projectType) q.projectType = projectType;
    if (typeof isActive === 'string')       q.isActive   = isActive.toLowerCase()   === 'true';
    else if (typeof isActive === 'boolean') q.isActive   = isActive;
    if (typeof isFeatured === 'string')     q.isFeatured = isFeatured.toLowerCase() === 'true';
    else if (typeof isFeatured === 'boolean') q.isFeatured = isFeatured;

    const [items, total] = await Promise.all([
      Gallery.find(q)
        .select(PUBLIC_FIELDS)
        .populate('category', 'name slug')
        .populate('products', 'name slug thumbnail price')
        .sort(sort)
        .skip((p - 1) * l)
        .limit(l)
        .lean(),
      Gallery.countDocuments(q),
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
   * GET BY ID / SLUG
   * ============================================================ */
  static async getById(id) {
    assertObjectId(id);
    const doc = await Gallery.findById(id)
      .select(PUBLIC_FIELDS)
      .populate('category', 'name slug')
      .populate('products', 'name slug thumbnail price')
      .lean();
    if (!doc) throw new HttpError('Gallery not found.', 404, { code: 'GALLERY_NOT_FOUND' });
    return doc;
  }

  static async getBySlug(slug) {
    const s = slugify(slug);
    const doc = await Gallery.findOne({ slug: s })
      .select(PUBLIC_FIELDS)
      .populate('category', 'name slug')
      .populate('products', 'name slug thumbnail price')
      .lean();
    if (!doc) throw new HttpError('Gallery not found.', 404, { code: 'GALLERY_NOT_FOUND' });
    return doc;
  }

  /* ============================================================
   * UPDATE
   * ============================================================ */
  static async update(id, { body = {}, files, req } = {}) {
    assertObjectId(id);
    const gallery = await Gallery.findById(id);
    if (!gallery) throw new HttpError('Gallery not found.', 404, { code: 'GALLERY_NOT_FOUND' });

    if (body.title !== undefined) {
      const t = String(body.title).trim();
      if (t.length < 2) throw new HttpError('Invalid title.', 400, { code: 'INVALID_FIELD', field: 'title' });
      gallery.title = t;
      if (!body.slug) gallery.slug = slugify(t);
    }
    if (body.slug !== undefined) {
      const s = slugify(body.slug);
      const clash = await Gallery.findOne({ _id: { $ne: id }, slug: s }).lean();
      if (clash) throw new HttpError('Slug already in use.', 409, { code: 'SLUG_TAKEN' });
      gallery.slug = s;
    }

    if (body.description !== undefined)  gallery.description  = String(body.description).trim() || undefined;
    if (body.location !== undefined)     gallery.location     = String(body.location).trim() || undefined;
    if (body.projectType !== undefined)  gallery.projectType  = body.projectType || undefined;
    if (body.completionDate !== undefined)
      gallery.completionDate = body.completionDate ? new Date(body.completionDate) : undefined;

    if (body.category !== undefined) {
      assertObjectId(body.category, 'category');
      const c = await Category.findById(body.category).lean();
      if (!c) throw new HttpError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' });
      gallery.category = body.category;
    }

    if (body.products !== undefined) {
      const ids = asObjectIdArray(body.products);
      if (ids.length) {
        const count = await Product.countDocuments({ _id: { $in: ids } });
        if (count !== ids.length)
          throw new HttpError('Some referenced products do not exist.', 400, { code: 'PRODUCT_NOT_FOUND' });
      }
      gallery.products = ids;
    }

    if (body.isActive !== undefined)     gallery.isActive     = Boolean(body.isActive);
    if (body.isFeatured !== undefined)   gallery.isFeatured   = Boolean(body.isFeatured);
    if (body.displayOrder !== undefined) gallery.displayOrder = assertInt(body.displayOrder, 'displayOrder');

    // Cover replace
    const coverFile = files?.coverImage?.[0];
    if (coverFile) {
      const uploaded = await UploadService.replace(gallery.coverImage, coverFile, 'GALLERY_COVER', req);
      if (uploaded) gallery.coverImage = { url: uploaded.url, publicId: uploaded.publicId };
    }

    // Images append
    const galleryFiles = files?.images || [];
    if (galleryFiles.length) {
      const uploaded = await UploadService.uploadMany(galleryFiles, 'GALLERY_IMAGES', req);
      gallery.images = [
        ...gallery.images,
        ...uploaded.map((u) => toGalleryImage(u)).filter(Boolean),
      ];
    }

    // Images remove
    if (Array.isArray(body.removeImagePublicIds) && body.removeImagePublicIds.length) {
      const toRemove = gallery.images.filter((i) => body.removeImagePublicIds.includes(i.publicId));
      gallery.images = gallery.images.filter((i) => !body.removeImagePublicIds.includes(i.publicId));
      if (toRemove.length) await UploadService.deleteMany(toRemove);
    }

    await gallery.save();
    return gallery.toObject();
  }

  /* ============================================================
   * DELETE
   * ============================================================ */
  static async delete(id) {
    assertObjectId(id);
    const gallery = await Gallery.findById(id);
    if (!gallery) throw new HttpError('Gallery not found.', 404, { code: 'GALLERY_NOT_FOUND' });

    await Gallery.deleteOne({ _id: id });
    const assets = [gallery.coverImage, ...gallery.images].filter(Boolean);
    if (assets.length) await UploadService.deleteMany(assets);
    return { deleted: true };
  }

  /* ============================================================
   * TOGGLES
   * ============================================================ */
  static async toggleActive(id) {
    assertObjectId(id);
    const g = await Gallery.findById(id);
    if (!g) throw new HttpError('Gallery not found.', 404, { code: 'GALLERY_NOT_FOUND' });
    g.isActive = !g.isActive;
    await g.save();
    return g.toObject();
  }

  static async toggleFeatured(id) {
    assertObjectId(id);
    const g = await Gallery.findById(id);
    if (!g) throw new HttpError('Gallery not found.', 404, { code: 'GALLERY_NOT_FOUND' });
    g.isFeatured = !g.isFeatured;
    await g.save();
    return g.toObject();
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
    await Gallery.bulkWrite(ops, { ordered: false });
    return { reordered: items.length };
  }
}

module.exports = GalleryService;