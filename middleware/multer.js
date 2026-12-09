// middleware/multer.js
'use strict';

const multer = require('multer');

const ALLOWED_IMAGE = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/svg+xml',   // 👈 added
];
const ALLOWED_QUOTE = [
  ...ALLOWED_IMAGE,
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;   // 8 MB
const MAX_QUOTE_BYTES = 20 * 1024 * 1024;  // 20 MB

function makeFilter(allowed, label) {
  return (req, file, cb) => {
    if (allowed.includes(file.mimetype)) return cb(null, true);
    const err = new Error(`Unsupported ${label} file type: ${file.mimetype}`);
    err.statusCode = 400;
    err.code = 'UNSUPPORTED_FILE_TYPE';
    return cb(err);
  };
}

// In-memory — streams go straight to Cloudinary via middleware/cloudinary-upload.js
const memStorage = multer.memoryStorage();

const imageUploader = multer({
  storage: memStorage,
  limits: { fileSize: MAX_IMAGE_BYTES, files: 20 },
  fileFilter: makeFilter(ALLOWED_IMAGE, 'image'),
});

const quoteUploader = multer({
  storage: memStorage,
  limits: { fileSize: MAX_QUOTE_BYTES, files: 10 },
  fileFilter: makeFilter(ALLOWED_QUOTE, 'attachment'),
});

const productImageUpload = imageUploader.fields([
  { name: 'thumbnail', maxCount: 1 },
  { name: 'images',    maxCount: 20 },
]);

const galleryImageUpload = imageUploader.fields([
  { name: 'coverImage', maxCount: 1 },
  { name: 'images',     maxCount: 30 },
]);

module.exports = {
  // Generic
  uploadSingleImage:     imageUploader.single('file'),
  uploadMultipleImages:  imageUploader.array('files', 20),

  // Single-field uploaders
  uploadBrandLogo:       imageUploader.single('logo'),
  uploadCategoryImg:     imageUploader.single('image'),
  uploadProductThumb:    imageUploader.single('thumbnail'),
  uploadProductGallery:  imageUploader.array('images', 20),
  uploadGalleryCover:    imageUploader.single('coverImage'),
  uploadGalleryImages:   imageUploader.array('images', 30),
  uploadHeroImage:       imageUploader.single('image'),
  uploadAdminLogo:       imageUploader.single('companyLogo'),   // ← NEW
  uploadQuoteAttachments: quoteUploader.array('attachments', 10),

  // Required by product & gallery routes
  productImageUpload,
  galleryImageUpload,
};