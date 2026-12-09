const mongoose = require('mongoose');

// Cloudinary image sub-schema (reused everywhere)
const imageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
    alt: { type: String },
  },
  { _id: false }
);

const gallerySchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String },

    // Which product category this project belongs to (Vanities, Tiles, etc.)
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },

    // Optional: link to specific product(s) used in the project
    products: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],

    // Project meta
    location: { type: String },       // e.g. "Los Angeles, CA"
    projectType: {
      type: String,
      enum: ['Residential', 'Commercial', 'Renovation', 'New Construction'],
    },
    completionDate: { type: Date },

    // Cover image (Cloudinary)
    coverImage: {
      url: { type: String, required: true },
      publicId: { type: String, required: true },
    },

    // Gallery images (Cloudinary) — used for the slider/lightbox
    images: [imageSchema],

    // Publication
    isActive: { type: Boolean, default: true },
    isFeatured: { type: Boolean, default: false },
    displayOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

gallerySchema.index({ title: 'text', description: 'text', location: 'text' });

module.exports = mongoose.model('Gallery', gallerySchema);