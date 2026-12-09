// utils/tokens.js
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

class TokenService {
  static ACCESS_SECRET  = process.env.JWT_SECRET_KEY;
  static REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;
  static ACCESS_EXP     = process.env.JWT_TOKEN_EXP   || '30d';
  static REFRESH_EXP    = process.env.JWT_REFRESH_EXP || '90d';

  static _assertSecrets() {
    if (!TokenService.ACCESS_SECRET || !TokenService.REFRESH_SECRET) {
      throw new Error('JWT secrets are not configured');
    }
  }

  /**
   * Build the canonical actor payload used by every access token.
   * Works for Admin (and future User/Staff models via `model`).
   */
  static _actorClaims(actor) {
    return {
      sub:   String(actor._id || actor.id),
      id:    String(actor._id || actor.id),
      model: actor.model || 'Admin',
      role:  actor.role || 'admin',
      roles: Array.isArray(actor.roles) && actor.roles.length
        ? actor.roles
        : [actor.role || 'admin'],
      email: actor.email || null,
    };
  }

  static signAccess(actor) {
    TokenService._assertSecrets();
    return jwt.sign(
      TokenService._actorClaims(actor),
      TokenService.ACCESS_SECRET,
      { expiresIn: TokenService.ACCESS_EXP }
    );
  }

  static signRefresh(actor) {
    TokenService._assertSecrets();
    return jwt.sign(
      {
        sub:   String(actor._id || actor.id),
        id:    String(actor._id || actor.id),
        model: actor.model || 'Admin',
        type:  'refresh',
      },
      TokenService.REFRESH_SECRET,
      { expiresIn: TokenService.REFRESH_EXP }
    );
  }

  static signTokens(actor) {
    return {
      accessToken:  TokenService.signAccess(actor),
      refreshToken: TokenService.signRefresh(actor),
      expiresIn:    TokenService.ACCESS_EXP,
      tokenType:    'Bearer',
    };
  }

  static verifyAccess(token) {
    TokenService._assertSecrets();
    return jwt.verify(token, TokenService.ACCESS_SECRET);
  }

  static verifyRefresh(token) {
    TokenService._assertSecrets();
    return jwt.verify(token, TokenService.REFRESH_SECRET);
  }

  /* ── Opaque token helpers (refresh rotation, email verify, reset pwd) ── */
  static generateRawToken(bytes = 32) {
    return crypto.randomBytes(bytes).toString('hex');
  }

  static hashToken(raw) {
    return crypto.createHash('sha256').update(raw).digest('hex');
  }

  static tokensMatch(raw, hashed) {
    if (!raw || !hashed) return false;
    const a = Buffer.from(TokenService.hashToken(raw));
    const b = Buffer.from(hashed);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  static generateNumericOTP(length = 6) {
    let otp = '';
    for (let i = 0; i < length; i++) otp += crypto.randomInt(0, 10).toString();
    return otp;
  }
}

module.exports = TokenService;