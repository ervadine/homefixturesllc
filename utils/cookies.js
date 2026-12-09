// utils/cookies.js
class CookieService {
  static isProd = process.env.NODE_ENV === 'production';

  static baseOptions() {
    return {
      httpOnly: true,
      secure: CookieService.isProd,
      sameSite: CookieService.isProd ? 'strict' : 'lax',
      path: '/',
    };
  }

  static setAccessCookie(res, token) {
    res.cookie('accessToken', token, {
      ...CookieService.baseOptions(),
      maxAge: 1000 * 60 * 60 * 24 * 30,
    });
  }

  static setRefreshCookie(res, token, remember = false) {
    res.cookie('refreshToken', token, {
      ...CookieService.baseOptions(),
      maxAge: remember ? 1000 * 60 * 60 * 24 * 90 : undefined,
    });
  }

  static clearAuthCookies(res) {
    res.clearCookie('accessToken',  CookieService.baseOptions());
    res.clearCookie('refreshToken', CookieService.baseOptions());
  }
}

module.exports = CookieService;