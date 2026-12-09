// models/HeroSlide.js
const mongoose = require('mongoose');

const { Schema, model } = mongoose;

const heroSlideSchema = new Schema(
  {
    title:    { type: String, required: true, trim: true },
    subtitle: { type: String, trim: true, default: '' },

    image: {
      url:      { type: String, required: true }, // Cloudinary secure_url
      publicId: { type: String, required: true }, // Cloudinary public_id (for deletion)
    },

    ctaLabel: { type: String, trim: true, default: '' },
    ctaLink:  { type: String, trim: true, default: '' },

    isActive:     { type: Boolean, default: true },
    displayOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = model('HeroSlide', heroSlideSchema);