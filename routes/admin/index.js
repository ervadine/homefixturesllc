// routes/admin/index.js
'use strict';

const express         = require('express');
const AuthGuard       = require('../../middleware/auth');
const AdminController = require('../../controllers/AdminController');
const { uploadAdminLogo } = require('../../middleware/multer');

const router = express.Router();

/* ─────────────────────────────────────────────────────────
 * AUTH — PUBLIC
 * ───────────────────────────────────────────────────────── */
const authPublic = express.Router();
authPublic.post('/register',        AdminController.register);
authPublic.post('/login',           AdminController.login);
authPublic.post('/forgot-password', AdminController.forgotPassword);
authPublic.post('/reset-password',  AdminController.resetPassword);





authPublic.post('/refresh',
  AuthGuard.verifyRefreshToken(),
  AdminController.refresh
);
router.use('/auth', authPublic);

/* ─────────────────────────────────────────────────────────
 * AUTH — PRIVATE (self-service)
 *
 *   PATCH /auth/profile       → text fields only (name, email,
 *                                phone, companyName, address)
 *                                Accepts application/json OR
 *                                multipart/form-data (no file).
 *
 *   PATCH /auth/profile/logo  → companyLogo only.
 *                                Accepts:
 *                                  • multipart with `companyLogo` file
 *                                  • JSON  { "companyLogo": null } to remove
 *                                  • JSON  { "companyLogo": {url, publicId} }
 * ───────────────────────────────────────────────────────── */
const authPrivate = express.Router();
authPrivate.use(AuthGuard.authenticate());

authPrivate.get('/me',               AdminController.me);
authPrivate.get('/whoami',           AdminController.whoami);
authPrivate.post('/logout',          AdminController.logout);
authPrivate.post('/change-password', AdminController.changePassword);

authPrivate.patch('/profile',        AdminController.updateProfile);
authPrivate.patch('/profile/logo',
  uploadAdminLogo,
  AdminController.updateCompanyLogo
);

router.use('/auth', authPrivate);

/* ─────────────────────────────────────────────────────────
 * ADMINS — management (superadmin / self)
 *
 *   GET    /admins                → list (superadmin)
 *   GET    /admins/:id            → view (self or superadmin)
 *   PATCH  /admins/:id            → update (superadmin, may include logo file)
 *   POST   /admins/:id/deactivate → superadmin
 *   POST   /admins/:id/reactivate → superadmin
 *   DELETE /admins/:id            → superadmin
 * ───────────────────────────────────────────────────────── */
const admins = express.Router();
admins.use(AuthGuard.authenticate());

admins.get('/',    AuthGuard.requireSuperAdmin(), AdminController.list);
admins.get('/:id', AuthGuard.requireSelf('id'),   AdminController.getById);

admins.patch(
  '/:id',
  AuthGuard.requireSuperAdmin(),
  uploadAdminLogo,
  AdminController.updateById
);

admins.post('/:id/deactivate', AuthGuard.requireSuperAdmin(), AdminController.deactivate);
admins.post('/:id/reactivate', AuthGuard.requireSuperAdmin(), AdminController.reactivate);
admins.delete('/:id',          AuthGuard.requireSuperAdmin(), AdminController.deleteById);

router.use('/admins', admins);

/* ─────────────────────────────────────────────────────────
 * Domain routers
 * ───────────────────────────────────────────────────────── */
router.use('/categories', require('../category'));
router.use('/brands',     require('../brand'));
router.use('/products',   require('../product'));
router.use('/gallery',    require('../gallery'));
router.use('/hero',       require('../hero'));
router.use('/messages',   require('../message'));
router.use('/quote',      require('../quote'));

module.exports = router;