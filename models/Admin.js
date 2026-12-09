const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const adminSchema = new mongoose.Schema(
  {
    // Login credentials
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: 6 },
    phone: { type: String, required: true, trim: true },

    // Company / Business info
    companyName: { type: String, required: true, trim: true },

    // Company logo (Cloudinary)
    companyLogo: {
      url: { type: String },
      publicId: { type: String }
    },

    address: {
      street: { type: String, trim: true },
      city: { type: String, trim: true },
      state: { type: String, trim: true },
      zipCode: { type: String, trim: true },
      country: { type: String, trim: true, default: 'USA' }
    },

    // Role & status
    role: { type: String, default: 'admin', enum: ['admin', 'superadmin'] },
    isActive: { type: Boolean, default: true },
    lastLogin: { type: Date }
  },
  { timestamps: true }
);

// Hash password before saving
adminSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Compare password helper
adminSchema.methods.comparePassword = function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

// Virtual: full address string
adminSchema.virtual('fullAddress').get(function () {
  const a = this.address || {};
  return [a.street, a.city, a.state, a.zipCode, a.country]
    .filter(Boolean)
    .join(', ');
});

module.exports = mongoose.model('Admin', adminSchema);