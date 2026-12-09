// services/upload/UploadService.js
'use strict';

const CF = require('../../middleware/cloudinary-upload');
const HttpError = require('../../middleware/HttpError');
const logger = require('../../config/logger.config');

class UploadService {
  /* ── Single ─────────────────────────────────────── */
  static async uploadOne(file, kind, req, overrides = {}) {
    if (!file) throw new HttpError('File required.', 400, { code: 'FILE_REQUIRED' });
    try {
      return await CF.uploadSingle(file, kind, req, overrides);
    } catch (err) {
      logger.error('[upload] single failed', { kind, message: err.message });
      throw new HttpError('Upload failed.', 502, { code: 'UPLOAD_FAILED' });
    }
  }

  /* ── Many ───────────────────────────────────────── */
  static async uploadMany(files, kind, req, overrides = {}) {
    const arr = (files || []).filter(Boolean);
    if (!arr.length) return [];
    try {
      return await CF.uploadMany(arr, kind, req, overrides);
    } catch (err) {
      logger.error('[upload] many failed', { kind, message: err.message });
      throw new HttpError('Upload failed.', 502, { code: 'UPLOAD_FAILED' });
    }
  }

  /* ── Delete one / many ──────────────────────────── */
  static async deleteOne(asset, resourceType = 'image') {
    const id = typeof asset === 'string' ? asset : asset?.publicId;
    if (!id) return null;
    try { return await CF.deleteSingleFromCloudinary(id, resourceType); }
    catch (err) {
      logger.warn('[upload] delete failed', { publicId: id, message: err.message });
      return null;
    }
  }

  static async deleteMany(assets, resourceType = 'image') {
    if (!Array.isArray(assets) || !assets.length) return [];
    try { return await CF.deleteAssets(assets, resourceType); }
    catch (err) {
      logger.warn('[upload] bulk delete failed', { message: err.message });
      return [];
    }
  }

  /* ── Replace (update flow) ──────────────────────── */
  static async replace(oldAsset, newFile, kind, req, overrides = {}) {
    if (!newFile) return oldAsset;
    const uploaded = await UploadService.uploadOne(newFile, kind, req, overrides);
    if (oldAsset?.publicId && uploaded?.publicId) {
      await UploadService.deleteOne(oldAsset, oldAsset.resourceType || 'image');
    }
    return uploaded;
  }

  /* ── Diff helper (for gallery replaces) ─────────── */
  static diffForDeletion(oldAssets = [], newAssets = []) {
    const keep = new Set(newAssets.map((a) => a?.publicId).filter(Boolean));
    return oldAssets.filter((a) => a?.publicId && !keep.has(a.publicId));
  }
}

module.exports = UploadService;