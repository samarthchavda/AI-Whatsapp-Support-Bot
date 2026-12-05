const mongoose = require('mongoose');

/**
 * One WhatsApp message an automation sent (or skipped). Feeds the automation
 * report, funnel and message log.
 */
const automationMessageSchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true, index: true },
  automationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Automation', required: true, index: true },
  runId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationRun', default: null, index: true },
  stepIndex: { type: Number, default: 0 },
  isTest: { type: Boolean, default: false },
  customerPhone: { type: String, default: null },
  customerName: { type: String, default: '' },
  templateName: { type: String, default: '' },
  templateLanguage: { type: String, default: '' },
  parameters: { type: [String], default: [] },
  waMessageId: { type: String, default: null },
  status: {
    type: String,
    enum: ['sent', 'delivered', 'read', 'failed', 'skipped'],
    default: 'sent',
    index: true
  },
  reason: { type: String, default: null },  // why it failed or was skipped
  result: {
    type: String,
    enum: [null, 'recovered', 'clicked', 'confirmed', 'cancel_requested', 'replied'],
    default: null
  },
  resultOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
  resultOrderNumber: { type: String, default: null },
  resultValue: { type: Number, default: 0 },
  sentAt: { type: Date, default: null },
  deliveredAt: { type: Date, default: null },
  readAt: { type: Date, default: null },
  failedAt: { type: Date, default: null }
}, { timestamps: true });

automationMessageSchema.index({ waMessageId: 1 }, { sparse: true });
automationMessageSchema.index({ automationId: 1, createdAt: -1 });

module.exports = mongoose.model('AutomationMessage', automationMessageSchema);
