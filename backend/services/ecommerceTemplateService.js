const mongoose = require('mongoose');
const Template = require('../models/Template');
const Integration = require('../models/Integration');
const Admin = require('../models/Admin');
const whatsappCloudAPI = require('./whatsappCloudAPI');

/**
 * Standard E-Commerce Transactional Templates (Category: UTILITY)
 * These are submitted automatically; only Meta can approve them.
 */
const STANDARD_ECOMMERCE_TEMPLATES = [
  {
    name: 'order_confirmation',
    category: 'UTILITY',
    language: 'en_US',
    mappedEvent: 'order_confirmation',
    headerText: 'Order Confirmed',
    bodyText: 'Hello {{1}}, thank you for your order! Your order ID is {{2}} and we are preparing it. We will notify you once it ships.',
    variableSamples: ['John Doe', '#1001'],
    footerText: 'Thank you for shopping with us.'
  },
  {
    name: 'order_shipped',
    category: 'UTILITY',
    language: 'en_US',
    mappedEvent: 'order_shipped',
    headerText: 'Your Order has Shipped',
    bodyText: 'Hi {{1}}, good news! Your order {{2}} has been shipped via {{3}}. Tracking number: {{4}}. We will let you know when it is delivered.',
    variableSamples: ['John Doe', '#1001', 'BlueDart', 'TRK12345678'],
    footerText: 'Need help? Contact support.'
  },
  {
    name: 'order_delivered',
    category: 'UTILITY',
    language: 'en_US',
    mappedEvent: 'order_delivered',
    headerText: 'Order Delivered',
    bodyText: 'Hi {{1}}, your order {{2}} has been delivered. We hope you love your products!',
    variableSamples: ['John Doe', '#1001'],
    footerText: 'Thank you for shopping with us.'
  },
  {
    name: 'abandoned_cart',
    category: 'MARKETING',
    language: 'en_US',
    mappedEvent: 'abandoned_cart',
    headerText: 'Items Left in Your Cart',
    bodyText: 'Hi {{1}}, you left items in your cart. You can review your cart here: {{2}} when you are ready.',
    variableSamples: ['John Doe', 'https://example.com/checkout'],
    footerText: 'Reply if you need help.'
  },
  {
    name: 'order_cancelled',
    category: 'UTILITY',
    language: 'en_US',
    mappedEvent: 'order_cancelled',
    headerText: 'Order Cancelled',
    bodyText: 'Hi {{1}}, your order {{2}} has been cancelled. Please contact support if you have questions.',
    variableSamples: ['John Doe', '#1001'],
    footerText: 'Kwickbot Customer Support'
  }
];

const RETRY_AFTER_MS = 6 * 60 * 60 * 1000;
const templateKey = (template) => `${template.name}|${template.language || 'en_US'}`;
const metaStatus = (status) => {
  const value = String(status || '').toUpperCase();
  return ['APPROVED', 'PENDING', 'REJECTED', 'PAUSED'].includes(value) ? value : 'PAUSED';
};

/**
 * Build Meta-compliant component structures
 */
function buildComponentsForTemplate(tplDef) {
  const components = [];

  if (tplDef.headerText) {
    components.push({
      type: 'HEADER',
      format: 'TEXT',
      text: tplDef.headerText
    });
  }

  const bodyComponent = {
    type: 'BODY',
    text: tplDef.bodyText
  };

  if (Array.isArray(tplDef.variableSamples) && tplDef.variableSamples.length > 0) {
    bodyComponent.example = {
      body_text: [tplDef.variableSamples]
    };
  }
  components.push(bodyComponent);

  if (tplDef.footerText) {
    components.push({
      type: 'FOOTER',
      text: tplDef.footerText
    });
  }

  return components;
}

/**
 * Check if a merchant has at least one active e-commerce store integration (Shopify or WooCommerce)
 */
async function hasActiveEcommerceStore(adminId) {
  if (!adminId) return false;
  if (!mongoose.Types.ObjectId.isValid(adminId)) return false;
  try {
    const activeStore = await Integration.exists({
      adminId,
      isActive: true,
      platform: { $in: ['shopify', 'woocommerce'] }
    });
    return Boolean(activeStore);
  } catch (err) {
    console.error('Error checking active ecommerce store:', err.message);
    return false;
  }
}

/**
 * Auto-provisions and auto-maps standard e-commerce templates to Meta WABA.
 * STRICT RULE: If the merchant has NOT connected an e-commerce store, this function
 * will IMMEDIATELY exit and will NOT submit anything to Meta or create templates!
 */
async function provisionEcommerceTemplatesImpl(adminId, options = {}) {
  try {
    // 1. STRICT CHECK: Must have active e-commerce store connected
    const storeConnected = await hasActiveEcommerceStore(adminId);
    if (!storeConnected) {
      console.log(`ℹ️ [EcommerceTemplateService] Merchant ${adminId} has no active store. Skipping template provisioning.`);
      return {
        success: false,
        reason: 'NO_ACTIVE_ECOMMERCE_STORE',
        message: 'No active e-commerce store connected. Templates will not be submitted to Meta.',
        provisioned: 0
      };
    }

    // 2. CHECK: Must have WhatsApp credentials connected
    const admin = await Admin.findById(adminId);
    if (!admin || !admin.whatsappConnected) {
      console.log(`ℹ️ [EcommerceTemplateService] Merchant ${adminId} has store but WhatsApp is not connected yet.`);
      return {
        success: false,
        reason: 'NO_WHATSAPP_CONNECTION',
        message: 'WhatsApp is not connected yet. Templates will auto-provision once WhatsApp is connected.',
        provisioned: 0
      };
    }

    const primaryConnection = (Array.isArray(admin.whatsappConnections) && admin.whatsappConnections.find(c => c.isActive !== false)) || null;
    const accessToken = primaryConnection?.accessToken || admin.whatsappAccessToken;
    const businessAccountId = primaryConnection?.businessAccountId || admin.whatsappBusinessAccountId;
    const phoneNumberId = primaryConnection?.phoneNumberId || admin.whatsappPhoneNumberId;

    if (!accessToken || !businessAccountId) {
      console.log(`ℹ️ [EcommerceTemplateService] Merchant ${adminId} lacks WABA credentials.`);
      return {
        success: false,
        reason: 'INCOMPLETE_WABA_CREDENTIALS',
        provisioned: 0
      };
    }

    const credentials = {
      accessToken,
      businessAccountId,
      phoneNumberId
    };

    // A complete WABA listing is the source of truth. If it fails, do not
    // create placeholders or guess that cached templates were approved.
    let liveTemplates;
    try {
      liveTemplates = await whatsappCloudAPI.fetchTemplates(credentials);
    } catch (error) {
      return { success: false, reason: 'META_TEMPLATE_SYNC_FAILED', error: error.message, provisioned: 0 };
    }
    const liveByKey = new Map(liveTemplates.map((template) => [templateKey(template), template]));

    console.log(`🚀 [EcommerceTemplateService] Provisioning standard templates for Merchant ${admin.email} (WABA: ${businessAccountId})...`);

    let provisionedCount = 0;
    let mappedCount = 0;

    for (const tplDef of STANDARD_ECOMMERCE_TEMPLATES) {
      try {
        const components = buildComponentsForTemplate(tplDef);

        // Check if template already exists in our database
        let existingTpl = await Template.findOne({
          adminId,
          businessAccountId,
          name: tplDef.name,
          language: tplDef.language
        });

        const live = liveByKey.get(templateKey(tplDef));
        if (live) {
          const fields = {
            metaTemplateId: live.id,
            status: metaStatus(live.status),
            category: live.category || tplDef.category,
            components: live.components || components,
            mappedEvent: tplDef.mappedEvent,
            isEcommerceTemplate: true,
            lastMetaError: null
          };
          if (existingTpl) {
            Object.assign(existingTpl, fields);
            await existingTpl.save();
          } else {
            await Template.create({ adminId, businessAccountId, name: tplDef.name, language: tplDef.language, ...fields });
          }
          mappedCount++;
          continue;
        }

        // An old local APPROVED flag is not evidence of a live Meta template.
        // Avoid repeated submissions while Meta's listing catches up.
        if (existingTpl) {
          if (existingTpl.status === 'APPROVED') {
            existingTpl.status = 'PENDING';
            await existingTpl.save();
          }
        }
        if (options.reconcileOnly) continue;
        if (existingTpl) {
          const lastAttempt = existingTpl.lastMetaSubmissionAt && new Date(existingTpl.lastMetaSubmissionAt).getTime();
          if (lastAttempt && Date.now() - lastAttempt < RETRY_AFTER_MS) continue;
        }

        // No matching template in this WABA: submit or retry after cooldown.
        let metaTemplateId = null;
        let templateStatus = 'PENDING';
        let lastMetaError = null;
        const lastMetaSubmissionAt = new Date();

        try {
          const metaPayload = {
            name: tplDef.name,
            category: tplDef.category,
            language: tplDef.language,
            allow_category_change: true,
            components
          };

          const metaRes = await whatsappCloudAPI.createTemplate(metaPayload, credentials);
          metaTemplateId = metaRes.id || `meta_auto_${Date.now()}`;
          // The create response can precede propagation to the sending WABA.
          // Only a later complete GET listing makes it sendable locally.
          templateStatus = 'PENDING';
          console.log(`✅ [EcommerceTemplateService] Submitted "${tplDef.name}" to Meta (review: ${metaRes.status || 'PENDING'})`);
        } catch (metaErr) {
          const errMsg = metaErr.metaDetails || metaErr.message || '';
          console.warn(`⚠️ [EcommerceTemplateService] Notice submitting "${tplDef.name}" to Meta:`, errMsg);
          lastMetaError = String(errMsg).slice(0, 500);

          // A duplicate response does not establish the template's Meta
          // status. Only a successful Meta listing may mark it APPROVED.
          // Meta uses code 100 for every invalid parameter, so match the text.
          const fullMsg = `${metaErr.message || ''} ${metaErr.metaDetails || ''}`.toLowerCase();
          if (fullMsg.includes('already exists') || fullMsg.includes('duplicate')) {
            metaTemplateId = `meta_existing_${tplDef.name}_${Date.now()}`;
          } else {
            // Meta refused the template: show it as rejected with the reason
            // instead of a PENDING row that never gets approved.
            metaTemplateId = `meta_err_${Date.now()}`;
            templateStatus = 'REJECTED';
          }
        }

        const fields = {
          metaTemplateId,
          status: templateStatus,
          lastMetaSubmissionAt,
          lastMetaError,
          mappedEvent: tplDef.mappedEvent,
          isEcommerceTemplate: true
        };
        if (existingTpl) {
          Object.assign(existingTpl, fields);
          await existingTpl.save();
        } else {
          await Template.create({
            adminId, businessAccountId, name: tplDef.name,
            category: tplDef.category, language: tplDef.language, components, ...fields
          });
        }

        provisionedCount++;
        mappedCount++;
      } catch (itemErr) {
        console.error(`❌ [EcommerceTemplateService] Failed to process template "${tplDef.name}":`, itemErr.message);
      }
    }

    console.log(`🎉 [EcommerceTemplateService] Completed: ${provisionedCount} provisioned to Meta, ${mappedCount} auto-mapped.`);
    return {
      success: true,
      provisioned: provisionedCount,
      mapped: mappedCount
    };
  } catch (error) {
    console.error('Error in provisionEcommerceTemplates:', error);
    return {
      success: false,
      error: error.message,
      provisioned: 0
    };
  }
}

// Several dashboard requests can arrive together. Submit each merchant's
// standard templates once at a time per process; the database unique index
// remains the backstop when different workers race.
const submissionsInFlight = new Map();
async function provisionEcommerceTemplates(adminId, options = {}) {
  if (options.reconcileOnly) return provisionEcommerceTemplatesImpl(adminId, options);
  const key = String(adminId);
  if (submissionsInFlight.has(key)) return submissionsInFlight.get(key);
  const task = provisionEcommerceTemplatesImpl(adminId, options);
  submissionsInFlight.set(key, task);
  try {
    return await task;
  } finally {
    submissionsInFlight.delete(key);
  }
}

/**
 * Handle store disconnection: If merchant has no remaining active stores,
 * unmap e-commerce templates so no automated messages fire.
 */
async function handleStoreDisconnection(adminId) {
  try {
    const stillHasStore = await hasActiveEcommerceStore(adminId);
    if (!stillHasStore) {
      console.log(`ℹ️ [EcommerceTemplateService] Merchant ${adminId} disconnected all stores. Unmapping e-commerce events.`);
      await Template.updateMany(
        { adminId, isEcommerceTemplate: true },
        { $set: { mappedEvent: null } }
      );
    }
  } catch (err) {
    console.error('Error handling store disconnection in ecommerceTemplateService:', err.message);
  }
}

module.exports = {
  STANDARD_ECOMMERCE_TEMPLATES,
  hasActiveEcommerceStore,
  provisionEcommerceTemplates,
  handleStoreDisconnection
};
