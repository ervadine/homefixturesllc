// services/message/MessageService.js
'use strict';

const mongoose  = require('mongoose');
const Message   = require('../../models/Message');
const Product   = require('../../models/Product');
const HttpError = require('../../middleware/HttpError');
const logger    = require('../../config/logger.config');

const PUBLIC_FIELDS =
  '_id name email phone subject message relatedProduct status replies reply ' +
  'repliedBy repliedAt ipAddress readAt archivedAt createdAt updatedAt';

const LIST_FIELDS =
  '_id name email subject status relatedProduct reply repliedAt readAt archivedAt createdAt updatedAt';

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

function assertString(v, field, { min = 1, max = 20000, required = true } = {}) {
  const s = String(v ?? '').trim();
  if (!s && !required) return '';
  if (s.length < min || s.length > max)
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  return s;
}

function assertPhone(phone) {
  if (!phone) return undefined;
  const p = String(phone).trim();
  if (p.length > 32) throw new HttpError('Invalid phone.', 400, { code: 'INVALID_FIELD', field: 'phone' });
  return p;
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseStatus(status) {
  const valid = ['unread', 'read', 'replied', 'archived'];
  if (!valid.includes(status))
    throw new HttpError('Invalid status.', 400, { code: 'INVALID_STATUS' });
  return status;
}

/* ─────────────────────────────────────────────────────────────
 * Service
 * ───────────────────────────────────────────────────────────── */

class MessageService {
  /* ============================================================
   * SUBMIT (public — contact form)
   * ============================================================ */
  static async submit(payload = {}, req = null) {
    const name    = assertString(payload.name, 'name', { min: 2, max: 120 });
    const email   = assertEmail(payload.email);
    const subject = assertString(payload.subject, 'subject', { min: 2, max: 300 });
    const message = assertString(payload.message, 'message', { min: 5, max: 20000 });
    const phone   = assertPhone(payload.phone);

    let relatedProduct;
    if (payload.relatedProduct) {
      assertObjectId(payload.relatedProduct, 'relatedProduct');
      const exists = await Product.findById(payload.relatedProduct).select('_id').lean();
      if (!exists)
        throw new HttpError('Related product not found.', 404, { code: 'PRODUCT_NOT_FOUND' });
      relatedProduct = payload.relatedProduct;
    }

    // Rate-limit: max 5 submissions per email per hour
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await Message.countDocuments({ email, createdAt: { $gte: oneHourAgo } });
    if (recent >= 5) {
      throw new HttpError(
        'Too many messages from this email. Please try again later.',
        429,
        { code: 'RATE_LIMITED' }
      );
    }

    const doc = await Message.create({
      name,
      email,
      phone,
      subject,
      message,
      relatedProduct,
      ipAddress:
        req?.ip ||
        req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() ||
        undefined,
    });

    // Acknowledge receipt — never fails submission
    try {
      const { sendContactConfirmation } = require('../../config/mailer.config');
      await sendContactConfirmation({
        to: email,
        name,
        language: req?.language || 'en',
        subject,
      });
    } catch (err) {
      logger.warn('[message] contact ack email failed', { id: String(doc._id), error: err.message });
    }

    return MessageService._toPublic(doc);
  }

  /* ============================================================
   * LIST (admin)
   * ============================================================ */
  static async list({
    page = 1,
    limit = 20,
    search = '',
    status,
    relatedProduct,
    hasReply,
    sort = '-createdAt',
  } = {}) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const q = {};

    if (search) {
      const re = new RegExp(escapeRegex(String(search).trim()), 'i');
      q.$or = [{ name: re }, { email: re }, { subject: re }, { message: re }];
    }
    if (status) q.status = parseStatus(status);
    if (relatedProduct) {
      assertObjectId(relatedProduct, 'relatedProduct');
      q.relatedProduct = relatedProduct;
    }
    if (typeof hasReply === 'string') {
      q['replies.0'] = hasReply.toLowerCase() === 'true' ? { $exists: true } : { $exists: false };
    } else if (typeof hasReply === 'boolean') {
      q['replies.0'] = hasReply ? { $exists: true } : { $exists: false };
    }

    const [items, total] = await Promise.all([
      Message.find(q)
        .select(LIST_FIELDS)
        .populate('relatedProduct', 'name slug thumbnail price')
        .sort(sort)
        .skip((p - 1) * l)
        .limit(l)
        .lean(),
      Message.countDocuments(q),
    ]);

    return {
      items,
      pagination: {
        page: p,
        limit: l,
        total,
        pages: Math.ceil(total / l) || 1,
        hasNext: p * l < total,
        hasPrev: p > 1,
      },
    };
  }

  /* ============================================================
   * COUNTS (dashboard badges)
   * ============================================================ */
  static async counts() {
    const [unread, read, replied, archived, total] = await Promise.all([
      Message.countDocuments({ status: 'unread' }),
      Message.countDocuments({ status: 'read' }),
      Message.countDocuments({ status: 'replied' }),
      Message.countDocuments({ status: 'archived' }),
      Message.countDocuments({}),
    ]);
    return { unread, read, replied, archived, total };
  }

  /* ============================================================
   * GET BY ID
   * ============================================================ */
  static async getById(id) {
    assertObjectId(id);
    const doc = await Message.findById(id)
      .select(PUBLIC_FIELDS)
      .populate('relatedProduct', 'name slug thumbnail price')
      .populate('repliedBy', 'name email role')
      .populate('replies.admin', 'name email role')
      .lean();
    if (!doc) throw new HttpError('Message not found.', 404, { code: 'MESSAGE_NOT_FOUND' });
    return doc;
  }

  /* ============================================================
   * MARK AS READ (idempotent)
   * ============================================================ */
  static async markRead(id) {
    assertObjectId(id);
    const doc = await Message.findById(id);
    if (!doc) throw new HttpError('Message not found.', 404, { code: 'MESSAGE_NOT_FOUND' });

    if (doc.status === 'unread') {
      doc.status = 'read';
      doc.readAt = new Date();
      await doc.save();
    }
    return MessageService._toPublic(doc);
  }

  /* ============================================================
   * REPLY (admin) — appends threaded reply + sends email
   * ============================================================ */
  static async reply(id, adminId, body) {
    assertObjectId(id, 'id');
    assertObjectId(adminId, 'adminId');
    const text = assertString(body, 'reply', { min: 2, max: 10000 });

    const doc = await Message.findById(id);
    if (!doc) throw new HttpError('Message not found.', 404, { code: 'MESSAGE_NOT_FOUND' });

    const now = new Date();
    doc.replies.push({
      body: text,
      admin: adminId,
      sentAt: now,
      deliveryStatus: 'pending',
    });

    // Mirror into legacy fields
    doc.reply     = text;
    doc.repliedBy = adminId;
    doc.repliedAt = now;

    doc.status = 'replied';
    if (!doc.readAt) doc.readAt = now;

    await doc.save();

    // Attempt email delivery — records status but NEVER fails the reply
    try {
      const { sendMessageReplyEmail } = require('../../config/mailer.config');
      const result = await sendMessageReplyEmail({
        to: doc.email,
        name: doc.name,
        subject: `Re: ${doc.subject}`,
        content: text,
        originalMessage: doc.message,
      });

      const stored = doc.replies[doc.replies.length - 1];
      stored.deliveryStatus = result?.success ? 'sent' : 'failed';
      stored.deliveryError  = result?.error || undefined;
      await doc.save();
    } catch (err) {
      logger.error('[message] reply email failed', { id, error: err.message });
      const stored = doc.replies[doc.replies.length - 1];
      stored.deliveryStatus = 'failed';
      stored.deliveryError  = err.message;
      await doc.save().catch(() => {});
    }

    return MessageService._toPublic(doc);
  }

  /* ============================================================
   * UPDATE STATUS
   * ============================================================ */
  static async setStatus(id, status) {
    assertObjectId(id);
    const s = parseStatus(status);

    const doc = await Message.findById(id);
    if (!doc) throw new HttpError('Message not found.', 404, { code: 'MESSAGE_NOT_FOUND' });

    doc.status = s;
    if (s === 'read' && !doc.readAt)   doc.readAt = new Date();
    if (s === 'archived')              doc.archivedAt = new Date();
    if (s !== 'archived')              doc.archivedAt = undefined;

    await doc.save();
    return MessageService._toPublic(doc);
  }

  /* ============================================================
   * ARCHIVE / UNARCHIVE
   * ============================================================ */
  static async archive(id) {
    return MessageService.setStatus(id, 'archived');
  }

  static async unarchive(id) {
    assertObjectId(id);
    const doc = await Message.findById(id);
    if (!doc) throw new HttpError('Message not found.', 404, { code: 'MESSAGE_NOT_FOUND' });

    doc.status = doc.replies?.length ? 'replied' : (doc.readAt ? 'read' : 'unread');
    doc.archivedAt = undefined;
    await doc.save();
    return MessageService._toPublic(doc);
  }

  /* ============================================================
   * DELETE
   * ============================================================ */
  static async delete(id) {
    assertObjectId(id);
    const doc = await Message.findById(id);
    if (!doc) throw new HttpError('Message not found.', 404, { code: 'MESSAGE_NOT_FOUND' });
    await Message.deleteOne({ _id: id });
    return { deleted: true };
  }

  /* ============================================================
   * BULK ACTION
   * Body: { ids: [...], action: 'read' | 'archive' | 'delete' }
   * ============================================================ */
  static async bulk({ ids = [], action } = {}) {
    if (!Array.isArray(ids) || !ids.length)
      throw new HttpError('No ids provided.', 400, { code: 'IDS_REQUIRED' });
    if (ids.length > 500)
      throw new HttpError('Too many items in one request.', 400, { code: 'BULK_TOO_LARGE' });

    ids.forEach((id, i) => assertObjectId(id, `ids[${i}]`));

    const valid = ['read', 'archive', 'delete'];
    if (!valid.includes(action))
      throw new HttpError('Invalid bulk action.', 400, { code: 'INVALID_ACTION' });

    if (action === 'delete') {
      const res = await Message.deleteMany({ _id: { $in: ids } });
      return { affected: res.deletedCount, action };
    }

    const patch = {};
    if (action === 'read') {
      patch.status = 'read';
      patch.readAt = new Date();
    } else if (action === 'archive') {
      patch.status = 'archived';
      patch.archivedAt = new Date();
    }

    const res = await Message.updateMany({ _id: { $in: ids } }, { $set: patch });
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

module.exports = MessageService;