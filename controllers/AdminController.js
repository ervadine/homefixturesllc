// controllers/admin/AdminController.js
'use strict';

const AdminService = require('../services/admin/AdminService');
const HttpError    = require('../middleware/HttpError');
const logger       = require('../config/logger.config');

const COOKIE_NAME = 'refreshToken';

const COOKIE_OPTS = Object.freeze({
  httpOnly: true,
  sameSite: 'lax',
  secure:   process.env.NODE_ENV === 'production',
  path:     '/',
  maxAge:   90 * 24 * 60 * 60 * 1000,
});

/* ─────────────────────────────────────────────────────────────
 * Internal helpers
 * ───────────────────────────────────────────────────────────── */

function ok(res, data = null, status = 200, meta = null) {
  const body = { success: true };
  if (data !== null) body.data = data;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
}

function clearRefreshCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

function clientIp(req) {
  return (
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.ip ||
    req.socket?.remoteAddress ||
    null
  );
}

/* Tolerant body-parse for multipart fields. */
function parseMultipartField(raw, field) {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return raw;

  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' ? parsed : null;
  } catch {
    throw new HttpError(`Invalid ${field} format.`, 400, {
      code: `INVALID_${String(field).toUpperCase()}`,
    });
  }
}

/* ─────────────────────────────────────────────────────────────
 * Controller
 * ───────────────────────────────────────────────────────────── */

class AdminController {
  /* =========================================================
   * AUTH — REGISTER
   * ========================================================= */
  static async register(req, res, next) {
    try {
      const { admin, accessToken, refreshToken, expiresIn, tokenType } =
        await AdminService.register(req.body);

      res.cookie(COOKIE_NAME, refreshToken, COOKIE_OPTS);
      return ok(res, { admin, accessToken, tokenType, expiresIn }, 201);
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * AUTH — LOGIN
   * ========================================================= */
  static async login(req, res, next) {
    try {
      const { email, password } = req.body || {};
      const { admin, accessToken, refreshToken, expiresIn, tokenType } =
        await AdminService.login({ email, password, ip: clientIp(req) });

      res.cookie(COOKIE_NAME, refreshToken, COOKIE_OPTS);
      return ok(res, { admin, accessToken, tokenType, expiresIn });
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * GET /api/v1/admin/public/profile  — PUBLIC, NO AUTH
   *
   * Storefront-facing "contact identity". Returns ONLY safe
   * fields. NEVER 404s — if no admin exists yet, responds
   * 200 with { profile: null } so the UI can render a
   * fallback instead of spamming the logs.
   * ========================================================= */
  static async getProfile(req, res, next) {
    try {
      const profile = await AdminService.getPublicProfile();

      if (!profile) {
        logger.warn('[admin.getProfile] no admin found; returning empty profile');
        res.set('Cache-Control', 'public, max-age=30');
        return ok(res, { profile: null });
      }

      res.set('Cache-Control', 'public, max-age=300');
      return ok(res, { profile });
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * AUTH — REFRESH
   * ========================================================= */
  static async refresh(req, res, next) {
    try {
      const raw = req.body?.refreshToken || req.cookies?.[COOKIE_NAME];
      if (!raw) {
        throw new HttpError('Refresh token missing.', 401, { code: 'REFRESH_MISSING' });
      }

      const { admin, accessToken, refreshToken, expiresIn, tokenType } =
        await AdminService.refresh(req.user, raw);

      res.cookie(COOKIE_NAME, refreshToken, COOKIE_OPTS);
      return ok(res, { admin, accessToken, tokenType, expiresIn });
    } catch (err) {
      clearRefreshCookie(res);
      return next(err);
    }
  }

  /* =========================================================
   * AUTH — LOGOUT
   * ========================================================= */
  static async logout(req, res, next) {
    try {
      await AdminService.logout(req.userId);
      clearRefreshCookie(res);
      return ok(res, { loggedOut: true });
    } catch (err) {
      clearRefreshCookie(res);
      return next(err);
    }
  }

  /* =========================================================
   * AUTH — ME
   * ========================================================= */
  static async me(req, res, next) {
    try {
      const result = await AdminService.getMe(req.userId);
      return ok(res, { admin: result });
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * AUTH — CHANGE PASSWORD
   * ========================================================= */
  static async changePassword(req, res, next) {
    try {
      const { oldPassword, newPassword } = req.body || {};
      await AdminService.changePassword(req.userId, oldPassword, newPassword);
      clearRefreshCookie(res);
      return ok(res, { changed: true });
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * AUTH — FORGOT PASSWORD
   * ========================================================= */
  static async forgotPassword(req, res, next) {
    try {
      await AdminService.requestPasswordReset(req.body?.email);
      return ok(res, { sent: true });
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 400) {
        return ok(res, { sent: true });
      }
      return next(err);
    }
  }

  /* =========================================================
   * AUTH — RESET PASSWORD
   * ========================================================= */
  static async resetPassword(req, res, next) {
    try {
      const { token, password } = req.body || {};
      await AdminService.resetPassword(token, password);
      clearRefreshCookie(res);
      return ok(res, { reset: true });
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * PROFILE — UPDATE SELF (TEXT FIELDS ONLY)
   * ========================================================= */
  static async updateProfile(req, res, next) {
    try {
      const raw = { ...(req.body || {}) };

      if (raw.companyLogo !== undefined) {
        throw new HttpError(
          'companyLogo must be updated via PATCH /admin/auth/profile/logo.',
          400,
          { code: 'LOGO_SEPARATE_ENDPOINT' }
        );
      }

      const patch = {
        name:        raw.name,
        email:       raw.email,
        phone:       raw.phone,
        companyName: raw.companyName,
        address:     parseMultipartField(raw.address, 'address'),
      };

      Object.keys(patch).forEach((k) => patch[k] === undefined && delete patch[k]);

      if (patch.email !== undefined) {
        patch.email = String(patch.email).trim().toLowerCase();
      }

      logger.info('[admin.updateProfile] incoming', {
        contentType: req.headers['content-type'],
        bodyKeys:    Object.keys(req.body || {}),
        patched:     Object.keys(patch),
      });

      const admin = await AdminService.updateProfile(req.userId, patch);
      return ok(res, { admin });
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * PROFILE — UPDATE COMPANY LOGO (self-service, isolated)
   * ========================================================= */
  static async updateCompanyLogo(req, res, next) {
    try {
      const file = req.file || null;
      const patch = { ...(req.body || {}) };

      if (!file && (patch.remove === true || patch.remove === 'true')) {
        patch.companyLogo = null;
      }

      logger.info('[admin.updateCompanyLogo] incoming', {
        contentType: req.headers['content-type'],
        hasFile:     !!file,
        fileField:   file?.fieldname,
        fileMime:    file?.mimetype,
        bodyKeys:    Object.keys(patch),
      });

      const admin = await AdminService.updateCompanyLogo(req.userId, patch, {
        file,
        req,
      });

      return ok(res, { admin });
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * ADMINS — LIST
   * ========================================================= */
  static async list(req, res, next) {
    try {
      const { items, pagination } = await AdminService.list(req.query);
      return ok(res, items, 200, pagination);
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * ADMINS — GET ONE
   * ========================================================= */
  static async getById(req, res, next) {
    try {
      const admin = await AdminService.getById(req.params.id);
      return ok(res, { admin });
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * ADMINS — UPDATE (superadmin)
   * ========================================================= */
  static async updateById(req, res, next) {
    try {
      const patch = { ...(req.body || {}) };

      if (typeof patch.address === 'string') {
        patch.address = parseMultipartField(patch.address, 'address');
      }

      if (typeof patch.companyLogo === 'string') {
        patch.companyLogo = parseMultipartField(patch.companyLogo, 'companyLogo');
      }

      if (patch.email !== undefined) {
        patch.email = String(patch.email).trim().toLowerCase();
      }

      const admin = await AdminService.updateById(req.params.id, patch, {
        file: req.file || null,
        req,
      });
      return ok(res, { admin });
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * ADMINS — DEACTIVATE / REACTIVATE / DELETE
   * ========================================================= */
  static async deactivate(req, res, next) {
    try {
      await AdminService.deactivate(req.params.id);
      return ok(res, { deactivated: true });
    } catch (err) {
      return next(err);
    }
  }

  static async reactivate(req, res, next) {
    try {
      const admin = await AdminService.reactivate(req.params.id);
      return ok(res, { admin });
    } catch (err) {
      return next(err);
    }
  }

  static async deleteById(req, res, next) {
    try {
      await AdminService.deleteById(req.params.id);
      return res.status(204).end();
    } catch (err) {
      return next(err);
    }
  }

  /* =========================================================
   * HEALTH — whoami
   * ========================================================= */
  static async whoami(req, res) {
    return ok(res, {
      userId:       req.userId,
      role:         req.role,
      roles:        req.roles,
      isAdmin:      !!req.isAdmin,
      isSuperAdmin: !!req.isSuperAdmin,
    });
  }
}

module.exports = AdminController;