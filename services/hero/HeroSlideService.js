// services/hero/HeroSlideService.js
'use strict';

const mongoose      = require('mongoose');
const HeroSlide     = require('../../models/HeroSlide');
const UploadService = require('../upload/UploadService');
const HttpError     = require('../../middleware/HttpError');

const PUBLIC_FIELDS =
  '_id title subtitle image ctaLabel ctaLink isActive displayOrder createdAt updatedAt';

/* ── helpers ─────────────────────────────────────── */
function assertObjectId(id, field = 'id') {
  if (!mongoose.isValidObjectId(id))
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_ID', field });
}

function assertInt(v, field, { min = 0, max = 9999 } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max)
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  return Math.trunc(n);
}

function assertUrl(u) {
  const s = String(u ?? '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(s, 'http://placeholder.local');
    if (!['http:', 'https:'].includes(parsed.protocol) && !s.startsWith('/'))
      throw new Error('bad-protocol');
    return s;
  } catch {
    throw new HttpError('Invalid URL.', 400, { code: 'INVALID_URL' });
  }
}

/* ── service ─────────────────────────────────────── */
class HeroSlideService {
  /* ============================================================
   * CREATE — image is required
   * ============================================================ */
  static async create({ body = {}, files, req } = {}) {
    const title = String(body.title || '').trim();
    if (title.length < 1)
      throw new HttpError('Title is required.', 400, { code: 'TITLE_REQUIRED' });

    const imageFile = files?.image?.[0] || files?.file?.[0];
    if (!imageFile) {
      throw new HttpError('Slide image is required.', 400, { code: 'IMAGE_REQUIRED' });
    }

    const image = await UploadService.uploadOne(imageFile, 'HERO_IMAGE', req);

    try {
      const doc = await HeroSlide.create({
        title,
        subtitle:     body.subtitle ? String(body.subtitle).trim() : '',
        image:        { url: image.url, publicId: image.publicId },
        ctaLabel:     body.ctaLabel ? String(body.ctaLabel).trim() : '',
        ctaLink:      body.ctaLink  ? assertUrl(body.ctaLink) : '',
        isActive:     body.isActive     !== undefined ? Boolean(body.isActive) : true,
        displayOrder: body.displayOrder !== undefined ? assertInt(body.displayOrder, 'displayOrder') : 0,
      });
      return doc.toObject();
    } catch (err) {
      await UploadService.deleteOne(image);
      throw err;
    }
  }

  /* ============================================================
   * LIST (admin)
   * ============================================================ */
  static async list({ page = 1, limit = 20, isActive, sort = 'displayOrder -createdAt' } = {}) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const q = {};

    if (typeof isActive === 'string')       q.isActive = isActive.toLowerCase() === 'true';
    else if (typeof isActive === 'boolean') q.isActive = isActive;

    const [items, total] = await Promise.all([
      HeroSlide.find(q).select(PUBLIC_FIELDS).sort(sort).skip((p - 1) * l).limit(l).lean(),
      HeroSlide.countDocuments(q),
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
   * PUBLIC — active slides (ordered)
   * ============================================================ */
  static async listActive() {
    return HeroSlide.find({ isActive: true })
      .select('_id title subtitle image ctaLabel ctaLink displayOrder')
      .sort('displayOrder createdAt')
      .lean();
  }

  /* ============================================================
   * GET BY ID
   * ============================================================ */
  static async getById(id) {
    assertObjectId(id);
    const slide = await HeroSlide.findById(id).select(PUBLIC_FIELDS).lean();
    if (!slide) throw new HttpError('Slide not found.', 404, { code: 'SLIDE_NOT_FOUND' });
    return slide;
  }

  /* ============================================================
   * UPDATE (image optional — replaced only if new file arrives)
   * ============================================================ */
  static async update(id, { body = {}, files, req } = {}) {
    assertObjectId(id);
    const slide = await HeroSlide.findById(id);
    if (!slide) throw new HttpError('Slide not found.', 404, { code: 'SLIDE_NOT_FOUND' });

    if (body.title !== undefined)    slide.title    = String(body.title).trim();
    if (body.subtitle !== undefined) slide.subtitle = String(body.subtitle).trim();
    if (body.ctaLabel !== undefined) slide.ctaLabel = String(body.ctaLabel).trim();
    if (body.ctaLink !== undefined)  slide.ctaLink  = assertUrl(body.ctaLink);
    if (body.isActive !== undefined) slide.isActive = Boolean(body.isActive);
    if (body.displayOrder !== undefined)
      slide.displayOrder = assertInt(body.displayOrder, 'displayOrder');

    const newFile = files?.image?.[0] || files?.file?.[0];
    if (newFile) {
      const uploaded = await UploadService.replace(slide.image, newFile, 'HERO_IMAGE', req);
      if (uploaded) slide.image = { url: uploaded.url, publicId: uploaded.publicId };
    }

    await slide.save();
    return slide.toObject();
  }

  /* ============================================================
   * DELETE
   * ============================================================ */
  static async delete(id) {
    assertObjectId(id);
    const slide = await HeroSlide.findById(id);
    if (!slide) throw new HttpError('Slide not found.', 404, { code: 'SLIDE_NOT_FOUND' });

    await HeroSlide.deleteOne({ _id: id });
    if (slide.image?.publicId) await UploadService.deleteOne(slide.image);
    return { deleted: true };
  }

  /* ============================================================
   * TOGGLE ACTIVE
   * ============================================================ */
  static async toggleActive(id) {
    assertObjectId(id);
    const s = await HeroSlide.findById(id);
    if (!s) throw new HttpError('Slide not found.', 404, { code: 'SLIDE_NOT_FOUND' });
    s.isActive = !s.isActive;
    await s.save();
    return s.toObject();
  }

  /* ============================================================
   * REORDER
   * ============================================================ */
  static async reorder(items = []) {
    if (!Array.isArray(items) || !items.length)
      throw new HttpError('Reorder payload required.', 400, { code: 'REORDER_EMPTY' });
    if (items.length > 200)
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
    await HeroSlide.bulkWrite(ops, { ordered: false });
    return { reordered: items.length };
  }
}

module.exports = HeroSlideService;