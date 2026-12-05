jest.mock('../models/Integration', () => ({ findOne: jest.fn(), updateOne: jest.fn() }));
jest.mock('../models/WebhookLog', () => jest.fn().mockImplementation(() => ({ save: jest.fn().mockResolvedValue(true) })));
jest.mock('../models/GlobalSettings', () => ({ findOne: jest.fn().mockResolvedValue(null) }));
jest.mock('../services/featureFlagService', () => ({ isFeatureEnabled: jest.fn().mockResolvedValue(true) }));
jest.mock('../services/automation/storeEvents', () => ({ emitOrderEvents: jest.fn().mockResolvedValue(new Set()) }));
jest.mock('../services/webhookService', () => ({
  processWebhook: jest.fn(),
  processFulfillmentUpdate: jest.fn(),
  processCheckout: jest.fn(),
  sendOrderConfirmation: jest.fn().mockResolvedValue({ success: true }),
  sendTrackingUpdate: jest.fn().mockResolvedValue({ success: true })
}));

const Integration = require('../models/Integration');
const webhookService = require('../services/webhookService');
const controller = require('../controllers/public/externalWebhookController');

const SECRET = 'b'.repeat(64);
const res = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() });
const call = async ({ platform = 'shopify', secret = SECRET, topic, body }) => {
  const headers = platform === 'shopify' ? { 'x-shopify-topic': topic } : { 'x-wc-webhook-topic': topic };
  const response = res();
  await controller.handleMerchantWebhook({ params: { platform, secret }, headers, body }, response);
  return response;
};

beforeEach(() => {
  jest.clearAllMocks();
  Integration.findOne.mockResolvedValue({ _id: 'int1', adminId: 'merchant1', platform: 'shopify' });
  Integration.updateOne.mockResolvedValue({});
  webhookService.processWebhook.mockResolvedValue({ order: { _id: 'o1', admin: 'merchant1', orderId: 'ORD-1', customerPhone: '919800000000', status: 'pending' }, isUpdate: false });
  webhookService.processFulfillmentUpdate.mockResolvedValue({ order: { orderId: 'ORD-1', status: 'shipped' }, whatsappSent: true });
  webhookService.processCheckout.mockResolvedValue({});
});

test('unknown, malformed or inactive webhook URLs get 404 and touch nothing', async () => {
  expect((await call({ secret: 'short' })).status).toHaveBeenCalledWith(404);
  expect((await call({ platform: 'custom' })).status).toHaveBeenCalledWith(404);
  Integration.findOne.mockResolvedValue(null);
  expect((await call({ topic: 'orders/create', body: { id: 1, line_items: [] } })).status).toHaveBeenCalledWith(404);
  expect(webhookService.processWebhook).not.toHaveBeenCalled();
});

test('looks the store up by platform and secret, active only', async () => {
  await call({ topic: 'orders/create', body: { id: 1, line_items: [] } });
  expect(Integration.findOne).toHaveBeenCalledWith({ platform: 'shopify', webhookSecret: SECRET, isActive: true });
});

test('Shopify order topics save the order under the right merchant', async () => {
  const response = await call({ topic: 'orders/create', body: { id: 1, line_items: [] } });
  expect(webhookService.processWebhook).toHaveBeenCalledWith('shopify', { id: 1, line_items: [] }, 'merchant1');
  expect(response.status).toHaveBeenCalledWith(201);
  expect(Integration.updateOne).toHaveBeenCalledWith({ _id: 'int1' }, { $set: expect.objectContaining({ lastWebhookTopic: 'orders/create' }) });
});

test('Shopify fulfillment and checkout topics go to their handlers', async () => {
  await call({ topic: 'fulfillments/create', body: { order_id: 55, tracking_number: 'AWB1' } });
  expect(webhookService.processFulfillmentUpdate).toHaveBeenCalledWith('shopify', '55', expect.objectContaining({ trackingNumber: 'AWB1' }), 'merchant1');
  await call({ topic: 'checkouts/create', body: { token: 'tok' } });
  expect(webhookService.processCheckout).toHaveBeenCalledWith('shopify', { token: 'tok' }, 'merchant1');
});

test('other topics are acknowledged and ignored', async () => {
  const response = await call({ topic: 'products/update', body: { id: 9 } });
  expect(response.status).toHaveBeenCalledWith(200);
  expect(webhookService.processWebhook).not.toHaveBeenCalled();
});

test('WooCommerce ping is answered, order topics are processed', async () => {
  Integration.findOne.mockResolvedValue({ _id: 'int2', adminId: 'merchant2', platform: 'woocommerce' });
  const ping = await call({ platform: 'woocommerce', body: { webhook_id: '12' } });
  expect(ping.status).toHaveBeenCalledWith(200);
  expect(webhookService.processWebhook).not.toHaveBeenCalled();
  await call({ platform: 'woocommerce', topic: 'order.updated', body: { id: 7, line_items: [] } });
  expect(webhookService.processWebhook).toHaveBeenCalledWith('woocommerce', { id: 7, line_items: [] }, 'merchant2');
});

test('guesses the kind when a manual test has no topic header', () => {
  expect(controller.merchantWebhookKind('shopify', undefined, { abandoned_checkout_url: 'x' })).toBe('checkout');
  expect(controller.merchantWebhookKind('shopify', undefined, { order_id: 1, tracking_number: 'A' })).toBe('fulfillment');
  expect(controller.merchantWebhookKind('shopify', undefined, { id: 1, line_items: [] })).toBe('order');
  expect(controller.merchantWebhookKind('shopify', undefined, {})).toBe('ignored');
});
