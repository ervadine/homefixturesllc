// models/Message.js
const mongoose = require('mongoose');

const replySchema = new mongoose.Schema(
  {
    body: { type: String, required: true, trim: true, maxlength: 10000 },
    admin: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
    sentAt: { type: Date, default: Date.now },
    // Optional: track delivery (email sent, failed, etc.)
    deliveryStatus: {
      type: String,
      enum: ['pending', 'sent', 'failed'],
      default: 'pending',
    },
    deliveryError: String,
  },
  { _id: true }
);

const messageSchema = new mongoose.Schema(
  {
    // Sender
    name:  { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    subject: { type: String, required: true, trim: true, maxlength: 300 },
    message: { type: String, required: true, trim: true, maxlength: 20000 },

    // Optional product reference
    relatedProduct: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },

    // Status
    status: {
      type: String,
      enum: ['unread', 'read', 'replied', 'archived'],
      default: 'unread',
      index: true,
    },

    // Threaded replies (ordered oldest → newest)
    replies: { type: [replySchema], default: [] },

    // Legacy single-reply fields — kept for backward compat,
    // always updated to mirror the LATEST reply.
    reply:     String,
    repliedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    repliedAt: Date,

    // Audit
    ipAddress: String,
    readAt:    Date,
    archivedAt: Date,
  },
  { timestamps: true }
);

messageSchema.index({ createdAt: -1 });
messageSchema.index({ status: 1, createdAt: -1 });
messageSchema.index({ email: 1 });

/** Convenience getter used by controllers. */
messageSchema.virtual('latestReply').get(function () {
  return this.replies?.length
    ? this.replies[this.replies.length - 1]
    : null;
});

/** Mark the message as read (idempotent). */
messageSchema.methods.markRead = function () {
  if (this.status === 'unread') {
    this.status = 'read';
    this.readAt = new Date();
  }
  return this;
};

module.exports = mongoose.model('Message', messageSchema);