// services/quote/QuoteService.js
'use strict';

const mongoose      = require('mongoose');
const Quote         = require('../../models/Quote');
const Product       = require('../../models/Product');
const Admin         = require('../../models/Admin');
const UploadService = require('../upload/UploadService');
const HttpError     = require('../../middleware/HttpError');
const logger        = require('../../config/logger.config');

const PUBLIC_FIELDS =
  '_id name email phone address items projectType projectDescription budget timeline ' +
  'status quotedPrice adminResponse respondedBy respondedAt attachments ' +
  'referenceNumber createdAt updatedAt';

const LIST_FIELDS =
  '_id name email phone projectType status quotedPrice referenceNumber ' +
  'respondedBy respondedAt createdAt updatedAt';

const VALID_STATUSES = Object.freeze([
  'pending', 'reviewing', 'quoted', 'accepted', 'rejected', 'completed',
]);

const ALLOWED_TRANSITIONS = Object.freeze({
  pending:   ['reviewing', 'rejected', 'accepted'],
  reviewing: ['quoted', 'rejected', 'accepted'],
  quoted:    ['accepted', 'rejected', 'reviewing'],
  accepted:  ['completed', 'rejected'],
  rejected:  ['reviewing'],
  completed: [],
});

const MAX_ATTACHMENTS = 10;

/* ─────────────────────────────────────────────────────────────
 * Helpers
 * ───────────────────────────────────────────────────────────── */

function assertObjectId(id, field = 'id') {
  if (!mongoose.isValidObjectId(id))
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_ID', field });
}

function assertEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    throw new HttpError('Invalid email address.', 400, { code: 'INVALID_EMAIL' });
  return e;
}

function assertString(v, field, { min = 1, max = 5000, required = true } = {}) {
  const s = String(v ?? '').trim();
  if (!s && !required) return '';
  if (s.length < min || s.length > max)
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  return s;
}

function assertPhone(p) {
  const s = String(p ?? '').trim();
  if (!s || s.length < 6 || s.length > 32)
    throw new HttpError('Invalid phone number.', 400, { code: 'INVALID_FIELD', field: 'phone' });
  return s;
}

function assertNumber(v, field, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max)
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  return n;
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseAttachments(files, req) {
  if (!files || !files.length) return Promise.resolve([]);
  if (files.length > MAX_ATTACHMENTS)
    throw new HttpError(`Maximum ${MAX_ATTACHMENTS} attachments per submission.`, 400,
      { code: 'TOO_MANY_ATTACHMENTS' });

  return UploadService.uploadMany(files, 'QUOTE_ATTACHMENT', req);
}

function mapAttachment(uploaded) {
  if (!uploaded) return null;
  const isImage = uploaded.resourceType === 'image';
  const fileType = isImage
    ? `image/${uploaded.format || 'png'}`
    : (uploaded.format === 'pdf'
        ? 'application/pdf'
        : `application/${uploaded.format || 'octet-stream'}`);
  return {
    url: uploaded.url,
    publicId: uploaded.publicId,
    originalName: uploaded.originalName || uploaded.publicId.split('/').pop(),
    fileType,
  };
}

function ensureTransitionAllowed(from, to) {
  const allowed = ALLOWED_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    throw new HttpError(
      `Cannot transition quote from '${from}' to '${to}'.`,
      409,
      { code: 'INVALID_TRANSITION', from, to, allowed }
    );
  }
}

function parseItems(raw) {
  if (!raw) return [];
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); }
    catch { throw new HttpError('items must be valid JSON.', 400, { code: 'INVALID_ITEMS' }); }
  }
  if (!Array.isArray(list)) return [];

  return list.map((it, i) => {
    if (!it || typeof it !== 'object')
      throw new HttpError(`Invalid items[${i}].`, 400, { code: 'INVALID_ITEM', index: i });

    const item = {};
    if (it.product) {
      assertObjectId(it.product, `items[${i}].product`);
      item.product = it.product;
    }
    if (it.productName) item.productName = String(it.productName).trim().slice(0, 200);
    item.quantity = it.quantity !== undefined
      ? assertNumber(it.quantity, `items[${i}].quantity`, { min: 1, max: 100000 })
      : 1;
    if (it.notes) item.notes = String(it.notes).trim().slice(0, 1000);
    return item;
  });
}

function parseBudget(raw) {
  if (!raw) return undefined;
  let b = raw;
  if (typeof raw === 'string') {
    try { b = JSON.parse(raw); }
    catch { throw new HttpError('budget must be valid JSON.', 400, { code: 'INVALID_BUDGET' }); }
  }
  if (typeof b !== 'object') return undefined;
  const out = {};
  if (b.min !== undefined) out.min = assertNumber(b.min, 'budget.min', { min: 0 });
  if (b.max !== undefined) out.max = assertNumber(b.max, 'budget.max', { min: 0 });
  if (out.min !== undefined && out.max !== undefined && out.max < out.min) {
    throw new HttpError('budget.max must be ≥ budget.min.', 400, { code: 'INVALID_BUDGET' });
  }
  return Object.keys(out).length ? out : undefined;
}

function parseAddress(raw) {
  if (!raw) return undefined;
  let a = raw;
  if (typeof raw === 'string') {
    try { a = JSON.parse(raw); }
    catch { throw new HttpError('address must be valid JSON.', 400, { code: 'INVALID_ADDRESS' }); }
  }
  if (typeof a !== 'object') return undefined;
  const out = {};
  ['street', 'city', 'state', 'zipCode', 'country'].forEach((k) => {
    if (a[k]) out[k] = String(a[k]).trim().slice(0, 200);
  });
  return Object.keys(out).length ? out : undefined;
}

/* ─────────────────────────────────────────────────────────────
 * Service
 * ───────────────────────────────────────────────────────────── */

class QuoteService {
  /* ============================================================
   * SUBMIT (public — guest)
   * ============================================================ */
  static async submit({ body = {}, files = [], req = null } = {}) {
    const name    = assertString(body.name, 'name', { min: 2, max: 120 });
    const email   = assertEmail(body.email);
    const phone   = assertPhone(body.phone);
    const address = parseAddress(body.address);
    const items   = parseItems(body.items);
    const budget  = parseBudget(body.budget);

    const projectType        = body.projectType || undefined;
    const projectDescription = body.projectDescription
      ? String(body.projectDescription).trim().slice(0, 10000)
      : undefined;
    const timeline           = body.timeline ? String(body.timeline).trim().slice(0, 200) : undefined;

    if (projectType && !['Residential', 'Commercial', 'Renovation', 'New Construction'].includes(projectType)) {
      throw new HttpError('Invalid projectType.', 400, { code: 'INVALID_PROJECT_TYPE' });
    }

    // Validate referenced products
    const productIds = items.map((i) => i.product).filter(Boolean);
    if (productIds.length) {
      const found = await Product.find({ _id: { $in: productIds } }).select('_id').lean();
      if (found.length !== productIds.length) {
        throw new HttpError('One or more referenced products do not exist.', 400,
          { code: 'PRODUCT_NOT_FOUND' });
      }
    }

    // Rate-limit: max 3 submissions per email per hour
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await Quote.countDocuments({ email, createdAt: { $gte: oneHourAgo } });
    if (recent >= 3) {
      throw new HttpError(
        'Too many quote requests from this email. Please try again later.',
        429,
        { code: 'RATE_LIMITED' }
      );
    }

    // Upload attachments first (rollback on DB failure)
    const uploaded = await parseAttachments(files, req);
    const attachments = uploaded.map(mapAttachment).filter(Boolean);

    try {
      const doc = await Quote.create({
        name,
        email,
        phone,
        address,
        items,
        projectType,
        projectDescription,
        budget,
        timeline,
        status: 'pending',
        attachments,
      });

      // Fire-and-forget customer acknowledgment (never fails the submission)
      try {
        const { sendContactConfirmation } = require('../../config/mailer.config');
        await sendContactConfirmation({
          to: email,
          name,
          language: req?.language || 'en',
          subject: `Quote request ${doc.referenceNumber}`,
        });
      } catch (mailErr) {
        logger.warn('[quote] ack email failed', {
          id: String(doc._id), error: mailErr.message,
        });
      }

      return QuoteService._toPublic(doc);
    } catch (err) {
      await UploadService.deleteMany(uploaded);
      if (err.code === 11000)
        throw new HttpError('Duplicate reference number — please retry.', 409,
          { code: 'DUPLICATE_REFERENCE' });
      throw err;
    }
  }

  /* ============================================================
   * LIST (admin)
   * ============================================================ */
  static async list({
    page = 1, limit = 20, search = '', status, projectType,
    hasResponse, from, to, sort = '-createdAt',
  } = {}) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const q = {};

    if (search) {
      const re = new RegExp(escapeRegex(String(search).trim()), 'i');
      q.$or = [
        { name: re }, { email: re }, { phone: re },
        { referenceNumber: re }, { projectDescription: re },
      ];
    }
    if (status) {
      if (!VALID_STATUSES.includes(status))
        throw new HttpError('Invalid status.', 400, { code: 'INVALID_STATUS' });
      q.status = status;
    }
    if (projectType) q.projectType = projectType;

    if (typeof hasResponse === 'string') {
      q.respondedAt = hasResponse.toLowerCase() === 'true' ? { $ne: null } : null;
    } else if (typeof hasResponse === 'boolean') {
      q.respondedAt = hasResponse ? { $ne: null } : null;
    }

    if (from || to) {
      q.createdAt = {};
      if (from) q.createdAt.$gte = new Date(from);
      if (to)   q.createdAt.$lte = new Date(to);
    }

    const [items, total] = await Promise.all([
      Quote.find(q).select(LIST_FIELDS).sort(sort).skip((p - 1) * l).limit(l).lean(),
      Quote.countDocuments(q),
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
   * COUNTS (dashboard badges)
   * ============================================================ */
  static async counts() {
    const statuses = VALID_STATUSES;
    const results = await Promise.all(
      statuses.map((s) => Quote.countDocuments({ status: s }))
    );
    const total = await Quote.countDocuments({});
    const byStatus = statuses.reduce((acc, s, i) => {
      acc[s] = results[i];
      return acc;
    }, {});
    return { ...byStatus, total };
  }

  /* ============================================================
   * GET BY ID
   * ============================================================ */
  static async getById(id) {
    assertObjectId(id);
    const doc = await Quote.findById(id)
      .select(PUBLIC_FIELDS)
      .populate('items.product', 'name slug thumbnail price')
      .populate('respondedBy', 'name email role')
      .lean();
    if (!doc) throw new HttpError('Quote not found.', 404, { code: 'QUOTE_NOT_FOUND' });
    return doc;
  }

  /* ============================================================
   * GET BY REFERENCE NUMBER (public — for "track my quote")
   * ============================================================ */
  static async getByReference(referenceNumber) {
    const ref = String(referenceNumber || '').trim();
    if (!/^QT-\d+-\d+$/.test(ref))
      throw new HttpError('Invalid reference number.', 400, { code: 'INVALID_REFERENCE' });

    const doc = await Quote.findOne({ referenceNumber: ref })
      .select('_id name email phone projectType status quotedPrice adminResponse referenceNumber createdAt updatedAt')
      .lean();
    if (!doc) throw new HttpError('Quote not found.', 404, { code: 'QUOTE_NOT_FOUND' });
    return doc;
  }

  /* ============================================================
   * RESPOND (admin — set price + message, move to 'quoted')
   * ============================================================ */
  static async respond(id, adminId, { quotedPrice, adminResponse } = {}) {
    assertObjectId(id, 'id');
    assertObjectId(adminId, 'adminId');

    const price   = quotedPrice !== undefined ? assertNumber(quotedPrice, 'quotedPrice', { min: 0 }) : undefined;
    const message = adminResponse !== undefined
      ? assertString(adminResponse, 'adminResponse', { min: 2, max: 10000 })
      : undefined;

    if (price === undefined && !message)
      throw new HttpError('Provide quotedPrice or adminResponse.', 400, { code: 'EMPTY_RESPONSE' });

    const doc = await Quote.findById(id);
    if (!doc) throw new HttpError('Quote not found.', 404, { code: 'QUOTE_NOT_FOUND' });

    // Enforce status transition into 'quoted'
    if (doc.status !== 'quoted') {
      ensureTransitionAllowed(doc.status, 'quoted');
    }

    if (price !== undefined)   doc.quotedPrice   = price;
    if (message !== undefined) doc.adminResponse = message;
    doc.respondedBy = adminId;
    doc.respondedAt = new Date();
    doc.status      = 'quoted';

    await doc.save();

    // Fire-and-forget quote email (never fails the API)
    try {
      const { sendContactConfirmation } = require('../../config/mailer.config');
      await sendContactConfirmation({
        to: doc.email,
        name: doc.name,
        language: 'en',
        subject: `Your quote ${doc.referenceNumber} is ready`,
      });
    } catch (err) {
      logger.warn('[quote] response email failed', { id, error: err.message });
    }

    return QuoteService._toPublic(doc);
  }

  /* ============================================================
   * SET STATUS (admin)
   * ============================================================ */
  static async setStatus(id, adminId, status) {
    assertObjectId(id, 'id');
    if (adminId) assertObjectId(adminId, 'adminId');
    if (!VALID_STATUSES.includes(status))
      throw new HttpError('Invalid status.', 400, { code: 'INVALID_STATUS' });

    const doc = await Quote.findById(id);
    if (!doc) throw new HttpError('Quote not found.', 404, { code: 'QUOTE_NOT_FOUND' });

    if (doc.status !== status) {
      ensureTransitionAllowed(doc.status, status);
      doc.status = status;
      if (adminId) doc.respondedBy = adminId;
      doc.respondedAt = new Date();
      await doc.save();
    }
    return QuoteService._toPublic(doc);
  }

  /* ============================================================
   * ADD ATTACHMENTS (admin — e.g. upload PDF quote)
   * ============================================================ */
  static async addAttachments(id, files, req) {
    assertObjectId(id);
    if (!files || !files.length)
      throw new HttpError('No files provided.', 400, { code: 'FILES_REQUIRED' });

    const doc = await Quote.findById(id);
    if (!doc) throw new HttpError('Quote not found.', 404, { code: 'QUOTE_NOT_FOUND' });

    const totalAfter = (doc.attachments?.length || 0) + files.length;
    if (totalAfter > MAX_ATTACHMENTS)
      throw new HttpError(`Maximum ${MAX_ATTACHMENTS} attachments per quote.`, 400,
        { code: 'TOO_MANY_ATTACHMENTS' });

    const uploaded = await UploadService.uploadMany(files, 'QUOTE_ATTACHMENT', req);
    const mapped = uploaded.map(mapAttachment).filter(Boolean);

    try {
      doc.attachments.push(...mapped);
      await doc.save();
    } catch (err) {
      await UploadService.deleteMany(uploaded);
      throw err;
    }
    return QuoteService._toPublic(doc);
  }

  /* ============================================================
   * REMOVE ATTACHMENT (admin)
   * ============================================================ */
  static async removeAttachment(id, publicId) {
    assertObjectId(id);
    const pid = String(publicId || '').trim();
    if (!pid) throw new HttpError('publicId required.', 400, { code: 'PUBLIC_ID_REQUIRED' });

    const doc = await Quote.findById(id);
    if (!doc) throw new HttpError('Quote not found.', 404, { code: 'QUOTE_NOT_FOUND' });

    const target = doc.attachments.find((a) => a.publicId === pid);
    if (!target) throw new HttpError('Attachment not found.', 404, { code: 'ATTACHMENT_NOT_FOUND' });

    doc.attachments = doc.attachments.filter((a) => a.publicId !== pid);
    await doc.save();
    await UploadService.deleteOne(target, 'auto').catch(() => {});
    return QuoteService._toPublic(doc);
  }

  /* ============================================================
   * DELETE QUOTE (admin)
   * ============================================================ */
  static async delete(id) {
    assertObjectId(id);
    const doc = await Quote.findById(id);
    if (!doc) throw new HttpError('Quote not found.', 404, { code: 'QUOTE_NOT_FOUND' });

    await Quote.deleteOne({ _id: id });
    if (doc.attachments?.length) {
      await UploadService.deleteMany(doc.attachments).catch(() => {});
    }
    return { deleted: true };
  }

  /* ============================================================
   * BULK ACTION (admin)
   * actions: 'reviewing' | 'archived' (rejected) | 'delete'
   * ============================================================ */
  static async bulk({ ids = [], action } = {}) {
    if (!Array.isArray(ids) || !ids.length)
      throw new HttpError('No ids provided.', 400, { code: 'IDS_REQUIRED' });
    if (ids.length > 500)
      throw new HttpError('Too many items in one request.', 400, { code: 'BULK_TOO_LARGE' });

    ids.forEach((id, i) => assertObjectId(id, `ids[${i}]`));

    const valid = ['reviewing', 'rejected', 'delete'];
    if (!valid.includes(action))
      throw new HttpError('Invalid bulk action.', 400, { code: 'INVALID_ACTION' });

    if (action === 'delete') {
      // Best-effort Cloudinary cleanup
      const docs = await Quote.find({ _id: { $in: ids } }).select('attachments').lean();
      const all = docs.flatMap((d) => d.attachments || []);
      const res = await Quote.deleteMany({ _id: { $in: ids } });
      if (all.length) await UploadService.deleteMany(all).catch(() => {});
      return { affected: res.deletedCount, action };
    }

    const res = await Quote.updateMany(
      { _id: { $in: ids } },
      { $set: { status: action, respondedAt: new Date() } }
    );
    return { affected: res.modifiedCount, action };
  }

  /* ============================================================
   * INTERNAL
   * ============================================================ */
  static _toPublic(doc) {
    const obj = doc.toObject ? doc.toObject() : { ...doc };
    delete obj.__v;
    return obj;
  }
}

module.exports = QuoteService;