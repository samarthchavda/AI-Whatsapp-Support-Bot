/**
 * Subscription plan fallbacks. The live PricingPlan records (Plan Manager) are the
 * source of truth; these only fill keys a live record does not define.
 *
 * Public e-commerce plans (config/standardPlans.js):
 * - FREE TRIAL (free_trial): ₹0 for 14 days | 1 number | 1 store | 100 AI replies
 * - GROWTH     (growth):     ₹1,499/mo | 1 number | 1 store | 2,000 AI replies | 5,000 broadcast messages
 * - PREMIUM    (premium):    ₹2,999/mo | 3 numbers | 3 stores | 10,000 AI replies | unlimited broadcasts | automations | API
 * Legacy, kept for existing accounts: STARTER (starter), SCALE (scale), CUSTOM and CRM plans.
 */
const { FREE_TRIAL_PLAN, GROWTH_PLAN, PREMIUM_PLAN, toPlanConstant } = require('./standardPlans');

const PLAN_DEFINITIONS = {
  starter: {
    name: 'starter',
    displayName: 'Starter Plan',
    monthlyPrice: 1499,
    description: 'Perfect for small e-commerce stores starting out.',
    features: {
      maxConversations: 500,
      maxMessages: 2000,
      maxAiRepliesPerMonth: 2000,
      aiTopupAvailable: false,
      geminiTokensPerMonth: 50000,
      maxWhatsAppConnections: 1,
      maxKbUploads: 1,
      maxKbPdfPages: 4,
      maxIntegrations: 1,
      maxBroadcastMessages: 5000,
      maxBroadcastCampaigns: 5,
      broadcastingAccess: true,
      scheduledBroadcasts: false,
      audienceSegmentation: false,
      broadcastAnalytics: false,
      advancedAnalytics: false,
      escalations: false,
      orderCancellation: false,
      abandonedCartRecovery: false,
      whatsappAutomations: false,
      productCatalogSync: false,
      productCatalogAi: false,
      customBranding: false,
      developerApi: false,
      liveChat: true,
      knowledgeBase: true,
      aiChatbot: false, // AI answers in the chatbot builder
      integrations: true,
      prioritySupport: false
    }
  },
  // Free Trial, Growth and Premium come from config/standardPlans.js (one definition
  // shared with the plan migrations), so fallbacks match the live plan records.
  free_trial: toPlanConstant(FREE_TRIAL_PLAN),
  growth: toPlanConstant(GROWTH_PLAN),
  premium: toPlanConstant(PREMIUM_PLAN),
  scale: {
    name: 'scale',
    displayName: 'Scale Plan',
    monthlyPrice: 9999,
    description: 'For large-scale operations requiring maximum power, volume, and customization.',
    features: {
      maxConversations: -1, // -1 or Infinity indicates unlimited
      maxMessages: -1,
      maxAiRepliesPerMonth: -1,
      aiTopupAvailable: true,
      geminiTokensPerMonth: -1,
      maxWhatsAppConnections: 5,
      maxKbUploads: -1,
      maxIntegrations: -1,
      maxBroadcastMessages: 25000,
      maxBroadcastCampaigns: -1,
      broadcastingAccess: true,
      scheduledBroadcasts: true,
      audienceSegmentation: true,
      broadcastAnalytics: 'advanced',
      advancedAnalytics: true,
      escalations: true,
      orderCancellation: true,
      abandonedCartRecovery: true,
      whatsappAutomations: true,
      productCatalogSync: true,
      productCatalogAi: true,
      customBranding: true,
      developerApi: true,
      liveChat: true,
      knowledgeBase: true,
      aiChatbot: true, // AI answers in the chatbot builder
      integrations: true,
      prioritySupport: true
    }
  },
  custom: {
    name: 'custom',
    displayName: 'Custom Plan',
    monthlyPrice: 0,
    description: 'Custom Enterprise solutions.',
    features: {
      maxConversations: -1,
      maxMessages: -1,
      maxAiRepliesPerMonth: 5000,
      aiTopupAvailable: true,
      geminiTokensPerMonth: -1,
      maxWhatsAppConnections: 10,
      maxKbUploads: -1,
      maxIntegrations: -1,
      maxBroadcastMessages: 100000,
      maxBroadcastCampaigns: -1,
      broadcastingAccess: true,
      scheduledBroadcasts: true,
      audienceSegmentation: true,
      broadcastAnalytics: 'advanced',
      advancedAnalytics: true,
      escalations: true,
      orderCancellation: true,
      customBranding: true,
      developerApi: true,
      liveChat: true,
      knowledgeBase: true,
      aiChatbot: true, // AI answers in the chatbot builder
      integrations: true,
      prioritySupport: true
    }
  },
  crm_connect: {
    name: 'crm_connect',
    displayName: 'CRM Connect Plan',
    monthlyPrice: 2499,
    description: 'WhatsApp support with two connected business numbers.',
    features: {
      maxConversations: 2000,
      maxMessages: 10000,
      geminiTokensPerMonth: 50000,
      maxWhatsAppConnections: 2,
      maxActiveAutomations: 0,
      maxApiKeys: 0,
      maxKbUploads: 1,
      maxIntegrations: 1,
      maxBroadcastMessages: 5000,
      maxBroadcastCampaigns: 20,
      broadcastingAccess: true,
      scheduledBroadcasts: true,
      audienceSegmentation: true,
      broadcastAnalytics: 'basic',
      advancedAnalytics: false,
      escalations: true,
      orderCancellation: false,
      customBranding: false,
      developerApi: false,
      liveChat: true,
      knowledgeBase: true,
      aiChatbot: true, // AI answers in the chatbot builder
      integrations: true,
      prioritySupport: false
    }
  },
  crm_automation: {
    name: 'crm_automation',
    displayName: 'CRM Automation Plan',
    monthlyPrice: 2999,
    description: 'WhatsApp support with controlled broadcast campaigns.',
    features: {
      maxConversations: 5000,
      maxMessages: 25000,
      geminiTokensPerMonth: 50000,
      maxWhatsAppConnections: 2,
      maxActiveAutomations: 0,
      maxApiKeys: 0,
      maxKbUploads: 1,
      maxIntegrations: 2,
      maxBroadcastMessages: 5000,
      maxBroadcastCampaigns: 5,
      broadcastingAccess: true,
      scheduledBroadcasts: false,
      audienceSegmentation: false,
      broadcastAnalytics: 'basic',
      advancedAnalytics: false,
      escalations: true,
      orderCancellation: false,
      customBranding: false,
      developerApi: false,
      liveChat: true,
      knowledgeBase: true,
      aiChatbot: true, // AI answers in the chatbot builder
      integrations: true,
      prioritySupport: true
    }
  }
};

/**
 * Normalizes legacy plan names ('professional' -> 'growth', 'enterprise' -> 'scale')
 * @param {string} planName
 * @returns {string} Normalized plan name ('starter', 'growth', 'scale', 'custom')
 */
function normalizePlanName(planName) {
  if (!planName) return 'starter';
  const lower = String(planName).toLowerCase().trim();
  if (lower === 'professional' || lower === 'pro') return 'growth';
  if (lower === 'enterprise') return 'scale';
  return lower;
}

/**
 * Helper to check if a feature boolean is enabled for a given plan name
 * @param {string} rawPlanName 
 * @param {string} featureKey 
 * @returns {boolean}
 */
// Live plans (Plan Manager) are the source of truth; PLAN_DEFINITIONS only fill gaps.
// Loaded lazily to avoid a circular require with the PricingPlan model.
function cachedPlan(planKey) {
  try {
    return require('../services/planCache').getCachedPlan(planKey);
  } catch (e) {
    return null;
  }
}

// Template used for keys the live plan does not define. Plans that are not in
// PLAN_DEFINITIONS use the template for their category instead of Starter, so an
// Enterprise or API plan never silently gets Starter limits.
function baseDefinition(planKey, live) {
  if (PLAN_DEFINITIONS[planKey]) return PLAN_DEFINITIONS[planKey];
  if (live && live.category === 'enterprise_custom') return PLAN_DEFINITIONS.custom;
  if (live && live.category === 'crm_integration') return PLAN_DEFINITIONS.crm_connect;
  return PLAN_DEFINITIONS.starter;
}

function isFeatureAllowed(rawPlanName, featureKey) {
  // Broadcasting is accessible to all admin users platform-wide
  if (featureKey === 'broadcastingAccess') {
    return true;
  }
  const planKey = normalizePlanName(rawPlanName);
  const live = cachedPlan(planKey);
  if (live && typeof live.flags[featureKey] === 'boolean') {
    return live.flags[featureKey];
  }
  const def = baseDefinition(planKey, live);
  return Boolean(def.features[featureKey]);
}

/**
 * Helper to get maximum limit numeric value for a given plan name
 * @param {string} rawPlanName 
 * @param {string} limitKey 
 * @returns {number} -1 or Infinity means unlimited
 */
function getPlanLimit(rawPlanName, limitKey) {
  const planKey = normalizePlanName(rawPlanName);
  const live = cachedPlan(planKey);
  if (live && typeof live.limits[limitKey] === 'number') {
    return live.limits[limitKey];
  }
  const def = baseDefinition(planKey, live);
  if (typeof def.features[limitKey] === 'number') {
    return def.features[limitKey];
  }
  return -1;
}

module.exports = {
  PLAN_DEFINITIONS,
  normalizePlanName,
  isFeatureAllowed,
  getPlanLimit
};
