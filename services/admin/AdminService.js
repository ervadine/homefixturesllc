// services/admin/AdminService.js
'use strict';

const mongoose = require('mongoose');

const Admin         = require('../../models/Admin');
const TokenService  = require('../../utils/tokens');
const HttpError     = require('../../middleware/HttpError');
const logger        = require('../../config/logger.config');
const UploadService = require('../upload/UploadService');

const ROLES = Object.freeze({ ADMIN: 'admin', SUPER_ADMIN: 'superadmin' });
const PUBLIC_PROFILE_FIELDS =
  '_id name email phone companyName companyLogo address';
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_MINUTES        = 15;
const RESET_TOKEN_TTL_MIN = 30;
const BCRYPT_ROUNDS       = 12;

/* ─────────────────────────────────────────────────────────────
 * Internal helpers
 * ───────────────────────────────────────────────────────────── */

const PUBLIC_FIELDS =
  '_id name email phone companyName companyLogo address role isActive ' +
  'lastLogin lastLoginIP createdAt updatedAt';

function sanitize(admin) {
  if (!admin) return null;
  const obj = admin.toObject ? admin.toObject() : { ...admin };
  delete obj.password;
  delete obj.refreshTokenHash;
  delete obj.refreshTokenExpiresAt;
  delete obj.resetPasswordTokenHash;
  delete obj.resetPasswordExpiresAt;
  delete obj.__v;
  return obj;
}

function assertObjectId(id, field = 'id') {
  if (!mongoose.isValidObjectId(id)) {
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_ID', field });
  }
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizePhone(phone) {
  return String(phone || '').trim();
}

function assertString(value, field, { min = 1, max = 500 } = {}) {
  const v = String(value ?? '').trim();
  if (v.length < min || v.length > max) {
    throw new HttpError(`Invalid ${field}.`, 400, { code: 'INVALID_FIELD', field });
  }
  return v;
}

function assertEmail(email) {
  const e = normalizeEmail(email);
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!re.test(e)) {
    throw new HttpError('Invalid email address.', 400, { code: 'INVALID_EMAIL' });
  }
  return e;
}

function assertPassword(pw) {
  const p = String(pw ?? '');
  if (p.length < 6 || p.length > 128) {
    throw new HttpError('Password must be 6–128 characters.', 400, {
      code: 'INVALID_PASSWORD',
    });
  }
  return p;
}

function isLocked(admin) {
  return !!(admin?.lockUntil && admin.lockUntil.getTime() > Date.now());
}

function computeRefreshExpiry(expStr) {
  const m = /^(\d+)\s*([smhd])$/i.exec(String(expStr || '').trim());
  if (!m) return new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const mult = { s: 1e3, m: 6e4, h: 3.6e6, d: 8.64e7 }[unit];
  return new Date(Date.now() + n * mult);
}

/* Tolerant parser: accepts object OR JSON string OR empty.
 * Returns `undefined` if input is undefined (field not touched). */
function parseMaybeJson(input, field) {
  if (input === undefined) return undefined;
  if (input === null || input === '') return null;
  if (typeof input === 'object') return input;

  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      return typeof parsed === 'object' ? parsed : null;
    } catch {
      throw new HttpError(`Invalid ${field} format.`, 400, {
        code: `INVALID_${field.toUpperCase()}`,
      });
    }
  }
  return null;
}

/* Normalize a {url, publicId} companyLogo patch. */
function normalizeCompanyLogo(input) {
  if (input === undefined) return undefined;
  if (input === null) return { url: null, publicId: null };

  let obj = parseMaybeJson(input, 'companyLogo') || {};

  const url      = obj.url      != null ? String(obj.url).trim()      : null;
  const publicId = obj.publicId != null ? String(obj.publicId).trim() : null;

  return {
    url:      url      || null,
    publicId: publicId || null,
  };
}

/* Normalize an address patch. */
function normalizeAddress(input) {
  if (input === undefined) return undefined;
  if (input === null) return null;

  let a = parseMaybeJson(input, 'address') || {};

  return {
    street:  a.street  ? String(a.street).trim()  : undefined,
    city:    a.city    ? String(a.city).trim()    : undefined,
    state:   a.state   ? String(a.state).trim()   : undefined,
    zipCode: a.zipCode ? String(a.zipCode).trim() : undefined,
    country: a.country ? String(a.country).trim() : 'USA',
  };
}

/* Upload a companyLogo (if a file was provided). */
async function uploadCompanyLogoIfPresent(file, req) {
  if (!file) return { companyLogo: undefined, uploaded: null };

  const uploaded = await UploadService.uploadOne(file, 'ADMIN_AVATAR', req);

  return {
    companyLogo: {
      url:      uploaded.url,
      publicId: uploaded.publicId,
    },
    uploaded,
  };
}

/* Fire-and-forget cleanup of an uploaded asset (never throws). */
function cleanupUploadedAsset(asset, context = '') {
  if (!asset?.publicId) return;
  Promise.resolve()
    .then(() => UploadService.deleteOne({ publicId: asset.publicId }))
    .catch((error) => {
      logger.error(`[admin] ${context || 'upload'} cleanup failed`, {
        message:  error?.message,
        publicId: asset.publicId,
      });
    });
}

/* ─────────────────────────────────────────────────────────────
 * Service
 * ───────────────────────────────────────────────────────────── */

class AdminService {
  /* =========================================================
   * REGISTRATION
   * ========================================================= */
  static async register(payload = {}) {
    const name        = assertString(payload.name, 'name', { min: 2, max: 120 });
    const email       = assertEmail(payload.email);
    const password    = assertPassword(payload.password);
    const phone       = assertString(payload.phone, 'phone', { min: 6, max: 32 });
    const companyName = assertString(payload.companyName, 'companyName', { min: 2, max: 200 });

    const existing = await Admin.findOne({ email }).lean();
    if (existing) {
      throw new HttpError('An account with this email already exists.', 409, {
        code: 'EMAIL_TAKEN',
      });
    }

    const count = await Admin.estimatedDocumentCount();
    const role  = count === 0 ? ROLES.SUPER_ADMIN : ROLES.ADMIN;

    const doc = { name, email, password, phone, companyName, role, isActive: true };

    const logo = normalizeCompanyLogo(payload.companyLogo);
    if (logo) doc.companyLogo = logo;

    const addr = normalizeAddress(payload.address);
    if (addr) doc.address = addr;

    const created = await Admin.create(doc);

    const tokens = await AdminService._issueTokens(created);
    return { admin: sanitize(created), ...tokens };
  }

  /* =========================================================
   * LOGIN
   * ========================================================= */
  static async login({ email, password, ip } = {}) {
    const em = assertEmail(email);
    const pw = assertPassword(password);

    const admin = await Admin.findOne({ email: em }).select('+password +refreshTokenHash');
    if (!admin) {
      await new Promise((r) => setTimeout(r, 40));
      throw new HttpError('Invalid credentials.', 401, { code: 'INVALID_CREDENTIALS' });
    }

    if (isLocked(admin)) {
      throw new HttpError('Account temporarily locked. Try again later.', 423, {
        code: 'ACCOUNT_LOCKED',
        until: admin.lockUntil,
      });
    }

    if (admin.isActive === false) {
      throw new HttpError('Account is deactivated.', 403, { code: 'ACCOUNT_INACTIVE' });
    }

    const ok = await admin.comparePassword(pw);
    if (!ok) {
      admin.loginAttempts = (admin.loginAttempts || 0) + 1;
      if (admin.loginAttempts >= MAX_LOGIN_ATTEMPTS) {
        admin.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
        admin.loginAttempts = 0;
      }
      await admin.save();
      throw new HttpError('Invalid credentials.', 401, { code: 'INVALID_CREDENTIALS' });
    }

    admin.loginAttempts = 0;
    admin.lockUntil     = null;
    admin.lastLogin     = new Date();
    if (ip) admin.lastLoginIP = String(ip).slice(0, 64);

    const tokens = await AdminService._issueTokens(admin, { save: true });
    return { admin: sanitize(admin), ...tokens };
  }

  /* =========================================================
   * REFRESH (rotation)
   * ========================================================= */
  static async refresh(adminOrId, rawRefreshToken) {
    if (!rawRefreshToken) {
      throw new HttpError('Refresh token required.', 400, { code: 'REFRESH_MISSING' });
    }

    const adminId = typeof adminOrId === 'string' ? adminOrId : adminOrId?._id;
    assertObjectId(adminId);

    const admin = await Admin.findById(adminId).select('+refreshTokenHash');
    if (!admin || admin.isActive === false) {
      throw new HttpError('User not found.', 401, { code: 'REFRESH_USER_NOT_FOUND' });
    }

    if (!admin.refreshTokenHash ||
        !TokenService.tokensMatch(rawRefreshToken, admin.refreshTokenHash)) {
      await Admin.updateOne(
        { _id: admin._id },
        { $set: { refreshTokenHash: null, refreshTokenExpiresAt: null } }
      );
      throw new HttpError('Refresh token revoked.', 401, { code: 'REFRESH_REVOKED' });
    }

    if (admin.refreshTokenExpiresAt && admin.refreshTokenExpiresAt.getTime() < Date.now()) {
      await Admin.updateOne(
        { _id: admin._id },
        { $set: { refreshTokenHash: null, refreshTokenExpiresAt: null } }
      );
      throw new HttpError('Refresh token expired.', 401, { code: 'REFRESH_EXPIRED' });
    }

    const tokens = await AdminService._issueTokens(admin, { save: true });
    return { admin: sanitize(admin), ...tokens };
  }

  /* =========================================================
   * LOGOUT
   * ========================================================= */
  static async logout(adminId) {
    assertObjectId(adminId);
    await Admin.updateOne(
      { _id: adminId },
      { $set: { refreshTokenHash: null, refreshTokenExpiresAt: null } }
    );
    return { success: true };
  }

  /* =========================================================
   * CHANGE PASSWORD (authenticated)
   * ========================================================= */
  static async changePassword(adminId, oldPassword, newPassword) {
    assertObjectId(adminId);
    const oldPw = assertPassword(oldPassword);
    const newPw = assertPassword(newPassword);

    if (oldPw === newPw) {
      throw new HttpError('New password must differ from the old one.', 400, {
        code: 'PASSWORD_UNCHANGED',
      });
    }

    const admin = await Admin.findById(adminId).select('+password');
    if (!admin) throw new HttpError('User not found.', 404, { code: 'ADMIN_NOT_FOUND' });

    const ok = await admin.comparePassword(oldPw);
    if (!ok) {
      throw new HttpError('Current password is incorrect.', 401, {
        code: 'INVALID_OLD_PASSWORD',
      });
    }

    admin.password          = newPw;
    admin.passwordChangedAt = new Date();
    admin.refreshTokenHash      = null;
    admin.refreshTokenExpiresAt = null;
    await admin.save();

    return { success: true };
  }

  /* =========================================================
   * PASSWORD RESET — REQUEST
   * ========================================================= */
  static async requestPasswordReset(email) {
    const em = assertEmail(email);
    const admin = await Admin.findOne({ email: em });

    if (!admin || admin.isActive === false) return { success: true };

    const raw  = TokenService.generateRawToken(32);
    const hash = TokenService.hashToken(raw);

    admin.resetPasswordTokenHash = hash;
    admin.resetPasswordExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MIN * 60 * 1000);
    await admin.save();

    try {
      const { sendPasswordResetEmail } = require('../../config/mailer.config');
      if (typeof sendPasswordResetEmail === 'function') {
        await sendPasswordResetEmail({
          to: admin.email,
          name: admin.name,
          resetToken: raw,
          expiresInMinutes: RESET_TOKEN_TTL_MIN,
        });
      }
    } catch (err) {
      logger.warn('[admin] reset email failed', { message: err.message, id: String(admin._id) });
    }

    return { success: true };
  }

  /* =========================================================
   * PASSWORD RESET — CONFIRM
   * ========================================================= */
  static async resetPassword(rawToken, newPassword) {
    const raw = String(rawToken || '').trim();
    if (!raw) throw new HttpError('Reset token required.', 400, { code: 'RESET_TOKEN_MISSING' });
    const newPw = assertPassword(newPassword);
    const hash  = TokenService.hashToken(raw);

    const admin = await Admin.findOne({
      resetPasswordTokenHash: hash,
      resetPasswordExpiresAt: { $gt: new Date() },
    }).select('+resetPasswordTokenHash +resetPasswordExpiresAt');

    if (!admin) {
      throw new HttpError('Reset token is invalid or expired.', 400, {
        code: 'RESET_TOKEN_INVALID',
      });
    }

    admin.password               = newPw;
    admin.passwordChangedAt      = new Date();
    admin.resetPasswordTokenHash = null;
    admin.resetPasswordExpiresAt = null;
    admin.refreshTokenHash       = null;
    admin.refreshTokenExpiresAt  = null;
    admin.loginAttempts          = 0;
    admin.lockUntil              = null;
    await admin.save();

    return { success: true };
  }

  /* =========================================================
   * LIST (paginated)
   * ========================================================= */
  static async list({
    page = 1, limit = 20, search = '', role, isActive, sort = '-createdAt',
  } = {}) {
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const q = {};

    if (search) {
      const re = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      q.$or = [{ name: re }, { email: re }, { companyName: re }, { phone: re }];
    }
    if (role && [ROLES.ADMIN, ROLES.SUPER_ADMIN].includes(role)) q.role = role;
    if (typeof isActive === 'boolean') q.isActive = isActive;

    const [items, total] = await Promise.all([
      Admin.find(q).select(PUBLIC_FIELDS).sort(sort).skip((p - 1) * l).limit(l).lean(),
      Admin.countDocuments(q),
    ]);

    return {
      items,
      pagination: {
        page: p, limit: l, total,
        pages: Math.ceil(total / l) || 1,
        hasNext: p * l < total,
        hasPrev: p > 1,
      },
    };
  }

  /* =========================================================
   * GET BY ID
   * ========================================================= */
  static async getById(id) {
    assertObjectId(id);
    const admin = await Admin.findById(id).select(PUBLIC_FIELDS).lean();
    if (!admin) throw new HttpError('Admin not found.', 404, { code: 'ADMIN_NOT_FOUND' });
    return admin;
  }

  /* =========================================================
   * UPDATE PROFILE (self-service, TEXT FIELDS ONLY)
   * ========================================================= */
  static async updateProfile(adminId, patch = {}) {
    assertObjectId(adminId);

    const allowed = {};

    if (patch.name !== undefined) {
      allowed.name = assertString(patch.name, 'name', { min: 2, max: 120 });
    }

    if (patch.phone !== undefined) {
      allowed.phone = assertString(patch.phone, 'phone', { min: 6, max: 32 });
    }

    if (patch.companyName !== undefined) {
      allowed.companyName = assertString(patch.companyName, 'companyName', {
        min: 2, max: 200,
      });
    }

    if (patch.email !== undefined) {
      const email = assertEmail(patch.email);

      const existingAdmin = await Admin.findOne({ email, _id: { $ne: adminId } })
        .select('_id')
        .lean();

      if (existingAdmin) {
        throw new HttpError(
          'This email address is already being used by another administrator.',
          409,
          { code: 'EMAIL_ALREADY_EXISTS' }
        );
      }

      allowed.email = email;
    }

    const address = normalizeAddress(patch.address);
    if (address !== undefined) allowed.address = address;

    if (Object.keys(allowed).length === 0) {
      throw new HttpError('No updatable fields provided.', 400, { code: 'NO_FIELDS' });
    }

    try {
      const updated = await Admin.findByIdAndUpdate(
        adminId,
        { $set: allowed },
        { new: true, runValidators: true }
      )
        .select(PUBLIC_FIELDS)
        .lean();

      if (!updated) {
        throw new HttpError('Administrator not found.', 404, { code: 'ADMIN_NOT_FOUND' });
      }

      return {
        ...updated,
        role:  updated.role || ROLES.ADMIN,
        roles: [updated.role || ROLES.ADMIN],
      };
    } catch (error) {
      if (error.code === 11000 && (error.keyPattern?.email || error.keyValue?.email)) {
        throw new HttpError(
          'This email address is already being used by another administrator.',
          409,
          { code: 'EMAIL_ALREADY_EXISTS' }
        );
      }
      throw error;
    }
  }

  /* =========================================================
   * UPDATE COMPANY LOGO (self-service, isolated)
   * ========================================================= */
  static async updateCompanyLogo(adminId, patch = {}, { file = null, req = null } = {}) {
    assertObjectId(adminId);

    const current = await Admin.findById(adminId).select('companyLogo').lean();
    if (!current) {
      throw new HttpError('Administrator not found.', 404, { code: 'ADMIN_NOT_FOUND' });
    }
    const oldLogo = current.companyLogo || null;

    let nextLogo     = undefined;
    let uploadedLogo = null;

    if (file) {
      const result = await uploadCompanyLogoIfPresent(file, req);
      uploadedLogo = result.uploaded;
      nextLogo     = result.companyLogo;
    }
    else if (patch.companyLogo === null) {
      nextLogo = { url: null, publicId: null };
    }
    else if (patch.companyLogo !== undefined) {
      const normalized = normalizeCompanyLogo(patch.companyLogo);
      if (normalized === undefined) {
        throw new HttpError('Invalid companyLogo payload.', 400, {
          code: 'INVALID_COMPANY_LOGO',
        });
      }
      nextLogo = normalized;
    }
    else {
      throw new HttpError('No companyLogo provided.', 400, {
        code: 'NO_FIELDS',
      });
    }

    try {
      const updated = await Admin.findByIdAndUpdate(
        adminId,
        { $set: { companyLogo: nextLogo } },
        { new: true, runValidators: true }
      )
        .select(PUBLIC_FIELDS)
        .lean();

      if (!updated) {
        throw new HttpError('Administrator not found.', 404, { code: 'ADMIN_NOT_FOUND' });
      }

      if (oldLogo?.publicId && oldLogo.publicId !== updated?.companyLogo?.publicId) {
        cleanupUploadedAsset(oldLogo, 'old admin logo');
      }

      return {
        ...updated,
        role:  updated.role || ROLES.ADMIN,
        roles: [updated.role || ROLES.ADMIN],
      };
    } catch (error) {
      if (uploadedLogo?.publicId) {
        cleanupUploadedAsset(uploadedLogo, 'orphaned admin logo');
      }
      throw error;
    }
  }

  /* =========================================================
   * GET ME
   * ========================================================= */
  static async getMe(adminId) {
    assertObjectId(adminId);

    const admin = await Admin.findById(adminId)
      .select(PUBLIC_FIELDS)
      .lean({ virtuals: true });

    if (!admin) {
      throw new HttpError('Admin not found.', 404, { code: 'ADMIN_NOT_FOUND' });
    }

    admin.role  = admin.role || ROLES.ADMIN;
    admin.roles = Array.isArray(admin.roles) && admin.roles.length
      ? admin.roles
      : [admin.role];

    return admin;
  }

  /* =========================================================
   * ADMIN-LEVEL UPDATE (superadmin only)
   * ========================================================= */
  static async updateById(id, patch = {}, { file = null, req = null } = {}) {
    assertObjectId(id);

    const allowed = {};
    if (patch.name        !== undefined) allowed.name        = assertString(patch.name, 'name', { min: 2, max: 120 });
    if (patch.phone       !== undefined) allowed.phone       = assertString(patch.phone, 'phone', { min: 6, max: 32 });
    if (patch.companyName !== undefined) allowed.companyName = assertString(patch.companyName, 'companyName', { min: 2, max: 200 });
    if (patch.email       !== undefined) allowed.email       = assertEmail(patch.email);
    if (patch.isActive    !== undefined) allowed.isActive    = Boolean(patch.isActive);

    if (patch.role !== undefined) {
      if (![ROLES.ADMIN, ROLES.SUPER_ADMIN].includes(patch.role)) {
        throw new HttpError('Invalid role.', 400, { code: 'INVALID_ROLE' });
      }
      allowed.role = patch.role;
    }

    const logo = normalizeCompanyLogo(patch.companyLogo);
    if (logo !== undefined) allowed.companyLogo = logo;

    const addr = normalizeAddress(patch.address);
    if (addr !== undefined) allowed.address = addr;

    let oldLogo      = null;
    let uploadedLogo = null;

    if (file) {
      const current = await Admin.findById(id).select('companyLogo').lean();
      if (!current) throw new HttpError('Admin not found.', 404, { code: 'ADMIN_NOT_FOUND' });

      oldLogo = current.companyLogo || null;

      const result        = await uploadCompanyLogoIfPresent(file, req);
      uploadedLogo        = result.uploaded;
      allowed.companyLogo = result.companyLogo;
    }

    if (!Object.keys(allowed).length) {
      throw new HttpError('No updatable fields provided.', 400, { code: 'NO_FIELDS' });
    }

    if (allowed.role === ROLES.ADMIN) {
      const supers = await Admin.countDocuments({ role: ROLES.SUPER_ADMIN, _id: { $ne: id } });
      if (supers === 0) {
        cleanupUploadedAsset(uploadedLogo, 'orphaned admin logo (last super-admin guard)');
        throw new HttpError('Cannot demote the last super-admin.', 409, {
          code: 'LAST_SUPER_ADMIN',
        });
      }
    }

    try {
      const updated = await Admin.findByIdAndUpdate(
        id,
        { $set: allowed },
        { new: true, runValidators: true }
      ).select(PUBLIC_FIELDS).lean();

      if (!updated) throw new HttpError('Admin not found.', 404, { code: 'ADMIN_NOT_FOUND' });

      if (oldLogo?.publicId && oldLogo.publicId !== updated?.companyLogo?.publicId) {
        cleanupUploadedAsset(oldLogo, 'old admin logo');
      }

      return updated;
    } catch (error) {
      if (uploadedLogo?.publicId) {
        cleanupUploadedAsset(uploadedLogo, 'orphaned admin logo');
      }
      throw error;
    }
  }

  /* =========================================================
   * DEACTIVATE (soft)
   * ========================================================= */
  static async deactivate(id) {
    assertObjectId(id);

    const admin = await Admin.findById(id);
    if (!admin) throw new HttpError('Admin not found.', 404, { code: 'ADMIN_NOT_FOUND' });

    if (admin.role === ROLES.SUPER_ADMIN) {
      const other = await Admin.countDocuments({
        role: ROLES.SUPER_ADMIN, isActive: true, _id: { $ne: id },
      });
      if (other === 0) {
        throw new HttpError('Cannot deactivate the last active super-admin.', 409, {
          code: 'LAST_SUPER_ADMIN',
        });
      }
    }

    admin.isActive = false;
    admin.refreshTokenHash      = null;
    admin.refreshTokenExpiresAt = null;
    await admin.save();
    return { success: true };
  }

  /* =========================================================
   * REACTIVATE
   * ========================================================= */
  static async reactivate(id) {
    assertObjectId(id);
    const admin = await Admin.findByIdAndUpdate(
      id,
      { $set: { isActive: true, loginAttempts: 0, lockUntil: null } },
      { new: true }
    ).select(PUBLIC_FIELDS).lean();
    if (!admin) throw new HttpError('Admin not found.', 404, { code: 'ADMIN_NOT_FOUND' });
    return admin;
  }

  /* =========================================================
   * HARD DELETE (superadmin only)
   * ========================================================= */
  static async deleteById(id) {
    assertObjectId(id);

    const admin = await Admin.findById(id);
    if (!admin) throw new HttpError('Admin not found.', 404, { code: 'ADMIN_NOT_FOUND' });

    if (admin.role === ROLES.SUPER_ADMIN) {
      const supers = await Admin.countDocuments({ role: ROLES.SUPER_ADMIN, _id: { $ne: id } });
      if (supers === 0) {
        throw new HttpError('Cannot delete the last super-admin.', 409, {
          code: 'LAST_SUPER_ADMIN',
        });
      }
    }

    await Admin.deleteOne({ _id: id });
    return { success: true };
  }

  /* =========================================================
   * INTERNAL — issue + persist tokens
   * ========================================================= */
  static async _issueTokens(admin, { save = false } = {}) {
    const pair = TokenService.signTokens({
      _id:   admin._id,
      model: 'Admin',
      role:  admin.role,
      email: admin.email,
    });

    const rawRefresh = pair.refreshToken;
    const hash       = TokenService.hashToken(rawRefresh);
    const expiresAt  = computeRefreshExpiry(TokenService.REFRESH_EXP);

    if (save) {
      await Admin.updateOne(
        { _id: admin._id },
        { $set: { refreshTokenHash: hash, refreshTokenExpiresAt: expiresAt } }
      );
    } else {
      admin.refreshTokenHash      = hash;
      admin.refreshTokenExpiresAt = expiresAt;
    }

    return {
      accessToken:  pair.accessToken,
      refreshToken: rawRefresh,
      expiresIn:    pair.expiresIn,
      tokenType:    pair.tokenType,
    };
  }

  /* =========================================================
   * PUBLIC PROFILE (safe projection, NEVER throws)
   *
   * This endpoint is PUBLIC — no auth. It is used by the
   * storefront for "contact us", footer, invoices, etc.
   *
   * Lookup order:
   *   1. Active superadmin (oldest first)
   *   2. Any active admin (oldest first)
   *   3. Any admin at all (handles legacy docs missing isActive)
   *
   * Returns `null` when the collection is empty so the
   * controller can respond 200 with `{ profile: null }`
   * instead of spamming 404s on every page load.
   * ========================================================= */
  static async getPublicProfile() {
    let admin = await Admin
      .findOne({ isActive: true, role: ROLES.SUPER_ADMIN })
      .select(PUBLIC_PROFILE_FIELDS)
      .sort({ createdAt: 1 })
      .lean();

    if (!admin) {
      admin = await Admin
        .findOne({ isActive: true })
        .select(PUBLIC_PROFILE_FIELDS)
        .sort({ createdAt: 1 })
        .lean();
    }

    if (!admin) {
      // Legacy / fresh-DB fallback — still never throw for a public endpoint.
      admin = await Admin
        .findOne({})
        .select(PUBLIC_PROFILE_FIELDS)
        .sort({ createdAt: 1 })
        .lean();
    }

    if (!admin) return null;

    return {
      _id:         admin._id,
      name:        admin.name        || '',
      email:       admin.email       || '',
      phone:       admin.phone       || '',
      companyName: admin.companyName || '',
      companyLogo: admin.companyLogo || null,
      address:     admin.address     || null,
    };
  }
}

module.exports = AdminService;
module.exports.ROLES = ROLES;