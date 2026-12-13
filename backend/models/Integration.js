const mongoose = require('mongoose');
const crypto = require('crypto');

const integrationSchema = new mongoose.Schema({
  adminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    required: true
  },
  platform: {
    type: String,
    enum: ['shopify', 'woocommerce', 'custom'],
    required: true
  },
  storeUrl: {
    type: String,
    required: true
  },
  apiKey: {
    type: String,
    required() { return !this.shopifyClientCredentials; }
  },
  shopifyClientCredentials: String,
  catalogSyncUntil: Date,
  webhookSecret: {
    type: String,
    required: true,
    unique: true,
    default: () => crypto.randomBytes(32).toString('hex')
  },
  isActive: {
    type: Boolean,
    default: true
  },
  lastSyncedAt: {
    type: Date
  },
  // Last time the store called this integration's webhook URL (shows the webhook works)
  lastWebhookAt: {
    type: Date,
    default: null
  },
  lastWebhookTopic: {
    type: String,
    default: null
  },
  metadata: {
    storeName: String,
    storeEmail: String,
    totalOrdersSynced: {
      type: Number,
      default: 0
    }
  }
}, {
  timestamps: true
});

// Index for faster lookups
integrationSchema.index({ adminId: 1, platform: 1 });
integrationSchema.index({ webhookSecret: 1 });

// Generate webhook URL
integrationSchema.methods.getWebhookUrl = function(req) {
  let baseUrl = process.env.BACKEND_URL;
  if (!baseUrl && req && req.headers && req.headers.host) {
    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    baseUrl = `${protocol}://${req.headers.host}`;
  }
  if (!baseUrl) {
    baseUrl = 'http://localhost:5001';
  }
  return `${baseUrl}/api/webhooks/${this.platform}/${this.webhookSecret}`;
};

// Verify webhook secret
integrationSchema.statics.verifyWebhookSecret = async function(platform, secret) {
  return await this.findOne({ platform, webhookSecret: secret, isActive: true });
};

module.exports = mongoose.model('Integration', integrationSchema);
