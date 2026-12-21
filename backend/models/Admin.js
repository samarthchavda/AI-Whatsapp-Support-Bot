const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { encrypt, decrypt } = require('../services/whatsappCredentialService');

const adminSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  password: {
    type: String,
    required: true
  },
  refreshTokens: [
    {
      sessionId: {
        type: String,
        required: true
      },
      hash: {
        type: String,
        required: true
      },
      previousHashes: [
        {
          type: String
        }
      ],
      createdAt: {
        type: Date,
        default: Date.now
      },
      lastActivity: {
        type: Date,
        default: Date.now
      },
      expiresAt: {
        type: Date,
        required: true,
        index: true
      },
      idleExpiresAt: {
        type: Date
      },
      userAgent: {
        type: String
      },
      ipAddress: {
        type: String
      }
    }
  ],
  name: {
    type: String,
    required: true
  },
  role: {
    type: String,
    enum: ['super_admin', 'admin', 'manager', 'agent'],
    default: 'admin'
  },
  isActive: {
    type: Boolean,
    default: true
  },
  // Kwickbot's own test workspaces: left out of merchant counts, revenue and payment flags
  isTestAccount: {
    type: Boolean,
    default: false
  },
  // When the trial follow-up email was last sent from the admin panel
  trialFollowUpSentAt: {
    type: Date,
    default: null
  },
  lastLogin: {
    type: Date
  },
  failedLoginAttempts: {
    type: Number,
    default: 0
  },
  lockedUntil: {
    type: Date,
    default: null
  },
  apiKey: {
    type: String,
    unique: true,
    sparse: true
  },
  developerWebhookUrl: {
    type: String,
    default: null,
    trim: true
  },
  developerWebhookSecret: {
    type: String,
    default: null
  },
  developerWebhookEvents: {
    type: [String],
    default: ['messages.received', 'messages.delivered', 'messages.read', 'messages.failed']
  },
  isDeveloperWebhookActive: {
    type: Boolean,
    default: true
  },
  // Subscription fields
  pricingPlanId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PricingPlan',
    default: null
  },
  subscriptionPlan: {
    type: String,
    default: 'starter'
  },
  billingCycle: {
    type: String,
    enum: ['monthly', 'yearly'],
    default: 'monthly'
  },
  subscriptionStatus: {
    type: String,
    enum: ['active', 'inactive', 'trial', 'cancelled'],
    default: 'trial'
  },
  subscriptionStartDate: {
    type: Date,
    default: Date.now
  },
  subscriptionEndDate: {
    type: Date
  },
  // Usage tracking
  geminiTokensUsed: {
    type: Number,
    default: 0
  },
  geminiTokensLimit: {
    type: Number,
    default: 50000 // Default limit (Starter plan)
  },
  lastTokenReset: {
    type: Date,
    default: Date.now
  },
  totalMessagesProcessed: {
    type: Number,
    default: 0
  },
  monthlyConversationsCount: {
    type: Number,
    default: 0
  },
  broadcastMessagesUsed: {
    type: Number,
    default: 0
  },
  broadcastCampaignsUsed: {
    type: Number,
    default: 0
  },
  limitNotificationSent: {
    type: Boolean,
    default: false
  },
  // Pricing
  monthlyPrice: {
    type: Number,
    default: 1499 // Starter plan default
  },
  customDiscount: {
    type: Number,
    default: 0 // Percentage discount
  },
  // WhatsApp connection
  whatsappConnected: {
    type: Boolean,
    default: false
  },
  whatsappConnectedAt: {
    type: Date
  },
  whatsappConnections: [
    {
      phoneNumberId: { type: String, required: true },
      accessToken: { type: String },
      businessAccountId: { type: String },
      displayPhoneNumber: { type: String },
      businessName: { type: String },
      isActive: { type: Boolean, default: true },
      connectedAt: { type: Date, default: Date.now }
    }
  ],
  // Profile completion status
  profileCompleted: {
    type: Boolean,
    default: false
  },
  profileCompletedAt: {
    type: Date
  },
  termsAcceptedAt: {
    type: Date
  },
  trialStartedAt: {
    type: Date
  },
  selfSignupTrial: {
    type: Boolean,
    default: false
  },
  trialBroadcastsUsed: {
    type: Number,
    default: 0,
    min: 0
  },
  whatsappAccessToken: {
    type: String,
    default: null,
    get: decrypt,
    set: (val) => encrypt(val, false)
  },
  whatsappPhoneNumberId: {
    type: String,
    default: null,
    get: decrypt,
    set: (val) => encrypt(val, true)
  },
  whatsappBusinessAccountId: {
    type: String,
    default: null,
    get: decrypt,
    set: (val) => encrypt(val, true)
  },
  whatsappBusinessId: {
    type: String,
    default: null,
    get: decrypt,
    set: (val) => encrypt(val, false)
  },
  whatsappAppId: {
    type: String,
    default: null,
    get: decrypt,
    set: (val) => encrypt(val, false)
  },
  whatsappDisplayPhoneNumber: {
    type: String,
    default: null,
    get: decrypt,
    set: (val) => encrypt(val, false)
  },
  whatsappBusinessName: {
    type: String,
    default: null,
    get: decrypt,
    set: (val) => encrypt(val, false)
  },
  whatsappVerifyToken: {
    type: String,
    default: null
  },
  webBotEnabled: {
    type: Boolean,
    default: false
  },
  aiBotEnabled: {
    type: Boolean,
    default: true
  },
  aiDraftMode: {
    type: Boolean,
    default: false
  },
  shopifyEnabled: {
    type: Boolean,
    default: true
  },
  woocommerceEnabled: {
    type: Boolean,
    default: true
  },
  // Business / Store info
  // Customer billing details printed on Kwickbot invoices (optional)
  billingDetails: {
    legalName: { type: String, trim: true, maxlength: 200 },
    gstin: { type: String, trim: true, uppercase: true, maxlength: 15 },
    addressLine: { type: String, trim: true, maxlength: 300 },
    city: { type: String, trim: true, maxlength: 120 },
    state: { type: String, trim: true, maxlength: 120 },
    pincode: { type: String, trim: true, maxlength: 12 }
  },
  businessName: {
    type: String
  },
  businessPhone: {
    type: String
  },
  storeUrl: {
    type: String
  },
  storeCategory: {
    type: String
  },
  supportEmail: {
    type: String
  },
  country: {
    type: String,
    trim: true,
    uppercase: true,
    maxlength: 2,
    default: null
  },
  currency: {
    type: String,
    default: 'USD'
  },
  timezone: {
    type: String,
    default: 'UTC'
  },
  // Theme settings
  theme: {
    type: String,
    enum: ['light', 'dark'],
    default: 'light'
  },
  customBranding: {
    logoUrl: { type: String, default: null },
    brandName: { type: String, default: null },
    removeCredits: { type: Boolean, default: false }
  },
  resetPasswordToken: {
    type: String,
    default: null
  },
  resetPasswordExpires: {
    type: Date,
    default: null
  },
  customPermissionProfile: {
    type: String,
    default: null
  },
  allowedPages: {
    type: [String],
    default: null
  },
  allowedPermissions: {
    type: [String],
    default: []
  },
  deniedPages: {
    type: [String],
    default: []
  },
  deniedPermissions: {
    type: [String],
    default: []
  }
}, {
  timestamps: true,
  // Never send secrets in an API response, even when a controller returns the
  // whole document: password hash, session tokens, the merchant's Meta access
  // tokens (decrypted by the getters), API key, webhook secret, reset token.
  // Code that needs them reads the document itself, not its JSON. Endpoints
  // that show a secret on purpose (like /auth/api-key) return it explicitly.
  toJSON: {
    getters: true,
    transform: (doc, ret) => {
      delete ret.password;
      delete ret.refreshTokens;
      delete ret.whatsappAccessToken;
      delete ret.apiKey;
      delete ret.developerWebhookSecret;
      delete ret.resetPasswordToken;
      if (Array.isArray(ret.whatsappConnections)) {
        ret.whatsappConnections = ret.whatsappConnections.map(({ accessToken, ...connection }) => connection);
      }
      return ret;
    }
  },
  toObject: { getters: true }
});

// Hash password before saving
adminSchema.pre('save', async function(next) {
  if (!this.isModified('password')) {
    return next();
  }
  
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Method to compare password
adminSchema.methods.comparePassword = async function(candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('Admin', adminSchema);
