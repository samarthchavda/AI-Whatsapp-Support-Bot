jest.mock('../services/webhookService', () => ({
  processWebhook: jest.fn(),
  sendOrderConfirmation: jest.fn(),
  sendTrackingUpdate: jest.fn()
}));
jest.mock('../services/automation/storeEvents', () => ({ emitOrderEvents: jest.fn() }));
jest.mock('../models/WebhookLog', () => jest.fn().mockImplementation(() => ({ save: jest.fn().mockResolvedValue(true) })));
jest.mock('../models/GlobalSettings', () => ({ findOne: jest.fn().mockResolvedValue(null) }));

const webhookService = require('../services/webhookService');
const { emitOrderEvents } = require('../services/automation/storeEvents');
const { handleExternalOrder } = require('../controllers/public/externalWebhookController');

const res = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() });
const req = { params: { source: 'shopify' }, body: { id: 1 }, adminId: 'a1' };
const order = (status) => ({ _id: 'o1', admin: 'a1', orderId: 'ORD-1', customerPhone: '919876543210', status });

beforeEach(() => {
  jest.clearAllMocks();
  webhookService.sendOrderConfirmation.mockResolvedValue({ success: true });
  webhookService.sendTrackingUpdate.mockResolvedValue({ success: true });
});

test('old confirmation still sends when no automation took the order', async () => {
  webhookService.processWebhook.mockResolvedValue({ order: order('pending'), isUpdate: false });
  emitOrderEvents.mockResolvedValue(new Set());
  await handleExternalOrder(req, res());
  expect(webhookService.sendOrderConfirmation).toHaveBeenCalledTimes(1);
});

test('old confirmation is skipped when an automation took the order', async () => {
  webhookService.processWebhook.mockResolvedValue({ order: order('pending'), isUpdate: false });
  emitOrderEvents.mockResolvedValue(new Set(['order_created']));
  const response = res();
  await handleExternalOrder(req, response);
  expect(webhookService.sendOrderConfirmation).not.toHaveBeenCalled();
  expect(response.json.mock.calls[0][0].data.whatsappSent).toBe(true);
});

test('old shipping update is skipped only for the event the automation took', async () => {
  webhookService.processWebhook.mockResolvedValue({ order: order('shipped'), isUpdate: true, oldStatus: 'processing' });
  emitOrderEvents.mockResolvedValue(new Set(['order_fulfilled']));
  await handleExternalOrder(req, res());
  expect(webhookService.sendTrackingUpdate).not.toHaveBeenCalled();

  webhookService.processWebhook.mockResolvedValue({ order: order('cancelled'), isUpdate: true, oldStatus: 'processing' });
  emitOrderEvents.mockResolvedValue(new Set(['order_fulfilled']));
  await handleExternalOrder(req, res());
  expect(webhookService.sendTrackingUpdate).toHaveBeenCalledTimes(1);
});
