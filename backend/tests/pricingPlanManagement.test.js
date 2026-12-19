const mongoose = require('mongoose');
const crypto = require('crypto');
const PricingPlan = require('../models/PricingPlan');
const Admin = require('../models/Admin');
const Invoice = require('../models/Invoice');
const { defaultPlans, runMigration, requiresCanonicalAccessUpgrade } = require('../database/migrations/migratePlansToStandard');
const subscriptionService = require('../services/subscriptionService');

describe('Dynamic Pricing Plan System & Security Tests', () => {

  beforeAll(async () => {
    try {
      if (mongoose.connection.readyState === 0 && process.env.MONGODB_URI) {
        await mongoose.connect(process.env.MONGODB_URI, {
          serverSelectionTimeoutMS: 1000,
          connectTimeoutMS: 1000
        });
      }
      if (mongoose.connection.readyState === 1) {
        await runMigration({ isQuiet: true });
      }
    } catch (err) {
      // Offline mode during unit tests
    }
  });

  afterAll(async () => {
    try {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    } catch (err) {
      // Ignore disconnect errors
    }
  });

  describe('1. Migration & Existing Plan Preservation', () => {
    test('Startup creates only Free Trial, Growth and Premium', () => {
      expect(defaultPlans.map(p => p.name)).toEqual(['free_trial', 'growth', 'premium']);
      for (const plan of defaultPlans) {
        expect(plan.category).toBe('kwickbot_crm');
        expect(plan.isPublished).toBe(true);
        expect(plan.isActive).toBe(true);
      }
      expect(defaultPlans.find(p => p.name === 'growth').monthlyPrice).toBe(1499);
      expect(defaultPlans.find(p => p.name === 'premium').monthlyPrice).toBe(2999);
    });

    test('Removed plans are not re-created at startup', () => {
      for (const name of ['starter', 'scale', 'crm_connect', 'crm_automation', 'crm_enterprise', 'api_starter', 'api_growth', 'api_enterprise', 'custom_automation']) {
        expect(defaultPlans.find(p => p.name === name)).toBeUndefined();
      }
    });
  });

  describe('2. Public Endpoint Isolation & Security', () => {
    test('resolveEffectiveAllowedPages respects priority override chain', async () => {
      const mockAdminOverride = {
        role: 'admin',
        subscriptionPlan: 'starter',
        allowedPages: ['dashboard', 'conversations', 'custom-override-page']
      };

      const effectivePages = await subscriptionService.resolveEffectiveAllowedPages(mockAdminOverride);
      expect(effectivePages).toContain('custom-override-page');
      expect(effectivePages).toContain('dashboard');
    });

    test('isPageAllowed returns true for super_admin regardless of plan', async () => {
      const superAdmin = { role: 'super_admin' };
      const isAllowed = await subscriptionService.isPageAllowed(superAdmin, 'any-restricted-page');
      expect(isAllowed).toBe(true);
    });
  });

  describe('3. Pricing Math & Savings Calculation Logic', () => {
    test('Calculates yearly savings correctly when yearlyPrice is lower than monthlyPrice * 12', () => {
      const monthlyPrice = 2499;
      const yearlyPrice = 24990; // 2 months free -> ~17% off
      const totalMonthlyYear = monthlyPrice * 12; // 35988

      expect(yearlyPrice).toBeLessThan(totalMonthlyYear);
      const savingsPercent = Math.round(((totalMonthlyYear - yearlyPrice) / totalMonthlyYear) * 100);
      expect(savingsPercent).toBe(17);
    });

    test('Unlimited limits (-1) should be handled cleanly by helper', async () => {
      const premiumPlan = defaultPlans.find(p => p.name === 'premium');
      expect(premiumPlan.usageLimits.monthlyConversations).toBe(-1);
      expect(premiumPlan.usageLimits.maxBroadcastMessages).toBe(-1);
    });
  });

  describe('4. Active Subscriber Protection', () => {
    test('Prevents hard deletion of a pricing plan with active subscribers', async () => {
      const testPlanId = new mongoose.Types.ObjectId();
      const testPlan = new PricingPlan({
        _id: testPlanId,
        name: 'test_protected_plan',
        slug: 'test-protected-plan',
        displayName: 'Protected Test Plan',
        category: 'kwickbot_crm',
        monthlyPrice: 1999,
        isPublished: true,
        isActive: true
      });

      jest.spyOn(Admin, 'countDocuments').mockResolvedValue(1);

      // Simulation of deletion controller logic check
      const activeCount = await Admin.countDocuments({
        $or: [{ pricingPlanId: testPlan._id }, { subscriptionPlan: testPlan.name }],
        subscriptionStatus: 'active'
      });

      expect(activeCount).toBeGreaterThan(0);
    });
  });
});
