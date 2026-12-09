// middleware/auth.js
const mongoose = require('mongoose');
const Admin = require('../models/Admin');
const TokenService = require('../utils/tokens');
const HttpError = require('./HttpError');
const logger = require('../config/logger.config');

const ROLES = Object.freeze({
  ADMIN: 'admin',
  SUPER_ADMIN: 'superadmin',
});

/** Read the language hint set by an earlier i18n middleware. */
function pickLang(req) {
  return (req?.language || req?.headers?.['x-language'] || 'en').toLowerCase();
}

/** Localized message helper. */
function msg(req, fr, ht, en) {
  const lang = pickLang(req);
  return { fr, ht, en }[lang] || en;
}

class AuthGuard {
  /* ── Token extraction ─────────────────────────────── */
  static extractToken(req) {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) return header.slice(7).trim();
    if (req.cookies?.accessToken) return req.cookies.accessToken;
    return null;
  }

  /* ── Actor loader (Admin only for this service) ───── */
  static async loadActor(id) {
    if (!id || !mongoose.isValidObjectId(id)) return null;
    try {
      // `.select('-password')` — never leak the hash.
      const admin = await Admin.findById(id).select('-password -__v').lean();
      if (!admin) return null;

      // Normalize role/roles for downstream consumers.
      admin.role  = admin.role || ROLES.ADMIN;
      admin.roles = Array.isArray(admin.roles) && admin.roles.length
        ? admin.roles
        : [admin.role];

      return admin;
    } catch (err) {
      logger.error('[auth] loadActor failed', { message: err.message, id });
      return null;
    }
  }

  static async actorFromPayload(payload) {
    const id = payload?.sub || payload?.id || payload?.userId;
    if (!id) return null;
    return AuthGuard.loadActor(id);
  }

  /* ── Throw-style guard (works with your HttpError) ── */
  static throwAuth(req, code, status, fr, ht, en, extra = {}) {
    const err = new HttpError(msg(req, fr, ht, en), status, {
      code,
      ...extra,
    });
    throw err;
  }

  /* ── Middleware: authenticate ────────────────────── */
  static authenticate() {
    return async (req, res, next) => {
      try {
        const token = AuthGuard.extractToken(req);
        if (!token) {
          return AuthGuard.throwAuth(req, 'AUTH_MISSING', 401,
            'Authentification requise.',
            'Otantifikasyon obligatwa.',
            'Authentication required.');
        }

        const payload = TokenService.verifyAccess(token);
        if (payload.type === 'refresh') {
          return AuthGuard.throwAuth(req, 'AUTH_WRONG_TOKEN_TYPE', 401,
            'Type de jeton invalide.',
            'Kalite jeton pa valid.',
            'Invalid token type.');
        }

        const actor = await AuthGuard.actorFromPayload(payload);
        if (!actor) {
          return AuthGuard.throwAuth(req, 'AUTH_USER_NOT_FOUND', 401,
            'Utilisateur introuvable.',
            'Itilizatè pa jwenn.',
            'User not found.');
        }

        if (actor.isActive === false) {
          return AuthGuard.throwAuth(req, 'AUTH_SUSPENDED', 403,
            'Compte suspendu. Contactez le support.',
            'Kont sispann. Kontakte sipò.',
            'Account suspended. Contact support.');
        }

        // Attach identity to the request.
        req.user     = actor;
        req.userId   = String(actor._id);
        req.roles    = actor.roles;
        req.role     = actor.role;
        req.isAdmin  = actor.role === ROLES.ADMIN || actor.role === ROLES.SUPER_ADMIN;
        req.isSuperAdmin = actor.role === ROLES.SUPER_ADMIN;

        return next();
      } catch (err) {
        if (err instanceof HttpError) return next(err);

        if (err.name === 'TokenExpiredError') {
          return next(new HttpError(
            msg(req,
              'Session expirée. Veuillez vous reconnecter.',
              'Sesyon ekspire. Tanpri rekonekte.',
              'Session expired. Please log in again.'),
            401,
            { code: 'AUTH_EXPIRED' }
          ));
        }
        if (err.name === 'JsonWebTokenError') {
          return next(new HttpError(
            msg(req, 'Jeton invalide.', 'Jeton pa valid.', 'Invalid token.'),
            401,
            { code: 'AUTH_INVALID' }
          ));
        }
        logger.error('[auth] authenticate error', { message: err.message });
        return next(new HttpError(
          msg(req,
            'Erreur d’authentification.',
            'Erè otantifikasyon.',
            'Authentication error.'),
          500,
          { code: 'AUTH_ERROR' }
        ));
      }
    };
  }

  /* ── Middleware: optionalAuth ────────────────────── */
  static optionalAuth() {
    return async (req, res, next) => {
      try {
        const token = AuthGuard.extractToken(req);
        if (!token) return next();

        const payload = TokenService.verifyAccess(token);
        if (payload.type === 'refresh') return next();

        const actor = await AuthGuard.actorFromPayload(payload);
        if (actor && actor.isActive !== false) {
          req.user     = actor;
          req.userId   = String(actor._id);
          req.roles    = actor.roles;
          req.role     = actor.role;
          req.isAdmin  = actor.role === ROLES.ADMIN || actor.role === ROLES.SUPER_ADMIN;
          req.isSuperAdmin = actor.role === ROLES.SUPER_ADMIN;
        }
      } catch { /* public endpoint — swallow */ }
      return next();
    };
  }

  /* ── Middleware: requireAdmin ────────────────────── */
  static requireAdmin() {
    return (req, res, next) => {
      if (!req.user) {
        return next(new HttpError(
          msg(req,
            'Authentification requise.',
            'Otantifikasyon obligatwa.',
            'Authentication required.'),
          401,
          { code: 'AUTH_REQUIRED' }
        ));
      }
      if (!req.isAdmin) {
        return next(new HttpError(
          msg(req,
            'Accès réservé à l’administrateur.',
            'Aksè rezève pou administratè a.',
            'Admin access only.'),
          403,
          { code: 'FORBIDDEN_ADMIN' }
        ));
      }
      return next();
    };
  }

  /* ── Middleware: requireSuperAdmin ──────────────── */
  static requireSuperAdmin() {
    return (req, res, next) => {
      if (!req.isSuperAdmin) {
        return next(new HttpError(
          msg(req,
            'Accès réservé au super-administrateur.',
            'Aksè rezève pou sipè-administratè a.',
            'Super-admin access only.'),
          403,
          { code: 'FORBIDDEN_SUPER_ADMIN' }
        ));
      }
      return next();
    };
  }

  /* ── Middleware: requireSelf ─────────────────────── */
  static requireSelf(paramName = 'id') {
    return (req, res, next) => {
      if (!req.user) {
        return next(new HttpError(
          msg(req,
            'Authentification requise.',
            'Otantifikasyon obligatwa.',
            'Authentication required.'),
          401,
          { code: 'AUTH_REQUIRED' }
        ));
      }
      const targetId = req.params[paramName];
      if (targetId && String(targetId) !== req.userId && !req.isSuperAdmin) {
        return next(new HttpError(
          msg(req,
            'Vous ne pouvez accéder qu’à vos propres données.',
            'Ou ka aksede sèlman done pa w.',
            'You can only access your own data.'),
          403,
          { code: 'FORBIDDEN_SELF' }
        ));
      }
      return next();
    };
  }

  /* ── Middleware: verifyRefreshToken ──────────────── */
  static verifyRefreshToken() {
    return async (req, res, next) => {
      try {
        const token = req.cookies?.refreshToken || req.body?.refreshToken;
        if (!token) {
          return next(new HttpError(
            msg(req,
              'Jeton de rafraîchissement manquant.',
              'Jeton rafrechisman manke.',
              'Refresh token missing.'),
            401,
            { code: 'REFRESH_MISSING' }
          ));
        }

        const payload = TokenService.verifyRefresh(token);
        if (payload.type !== 'refresh') {
          return next(new HttpError(
            msg(req,
              'Jeton de rafraîchissement invalide.',
              'Jeton rafrechisman pa valid.',
              'Invalid refresh token.'),
            401,
            { code: 'REFRESH_WRONG_TYPE' }
          ));
        }

        const actor = await AuthGuard.actorFromPayload(payload);
        if (!actor || actor.isActive === false) {
          return next(new HttpError(
            msg(req,
              'Utilisateur introuvable.',
              'Itilizatè pa jwenn.',
              'User not found.'),
            401,
            { code: 'REFRESH_USER_NOT_FOUND' }
          ));
        }

        req.user            = actor;
        req.userId          = String(actor._id);
        req.refreshPayload  = payload;
        return next();
      } catch (err) {
        if (err.name === 'TokenExpiredError') {
          return next(new HttpError(
            msg(req,
              'Session expirée. Veuillez vous reconnecter.',
              'Sesyon ekspire. Tanpri rekonekte.',
              'Session expired. Please log in again.'),
            401,
            { code: 'REFRESH_EXPIRED' }
          ));
        }
        return next(new HttpError(
          msg(req,
            'Jeton de rafraîchissement invalide.',
            'Jeton rafrechisman pa valid.',
            'Invalid refresh token.'),
          401,
          { code: 'REFRESH_INVALID' }
        ));
      }
    };
  }
}

AuthGuard.ROLES = ROLES;
module.exports = AuthGuard;