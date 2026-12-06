const mongoose = require('mongoose');

const conversationSchema = new mongoose.Schema({
  admin: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    required: true,
    index: true
  },
  customerPhone: {
    type: String,
    required: true,
    index: true
  },
  customerName: {
    type: String,
    required: true
  },
  channelPhoneNumberId: { type: String, default: null },
  syncedFromWhatsAppApp: { type: Boolean, default: false },
  messages: [{
    role: {
      type: String,
      enum: ['user', 'assistant', 'system'],
      required: true
    },
    content: {
      type: String,
      required: false,
      default: ''
    },
    media: {
      id: String,
      type: String,
      mimeType: String,
      filename: String,
      caption: String
    },
    translation: {
      type: String,
      default: null
    },
    detectedLanguage: {
      type: String,
      default: null
    },
    timestamp: {
      type: Date,
      default: Date.now
    },
    intent: {
      type: String,
      enum: ['order_status', 'cancel_order', 'return_policy', 'refund_request', 'complaint', 'general_inquiry', 'new_order_inquiry', 'store_faqs', 'faq_shipping', 'faq_returns', 'faq_payments', 'faq_products', 'faq_products_all', 'faq_offers', 'agent_handoff', 'other'],
      default: 'other'
    },
    messageId: {
      type: String
    },
    status: {
      type: String,
      enum: ['sent', 'delivered', 'read', 'failed'],
      default: 'sent'
    },
    reactions: [{
      emoji: { type: String, required: true },
      from: { type: String, default: '' },
      role: { type: String, enum: ['user', 'system', 'assistant'], default: 'user' },
      timestamp: { type: Date, default: Date.now }
    }]
  }],
  status: {
    type: String,
    enum: ['active', 'resolved', 'escalated', 'closed'],
    default: 'active'
  },
  escalated: {
    type: Boolean,
    default: false
  },
  botPaused: {
    type: Boolean,
    default: false
  },
  // Chatbot: unmatched messages in a row (for "customer seems stuck" handover)
  chatbotMisses: {
    type: Number,
    default: 0
  },
  suggestedReply: {
    type: String,
    default: null
  },
  escalationReason: {
    type: String,
    enum: [null, 'refund_request', 'complaint', 'high_priority', 'unresolved', 'customer_request', 'user_requested', 'system_error', 'unsupported_action_crm_connect', 'other'],
    default: null
  },
  escalatedAt: {
    type: Date
  },
  resolvedAt: {
    type: Date
  },
  satisfaction: {
    type: Number,
    min: 1,
    max: 5
  },
  tags: [String],
  relatedOrderIds: [String],
  preferredLanguage: {
    type: String,
    default: 'English'
  },
  hasProductInquiry: {
    type: Boolean,
    default: false,
    index: true
  },
  inquiredProductName: {
    type: String,
    default: null
  },
  productInquiryAt: {
    type: Date,
    default: null,
    index: true
  },
  followUpSent: {
    type: Boolean,
    default: false,
    index: true
  },
  followUpSentAt: {
    type: Date,
    default: null
  },
  isSuperAdminChat: {
    type: Boolean,
    default: false,
    index: true
  },
  metadata: {
    aiModel: String,
    totalTokens: Number,
    responseTime: Number
  }
}, { 
  timestamps: true 
});

// Index for faster queries
conversationSchema.index({ admin: 1, customerPhone: 1, createdAt: -1 });
conversationSchema.index({ admin: 1, status: 1 });
conversationSchema.index({ admin: 1, escalated: 1 });
conversationSchema.index({ admin: 1, updatedAt: -1 });
conversationSchema.index({ customerPhone: 1, createdAt: -1 });
conversationSchema.index({ status: 1 });
conversationSchema.index({ escalated: 1 });

module.exports = mongoose.model('Conversation', conversationSchema);
