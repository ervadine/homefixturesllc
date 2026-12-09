const mongoose = require('mongoose');

// Reusable sub-schema for any single image in Cloudinary
const imageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
    alt: { type: String } // optional alt text for SEO/accessibility
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String, required: true },
    shortDescription: { type: String },

    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true
    },
    brand: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Brand'
    },

    // Gallery images (Cloudinary)
    images: [imageSchema],

    // Main thumbnail (Cloudinary)
    thumbnail: {
      url: { type: String },
      publicId: { type: String }
    },

    // Flexible specs — cover all 5 product types
    specifications: {
      material: String,
      color: String,
      finish: String,
      dimensions: {
        width: Number,
        height: Number,
        depth: Number,
        unit: { type: String, default: 'inch' }
      },
      weight: Number,

      // Vanity specific
      numberOfSinks: Number,
      cabinetMaterial: String,

      // Tile specific
      tileSize: String,
      tileType: String,

      // Countertop specific
      countertopMaterial: String,
      thickness: Number,

      // Sink specific
      sinkType: String,
      sinkShape: String,

      // Kitchen cabinet specific
      cabinetStyle: String,
      numberOfDoors: Number,
      numberOfDrawers: Number
    },

    // Inventory
    stock: { type: Number, default: 0 },
    inStock: { type: Boolean, default: true },
    sku: { type: String, unique: true, sparse: true },

    // Features & tags
    features: [{ type: String }],
    tags: [{ type: String }],

    // Status
    isActive: { type: Boolean, default: true },
    isFeatured: { type: Boolean, default: false },

    // SEO
    metaTitle: String,
    metaDescription: String,

    // Stats
    views: { type: Number, default: 0 },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

// Text index for search
productSchema.index({ name: 'text', description: 'text', tags: 'text' });

module.exports = mongoose.model('Product', productSchema);