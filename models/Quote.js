const mongoose = require('mongoose');

// Reusable attachment sub-schema (Cloudinary)
const attachmentSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
    originalName: { type: String },
    fileType: { type: String } // e.g., 'image/png', 'application/pdf'
  },
  { _id: false }
);

const quoteSchema = new mongoose.Schema(
  {
    // Guest customer info (no user accounts)
    name: { type: String, required: true },
    email: { type: String, required: true, lowercase: true },
    phone: { type: String, required: true },

    address: {
      street: String,
      city: String,
      state: String,
      zipCode: String,
      country: String
    },

    // Requested products
    items: [
      {
        product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
        productName: String,
        quantity: { type: Number, default: 1 },
        notes: String
      }
    ],

    // Project details
    projectType: {
      type: String,
      enum: ['Residential', 'Commercial', 'Renovation', 'New Construction']
    },
    projectDescription: String,
    budget: { min: Number, max: Number },
    timeline: String,

    // Status
    status: {
      type: String,
      enum: ['pending', 'reviewing', 'quoted', 'accepted', 'rejected', 'completed'],
      default: 'pending'
    },

    // Admin response
    quotedPrice: Number,
    adminResponse: String,
    respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    respondedAt: Date,

    // Uploaded plans/photos (Cloudinary)
    attachments: [attachmentSchema],

    // Auto-generated reference
    referenceNumber: { type: String, unique: true }
  },
  { timestamps: true }
);

// Auto-generate reference number
quoteSchema.pre('save', function (next) {
  if (!this.referenceNumber) {
    this.referenceNumber =
      'QT-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
  }
  next();
});

module.exports = mongoose.model('Quote', quoteSchema);