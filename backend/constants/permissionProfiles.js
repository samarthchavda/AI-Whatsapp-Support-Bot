const { CANONICAL_PERMISSIONS } = require('./permissions');
const { FREE_TRIAL_PLAN, PREMIUM_PLAN } = require('../config/standardPlans');

/**
 * Standard Permission Profiles Mapping
 * Defines default allowed pages and granular permissions for each profile tier.
 */
const PERMISSION_PROFILES = {
  // 1. Preserved Standard CRM Profiles (Starter, Growth, Scale)
  starter: {
    pages: ['dashboard', 'conversations', 'knowledge-base', 'broadcast', 'integrations', 'profile', 'billing'],
    permissions: [
      CANONICAL_PERMISSIONS.USAGE_VIEW,
      CANONICAL_PERMISSIONS.BILLING_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_MANAGE,
      CANONICAL_PERMISSIONS.SETTINGS_VIEW
    ]
  },
  growth: {
    pages: ['dashboard', 'conversations', 'contacts', 'knowledge-base', 'broadcast', 'analytics', 'abandoned_carts', 'abandoned-carts', 'escalations', 'templates', 'integrations', 'orders', 'api-dashboard', 'api-keys', 'api-documentation', 'webhook-configuration', 'api-logs', 'api-usage', 'profile', 'billing'],
    permissions: [
      CANONICAL_PERMISSIONS.USAGE_VIEW,
      CANONICAL_PERMISSIONS.BILLING_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_MANAGE,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_MANAGE,
      CANONICAL_PERMISSIONS.API_KEYS_VIEW,
      CANONICAL_PERMISSIONS.API_KEYS_MANAGE,
      CANONICAL_PERMISSIONS.WEBHOOK_CONFIGURATION_VIEW,
      CANONICAL_PERMISSIONS.WEBHOOK_CONFIGURATION_MANAGE,
      CANONICAL_PERMISSIONS.SETTINGS_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_MANAGE
    ]
  },
  scale: {
    pages: ['dashboard', 'conversations', 'knowledge-base', 'broadcast', 'analytics', 'escalations', 'templates', 'integrations', 'orders', 'leads', 'api-keys', 'profile', 'billing'],
    permissions: [
      CANONICAL_PERMISSIONS.USAGE_VIEW,
      CANONICAL_PERMISSIONS.BILLING_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_MANAGE,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_MANAGE,
      CANONICAL_PERMISSIONS.API_KEYS_VIEW,
      CANONICAL_PERMISSIONS.API_KEYS_MANAGE,
      CANONICAL_PERMISSIONS.SETTINGS_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_MANAGE
    ]
  },

  // 2. CRM Integration Profiles
  crm_connect: {
    pages: [
      'dashboard',
      'live-chat',
      'whatsapp-connection',
      'conversations',
      'broadcast',
      'usage',
      'billing',
      'settings'
    ],
    permissions: [
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_MANAGE,
      CANONICAL_PERMISSIONS.CONVERSATIONS_VIEW,
      CANONICAL_PERMISSIONS.CONVERSATIONS_MANAGE,
      CANONICAL_PERMISSIONS.USAGE_VIEW,
      CANONICAL_PERMISSIONS.BILLING_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_MANAGE
    ]
  },
  crm_automation: {
    pages: [
      'dashboard',
      'conversations',
      'live-chat',
      'broadcast',
      'whatsapp-templates',
      'whatsapp-connection',
      'usage',
      'billing',
      'settings'
    ],
    permissions: [
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_MANAGE,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_MANAGE,
      CANONICAL_PERMISSIONS.USAGE_VIEW,
      CANONICAL_PERMISSIONS.BILLING_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_MANAGE
    ]
  },
  crm_enterprise: {
    pages: [
      'webhook-configuration',
      'whatsapp-templates',
      'whatsapp-connection',
      'usage',
      'billing',
      'settings'
    ],
    permissions: [
      CANONICAL_PERMISSIONS.WEBHOOK_CONFIGURATION_VIEW,
      CANONICAL_PERMISSIONS.WEBHOOK_CONFIGURATION_MANAGE,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_MANAGE,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_CONNECTION_MANAGE,
      CANONICAL_PERMISSIONS.USAGE_VIEW,
      CANONICAL_PERMISSIONS.BILLING_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_MANAGE
    ]
  },

  // 3. WhatsApp API Profiles
  api_starter: {
    pages: [
      'api-dashboard',
      'api-keys',
      'api-documentation',
      'webhook-configuration',
      'whatsapp-templates',
      'api-logs',
      'api-usage',
      'billing',
      'settings'
    ],
    permissions: [
      CANONICAL_PERMISSIONS.API_DASHBOARD_VIEW,
      CANONICAL_PERMISSIONS.API_KEYS_VIEW,
      CANONICAL_PERMISSIONS.API_KEYS_MANAGE,
      CANONICAL_PERMISSIONS.API_DOCUMENTATION_VIEW,
      CANONICAL_PERMISSIONS.WEBHOOK_CONFIGURATION_VIEW,
      CANONICAL_PERMISSIONS.WEBHOOK_CONFIGURATION_MANAGE,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_VIEW,
      CANONICAL_PERMISSIONS.API_LOGS_VIEW,
      CANONICAL_PERMISSIONS.API_USAGE_VIEW,
      CANONICAL_PERMISSIONS.USAGE_VIEW,
      CANONICAL_PERMISSIONS.BILLING_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_VIEW
    ]
  },
  api_growth: {
    pages: [
      'api-dashboard',
      'api-keys',
      'api-documentation',
      'webhook-configuration',
      'whatsapp-templates',
      'api-logs',
      'failed-webhooks',
      'api-usage',
      'billing',
      'settings'
    ],
    permissions: [
      CANONICAL_PERMISSIONS.API_DASHBOARD_VIEW,
      CANONICAL_PERMISSIONS.API_KEYS_VIEW,
      CANONICAL_PERMISSIONS.API_KEYS_MANAGE,
      CANONICAL_PERMISSIONS.API_DOCUMENTATION_VIEW,
      CANONICAL_PERMISSIONS.WEBHOOK_CONFIGURATION_VIEW,
      CANONICAL_PERMISSIONS.WEBHOOK_CONFIGURATION_MANAGE,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_MANAGE,
      CANONICAL_PERMISSIONS.API_LOGS_VIEW,
      CANONICAL_PERMISSIONS.FAILED_WEBHOOKS_VIEW,
      CANONICAL_PERMISSIONS.FAILED_WEBHOOKS_RETRY,
      CANONICAL_PERMISSIONS.API_USAGE_VIEW,
      CANONICAL_PERMISSIONS.USAGE_VIEW,
      CANONICAL_PERMISSIONS.BILLING_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_MANAGE
    ]
  },
  api_enterprise: {
    pages: [
      'api-dashboard',
      'api-keys',
      'api-documentation',
      'webhook-configuration',
      'whatsapp-templates',
      'api-logs',
      'failed-webhooks',
      'api-usage',
      'billing',
      'settings'
    ],
    permissions: [
      CANONICAL_PERMISSIONS.API_DASHBOARD_VIEW,
      CANONICAL_PERMISSIONS.API_KEYS_VIEW,
      CANONICAL_PERMISSIONS.API_KEYS_MANAGE,
      CANONICAL_PERMISSIONS.API_DOCUMENTATION_VIEW,
      CANONICAL_PERMISSIONS.WEBHOOK_CONFIGURATION_VIEW,
      CANONICAL_PERMISSIONS.WEBHOOK_CONFIGURATION_MANAGE,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_VIEW,
      CANONICAL_PERMISSIONS.WHATSAPP_TEMPLATES_MANAGE,
      CANONICAL_PERMISSIONS.API_LOGS_VIEW,
      CANONICAL_PERMISSIONS.FAILED_WEBHOOKS_VIEW,
      CANONICAL_PERMISSIONS.FAILED_WEBHOOKS_RETRY,
      CANONICAL_PERMISSIONS.API_USAGE_VIEW,
      CANONICAL_PERMISSIONS.USAGE_VIEW,
      CANONICAL_PERMISSIONS.BILLING_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_MANAGE
    ]
  },

  // 4. Custom Automation: Deny by default until Super Admin explicitly assigns permissions
  custom_automation: {
    pages: [],
    permissions: []
  },

  // Default Fallback Profile
  default: {
    pages: ['dashboard', 'conversations', 'broadcast', 'profile', 'billing'],
    permissions: [
      CANONICAL_PERMISSIONS.USAGE_VIEW,
      CANONICAL_PERMISSIONS.BILLING_VIEW,
      CANONICAL_PERMISSIONS.SETTINGS_VIEW
    ]
  }
};

// The other two current plans: their own pages, with the same permissions as Growth.
// The older profiles above stay only as fallbacks for accounts that still name them.
PERMISSION_PROFILES.free_trial = { pages: [...FREE_TRIAL_PLAN.allowedPages], permissions: [...PERMISSION_PROFILES.growth.permissions] };
PERMISSION_PROFILES.premium = { pages: [...PREMIUM_PLAN.allowedPages], permissions: [...PERMISSION_PROFILES.growth.permissions] };

// Aliases for backward compatibility with legacy seeded profiles
PERMISSION_PROFILES.crm_basic = PERMISSION_PROFILES.crm_connect;
PERMISSION_PROFILES.crm_advanced = PERMISSION_PROFILES.crm_automation;
PERMISSION_PROFILES.api_basic = PERMISSION_PROFILES.api_starter;
PERMISSION_PROFILES.api_advanced = PERMISSION_PROFILES.api_growth;
PERMISSION_PROFILES.enterprise = PERMISSION_PROFILES.crm_enterprise;

module.exports = {
  PERMISSION_PROFILES
};
