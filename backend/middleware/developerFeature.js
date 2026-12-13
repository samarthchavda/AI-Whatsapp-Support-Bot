const { hasDeveloperEntitlement, requiredPlanName } = require('../services/developerEntitlements');

function requireDeveloperFeature(...featureKeys) {
  return async (req, res, next) => {
    try {
      if (!req.admin) return res.status(401).json({ success: false, error: 'Authentication required' });
      if (await hasDeveloperEntitlement(req.admin, featureKeys)) return next();
      const planName = await requiredPlanName(featureKeys);
      return res.status(403).json({
        success: false, code: 'PLAN_UPGRADE_REQUIRED', upgradeRequired: true,
        error: `This Developer API feature is not included in your plan. Upgrade to ${planName} in Billing.`
      });
    } catch (error) {
      return res.status(500).json({ success: false, error: 'Could not verify Developer API access' });
    }
  };
}

module.exports = requireDeveloperFeature;
