const mongoose = require('mongoose');

/**
 * A merchant's WhatsApp automation: "when <trigger> (and <conditions>), send
 * <template> after <wait>, then the next step ...", with sending rules.
 * Catalog of allowed values: services/automation/catalog.js
 */

const conditionSchema = new mongoose.Schema({
  field: { type: String, required: true },     // e.g. order_total, payment_method
  operator: { type: String, required: true },  // e.g. eq, neq, gt, gte, lt, lte, contains
  value: { type: mongoose.Schema.Types.Mixed }
}, { _id: false });

const variableSchema = new mongoose.Schema({
  slot: { type: String, required: true },      // "1" for {{1}}, "2" for {{2}} ...
  source: { type: String, required: true },    // e.g. customer_first_name, order_number
  fallback: { type: String, default: '' }      // used when the source is empty
}, { _id: false });

const buttonActionSchema = new mongoose.Schema({
  index: { type: Number, required: true },     // 0-based quick reply button index
  action: { type: String, default: 'none' }    // none | open_live_chat | mark_confirmed | mark_cancel_requested
}, { _id: false });

const stepSchema = new mongoose.Schema({
  delayMinutes: { type: Number, default: 0, min: 0, max: 60 * 24 * 30 },
  templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'Template', default: null },
  templateName: { type: String, default: '' },
  templateLanguage: { type: String, default: 'en_US' },
  templateCategory: { type: String, default: '' },
  headerMediaUrl: { type: String, default: '' }, // for templates with an image/video/document header
  variables: { type: [variableSchema], default: [] },
  buttonActions: { type: [buttonActionSchema], default: [] }
}, { _id: true });

const automationSchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', maxlength: 300 },
  presetKey: { type: String, default: null },
  status: { type: String, enum: ['draft', 'active', 'paused'], default: 'draft', index: true },
  trigger: {
    event: { type: String, required: true },   // order_created, order_paid, order_fulfilled, order_delivered, order_cancelled, cart_abandoned
    platform: { type: String, enum: ['any', 'shopify', 'woocommerce'], default: 'any' }
  },
  conditions: { type: [conditionSchema], default: [] },
  steps: { type: [stepSchema], default: [] },
  rules: {
    stopOnOrder: { type: Boolean, default: true },
    quietHours: {
      enabled: { type: Boolean, default: false },
      start: { type: String, default: '21:00' }, // HH:mm, merchant local time
      end: { type: String, default: '09:00' },
      timezone: { type: String, default: 'Asia/Kolkata' }
    },
    frequencyCapDays: { type: Number, default: 0, min: 0, max: 365 }, // 0 = no cap
    minCartValue: { type: Number, default: 0, min: 0 }
  },
  phonePriority: {
    type: [String],
    default: ['shipping', 'billing', 'customer']
  },
  activatedAt: { type: Date, default: null },
  deletedAt: { type: Date, default: null, index: true }
}, { timestamps: true });

automationSchema.index({ adminId: 1, 'trigger.event': 1, status: 1 });

module.exports = mongoose.model('Automation', automationSchema);
