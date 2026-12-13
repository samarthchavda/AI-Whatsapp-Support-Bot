const PricingPlan = require('../models/PricingPlan');
const mongoose = require('mongoose');
const { STANDARD_PLANS } = require('../config/standardPlans');
const subscriptionService = require('./subscriptionService');
const { isSelfServePreview } = require('./selfServePreview');
const { normalizePlanName, isFeatureAllowed } = require('../config/planConstants');

async function hasDeveloperEntitlement(admin, featureKeys) {
  if (!admin) return false;
  if (admin.role === 'super_admin') return true;
  if (isSelfServePreview(admin) || !subscriptionService.validateSubscriptionStatus(admin).valid) return false;
  if (mongoose.connection.readyState === 1) {
    const plan = await PricingPlan.findOne({ name: normalizePlanName(admin.subscriptionPlan), isActive: true })
      .select('features').lean();
    return Boolean(plan && featureKeys.some((key) => plan.features?.[key] === true));
  }
  return featureKeys.some((key) => isFeatureAllowed(admin.subscriptionPlan, key));
}

async function requiredPlanName(featureKeys) {
  const fallback = STANDARD_PLANS.filter((plan) =>
    plan.category === 'kwickbot_crm' && Number(plan.monthlyPrice) > 0 &&
    featureKeys.some((key) => plan.features[key] === true)
  ).sort((a, b) => a.monthlyPrice - b.monthlyPrice)[0]?.displayName || 'a plan with Developer API access';
  if (mongoose.connection.readyState !== 1) return fallback;
  const keys = featureKeys.map((key) => ({ [`features.${key}`]: true }));
  try {
    const plan = await PricingPlan.findOne({
      category: 'kwickbot_crm', isActive: true, isPublished: true,
      monthlyPrice: { $gt: 0 }, $or: keys
    }).sort({ monthlyPrice: 1, displayOrder: 1 }).select('displayName').lean();
    return plan?.displayName || fallback;
  } catch (_) {
    return fallback;
  }
}

module.exports = { hasDeveloperEntitlement, requiredPlanName };
