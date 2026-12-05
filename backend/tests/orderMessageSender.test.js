jest.mock('../models/Template', () => ({ findOne: jest.fn() }));
jest.mock('../models/Admin', () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock('../services/whatsappCloudAPI', () => ({ sendTemplateMessage: jest.fn() }));
jest.mock('../services/whatsappWebBot', () => ({ sendMessage: jest.fn().mockResolvedValue({ success: false, error: 'Bot not available or not ready' }) }));

const Template = require('../models/Template');
const Admin = require('../models/Admin');
const whatsappCloudAPI = require('../services/whatsappCloudAPI');
const webhookService = require('../services/webhookService');

const order = { admin: 'm1', orderId: 'ORD-9', customerPhone: '919800000000', status: 'shipped', items: [], trackingNumber: 'AWB9' };
const template = { name: 'order_shipped_v1', language: 'en_US', businessAccountId: 'waba1' };
const connected = { _id: 'm1', whatsappConnected: true, whatsappAccessToken: 'merchant-token', whatsappPhoneNumberId: 'merchant-phone', whatsappBusinessAccountId: 'waba1' };

beforeEach(() => {
  jest.clearAllMocks();
  Template.findOne.mockResolvedValue(template);
  whatsappCloudAPI.sendTemplateMessage.mockResolvedValue({ success: true, messageId: 'wamid.x' });
});

test('order messages go from the merchant number, never Kwickbot\'s', async () => {
  Admin.findById.mockResolvedValue(connected);
  await webhookService.sendOrderConfirmation(order, { name: 'Riya' });
  await webhookService.sendTrackingUpdate(order, { name: 'Riya' }, {});
  await webhookService.sendCartRecoveryMessage({ admin: 'm1', customerPhone: '919800000000', customerName: 'Riya', checkoutUrl: 'https://c' });
  expect(whatsappCloudAPI.sendTemplateMessage).toHaveBeenCalledTimes(3);
  whatsappCloudAPI.sendTemplateMessage.mock.calls.forEach((args) => {
    expect(args[4]).toEqual({ accessToken: 'merchant-token', phoneNumberId: 'merchant-phone', businessAccountId: 'waba1' });
  });
});

test('nothing is sent when the store has not connected WhatsApp', async () => {
  Admin.findById.mockResolvedValue({ _id: 'm1', whatsappConnected: false, whatsappConnections: [] });
  const result = await webhookService.sendOrderConfirmation(order, { name: 'Riya' });
  expect(result).toEqual({ success: false, error: 'WhatsApp is not connected for this store' });
  expect(whatsappCloudAPI.sendTemplateMessage).not.toHaveBeenCalled();
});

test('prefers the template from the sending number\'s WhatsApp account', async () => {
  Admin.findById.mockResolvedValue(connected);
  Template.findOne
    .mockResolvedValueOnce({ ...template, name: 'other_waba_template', businessAccountId: 'waba-old' })
    .mockResolvedValueOnce(template);
  await webhookService.sendOrderConfirmation(order, { name: 'Riya' });
  expect(Template.findOne.mock.calls[1][0]).toMatchObject({ businessAccountId: 'waba1' });
  expect(whatsappCloudAPI.sendTemplateMessage.mock.calls[0][1]).toBe('order_shipped_v1');
});
