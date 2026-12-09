const mongoose = require('mongoose');

const categorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      enum: ['Vanities', 'Tiles', 'Countertops', 'Sinks', 'Kitchen Cabinets']
    },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String },

    // Category banner/image (Cloudinary)
    image: {
      url: { type: String },
      publicId: { type: String }
    },

    isActive: { type: Boolean, default: true },
    displayOrder: { type: Number, default: 0 },
    metaTitle: { type: String },
    metaDescription: { type: String }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Category', categorySchema);