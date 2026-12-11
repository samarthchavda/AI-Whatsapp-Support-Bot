const { FREE_TRIAL_PLAN, GROWTH_PLAN, PREMIUM_PLAN, STANDARD_PLANS, STANDARD_TRIAL_POLICY } = require('../config/standardPlans');
const { PLAN_DEFINITIONS, isFeatureAllowed, getPlanLimit, normalizePlanName } = require('../config/planConstants');
const { defaultPlans } = require('../database/migrations/migratePlansToStandard');
const { ALLOWED_TRIAL_PLANS, DEFAULT_TRIAL_POLICY, sanitizeTrialPolicy } = require('../services/selfServePreview');
const { canUseGrowthContactSync } = require('../services/growthContactSync');

describe('Standard plans: Free Trial, Growth, Premium', () => {
  test('prices and public order', () => {
    expect(STANDARD_PLANS.map((p) => [p.name, p.monthlyPrice, p.yearlyPrice])).toEqual([
      ['free_trial', 0, null],
      ['growth', 1499, 14990],
      ['premium', 2999, 29990]
    ]);
    expect(STANDARD_PLANS.every((p) => p.isPublished && p.isActive)).toBe(true);
    expect(PREMIUM_PLAN.isPopular).toBe(true);
  });

  test('every Growth page and feature is also in Premium', () => {
    for (const page of GROWTH_PLAN.allowedPages) expect(PREMIUM_PLAN.allowedPages).toContain(page);
    for (const [key, on] of Object.entries(GROWTH_PLAN.features)) {
      if (on) expect(PREMIUM_PLAN.features[key]).toBe(true);
    }
  });

  test('the trial has the store features so a new merchant sees real results', () => {
    for (const key of ['aiAutomation', 'knowledgeBase', 'abandonedCartRecovery', 'productCatalogSync', 'broadcasts', 'whatsappContactSync']) {
      expect(FREE_TRIAL_PLAN.features[key]).toBe(true);
    }
    for (const page of ['orders', 'abandoned_carts', 'products', 'live-chat', 'contacts']) {
      expect(FREE_TRIAL_PLAN.allowedPages).toContain(page);
    }
  });

  test('Premium-only features stay off in Growth and the trial', () => {
    for (const key of ['whatsappAutomations', 'advancedAnalytics', 'escalations', 'developerApi', 'audienceSegmentation']) {
      expect(isFeatureAllowed('premium', key)).toBe(true);
      expect(isFeatureAllowed('growth', key)).toBe(false);
      expect(isFeatureAllowed('free_trial', key)).toBe(false);
    }
    for (const page of ['analytics', 'escalations', 'leads', 'api-keys']) {
      expect(GROWTH_PLAN.allowedPages).not.toContain(page);
      expect(PREMIUM_PLAN.allowedPages).toContain(page);
    }
  });

  test('limits reach the plan fallbacks', () => {
    expect(getPlanLimit('free_trial', 'maxAiRepliesPerMonth')).toBe(100);
    expect(getPlanLimit('growth', 'maxAiRepliesPerMonth')).toBe(2000);
    expect(getPlanLimit('premium', 'maxAiRepliesPerMonth')).toBe(10000);
    expect(getPlanLimit('premium', 'maxWhatsAppConnections')).toBe(3);
    expect(getPlanLimit('growth', 'maxConversations')).toBe(-1);
    expect(PLAN_DEFINITIONS.starter).toBeDefined(); // legacy plan kept
    expect(normalizePlanName('premium')).toBe('premium');
    expect(normalizePlanName('free_trial')).toBe('free_trial');
  });

  test('fresh databases get the same records, and Starter is off the pricing page', () => {
    const byName = Object.fromEntries(defaultPlans.map((p) => [p.name, p]));
    expect(byName.free_trial).toBe(FREE_TRIAL_PLAN);
    expect(byName.growth).toBe(GROWTH_PLAN);
    expect(byName.premium).toBe(PREMIUM_PLAN);
    expect(byName.starter.isPublished).toBe(false);
    expect(byName.starter.isActive).toBe(true);
  });

  test('sign-ups start on Free Trial', () => {
    expect(DEFAULT_TRIAL_POLICY.defaultPlan).toBe('free_trial');
    expect(STANDARD_TRIAL_POLICY.defaultPlan).toBe('free_trial');
    expect(ALLOWED_TRIAL_PLANS).toEqual(expect.arrayContaining(['free_trial', 'growth', 'premium', 'starter']));
    expect(sanitizeTrialPolicy({ defaultPlan: 'premium' }).defaultPlan).toBe('premium');
  });

  test('contact sync follows the plan feature', () => {
    const future = new Date(Date.now() + 86400000);
    const base = { isActive: true, subscriptionStatus: 'active', subscriptionEndDate: future };
    expect(canUseGrowthContactSync({ ...base, subscriptionPlan: 'growth' })).toBe(true);
    expect(canUseGrowthContactSync({ ...base, subscriptionPlan: 'premium' })).toBe(true);
    expect(canUseGrowthContactSync({ ...base, subscriptionPlan: 'free_trial', subscriptionStatus: 'trial' })).toBe(true);
    expect(canUseGrowthContactSync({ ...base, subscriptionPlan: 'starter' })).toBe(false);
    expect(canUseGrowthContactSync({ ...base, subscriptionPlan: 'growth', subscriptionEndDate: new Date(Date.now() - 1000) })).toBe(false);
  });
});
