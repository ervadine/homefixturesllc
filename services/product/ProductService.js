// services/product/ProductService.js
'use strict';

const mongoose      = require('mongoose');
const Product       = require('../../models/Product');
const Category      = require('../../models/Category');
const Brand         = require('../../models/Brand');
const UploadService = require('../upload/UploadService');
const HttpError     = require('../../middleware/HttpError');

const PUBLIC_FIELDS =
  '_id name slug description shortDescription category brand ' +
  'images thumbnail specifications stock inStock sku features tags ' +
  'isActive isFeatured metaTitle metaDescription views rating reviewCount createdAt updatedAt';

/* ── helpers ─────────────────────────────────────── */
function assertObjectId(id, field = 'id') {
  if (!mongoose.isValidObjectId(id))
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_ID', field });
}

function slugify(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function assertNum(v, field, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max)
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  return n;
}

function asArray(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (typeof v === 'string' && v.trim()) {
    // Accept "a, b, c" or JSON string
    const s = v.trim();
    if (s.startsWith('[')) {
      try { return JSON.parse(s).map(String).map((x) => x.trim()).filter(Boolean); }
      catch { /* fallthrough */ }
    }
    return s.split(',').map((x) => x.trim()).filter(Boolean);
  }
  return [];
}

function parseSpecifications(input) {
  if (!input) return {};
  if (typeof input === 'string') {
    try { return JSON.parse(input); }
    catch {
      throw new HttpError('specifications must be valid JSON.', 400, {
        code: 'INVALID_SPECIFICATIONS',
      });
    }
  }
  return input;
}

function toAsset(uploaded) {
  return uploaded ? { url: uploaded.url, publicId: uploaded.publicId } : undefined;
}

function toGalleryAsset(uploaded, alt) {
  return uploaded
    ? { url: uploaded.url, publicId: uploaded.publicId, alt: alt || uploaded.originalName }
    : null;
}

/* ── service ─────────────────────────────────────── */
class ProductService {
  /* ============================================================
   * CREATE
   * ============================================================ */
  static async create({ body = {}, files, req } = {}) {
    // Required
    const name = String(body.name || '').trim();
    if (name.length < 2)
      throw new HttpError('Name is required.', 400, { code: 'NAME_REQUIRED' });
    if (!body.description || String(body.description).trim().length < 2)
      throw new HttpError('Description is required.', 400, { code: 'DESCRIPTION_REQUIRED' });

    assertObjectId(body.category, 'category');
    const category = await Category.findById(body.category).lean();
    if (!category) throw new HttpError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' });

    if (body.brand) {
      assertObjectId(body.brand, 'brand');
      const b = await Brand.findById(body.brand).lean();
      if (!b) throw new HttpError('Brand not found.', 404, { code: 'BRAND_NOT_FOUND' });
    }

    const slug = body.slug ? slugify(body.slug) : slugify(name);

    // Pre-check unique
    const clash = await Product.findOne({
      $or: [{ slug }, ...(body.sku ? [{ sku: String(body.sku).trim() }] : [])],
    }).lean();
    if (clash) {
      throw new HttpError(
        clash.slug === slug ? 'A product with this slug already exists.' : 'SKU already in use.',
        409,
        { code: clash.slug === slug ? 'SLUG_TAKEN' : 'SKU_TAKEN' }
      );
    }

    // Uploads
    const thumbFile    = files?.thumbnail?.[0];
    const galleryFiles = files?.images || [];

    const thumbnail = thumbFile
      ? await UploadService.uploadOne(thumbFile, 'PRODUCT_THUMBNAIL', req)
      : null;
    const images = galleryFiles.length
      ? await UploadService.uploadMany(galleryFiles, 'PRODUCT_GALLERY', req)
      : [];

    try {
      const doc = await Product.create({
        name,
        slug,
        description:      String(body.description).trim(),
        shortDescription: body.shortDescription ? String(body.shortDescription).trim() : undefined,
        category:         body.category,
        brand:            body.brand || undefined,
        thumbnail:        toAsset(thumbnail),
        images:           images.map((i) => toGalleryAsset(i)).filter(Boolean),
        specifications:   parseSpecifications(body.specifications),
        stock:            body.stock !== undefined ? assertNum(body.stock, 'stock') : 0,
        inStock:          body.inStock !== undefined ? Boolean(body.inStock) : true,
        sku:              body.sku ? String(body.sku).trim() : undefined,
        features:         asArray(body.features),
        tags:             asArray(body.tags),
        isActive:         body.isActive   !== undefined ? Boolean(body.isActive)   : true,
        isFeatured:       body.isFeatured !== undefined ? Boolean(body.isFeatured) : false,
        metaTitle:        body.metaTitle ? String(body.metaTitle).trim() : undefined,
        metaDescription:  body.metaDescription ? String(body.metaDescription).trim() : undefined,
      });
      return doc.toObject();
    } catch (err) {
      await UploadService.deleteMany([thumbnail, ...images].filter(Boolean));
      if (err.code === 11000) {
        throw new HttpError('Duplicate key on create.', 409, { code: 'DUPLICATE_KEY' });
      }
      throw err;
    }
  }

  /* ============================================================
   * LIST
   * ============================================================ */
  static async list({
    page = 1, limit = 20, search = '',
    category, brand, isActive, isFeatured, inStock,
    sort = '-createdAt',
  } = {}) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const q = {};

    if (search) {
      const re = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      q.$or = [{ name: re }, { description: re }, { tags: re }, { sku: re }];
    }
    if (category) { assertObjectId(category, 'category'); q.category = category; }
    if (brand)    { assertObjectId(brand, 'brand');       q.brand    = brand; }
    if (typeof isActive === 'string')        q.isActive   = isActive.toLowerCase()   === 'true';
    else if (typeof isActive === 'boolean')  q.isActive   = isActive;
    if (typeof isFeatured === 'string')      q.isFeatured = isFeatured.toLowerCase() === 'true';
    else if (typeof isFeatured === 'boolean') q.isFeatured = isFeatured;
    if (typeof inStock === 'string')         q.inStock    = inStock.toLowerCase()    === 'true';
    else if (typeof inStock === 'boolean')   q.inStock    = inStock;

    const [items, total] = await Promise.all([
      Product.find(q)
        .select(PUBLIC_FIELDS)
        .populate('category', 'name slug')
        .populate('brand', 'name logo')
        .sort(sort)
        .skip((p - 1) * l)
        .limit(l)
        .lean(),
      Product.countDocuments(q),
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
    const doc = await Product.findById(id)
      .select(PUBLIC_FIELDS)
      .populate('category', 'name slug')
      .populate('brand', 'name logo')
      .lean();
    if (!doc) throw new HttpError('Product not found.', 404, { code: 'PRODUCT_NOT_FOUND' });
    return doc;
  }

  static async getBySlug(slug) {
    const s = slugify(slug);
    const doc = await Product.findOne({ slug: s })
      .select(PUBLIC_FIELDS)
      .populate('category', 'name slug')
      .populate('brand', 'name logo')
      .lean();
    if (!doc) throw new HttpError('Product not found.', 404, { code: 'PRODUCT_NOT_FOUND' });
    return doc;
  }

  /* ============================================================
   * UPDATE
   * ============================================================ */
  static async update(id, { body = {}, files, req } = {}) {
    assertObjectId(id);
    const product = await Product.findById(id);
    if (!product) throw new HttpError('Product not found.', 404, { code: 'PRODUCT_NOT_FOUND' });

    // Scalar updates
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (name.length < 2) throw new HttpError('Invalid name.', 400, { code: 'INVALID_FIELD', field: 'name' });
      product.name = name;
      if (!body.slug) product.slug = slugify(name);
    }
    if (body.slug !== undefined) {
      const slug = slugify(body.slug);
      const clash = await Product.findOne({ _id: { $ne: id }, slug }).lean();
      if (clash) throw new HttpError('Slug already in use.', 409, { code: 'SLUG_TAKEN' });
      product.slug = slug;
    }
    if (body.sku !== undefined) {
      const sku = body.sku ? String(body.sku).trim() : null;
      if (sku) {
        const clash = await Product.findOne({ _id: { $ne: id }, sku }).lean();
        if (clash) throw new HttpError('SKU already in use.', 409, { code: 'SKU_TAKEN' });
      }
      product.sku = sku || undefined;
    }

    if (body.description !== undefined)      product.description      = String(body.description).trim();
    if (body.shortDescription !== undefined) product.shortDescription = String(body.shortDescription).trim() || undefined;

    if (body.category !== undefined) {
      assertObjectId(body.category, 'category');
      const cat = await Category.findById(body.category).lean();
      if (!cat) throw new HttpError('Category not found.', 404, { code: 'CATEGORY_NOT_FOUND' });
      product.category = body.category;
    }
    if (body.brand !== undefined) {
      if (body.brand) {
        assertObjectId(body.brand, 'brand');
        const b = await Brand.findById(body.brand).lean();
        if (!b) throw new HttpError('Brand not found.', 404, { code: 'BRAND_NOT_FOUND' });
        product.brand = body.brand;
      } else {
        product.brand = undefined;
      }
    }

    if (body.stock !== undefined)         product.stock         = assertNum(body.stock, 'stock');
    if (body.inStock !== undefined)       product.inStock       = Boolean(body.inStock);
    if (body.isActive !== undefined)      product.isActive      = Boolean(body.isActive);
    if (body.isFeatured !== undefined)    product.isFeatured    = Boolean(body.isFeatured);
    if (body.features !== undefined)      product.features      = asArray(body.features);
    if (body.tags !== undefined)          product.tags          = asArray(body.tags);
    if (body.specifications !== undefined) product.specifications = parseSpecifications(body.specifications);
    if (body.metaTitle !== undefined)       product.metaTitle       = String(body.metaTitle).trim() || undefined;
    if (body.metaDescription !== undefined) product.metaDescription = String(body.metaDescription).trim() || undefined;

    // Thumbnail replace
    const thumbFile = files?.thumbnail?.[0];
    if (thumbFile) {
      const uploaded = await UploadService.replace(product.thumbnail, thumbFile, 'PRODUCT_THUMBNAIL', req);
      if (uploaded) product.thumbnail = { url: uploaded.url, publicId: uploaded.publicId };
    } else if (body.removeThumbnail === true && product.thumbnail?.publicId) {
      await UploadService.deleteOne(product.thumbnail);
      product.thumbnail = undefined;
    }

    // Gallery — append
    const galleryFiles = files?.images || [];
    if (galleryFiles.length) {
      const uploaded = await UploadService.uploadMany(galleryFiles, 'PRODUCT_GALLERY', req);
      const additions = uploaded.map((u) => toGalleryAsset(u)).filter(Boolean);
      product.images = [...product.images, ...additions];
    }

    // Gallery — remove selected publicIds
    if (Array.isArray(body.removeImagePublicIds) && body.removeImagePublicIds.length) {
      const toRemove = product.images.filter((i) => body.removeImagePublicIds.includes(i.publicId));
      product.images = product.images.filter((i) => !body.removeImagePublicIds.includes(i.publicId));
      if (toRemove.length) await UploadService.deleteMany(toRemove);
    }

    await product.save();
    return product.toObject();
  }

  /* ============================================================
   * DELETE
   * ============================================================ */
  static async delete(id) {
    assertObjectId(id);
    const product = await Product.findById(id);
    if (!product) throw new HttpError('Product not found.', 404, { code: 'PRODUCT_NOT_FOUND' });

    await Product.deleteOne({ _id: id });
    const assets = [product.thumbnail, ...product.images].filter(Boolean);
    if (assets.length) await UploadService.deleteMany(assets);
    return { deleted: true };
  }

  /* ============================================================
   * TOGGLES / STATS
   * ============================================================ */
  static async toggleActive(id) {
    assertObjectId(id);
    const p = await Product.findById(id);
    if (!p) throw new HttpError('Product not found.', 404, { code: 'PRODUCT_NOT_FOUND' });
    p.isActive = !p.isActive;
    await p.save();
    return p.toObject();
  }

  static async toggleFeatured(id) {
    assertObjectId(id);
    const p = await Product.findById(id);
    if (!p) throw new HttpError('Product not found.', 404, { code: 'PRODUCT_NOT_FOUND' });
    p.isFeatured = !p.isFeatured;
    await p.save();
    return p.toObject();
  }

  static async incrementViews(id) {
    assertObjectId(id);
    await Product.updateOne({ _id: id }, { $inc: { views: 1 } });
    return { ok: true };
  }
}

module.exports = ProductService;