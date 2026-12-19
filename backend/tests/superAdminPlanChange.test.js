const mongoose = require('mongoose');
const Admin = require('../models/Admin');
const PricingPlan = require('../models/PricingPlan');
const { updateUserSubscription } = require('../controllers/superAdmin/superAdminController');
const { GROWTH_PLAN, PREMIUM_PLAN } = require('../config/standardPlans');

const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

afterEach(() => jest.restoreAllMocks());

function merchantOn(planName, planId) {
  return {
    _id: new mongoose.Types.ObjectId(),
    subscriptionPlan: planName,
    pricingPlanId: planId,
    allowedPages: ['dashboard'],
    save: jest.fn().mockResolvedValue(undefined)
  };
}

test('changing the plan in Super Admin links the new plan record and its pages', async () => {
  const oldPlanId = new mongoose.Types.ObjectId();
  const growthId = new mongoose.Types.ObjectId();
  const user = merchantOn('free_trial', oldPlanId);
  jest.spyOn(Admin, 'findById').mockResolvedValue(user);
  jest.spyOn(PricingPlan, 'findOne').mockResolvedValue({ _id: growthId, name: 'growth', allowedPages: GROWTH_PLAN.allowedPages });

  const res = response();
  await updateUserSubscription({ params: { id: String(user._id) }, body: { subscriptionPlan: 'growth' } }, res);

  expect(user.subscriptionPlan).toBe('growth');
  expect(user.pricingPlanId).toBe(growthId);
  expect(user.allowedPages).toEqual(GROWTH_PLAN.allowedPages);
  expect(user.save).toHaveBeenCalled();
});

test('moving down from Premium removes the Premium-only pages', async () => {
  const user = merchantOn('premium', new mongoose.Types.ObjectId());
  user.allowedPages = PREMIUM_PLAN.allowedPages;
  jest.spyOn(Admin, 'findById').mockResolvedValue(user);
  jest.spyOn(PricingPlan, 'findOne').mockResolvedValue({ _id: new mongoose.Types.ObjectId(), name: 'growth', allowedPages: GROWTH_PLAN.allowedPages });

  await updateUserSubscription({ params: { id: String(user._id) }, body: { subscriptionPlan: 'growth' } }, response());

  expect(user.allowedPages).not.toContain('analytics');
  expect(user.allowedPages).not.toContain('leads');
});

test('saving only the price leaves the plan link alone', async () => {
  const planId = new mongoose.Types.ObjectId();
  const user = merchantOn('growth', planId);
  jest.spyOn(Admin, 'findById').mockResolvedValue(user);
  const findOne = jest.spyOn(PricingPlan, 'findOne');

  await updateUserSubscription({ params: { id: String(user._id) }, body: { monthlyPrice: 999 } }, response());

  expect(findOne).not.toHaveBeenCalled();
  expect(user.pricingPlanId).toBe(planId);
  expect(user.monthlyPrice).toBe(999);
});
