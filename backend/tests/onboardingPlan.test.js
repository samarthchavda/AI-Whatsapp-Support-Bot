const Admin = require('../models/Admin');
const PricingPlan = require('../models/PricingPlan');
const { onboardCustomer } = require('../controllers/superAdmin/onboardingWizardController');

const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
const body = { name: 'A', email: 'a@example.com', password: 'secret-1', sendWelcomeEmail: false };

afterEach(() => jest.restoreAllMocks());

test('onboarding refuses a removed plan instead of creating a merchant without a plan', async () => {
  jest.spyOn(Admin, 'findOne').mockResolvedValue(null);
  jest.spyOn(PricingPlan, 'findOne').mockResolvedValue(null);
  const save = jest.spyOn(Admin.prototype, 'save').mockResolvedValue();
  const res = response();
  await onboardCustomer({ body: { ...body, subscriptionPlan: 'crm_connect' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(save).not.toHaveBeenCalled();
});

test('a trial started from onboarding has an end date', async () => {
  jest.spyOn(Admin, 'findOne').mockResolvedValue(null);
  jest.spyOn(PricingPlan, 'findOne').mockResolvedValue({ name: 'free_trial', monthlyPrice: 0, trialDays: 14 });
  let saved;
  jest.spyOn(Admin.prototype, 'save').mockImplementation(function save() { saved = this; return Promise.resolve(this); });
  await onboardCustomer({ body: { ...body, subscriptionPlan: 'free_trial', subscriptionStatus: 'trial' } }, response());
  const days = (saved.subscriptionEndDate - saved.subscriptionStartDate) / 86400000;
  expect(days).toBe(14);
});
