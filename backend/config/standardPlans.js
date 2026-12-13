/**
 * The three public Kwickbot e-commerce plans: Free Trial, Growth and Premium.
 *
 * One definition used everywhere: the startup plan migration (fresh databases),
 * the one-off migration that updates existing databases, and the plan fallbacks
 * in planConstants.js. The public pricing page, the Billing page and plan
 * enforcement all read the PricingPlan records built from these objects.
 *
 * Only keys Kwickbot actually enforces or shows are set. -1 means unlimited.
 */

// Pages every e-commerce plan opens (plan.allowedPages keys).
const CORE_PAGES = [
  'dashboard', 'conversations', 'live-chat', 'contacts', 'knowledge-base',
  'templates', 'broadcast', 'integrations', 'orders', 'products',
  'abandoned_carts', 'abandoned-carts', 'profile', 'billing', 'support'
];

// Extra pages for Premium: reports, escalations, leads and the developer API.
const PREMIUM_PAGES = [
  'analytics', 'escalations', 'leads',
  'api-dashboard', 'api-keys', 'api-documentation', 'webhook-configuration', 'api-logs', 'api-usage'
];

// Features every e-commerce plan has, the trial included.
const CORE_FEATURES = {
  dashboardAccess: true,
  conversations: true,
  liveChat: true,
  whatsappConnection: true,
  whatsappContactSync: true,
  internalOrders: true,
  aiAutomation: true,
  aiChatbot: true,
  knowledgeBase: true,
  humanHandoff: true,
  integrations: true,
  orderCancellation: true,
  abandonedCartRecovery: true,
  productCatalogSync: true,
  productCatalogAi: true,
  broadcasts: true,
  broadcastingAccess: true
};

const OFF = {
  scheduledBroadcasts: false,
  audienceSegmentation: false,
  advancedAnalytics: false,
  escalations: false,
  internalLeads: false,
  whatsappAutomations: false,
  developerApi: false,
  apiKeys: false,
  customWebhooks: false,
  failedEventReplay: false,
  aiTopupAvailable: false,
  customBranding: false,
  prioritySupport: false,
  dedicatedSupport: false,
  customSla: false,
  internalInvoices: false
};

const PLAN_VERSION = 3;

const FREE_TRIAL_PLAN = {
  name: 'free_trial',
  configurationVersion: PLAN_VERSION,
  slug: 'free_trial',
  displayName: 'Free Trial',
  shortDescription: 'Connect one store and WhatsApp number, try 100 AI replies and 10 broadcast messages for 14 days. No card needed.',
  detailedDescription: 'Connect your WhatsApp number and your Shopify or WooCommerce store, send order and cart messages, and let the AI chatbot answer customers.',
  category: 'kwickbot_crm',
  currency: 'INR',
  monthlyPrice: 0,
  yearlyPrice: null,
  setupFee: 0,
  connectorMaintenanceFee: 0,
  customPricing: false,
  contactSales: false,
  trialEnabled: true,
  trialDays: 14,
  badge: 'START FREE',
  displayOrder: 0,
  isPopular: false,
  isActive: true,
  isPublished: true,
  allowedBillingCycles: ['monthly'],
  permissionProfile: 'free_trial',
  allowedPages: [...CORE_PAGES],
  features: { ...OFF, ...CORE_FEATURES },
  usageLimits: {
    monthlyConversations: -1,
    monthlyMessages: -1,
    maxWhatsAppConnections: 1,
    maxIntegrations: 1,
    maxAiRepliesPerMonth: 100,
    geminiTokensPerMonth: 200000,
    maxKbUploads: 1,
    maxKbPdfPages: 20,
    maxBroadcastCampaigns: 2,
    maxBroadcastMessages: 10,
    maxActiveAutomations: 0,
    maxApiKeys: 0,
    monthlyApiRequests: 0,
    monthlyWebhookDeliveries: 0,
    monthlyAutomationExecutions: 0
  },
  supportLevel: 'Email support'
};

const GROWTH_PLAN = {
  name: 'growth',
  configurationVersion: PLAN_VERSION,
  slug: 'growth',
  displayName: 'Growth Plan',
  shortDescription: 'Everything a store needs to sell and support on WhatsApp.',
  detailedDescription: 'One WhatsApp number and one Shopify or WooCommerce store with order messages, cart recovery, product answers and the AI chatbot.',
  category: 'kwickbot_crm',
  currency: 'INR',
  monthlyPrice: 1499,
  yearlyPrice: 14990,
  setupFee: 0,
  connectorMaintenanceFee: 0,
  customPricing: false,
  contactSales: false,
  trialEnabled: false,
  trialDays: 0,
  badge: null,
  displayOrder: 1,
  isPopular: false,
  isActive: true,
  isPublished: true,
  allowedBillingCycles: ['monthly', 'yearly'],
  permissionProfile: 'growth',
  allowedPages: [...CORE_PAGES],
  features: { ...OFF, ...CORE_FEATURES, scheduledBroadcasts: true, aiTopupAvailable: true },
  usageLimits: {
    monthlyConversations: -1,
    monthlyMessages: -1,
    maxWhatsAppConnections: 1,
    maxIntegrations: 1,
    maxAiRepliesPerMonth: 2000,
    geminiTokensPerMonth: -1,
    maxKbUploads: 3,
    maxKbPdfPages: 20,
    maxBroadcastCampaigns: 10,
    maxBroadcastMessages: 5000,
    maxActiveAutomations: 0,
    maxApiKeys: 0,
    monthlyApiRequests: 0,
    monthlyWebhookDeliveries: 0,
    monthlyAutomationExecutions: 0
  },
  supportLevel: 'Email support'
};

const PREMIUM_PLAN = {
  name: 'premium',
  configurationVersion: PLAN_VERSION,
  slug: 'premium',
  displayName: 'Premium',
  shortDescription: 'For growing brands with more numbers, stores and automations.',
  detailedDescription: 'Three WhatsApp numbers and three stores, 10,000 AI replies, unlimited broadcasts with segments, WhatsApp automations, analytics and the developer API.',
  category: 'kwickbot_crm',
  currency: 'INR',
  monthlyPrice: 2999,
  yearlyPrice: 29990,
  setupFee: 0,
  connectorMaintenanceFee: 0,
  customPricing: false,
  contactSales: false,
  trialEnabled: false,
  trialDays: 0,
  badge: 'MOST POPULAR',
  displayOrder: 2,
  isPopular: true,
  isActive: true,
  isPublished: true,
  allowedBillingCycles: ['monthly', 'yearly'],
  permissionProfile: 'premium',
  allowedPages: [...CORE_PAGES, ...PREMIUM_PAGES],
  features: {
    ...OFF,
    ...CORE_FEATURES,
    scheduledBroadcasts: true,
    audienceSegmentation: true,
    advancedAnalytics: true,
    escalations: true,
    internalLeads: true,
    whatsappAutomations: true,
    developerApi: true,
    apiKeys: true,
    customWebhooks: true,
    aiTopupAvailable: true,
    prioritySupport: true
  },
  usageLimits: {
    monthlyConversations: -1,
    monthlyMessages: -1,
    maxWhatsAppConnections: 3,
    maxIntegrations: 3,
    maxAiRepliesPerMonth: 10000,
    geminiTokensPerMonth: -1,
    maxKbUploads: 10,
    maxKbPdfPages: 50,
    maxBroadcastCampaigns: -1,
    maxBroadcastMessages: -1,
    maxActiveAutomations: 10,
    maxApiKeys: 3,
    monthlyApiRequests: 50000,
    monthlyWebhookDeliveries: 25000,
    monthlyAutomationExecutions: 10000
  },
  supportLevel: 'Priority support on WhatsApp'
};

const STANDARD_PLANS = [FREE_TRIAL_PLAN, GROWTH_PLAN, PREMIUM_PLAN];

// Trial policy applied with the plans: sign-ups start on Free Trial with the
// store features switched on, so a new merchant sees real results.
const STANDARD_TRIAL_POLICY = {
  trialDays: 14,
  defaultPlan: 'free_trial',
  enablePreviewMode: false,
  allowAiInTrial: true,
  allowStoreConnectInTrial: true,
  allowKnowledgeBaseInTrial: true,
  allowAllPagesReadOnly: true,
  testBroadcastLimit: 2,
  testRecipientLimit: 5
};

/** Plan definitions in the shape planConstants.js uses: { features: { ...flags, ...limits } } */
function toPlanConstant(plan) {
  const limits = { ...plan.usageLimits };
  limits.maxConversations = limits.monthlyConversations;
  limits.maxMessages = limits.monthlyMessages;
  delete limits.monthlyConversations;
  delete limits.monthlyMessages;
  return {
    name: plan.name,
    displayName: plan.displayName,
    monthlyPrice: plan.monthlyPrice,
    description: plan.shortDescription,
    features: { ...plan.features, ...limits }
  };
}

module.exports = {
  CORE_PAGES,
  PREMIUM_PAGES,
  PLAN_VERSION,
  FREE_TRIAL_PLAN,
  GROWTH_PLAN,
  PREMIUM_PLAN,
  STANDARD_PLANS,
  STANDARD_TRIAL_POLICY,
  toPlanConstant
};
