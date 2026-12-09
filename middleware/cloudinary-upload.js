// middleware/cloudinary-upload.js
// Low-level Cloudinary helpers. NO service-level imports here.
'use strict';

const { v2: cloudinary } = require('cloudinary');
const streamifier = require('streamifier');
const crypto = require('crypto');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure:     true,
});

/* ─────────────────────────────────────────────────────────────
 * Canonical folder registry — maps 1:1 to your schemas
 * ───────────────────────────────────────────────────────────── */
const FOLDERS = Object.freeze({
  BRAND_LOGO:        'homefixtures/brands',
  CATEGORY_IMAGE:    'homefixtures/categories',
  PRODUCT_THUMBNAIL: 'homefixtures/products/thumbnails',
  PRODUCT_GALLERY:   'homefixtures/products/gallery',
  GALLERY_COVER:     'homefixtures/gallery/covers',
  GALLERY_IMAGES:    'homefixtures/gallery/images',
  HERO_IMAGE:        'homefixtures/hero',
  QUOTE_ATTACHMENT:  'homefixtures/quotes/attachments',
  ADMIN_AVATAR:      'homefixtures/admin-avatar',

  // Legacy / compat aliases (old callers still work)
  SITE_BRANDING:   'homefixtures/brands',
  SITE_HERO:       'homefixtures/hero',
  SITE_GALLERY:    'homefixtures/gallery/images',
  SITE_PROJECTS:   'homefixtures/gallery/images',
  SITE_RESUME:     'homefixtures/quotes/attachments',
  PORTFOLIO_AVATAR:'homefixtures/admin-avatar',
  PORTFOLIO_COVER: 'homefixtures/gallery/covers',
  PORTFOLIO_RESUME:'homefixtures/quotes/attachments',
  CONTACT_ATTACH:  'homefixtures/quotes/attachments',
});

/* ─────────────────────────────────────────────────────────────
 * Resource-type inference
 * ───────────────────────────────────────────────────────────── */
function inferResourceType(mimetype) {
  const m = String(mimetype || '').toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  return 'raw'; // pdf, docx, zip, etc.
}

/* ─────────────────────────────────────────────────────────────
 * Deterministic public-id builder
 * ───────────────────────────────────────────────────────────── */
function sanitizeSegment(s) {
  return String(s || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-z0-9-_]/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
    .slice(0, 60) || 'asset';
}

function publicIdFor(kind, req, file) {
  const stamp  = Date.now();
  const rand   = crypto.randomBytes(4).toString('hex');
  const base   = sanitizeSegment(file?.originalname || 'file');
  const owner  = req?.userId || req?.user?.id || req?.user?._id || 'guest';
  const folder = FOLDERS[kind] || 'homefixtures/misc';

  // Layout: <folder>/<owner>/<base>-<stamp>-<rand>
  return `${folder}/${owner}/${base}-${stamp}-${rand}`;
}

/* ─────────────────────────────────────────────────────────────
 * Build upload params for a given asset kind
 * ───────────────────────────────────────────────────────────── */
function buildParamsFor(kind, req, file, overrides = {}) {
  const resourceType = overrides.resource_type
    || (kind === 'QUOTE_ATTACHMENT' ? inferResourceType(file?.mimetype) : 'image');

  return {
    folder:          FOLDERS[kind],
    public_id:       overrides.public_id || publicIdFor(kind, req, file),
    resource_type:   resourceType,
    overwrite:       true,
    unique_filename: false,
    use_filename:    false,
    ...overrides,
  };
}

/* ─────────────────────────────────────────────────────────────
 * Core upload (unchanged signature, kept for compat)
 * ───────────────────────────────────────────────────────────── */
function uploadBufferToStorage(file, storageLike, { req } = {}) {
  if (!file?.buffer) {
    return Promise.reject(new Error('uploadBufferToStorage: file.buffer missing'));
  }
  const params = storageLike?.params || {};
  const {
    folder,
    resource_type = 'image',
    tags = [],
    type = 'upload',
    public_id,
    transformation,
    overwrite = true,
  } = params;

  const uploadOptions = { folder, resource_type, tags, type, overwrite };
  if (public_id)      uploadOptions.public_id = public_id;
  if (transformation) uploadOptions.transformation = transformation;

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      uploadOptions,
      (err, result) => (err ? reject(err) : resolve(result)),
    );
    streamifier.createReadStream(file.buffer).pipe(stream);
  });
}

/* ─────────────────────────────────────────────────────────────
 * High-level uploaders — services call THESE
 * ───────────────────────────────────────────────────────────── */
async function uploadSingle(file, kind, req, overrides = {}) {
  if (!file) return null;
  const params  = buildParamsFor(kind, req, file, overrides);
  const result  = await uploadBufferToStorage(file, { params }, { req });
  return getUploadedFileDataSingle(result);
}

async function uploadMany(files, kind, req, overrides = {}) {
  const arr = Array.isArray(files) ? files : [];
  const out = [];
  for (const f of arr) {
    const data = await uploadSingle(f, kind, req, overrides);
    if (data) out.push(data);
  }
  return out;
}

/* ─────────────────────────────────────────────────────────────
 * Normalize Cloudinary response → schema-friendly asset
 * ───────────────────────────────────────────────────────────── */
function getUploadedFileDataSingle(file) {
  if (!file) return null;
  return {
    publicId:     file.public_id,
    url:          file.secure_url || file.url, // prefer https
    secureUrl:    file.secure_url,
    resourceType: file.resource_type,
    format:       file.format,
    bytes:        file.bytes,
    width:        file.width,
    height:       file.height,
    folder:       file.folder,
    originalName: file.original_filename,
    uploadedAt:   file.created_at ? new Date(file.created_at) : new Date(),
  };
}

function getUploadedFileData(files) {
  return (files || []).map(getUploadedFileDataSingle).filter(Boolean);
}

/* ─────────────────────────────────────────────────────────────
 * Deletion — accepts your schema shape ({url, publicId})
 * ───────────────────────────────────────────────────────────── */
async function deleteSingleFromCloudinary(publicId, resourceType = 'image') {
  if (!publicId) return null;
  return cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
}

async function deleteFromCloudinary(assets, defaultType = 'image') {
  const results = [];
  for (const asset of assets || []) {
    const publicId     = typeof asset === 'string' ? asset : asset?.publicId;
    const resourceType = typeof asset === 'string'
      ? defaultType
      : (asset?.resourceType || defaultType);
    if (!publicId) continue;
    try {
      results.push(await deleteSingleFromCloudinary(publicId, resourceType));
    } catch (err) {
      results.push({ public_id: publicId, error: err.message });
    }
  }
  return results;
}

/* Alias matching your schema field name (`publicId`) */
const deleteAssets = deleteFromCloudinary;

/* Replace = upload new + delete old (used on updates) */
async function replaceAsset(oldAsset, newFile, kind, req, overrides = {}) {
  const uploaded = await uploadSingle(newFile, kind, req, overrides);
  if (oldAsset?.publicId && uploaded?.publicId) {
    await deleteSingleFromCloudinary(
      oldAsset.publicId,
      oldAsset.resourceType || 'image'
    ).catch(() => {});
  }
  return uploaded;
}

/* ─────────────────────────────────────────────────────────────
 * URL builders (unchanged + extras)
 * ───────────────────────────────────────────────────────────── */
function getOptimizedUrl(publicId, options = {}) {
  if (!publicId) return null;
  return cloudinary.url(publicId, {
    quality: 'auto', fetch_format: 'auto', secure: true, ...options,
  });
}

function getThumbnailUrl(publicId, options = {}) {
  if (!publicId) return null;
  return cloudinary.url(publicId, {
    width: 300, height: 300, crop: 'fill', gravity: 'auto',
    quality: 'auto', fetch_format: 'auto', secure: true, ...options,
  });
}

function getResponsiveUrls(publicId, type = 'image') {
  if (!publicId) return {};
  const widths = [320, 640, 960, 1280, 1600];
  const out = {};
  for (const w of widths) {
    out[w] = cloudinary.url(publicId, {
      width: w, crop: 'limit', quality: 'auto',
      fetch_format: 'auto', resource_type: type, secure: true,
    });
  }
  return out;
}

function getSignedUrl(publicId, options = {}) {
  if (!publicId) return null;
  return cloudinary.url(publicId, { sign_url: true, secure: true, ...options });
}

/* ─────────────────────────────────────────────────────────────
 * PDF helpers
 * ───────────────────────────────────────────────────────────── */
async function convertOfficeToPdf(publicId, opts = {}) {
  if (!publicId) return null;
  return cloudinary.uploader.explicit(publicId, {
    type: opts.type || 'upload',
    resource_type: opts.resourceType || 'image',
    eager: [{ format: 'pdf' }],
    ...opts.extra,
  });
}

async function ensurePdfDerivative(asset, opts = {}) {
  if (!asset?.publicId) return null;
  if ((asset.format || '').toLowerCase() === 'pdf') return asset;
  const result = await convertOfficeToPdf(asset.publicId, opts);
  return {
    ...asset,
    pdfUrl: result?.secure_url || result?.url || null,
    format: 'pdf',
  };
}

function getPdfPageThumbnail(publicId, page = 1, width = 400) {
  if (!publicId) return null;
  return cloudinary.url(publicId, {
    resource_type: 'image', format: 'jpg',
    page, width, crop: 'fit', quality: 'auto', secure: true,
  });
}

async function getPdfPageCount(publicId) {
  if (!publicId) return 0;
  const info = await cloudinary.api.resource(publicId, { resource_type: 'image' });
  return info?.pages || 0;
}

function getCvPublicId(req, file) {
  return publicIdFor('QUOTE_ATTACHMENT', req, file);
}

/* ─────────────────────────────────────────────────────────────
 * Signed direct-upload (future browser → Cloudinary)
 * ───────────────────────────────────────────────────────────── */
function signUploadParams(params = {}) {
  const timestamp = Math.floor(Date.now() / 1000);
  const toSign = { ...params, timestamp };
  const signature = cloudinary.utils.api_sign_request(
    toSign,
    process.env.CLOUDINARY_API_SECRET
  );
  return { ...toSign, signature, api_key: process.env.CLOUDINARY_API_KEY };
}

function directUploadSignature(kind, req, extra = {}) {
  return signUploadParams({
    folder:    FOLDERS[kind] || 'homefixtures/misc',
    public_id: publicIdFor(kind, req, extra),
    ...extra.params,
  });
}

module.exports = {
  cloudinary,
  FOLDERS,
  // Upload
  uploadBufferToStorage,
  uploadSingle,
  uploadMany,
  buildParamsFor,
  publicIdFor,
  inferResourceType,
  getUploadedFileDataSingle,
  getUploadedFileData,
  // Delete / replace
  deleteFromCloudinary,
  deleteAssets,
  deleteSingleFromCloudinary,
  replaceAsset,
  // URLs
  getOptimizedUrl,
  getThumbnailUrl,
  getResponsiveUrls,
  getSignedUrl,
  // PDF
  convertOfficeToPdf,
  ensurePdfDerivative,
  getPdfPageThumbnail,
  getPdfPageCount,
  getCvPublicId,
  // Direct upload
  signUploadParams,
  directUploadSignature,
};