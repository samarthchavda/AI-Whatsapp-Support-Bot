const { normalizePlanName, isFeatureAllowed } = require('../config/planConstants');

// WhatsApp Business App contact sync is a plan feature (Free Trial, Growth and
// Premium have it), so any plan whose record allows it can use it.
function canUseGrowthContactSync(admin) {
  if (!admin) return false;
  if (admin.isActive === false || !['active', 'trial'].includes(admin.subscriptionStatus)) return false;
  if (admin.subscriptionEndDate && new Date(admin.subscriptionEndDate) <= new Date()) return false;
  return isFeatureAllowed(normalizePlanName(admin.subscriptionPlan), 'whatsappContactSync');
}

module.exports = { canUseGrowthContactSync };
