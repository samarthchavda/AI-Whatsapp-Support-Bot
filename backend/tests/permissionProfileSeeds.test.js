const { DEFAULT_PROFILES_META } = require('../database/seeders/seedPermissionProfiles');
const { OLD_KEYS } = require('../database/migrations/removeOldProfiles');
const { PERMISSION_PROFILES } = require('../constants/permissionProfiles');
const { STANDARD_PLANS } = require('../config/standardPlans');

test('there is one built-in profile per plan, with the pages of that plan', () => {
  expect(DEFAULT_PROFILES_META.map((p) => p.key)).toEqual(['free_trial', 'growth', 'premium']);
  STANDARD_PLANS.forEach((plan, i) => {
    expect(DEFAULT_PROFILES_META[i].pages).toEqual(plan.allowedPages);
    expect(PERMISSION_PROFILES[plan.permissionProfile]).toBeDefined();
  });
});

test('startup does not bring back a profile that the clean-up deletes', () => {
  expect(DEFAULT_PROFILES_META.filter((p) => OLD_KEYS.includes(p.key))).toEqual([]);
});
