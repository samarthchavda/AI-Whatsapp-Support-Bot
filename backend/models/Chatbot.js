const mongoose = require('mongoose');

/**
 * A merchant's WhatsApp chatbot for one connected number: keyword rules first,
 * then a fallback (AI answer, fixed message or hand over to Live Chat).
 * Merchants without a live chatbot keep the old AI reply flow unchanged.
 * Rules and allowed values: services/chatbot/rules.js
 */

const keywordRuleSchema = new mongoose.Schema({
  keywords: { type: [String], default: [] },          // lower-case words or phrases
  match: { type: String, enum: ['contains', 'exact'], default: 'contains' },
  replyType: {
    type: String,
    enum: ['text', 'buttons', 'template', 'order_status', 'ai', 'handover'],
    default: 'text'
  },
  message: { type: String, default: '', maxlength: 1024 },
  buttons: { type: [String], default: [] },           // up to 3 quick reply titles (WhatsApp limit)
  templateName: { type: String, default: '' },
  templateLanguage: { type: String, default: 'en_US' },
  enabled: { type: Boolean, default: true },
  usedCount: { type: Number, default: 0 },
  lastUsedAt: { type: Date, default: null }
}, { _id: true });

const chatbotSchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true, index: true },
  phoneNumberId: { type: String, default: '' },        // the WhatsApp number it replies on
  name: { type: String, default: 'Store assistant', trim: true, maxlength: 80 },
  status: { type: String, enum: ['draft', 'live', 'paused'], default: 'draft' },
  liveSince: { type: Date, default: null },
  languages: { type: [String], default: ['English'] },
  tone: { type: String, enum: ['friendly', 'professional', 'short'], default: 'friendly' },
  about: { type: String, default: '', maxlength: 2000 },   // "About your business" for AI answers
  sources: {
    products: { type: Boolean, default: true },        // store products & order status
    websiteUrl: { type: String, default: '' },
    websiteKnowledgeBaseId: { type: mongoose.Schema.Types.ObjectId, ref: 'KnowledgeBase', default: null },
    websiteScannedAt: { type: Date, default: null }
  },
  rules: { type: [keywordRuleSchema], default: [] },
  fallback: {
    mode: { type: String, enum: ['ai', 'fixed', 'handover'], default: 'ai' },
    fixedMessage: { type: String, default: 'Thanks for your message! Our team will reply soon.', maxlength: 1024 }
  },
  handover: {
    onRequest: { type: Boolean, default: true },       // "agent", "human" ... hand over
    onUnsure: { type: Boolean, default: true },        // AI could not answer from your knowledge
    afterMisses: { type: Number, default: 3, min: 0, max: 10 }, // unmatched messages in a row (0 = off)
    message: { type: String, default: 'Connecting you to our team. Someone will reply here shortly.', maxlength: 1024 }
  },
  workingHours: {
    enabled: { type: Boolean, default: false },
    start: { type: String, default: '10:00' },
    end: { type: String, default: '19:00' },
    days: { type: [Number], default: [1, 2, 3, 4, 5, 6] }, // 0 = Sunday
    timezone: { type: String, default: 'Asia/Kolkata' },
    outsideMessage: { type: String, default: 'Our team is offline right now. We will reply when we are back.', maxlength: 1024 }
  }
}, { timestamps: true });

chatbotSchema.index({ adminId: 1, phoneNumberId: 1 }, { unique: true });
chatbotSchema.index({ adminId: 1, status: 1 });

module.exports = mongoose.model('Chatbot', chatbotSchema);
