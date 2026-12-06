jest.mock('../models/AutomationRun', () => ({ find: jest.fn(), findOne: jest.fn(), findById: jest.fn() }));
jest.mock('../models/AutomationMessage', () => ({ findOne: jest.fn(), findOneAndUpdate: jest.fn(), updateOne: jest.fn() }));
jest.mock('../models/Automation', () => ({ findById: jest.fn() }));
jest.mock('../models/Template', () => ({ findOne: jest.fn() }));
jest.mock('../models/Order', () => ({ updateOne: jest.fn() }));
jest.mock('../models/Escalation', () => ({ findOne: jest.fn(), create: jest.fn() }));
jest.mock('../models/Conversation', () => {
  const Conversation = jest.fn(function Conversation(doc) { Object.assign(this, doc); this._id = 'conv-new'; this.save = jest.fn(); });
  Conversation.findOne = jest.fn();
  return Conversation;
});
jest.mock('../services/featureFlagService', () => ({ isFeatureEnabled: jest.fn() }));
jest.mock('../services/automation/engine', () => ({
  ENGINE_FLAG: 'automationEngineEnabled',
  engineEnabledFor: jest.fn(() => require('../services/featureFlagService').isFeatureEnabled()),
  handleEvent: jest.fn(),
  stopRunsForCustomer: jest.fn()
}));

const AutomationRun = require('../models/AutomationRun');
const AutomationMessage = require('../models/AutomationMessage');
const Automation = require('../models/Automation');
const Template = require('../models/Template');
const Order = require('../models/Order');
const Escalation = require('../models/Escalation');
const Conversation = require('../models/Conversation');
const { isFeatureEnabled } = require('../services/featureFlagService');
const engine = require('../services/automation/engine');
const storeEvents = require('../services/automation/storeEvents');
const replies = require('../services/automation/replies');

const lean = (value) => ({ lean: jest.fn().mockResolvedValue(value), select: jest.fn().mockReturnThis() });

beforeEach(() => {
  jest.clearAllMocks();
  isFeatureEnabled.mockResolvedValue(true);
  engine.handleEvent.mockResolvedValue({ results: [] });
  engine.stopRunsForCustomer.mockResolvedValue(0);
  AutomationRun.find.mockReturnValue(lean([]));
});

describe('which events an order save means', () => {
  test('new orders: created, plus paid when already paid', () => {
    expect(storeEvents.orderEventsFor({ isUpdate: false, order: { status: 'pending', paymentStatus: 'pending' } })).toEqual(['order_created']);
    expect(storeEvents.orderEventsFor({ isUpdate: false, order: { status: 'processing', paymentStatus: 'completed' } })).toEqual(['order_created', 'order_paid']);
  });

  test('updates: only real changes count', () => {
    const update = (order, oldStatus, oldPaymentStatus) => storeEvents.orderEventsFor({ isUpdate: true, order, oldStatus, oldPaymentStatus });
    expect(update({ status: 'shipped', paymentStatus: 'pending' }, 'processing', 'pending')).toEqual(['order_fulfilled']);
    expect(update({ status: 'delivered', paymentStatus: 'completed' }, 'shipped', 'pending')).toEqual(['order_paid', 'order_delivered']);
    expect(update({ status: 'cancelled', paymentStatus: 'pending' }, 'pending', 'pending')).toEqual(['order_cancelled']);
    expect(update({ status: 'shipped', paymentStatus: 'completed' }, 'shipped', 'completed')).toEqual([]);
  });

  test('reads payment method and phones from Shopify and WooCommerce payloads', () => {
    expect(storeEvents.contextFromPayload('shopify', { payment_gateway_names: ['Cash on Delivery (COD)'], shipping_address: { phone: '+91 98765 43210' }, currency: 'INR' }))
      .toEqual({ paymentMethod: 'Cash on Delivery (COD)', shippingPhone: '+91 98765 43210', currency: 'INR' });
    expect(storeEvents.contextFromPayload('woocommerce', { payment_method_title: 'Cash on delivery', billing: { phone: '9876543210' } }))
      .toEqual({ paymentMethod: 'Cash on delivery', billingPhone: '9876543210' });
  });
});

describe('emitOrderEvents', () => {
  const order = { _id: 'o1', admin: 'a1', orderId: 'ORD-1', externalOrderId: '555', customerPhone: '19876543210', totalAmount: 1200, status: 'pending', paymentStatus: 'pending' };

  test('does nothing while the engine switch is off', async () => {
    isFeatureEnabled.mockResolvedValue(false);
    const handled = await storeEvents.emitOrderEvents({ adminId: 'a1', source: 'shopify', order });
    expect(handled.size).toBe(0);
    expect(engine.handleEvent).not.toHaveBeenCalled();
    expect(engine.stopRunsForCustomer).not.toHaveBeenCalled();
  });

  test('new order stops cart reminders and reports the events automations took', async () => {
    engine.handleEvent.mockResolvedValue({ results: [{ started: true }] });
    const handled = await storeEvents.emitOrderEvents({
      adminId: 'a1', source: 'shopify', order, payload: { payment_gateway_names: ['COD'] }
    });
    expect(engine.stopRunsForCustomer).toHaveBeenCalledWith('a1', '19876543210', 'customer_ordered');
    expect(engine.handleEvent).toHaveBeenCalledWith(expect.objectContaining({
      event: 'order_created', subjectId: 'o1', platform: 'shopify', context: { paymentMethod: 'COD' }
    }));
    expect([...handled]).toEqual(['order_created']);
  });

  test('events where every automation skipped are left to the old message', async () => {
    engine.handleEvent.mockResolvedValue({ results: [{ skipped: 'conditions_not_met' }] });
    const handled = await storeEvents.emitOrderEvents({ adminId: 'a1', order });
    expect(handled.size).toBe(0);
  });

  test('never throws into the webhook', async () => {
    engine.handleEvent.mockRejectedValue(new Error('db down'));
    await expect(storeEvents.emitOrderEvents({ adminId: 'a1', order })).resolves.toEqual(new Set());
  });

  test('credits the latest cart reminder with the recovered order', async () => {
    AutomationRun.find.mockReturnValue(lean([{ _id: 'run1' }]));
    AutomationMessage.findOneAndUpdate.mockResolvedValue({ _id: 'm1' });
    await storeEvents.attributeRecovery('a1', { ...order, customerPhone: '+91 98765 43210' });
    expect(AutomationRun.find.mock.calls[0][0]).toMatchObject({ phoneKey: '9876543210', triggerEvent: 'cart_abandoned' });
    expect(AutomationMessage.findOneAndUpdate.mock.calls[0][1].$set).toMatchObject({ result: 'recovered', resultValue: 1200, resultOrderId: 'o1' });
  });
});

describe('cart hooks', () => {
  test('only new abandoned carts start automations', async () => {
    engine.handleEvent.mockResolvedValue({ results: [{ started: true }] });
    const handled = await storeEvents.emitCartAbandoned({ adminId: 'a1', cart: { _id: 'c1', cartId: 'tok', status: 'abandoned' } });
    expect([...handled]).toEqual(['cart_abandoned']);
    expect((await storeEvents.emitCartAbandoned({ adminId: 'a1', cart: { _id: 'c1', status: 'recovered' } })).size).toBe(0);
  });

  test('old reminder is skipped only when an automation run exists for the cart', async () => {
    AutomationRun.findOne.mockReturnValue(lean({ _id: 'run1' }));
    expect(await storeEvents.cartHandledByAutomation({ _id: 'c1' })).toBe(true);
    AutomationRun.findOne.mockReturnValue(lean(null));
    expect(await storeEvents.cartHandledByAutomation({ _id: 'c1' })).toBe(false);
    isFeatureEnabled.mockResolvedValue(false);
    expect(await storeEvents.cartHandledByAutomation({ _id: 'c1' })).toBe(false);
  });
});

describe('delivery receipts', () => {
  test('moves status forward only', async () => {
    AutomationMessage.findOneAndUpdate.mockResolvedValue({ _id: 'm1', deliveredAt: new Date() });
    await replies.recordMessageStatus({ id: 'wamid.1', status: 'read', timestamp: '1765000000' });
    const [filter, update] = AutomationMessage.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ waMessageId: 'wamid.1', status: { $in: ['sent', 'delivered'] } });
    expect(update.$set.status).toBe('read');
    expect(await replies.recordMessageStatus({ id: 'wamid.1', status: 'sent' })).toBeNull();
  });

  test('keeps the Meta error on failure', async () => {
    AutomationMessage.findOneAndUpdate.mockResolvedValue({ _id: 'm1' });
    await replies.recordMessageStatus({ id: 'wamid.1', status: 'failed', errors: [{ code: 131026, message: 'Undeliverable' }] });
    expect(AutomationMessage.findOneAndUpdate.mock.calls[0][1].$set.reason).toBe('[Meta Error 131026]: Undeliverable');
  });
});

describe('quick reply buttons', () => {
  const sent = { _id: 'm1', automationId: 'auto1', runId: 'run1', stepIndex: 0, templateName: 'cod_confirm', templateLanguage: 'en_US', status: 'delivered', result: null };
  const template = { components: [{ type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Confirm order' }, { type: 'QUICK_REPLY', text: 'Talk to us' }] }] };
  const automationWith = (buttonActions) => ({ steps: [{ buttonActions }] });
  const tap = (text) => ({ from: '919876543210', type: 'button', context: { id: 'wamid.sent' }, button: { text } });

  beforeEach(() => {
    AutomationMessage.findOne.mockResolvedValue(sent);
    Template.findOne.mockReturnValue(lean(template));
  });

  test('ignores taps on messages that are not from an automation', async () => {
    AutomationMessage.findOne.mockResolvedValue(null);
    expect(await replies.handleButtonReply({ adminId: 'a1', message: tap('Confirm order') })).toBeNull();
    expect(await replies.handleButtonReply({ adminId: 'a1', message: { type: 'button', button: { text: 'x' } } })).toBeNull();
  });

  test('Confirm marks the order confirmed', async () => {
    Automation.findById.mockReturnValue(lean(automationWith([{ index: 0, action: 'mark_confirmed' }])));
    AutomationRun.findById.mockReturnValue(lean({ subject: { type: 'order', id: 'o1' } }));
    const result = await replies.handleButtonReply({ adminId: 'a1', message: tap('Confirm order') });
    expect(result).toEqual({ action: 'mark_confirmed', handled: true, result: 'confirmed' });
    expect(Order.updateOne).toHaveBeenCalledWith(
      { _id: 'o1', admin: 'a1' },
      { $set: { customerConfirmation: expect.objectContaining({ status: 'confirmed', source: 'whatsapp_automation' }) } }
    );
    expect(AutomationMessage.updateOne).toHaveBeenCalledWith({ _id: 'm1' }, { $set: { result: 'confirmed' } });
  });

  test('Talk to us hands the chat to a person and pauses the bot', async () => {
    Automation.findById.mockReturnValue(lean(automationWith([{ index: 1, action: 'open_live_chat' }])));
    Conversation.findOne.mockResolvedValue(null);
    Escalation.findOne.mockResolvedValue(null);
    const result = await replies.handleButtonReply({ adminId: 'a1', message: tap('Talk to us'), customerName: 'Riya', channelPhoneNumberId: 'pn1' });
    expect(result.action).toBe('open_live_chat');
    const conversation = Conversation.mock.instances[0];
    expect(conversation).toMatchObject({ botPaused: true, escalated: true, status: 'escalated', channelPhoneNumberId: 'pn1' });
    expect(conversation.save).toHaveBeenCalled();
    expect(Escalation.create).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'conv-new', reason: 'customer_request', status: 'pending' }));
  });

  test('a button with no action is just counted as a click', async () => {
    Automation.findById.mockReturnValue(lean(automationWith([])));
    const result = await replies.handleButtonReply({ adminId: 'a1', message: tap('Talk to us') });
    expect(result).toEqual({ action: 'none', handled: true, result: 'clicked' });
    expect(Order.updateOne).not.toHaveBeenCalled();
  });
});
