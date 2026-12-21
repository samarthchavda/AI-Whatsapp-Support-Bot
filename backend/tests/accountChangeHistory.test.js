const mongoose = require('mongoose');
const Admin = require('../models/Admin');
const AuditLog = require('../models/AuditLog');
const auditLogService = require('../services/auditLogService');

jest.mock('../services/auditLogService', () => ({
  ...jest.requireActual('../services/auditLogService'),
  logAction: jest.fn().mockResolvedValue({})
}));

const { updateUserSubscription, toggleUserStatus } = require('../controllers/superAdmin/superAdminController');
const { getAccountHistory, billingFlags } = require('../services/accountChangeService');

const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
const actor = { _id: new mongoose.Types.ObjectId(), email: 'boss@example.com', role: 'super_admin' };
const merchant = (extra = {}) => ({
  _id: new mongoose.Types.ObjectId(),
  businessName: 'Shop',
  subscriptionPlan: 'growth',
  subscriptionStatus: 'trial',
  monthlyPrice: 1499,
  isActive: true,
  save: jest.fn().mockResolvedValue(undefined),
  ...extra
});

afterEach(() => {
  jest.restoreAllMocks();
  auditLogService.logAction.mockClear();
});

test('a price change is logged with the old and new price and who did it', async () => {
  const user = merchant();
  jest.spyOn(Admin, 'findById').mockResolvedValue(user);
  await updateUserSubscription({ admin: actor, params: { id: String(user._id) }, body: { monthlyPrice: 999 } }, response());

  expect(auditLogService.logAction).toHaveBeenCalledTimes(1);
  const entry = auditLogService.logAction.mock.calls[0][0];
  expect(entry).toMatchObject({ action: 'account_plan_changed', actor, target: String(user._id) });
  expect(entry.details.changes).toEqual([{ field: 'monthlyPrice', from: 1499, to: 999 }]);
});

test('saving the same values writes no change entry', async () => {
  const user = merchant();
  jest.spyOn(Admin, 'findById').mockResolvedValue(user);
  await updateUserSubscription({ admin: actor, params: { id: String(user._id) }, body: { monthlyPrice: 1499 } }, response());
  expect(auditLogService.logAction).not.toHaveBeenCalled();
});

test('deactivating an account is logged', async () => {
  const user = merchant();
  jest.spyOn(Admin, 'findById').mockResolvedValue(user);
  await toggleUserStatus({ admin: actor, params: { id: String(user._id) } }, response());
  expect(auditLogService.logAction.mock.calls[0][0].details.changes).toEqual([{ field: 'isActive', from: true, to: false }]);
});

test('older log entries appear in the history with the values that were saved', async () => {
  const lean = jest.fn().mockResolvedValue([{
    _id: 'x', action: 'update_users_subscription', actorEmail: 'boss@example.com', createdAt: new Date(),
    details: { payload: { subscriptionPlan: 'growth', monthlyPrice: 0 } }
  }]);
  jest.spyOn(AuditLog, 'find').mockReturnValue({ sort: () => ({ limit: () => ({ lean }) }) });
  const [entry] = await getAccountHistory('abc');
  expect(entry.oldValuesRecorded).toBe(false);
  expect(entry.changes).toEqual([{ field: 'subscriptionPlan', to: 'growth' }, { field: 'monthlyPrice', to: 0 }]);
});

describe('billing flags', () => {
  const plan = { monthlyPrice: 2999, yearlyPrice: 29990 };
  const active = { role: 'admin', subscriptionStatus: 'active', monthlyPrice: 2999 };

  test('active with no paid invoice is flagged; with a payment it is not', () => {
    expect(billingFlags(active, { paid: 0, plan }).activeWithoutPayment).toBe(true);
    expect(billingFlags(active, { paid: 2999, plan }).activeWithoutPayment).toBe(false);
  });
  test('trial accounts and super admins are never flagged', () => {
    expect(billingFlags({ ...active, subscriptionStatus: 'trial' }, { plan }).activeWithoutPayment).toBe(false);
    expect(billingFlags({ ...active, role: 'super_admin' }, { plan }).activeWithoutPayment).toBe(false);
  });
  test('test accounts are never flagged', () => {
    expect(billingFlags({ ...active, isTestAccount: true }, { plan }).activeWithoutPayment).toBe(false);
  });
  test('a yearly account may store the monthly share of the yearly price', () => {
    expect(billingFlags({ ...active, billingCycle: 'yearly', monthlyPrice: 2499.17 }, { plan }).customPrice).toBe(false);
  });
  test('a price other than the list price is a custom price, using the billing cycle', () => {
    expect(billingFlags(active, { plan }).customPrice).toBe(false);
    expect(billingFlags({ ...active, monthlyPrice: 1499 }, { plan })).toMatchObject({ customPrice: true, listPrice: 2999 });
    expect(billingFlags({ ...active, billingCycle: 'yearly', monthlyPrice: 29990 }, { plan }).customPrice).toBe(false);
  });
});
