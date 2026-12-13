import { requiredPlanName } from './planRequirements';

const plans = [
  { name: 'growth', displayName: 'Growth Plan', category: 'kwickbot_crm', isActive: true, isPublished: true, monthlyPrice: 1499, features: { developerApi: false, scheduledBroadcasts: true } },
  { name: 'premium', displayName: 'Premium', category: 'kwickbot_crm', isActive: true, isPublished: true, monthlyPrice: 2999, features: { developerApi: true, apiKeys: true, customWebhooks: true, scheduledBroadcasts: true } }
];

test('upgrade labels use the cheapest published plan with the actual feature', () => {
  expect(requiredPlanName(plans, ['developerApi', 'apiKeys'])).toBe('Premium');
  expect(requiredPlanName(plans, 'scheduledBroadcasts')).toBe('Growth Plan');
  expect(requiredPlanName(plans, 'customWebhooks')).toBe('Premium');
  expect(requiredPlanName([{ ...plans[0], features: { developerApi: true } }, plans[1]], 'developerApi')).toBe('Growth Plan');
});
