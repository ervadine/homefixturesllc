// src/middleware/errorHandler.js
// Travay — Haitian Indeed
// Centralized error responder.
// - ServiceError      → status + code + localized message
// - Mongoose ValidationError → 400 with fields
// - Mongoose duplicate key   → 409 with field
// - JWT errors               → 401
// - Anything else            → 500 (stack only in development)

const ServiceError = require('../services/base/ServiceError');
const logger = require('../config/logger.config');

const NODE_ENV = process.env.NODE_ENV || 'development';

const msg = (req, fr, ht, en) => {
  const lang = req?.language || 'fr';
  return { fr, ht, en }[lang] || fr;
};

// eslint-disable-next-line no-unused-vars
module.exports = (err, req, res, next) => {
  // ── ServiceError (your domain errors) ──
  if (err instanceof ServiceError) {
    return res.status(err.statusCode).json({
      success: false,
      code: err.code,
      message: err.localized(req.language || 'fr'),
      ...err.extra,
    });
  }

  // ── Mongoose validation ──
  if (err?.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: msg(req, 'Données invalides.', 'Done pa valid.', 'Invalid payload.'),
      fields: Object.keys(err.errors || {}),
    });
  }

  // ── Mongoose duplicate key ──
  if (err?.code === 11000) {
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_KEY',
      message: msg(req, 'Cette valeur existe déjà.', 'Valè sa a deja egziste.', 'This value already exists.'),
      field: Object.keys(err.keyPattern || {})[0] || null,
    });
  }

  // ── Mongoose CastError (bad ObjectId in URL) ──
  if (err?.name === 'CastError') {
    return res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: msg(req, 'Identifiant invalide.', 'Idantifyan pa valid.', 'Invalid identifier.'),
    });
  }

  // ── JWT errors (in case a middleware forgets to catch) ──
  if (err?.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      code: 'AUTH_EXPIRED',
      message: msg(req, 'Session expirée. Veuillez vous reconnecter.', 'Sesyon ekspire. Tanpri rekonekte.', 'Session expired. Please log in again.'),
    });
  }
  if (err?.name === 'JsonWebTokenError') {
    return res.status(401).json({
      success: false,
      code: 'AUTH_INVALID',
      message: msg(req, 'Jeton invalide.', 'Jeton pa valid.', 'Invalid token.'),
    });
  }

  // ── Everything else ──
  logger.error('[error] unhandled', {
    message: err?.message,
    stack: err?.stack,
    method: req?.method,
    path: req?.originalUrl,
  });

  const status = err?.statusCode || err?.status || 500;
  return res.status(status).json({
    success: false,
    code: err?.code || 'INTERNAL_ERROR',
    message: NODE_ENV === 'development'
      ? (err?.message || 'Internal error')
      : msg(req, 'Erreur interne.', 'Erè entèn.', 'Internal error.'),
    ...(NODE_ENV === 'development' && { stack: err?.stack }),
  });
};