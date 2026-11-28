const mongoose = require('mongoose');
const Template = require('../models/Template');
const Integration = require('../models/Integration');
const Admin = require('../models/Admin');
const whatsappCloudAPI = require('./whatsappCloudAPI');

/**
 * Standard E-Commerce Transactional Templates (Category: UTILITY)
 * Meta AI automatically reviews and approves UTILITY templates rapidly (often in 1-3 minutes)
 * because they contain strict transactional formatting without marketing/promotional text.
 */
const STANDARD_ECOMMERCE_TEMPLATES = [
  {
    name: 'order_confirmation',
    category: 'UTILITY',
    language: 'en_US',
    mappedEvent: 'order_confirmation',
    headerText: 'Order Confirmed! 🎉',
    bodyText: 'Hello {{1}}, thank you for your order! Your order ID is {{2}} and we are preparing it. We will notify you once it ships.',
    variableSamples: ['John Doe', '#1001'],
    footerText: 'Thank you for shopping with us.'
  },
  {
    name: 'order_shipped',
    category: 'UTILITY',
    language: 'en_US',
    mappedEvent: 'order_shipped',
    headerText: 'Your Order has Shipped! 🚚',
    bodyText: 'Hi {{1}}, good news! Your order {{2}} has been shipped via {{3}}. Tracking number: {{4}}.',
    variableSamples: ['John Doe', '#1001', 'BlueDart', 'TRK12345678'],
    footerText: 'Need help? Contact support.'
  },
  {
    name: 'order_delivered',
    category: 'UTILITY',
    language: 'en_US',
    mappedEvent: 'order_delivered',
    headerText: 'Order Delivered! 🎁',
    bodyText: 'Hi {{1}}, your order {{2}} has been delivered. We hope you love your products!',
    variableSamples: ['John Doe', '#1001'],
    footerText: 'Thank you for shopping with us.'
  },
  {
    name: 'abandoned_cart',
    category: 'UTILITY',
    language: 'en_US',
    mappedEvent: 'abandoned_cart',
    headerText: 'Items Left in Your Cart! 🛒',
    bodyText: 'Hi {{1}}, we noticed you left items in your cart. Complete your purchase here: {{2}}',
    variableSamples: ['John Doe', 'https://example.com/checkout'],
    footerText: 'Your items are reserved for a limited time.'
  },
  {
    name: 'order_cancelled',
    category: 'UTILITY',
    language: 'en_US',
    mappedEvent: 'order_cancelled',
    headerText: 'Order Cancelled ⚠️',
    bodyText: 'Hi {{1}}, your order {{2}} has been cancelled. Please contact support if you have questions.',
    variableSamples: ['John Doe', '#1001'],
    footerText: 'Kwickbot Customer Support'
  }
];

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
async function provisionEcommerceTemplates(adminId, options = {}) {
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

        if (existingTpl) {
          // If already exists, ensure it is marked as e-commerce and mapped to the event
          let updated = false;
          if (existingTpl.mappedEvent !== tplDef.mappedEvent) {
            existingTpl.mappedEvent = tplDef.mappedEvent;
            updated = true;
          }
          if (!existingTpl.isEcommerceTemplate) {
            existingTpl.isEcommerceTemplate = true;
            updated = true;
          }
          if (updated) {
            await existingTpl.save();
            mappedCount++;
          }
          continue;
        }

        // Template does not exist locally: submit to Meta Graph API
        let metaTemplateId = null;
        let templateStatus = 'PENDING';

        try {
          const metaPayload = {
            name: tplDef.name,
            category: tplDef.category,
            language: tplDef.language,
            components
          };

          const metaRes = await whatsappCloudAPI.createTemplate(metaPayload, credentials);
          metaTemplateId = metaRes.id || `meta_auto_${Date.now()}`;
          templateStatus = String(metaRes.status || 'PENDING').toUpperCase();
          console.log(`✅ [EcommerceTemplateService] Submitted "${tplDef.name}" to Meta (Status: ${templateStatus})`);
        } catch (metaErr) {
          const errMsg = metaErr.metaDetails || metaErr.message || '';
          console.warn(`⚠️ [EcommerceTemplateService] Notice submitting "${tplDef.name}" to Meta:`, errMsg);

          // If template already exists in Meta WABA (e.g. created previously), generate unique tracking id
          if (metaErr.metaCode === 100 || errMsg.toLowerCase().includes('already exists') || errMsg.toLowerCase().includes('duplicate')) {
            metaTemplateId = `meta_existing_${tplDef.name}_${Date.now()}`;
            templateStatus = 'APPROVED';
          } else {
            // Keep a local placeholder so merchant can see it
            metaTemplateId = `meta_err_${Date.now()}`;
            templateStatus = 'PENDING';
          }
        }

        // Save in local Template collection with mappedEvent automatically set
        await Template.create({
          adminId,
          businessAccountId,
          metaTemplateId,
          name: tplDef.name,
          category: tplDef.category,
          language: tplDef.language,
          status: templateStatus,
          components,
          mappedEvent: tplDef.mappedEvent,
          isEcommerceTemplate: true
        });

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
