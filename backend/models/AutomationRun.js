const mongoose = require('mongoose');

/**
 * One automation run for one customer and one trigger occurrence
 * (e.g. "Cart reminder" for checkout 123). The worker sends each step when
 * nextRunAt is due.
 */
const automationRunSchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true, index: true },
  automationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Automation', required: true, index: true },
  triggerEvent: { type: String, required: true },
  subject: {
    type: { type: String, enum: ['order', 'cart', 'test'], required: true },
    id: { type: mongoose.Schema.Types.ObjectId, default: null },  // Order or AbandonedCart _id
    externalId: { type: String, default: null }                   // Shopify / Woo id, cart token
  },
  customerPhone: { type: String, default: null, index: true },
  // Last 10 digits, so "+91 98765 43210" and "919876543210" match the same customer
  phoneKey: { type: String, default: null },
  customerName: { type: String, default: '' },
  // Extra event details not stored on the order (e.g. payment method)
  context: { type: mongoose.Schema.Types.Mixed, default: {} },
  currentStep: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['scheduled', 'processing', 'completed', 'stopped', 'skipped', 'failed'],
    default: 'scheduled',
    index: true
  },
  stopReason: { type: String, default: null },
  nextRunAt: { type: Date, default: null },
  lockedAt: { type: Date, default: null },
  // automationId + event + subject id: the same order never starts the same automation twice
  idempotencyKey: { type: String, required: true }
}, { timestamps: true });

automationRunSchema.index({ idempotencyKey: 1 }, { unique: true });
automationRunSchema.index({ status: 1, nextRunAt: 1 });
automationRunSchema.index({ adminId: 1, automationId: 1, customerPhone: 1, createdAt: -1 });
automationRunSchema.index({ adminId: 1, phoneKey: 1, status: 1 });

module.exports = mongoose.model('AutomationRun', automationRunSchema);
