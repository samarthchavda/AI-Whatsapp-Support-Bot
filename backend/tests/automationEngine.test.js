jest.mock('../models/Automation', () => ({ find: jest.fn(), findById: jest.fn() }));
jest.mock('../models/AutomationRun', () => ({
  create: jest.fn(), findOne: jest.fn(), findOneAndUpdate: jest.fn(), updateOne: jest.fn(), updateMany: jest.fn()
}));
jest.mock('../models/AutomationMessage', () => ({ create: jest.fn() }));
jest.mock('../models/Admin', () => ({ findById: jest.fn() }));
jest.mock('../models/Order', () => ({ findById: jest.fn() }));
jest.mock('../models/AbandonedCart', () => ({ findById: jest.fn() }));
jest.mock('../models/Template', () => ({ findOne: jest.fn() }));
jest.mock('../services/whatsappCloudAPI', () => ({ sendTemplateMessage: jest.fn() }));
jest.mock('../services/featureFlagService', () => ({ isFeatureEnabled: jest.fn() }));
jest.mock('../services/subscriptionService', () => ({
  validateSubscriptionStatus: jest.fn(() => ({ valid: true })),
  isFeatureAllowed: jest.fn(() => true)
}));

const Automation = require('../models/Automation');
const AutomationRun = require('../models/AutomationRun');
const AutomationMessage = require('../models/AutomationMessage');
const Admin = require('../models/Admin');
const Order = require('../models/Order');
const AbandonedCart = require('../models/AbandonedCart');
const Template = require('../models/Template');
const whatsappCloudAPI = require('../services/whatsappCloudAPI');
const { isFeatureEnabled } = require('../services/featureFlagService');
const subscriptionService = require('../services/subscriptionService');
const engine = require('../services/automation/engine');

const lean = (value) => ({ lean: jest.fn().mockResolvedValue(value), select: jest.fn().mockReturnThis() });
const leanSelect = (value) => ({ select: jest.fn(() => ({ lean: jest.fn().mockResolvedValue(value) })) });

const admin = {
  _id: 'admin1',
  subscriptionPlan: 'growth',
  businessName: 'Kurta House',
  whatsappConnected: true,
  whatsappAccessToken: 'merchant-token',
  whatsappPhoneNumberId: 'merchant-phone-id',
  whatsappBusinessAccountId: 'waba-1'
};

const automation = (overrides = {}) => ({
  _id: 'auto1',
  adminId: 'admin1',
  name: 'Cart recovery',
  status: 'active',
  deletedAt: null,
  trigger: { event: 'cart_abandoned', platform: 'any' },
  conditions: [],
  steps: [
    { delayMinutes: 60, templateName: 'cart_1', templateLanguage: 'en_US', variables: [{ slot: '1', source: 'customer_first_name' }, { slot: '2', source: 'checkout_url' }] },
    { delayMinutes: 1380, templateName: 'cart_2', templateLanguage: 'en_US', variables: [] }
  ],
  rules: { stopOnOrder: true, frequencyCapDays: 0, minCartValue: 0, quietHours: { enabled: false } },
  phonePriority: ['shipping', 'billing', 'customer'],
  ...overrides
});

const cart = { _id: 'cart1', customerName: 'Riya Shah', customerPhone: '9876543210', totalAmount: 900, items: [], checkoutUrl: 'https://shop/checkout/1', status: 'abandoned' };
const now = new Date('2026-12-05T06:30:00Z');

beforeEach(() => {
  jest.clearAllMocks();
  Template.findOne.mockReturnValue(lean({ metaTemplateId: 'real-meta-template' }));
  isFeatureEnabled.mockResolvedValue(true);
  subscriptionService.isFeatureAllowed.mockReturnValue(true);
  Admin.findById.mockReturnValue(lean(admin));
  AutomationRun.updateOne.mockResolvedValue({});
  AutomationRun.updateMany.mockResolvedValue({ modifiedCount: 0 });
  AutomationMessage.create.mockImplementation(async (doc) => ({ _id: 'msg1', ...doc }));
});

describe('handleEvent', () => {
  const event = { adminId: 'admin1', event: 'cart_abandoned', subjectId: 'cart1', doc: cart };

  test('does nothing while the engine switch is off', async () => {
    isFeatureEnabled.mockResolvedValue(false);
    const result = await engine.handleEvent(event, { now });
    expect(result.reason).toBe('engine_off');
    expect(Automation.find).not.toHaveBeenCalled();
    expect(AutomationRun.create).not.toHaveBeenCalled();
  });

  test('does nothing when the plan does not include automations', async () => {
    subscriptionService.isFeatureAllowed.mockReturnValue(false);
    expect((await engine.handleEvent(event, { now })).reason).toBe('plan_not_allowed');
  });

  test('schedules the first step after its wait', async () => {
    Automation.find.mockReturnValue(lean([automation()]));
    AutomationRun.create.mockResolvedValue({ _id: 'run1' });
    const result = await engine.handleEvent(event, { now });
    expect(result.started).toBe(1);
    const created = AutomationRun.create.mock.calls[0][0];
    expect(created.customerPhone).toBe('9876543210');
    expect(created.nextRunAt.toISOString()).toBe('2026-12-05T07:30:00.000Z');
    expect(created.idempotencyKey).toBe('auto1:cart_abandoned:cart1');
  });

  test('the same cart never starts the same automation twice', async () => {
    Automation.find.mockReturnValue(lean([automation()]));
    AutomationRun.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));
    const result = await engine.handleEvent(event, { now });
    expect(result.started).toBe(0);
    expect(result.results[0].skipped).toBe('already_started');
  });

  test('skips on conditions, minimum value and frequency cap', async () => {
    Automation.find.mockReturnValue(lean([
      automation({ _id: 'a', conditions: [{ field: 'order_total', operator: 'gt', value: 5000 }] }),
      automation({ _id: 'b', rules: { minCartValue: 1000 } }),
      automation({ _id: 'c', rules: { frequencyCapDays: 7 } })
    ]));
    AutomationRun.findOne.mockReturnValue(leanSelect({ _id: 'old' }));
    const result = await engine.handleEvent(event, { now });
    expect(result.results.map((r) => r.skipped)).toEqual(['conditions_not_met', 'below_min_value', 'frequency_cap']);
    expect(AutomationRun.create).not.toHaveBeenCalled();
  });

  test('old events and orders placed before switch-on never start (sync back-fill)', async () => {
    Automation.find.mockReturnValue(lean([automation({ activatedAt: new Date('2026-12-05T06:00:00Z') })]));
    expect((await engine.handleEvent({ ...event, occurredAt: new Date('2026-12-03T06:00:00Z') }, { now })).reason).toBe('event_too_old');
    const before = await engine.handleEvent({ ...event, occurredAt: new Date('2026-12-05T05:00:00Z') }, { now });
    expect(before.results[0].skipped).toBe('before_activation');
    expect(AutomationRun.create).not.toHaveBeenCalled();
  });

  test('placeholder phones are never messaged', async () => {
    Automation.find.mockReturnValue(lean([automation()]));
    const result = await engine.handleEvent({ ...event, doc: { ...cart, customerPhone: 'shopify-order-1234567890123' } }, { now });
    expect(result.results[0].skipped).toBe('no_phone');
  });

  test('only matches the automation platform', async () => {
    Automation.find.mockReturnValue(lean([automation({ trigger: { event: 'cart_abandoned', platform: 'woocommerce' } })]));
    const result = await engine.handleEvent({ ...event, platform: 'shopify' }, { now });
    expect(result.reason).toBe('no_automations');
  });
});

describe('processRun', () => {
  const run = { _id: 'run1', adminId: 'admin1', automationId: 'auto1', triggerEvent: 'cart_abandoned', subject: { type: 'cart', id: 'cart1' }, customerPhone: '919876543210', currentStep: 0, context: {} };

  test('sends with the merchant credentials and schedules the next step', async () => {
    Automation.findById.mockReturnValue(lean(automation()));
    AbandonedCart.findById.mockReturnValue(lean(cart));
    whatsappCloudAPI.sendTemplateMessage.mockResolvedValue({ success: true, messageId: 'wamid.1' });

    const result = await engine.processRun(run, { now });

    expect(whatsappCloudAPI.sendTemplateMessage).toHaveBeenCalledWith(
      '919876543210', 'cart_1', 'en_US', ['Riya', 'https://shop/checkout/1'],
      { accessToken: 'merchant-token', phoneNumberId: 'merchant-phone-id', businessAccountId: 'waba-1' },
      null
    );
    expect(AutomationMessage.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'sent', waMessageId: 'wamid.1' }));
    expect(result).toEqual({ runId: 'run1', status: 'scheduled', currentStep: 1 });
    const update = AutomationRun.updateOne.mock.calls[0][1].$set;
    expect(update.nextRunAt.toISOString()).toBe('2026-12-06T05:30:00.000Z');
  });

  test('never sends without merchant WhatsApp credentials', async () => {
    Admin.findById.mockReturnValue(lean({ ...admin, whatsappConnected: false, whatsappConnections: [] }));
    Automation.findById.mockReturnValue(lean(automation()));
    AbandonedCart.findById.mockReturnValue(lean(cart));
    const result = await engine.processRun(run, { now });
    expect(whatsappCloudAPI.sendTemplateMessage).not.toHaveBeenCalled();
    expect(result).toEqual({ runId: 'run1', status: 'failed', stopReason: 'whatsapp_not_connected' });
    expect(AutomationMessage.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'skipped', reason: 'whatsapp_not_connected' }));
  });

  test('never sends a locally approved placeholder template', async () => {
    Automation.findById.mockReturnValue(lean(automation()));
    AbandonedCart.findById.mockReturnValue(lean(cart));
    Template.findOne.mockReturnValue(lean({ metaTemplateId: 'meta_existing_cart_123' }));
    const result = await engine.processRun(run, { now });
    expect(whatsappCloudAPI.sendTemplateMessage).not.toHaveBeenCalled();
    expect(result.stopReason).toBe('template_not_approved_in_sending_waba');
  });

  test('stops when the cart is already recovered', async () => {
    Automation.findById.mockReturnValue(lean(automation()));
    AbandonedCart.findById.mockReturnValue(lean({ ...cart, status: 'recovered' }));
    const result = await engine.processRun(run, { now });
    expect(result.stopReason).toBe('cart_recovered');
    expect(whatsappCloudAPI.sendTemplateMessage).not.toHaveBeenCalled();
  });

  test('stops when the automation was paused', async () => {
    Automation.findById.mockReturnValue(lean(automation({ status: 'paused' })));
    expect((await engine.processRun(run, { now })).stopReason).toBe('automation_paused');
  });

  test('waits for quiet hours to end', async () => {
    Automation.findById.mockReturnValue(lean(automation({
      rules: { stopOnOrder: true, quietHours: { enabled: true, start: '21:00', end: '09:00', timezone: 'Asia/Kolkata' } }
    })));
    AbandonedCart.findById.mockReturnValue(lean(cart));
    const late = new Date('2026-12-05T18:00:00Z'); // 23:30 IST
    const result = await engine.processRun(run, { now: late });
    expect(result.delayedUntil.toISOString()).toBe('2026-12-06T03:30:00.000Z');
    expect(whatsappCloudAPI.sendTemplateMessage).not.toHaveBeenCalled();
  });

  test('marks the run failed when Meta rejects the message', async () => {
    Automation.findById.mockReturnValue(lean(automation()));
    AbandonedCart.findById.mockReturnValue(lean(cart));
    whatsappCloudAPI.sendTemplateMessage.mockResolvedValue({ success: false, error: 'Template not found' });
    const result = await engine.processRun(run, { now });
    expect(result).toEqual({ runId: 'run1', status: 'failed', stopReason: 'Template not found' });
    expect(AutomationMessage.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }));
  });

  test('completes after the last step', async () => {
    Automation.findById.mockReturnValue(lean(automation()));
    AbandonedCart.findById.mockReturnValue(lean(cart));
    whatsappCloudAPI.sendTemplateMessage.mockResolvedValue({ success: true, messageId: 'wamid.2' });
    const result = await engine.processRun({ ...run, currentStep: 1 }, { now });
    expect(result.status).toBe('completed');
  });

  test('fails a step that has no template instead of sending', async () => {
    Automation.findById.mockReturnValue(lean(automation({ steps: [{ delayMinutes: 0, templateName: '' }] })));
    expect((await engine.processRun(run, { now })).stopReason).toBe('no_template');
    expect(whatsappCloudAPI.sendTemplateMessage).not.toHaveBeenCalled();
  });

  test('uses the name saved on the run when the cart is gone', async () => {
    Automation.findById.mockReturnValue(lean(automation()));
    AbandonedCart.findById.mockReturnValue(lean(null));
    whatsappCloudAPI.sendTemplateMessage.mockResolvedValue({ success: true, messageId: 'wamid.3' });
    await engine.processRun({ ...run, customerName: 'Riya Shah', context: { checkoutUrl: 'https://shop/c/9' } }, { now });
    expect(whatsappCloudAPI.sendTemplateMessage.mock.calls[0][3]).toEqual(['Riya', 'https://shop/c/9']);
  });

  test('stops order runs when the order was cancelled', async () => {
    Automation.findById.mockReturnValue(lean(automation({ trigger: { event: 'order_created' } })));
    Order.findById.mockReturnValue(lean({ status: 'cancelled' }));
    const result = await engine.processRun({ ...run, triggerEvent: 'order_created', subject: { type: 'order', id: 'o1' } }, { now });
    expect(result.stopReason).toBe('order_cancelled');
  });
});

describe('processDueRuns', () => {
  test('an explicit test merchant can run while the global switch stays off', async () => {
    const previous = process.env.AUTOMATION_TEST_MERCHANT_IDS;
    const merchantId = '507f1f77bcf86cd799439011';
    try {
      process.env.AUTOMATION_TEST_MERCHANT_IDS = merchantId;
      isFeatureEnabled.mockResolvedValue(false);
      AutomationRun.findOneAndUpdate.mockReturnValue(lean(null));
      expect(await engine.engineEnabledFor(merchantId)).toBe(true);
      expect(await engine.engineEnabledFor('507f1f77bcf86cd799439012')).toBe(false);
      await engine.processDueRuns({ now });
      expect(AutomationRun.findOneAndUpdate.mock.calls[0][0]).toEqual({
        adminId: { $in: [merchantId] }, status: 'scheduled', nextRunAt: { $lte: now }
      });
    } finally {
      if (previous === undefined) delete process.env.AUTOMATION_TEST_MERCHANT_IDS;
      else process.env.AUTOMATION_TEST_MERCHANT_IDS = previous;
    }
  });

  test('does nothing while the engine switch is off', async () => {
    isFeatureEnabled.mockResolvedValue(false);
    expect((await engine.processDueRuns({ now })).reason).toBe('engine_off');
    expect(AutomationRun.findOneAndUpdate).not.toHaveBeenCalled();
  });

  test('claims runs atomically until none are due', async () => {
    AutomationRun.findOneAndUpdate
      .mockReturnValueOnce(lean({ _id: 'r1', automationId: 'gone', adminId: 'admin1', currentStep: 0, subject: { type: 'cart' } }))
      .mockReturnValueOnce(lean(null));
    Automation.findById.mockReturnValue(lean(null));
    const result = await engine.processDueRuns({ now });
    expect(result.processed).toBe(1);
    expect(result.results[0].stopReason).toBe('automation_deleted');
    expect(AutomationRun.findOneAndUpdate.mock.calls[0][0]).toEqual({ status: 'scheduled', nextRunAt: { $lte: now } });
    // stale "processing" runs are failed, not retried
    expect(AutomationRun.updateMany.mock.calls[0][1].$set.status).toBe('failed');
  });
});

describe('stopRunsForCustomer', () => {
  test('stops waiting runs only for stop-on-order automations', async () => {
    Automation.find.mockReturnValue(leanSelect([{ _id: 'auto1' }]));
    AutomationRun.updateMany.mockResolvedValue({ modifiedCount: 2 });
    expect(await engine.stopRunsForCustomer('admin1', '919876543210')).toBe(2);
    expect(AutomationRun.updateMany.mock.calls[0][0]).toMatchObject({ status: 'scheduled', automationId: { $in: ['auto1'] } });
  });
});
