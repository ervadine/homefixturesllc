const mongoose = require('mongoose');

const brandSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },

    // Supplier logo (Cloudinary) — auto-slides in footer
    logo: {
      url: { type: String, required: true },
      publicId: { type: String, required: true }
    },

    website: { type: String },
    description: { type: String },
    isActive: { type: Boolean, default: true },
    displayOrder: { type: Number, default: 0 },

    // Controls whether the logo appears in the footer auto-slide
    showInFooter: { type: Boolean, default: true }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Brand', brandSchema);