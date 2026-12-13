jest.mock('../services/subscriptionService', () => ({
  validateSubscriptionStatus: jest.fn(() => ({ valid: true }))
}));
jest.mock('../services/selfServePreview', () => ({ isSelfServePreview: jest.fn(() => false) }));
jest.mock('../models/PricingPlan', () => ({ findOne: jest.fn() }));

const Admin = require('../models/Admin');
const PricingPlan = require('../models/PricingPlan');
const mongoose = require('mongoose');
const subscriptionService = require('../services/subscriptionService');
const { isSelfServePreview } = require('../services/selfServePreview');
const apiKeyAuth = require('../middleware/apiKeyAuth');
const requireDeveloperFeature = require('../middleware/developerFeature');
const { hasDeveloperEntitlement } = require('../services/developerEntitlements');

const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() });
const merchant = (plan) => ({ _id: 'merchant-1', role: 'admin', isActive: true, subscriptionPlan: plan, subscriptionStatus: 'active' });

beforeEach(() => {
  jest.clearAllMocks();
  subscriptionService.validateSubscriptionStatus.mockReturnValue({ valid: true });
  isSelfServePreview.mockReturnValue(false);
  PricingPlan.findOne.mockReturnValue({
    sort: () => ({ select: () => ({ lean: async () => ({ displayName: 'Premium' }) }) })
  });
});

afterEach(() => jest.restoreAllMocks());

test('existing API key stops working after a downgrade to Growth', async () => {
  jest.spyOn(Admin, 'findOne').mockResolvedValueOnce(merchant('growth'));
  const req = { headers: { 'x-api-key': 'kw_live_old' }, query: {} };
  const res = response();
  const next = jest.fn();

  await apiKeyAuth(req, res, next);

  expect(res.status).toHaveBeenCalledWith(403);
  expect(res.json.mock.calls[0][0].error).toContain('Premium');
  expect(next).not.toHaveBeenCalled();
});

test('Premium API key and webhook access follow live plan features', async () => {
  jest.spyOn(Admin, 'findOne').mockResolvedValueOnce(merchant('premium'));
  const req = { headers: { 'x-api-key': 'kw_live_premium' }, query: {} };
  const res = response();
  const next = jest.fn();

  await apiKeyAuth(req, res, next);
  expect(next).toHaveBeenCalledTimes(1);

  const webhookNext = jest.fn();
  await requireDeveloperFeature('customWebhooks')({ admin: merchant('premium') }, response(), webhookNext);
  expect(webhookNext).toHaveBeenCalledTimes(1);
});

test('trial and expired subscriptions cannot access Developer API', async () => {
  isSelfServePreview.mockReturnValue(true);
  expect(await hasDeveloperEntitlement(merchant('premium'), ['developerApi'])).toBe(false);

  isSelfServePreview.mockReturnValue(false);
  subscriptionService.validateSubscriptionStatus.mockReturnValue({ valid: false });
  expect(await hasDeveloperEntitlement(merchant('premium'), ['developerApi'])).toBe(false);
});

test('connected database uses live plan flags and denies missing plans', async () => {
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 });
  try {
    PricingPlan.findOne.mockReturnValue({
      select: () => ({ lean: async () => ({ features: { developerApi: false, apiKeys: false } }) })
    });
    expect(await hasDeveloperEntitlement(merchant('growth'), ['developerApi', 'apiKeys'])).toBe(false);

    PricingPlan.findOne.mockReturnValue({
      select: () => ({ lean: async () => ({ features: { developerApi: true, apiKeys: true } }) })
    });
    expect(await hasDeveloperEntitlement(merchant('premium'), ['developerApi', 'apiKeys'])).toBe(true);

    PricingPlan.findOne.mockReturnValue({ select: () => ({ lean: async () => null }) });
    expect(await hasDeveloperEntitlement(merchant('premium'), ['developerApi', 'apiKeys'])).toBe(false);
  } finally {
    delete mongoose.connection.readyState;
  }
});
