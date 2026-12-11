jest.mock('../models/Template', () => ({ findOne: jest.fn() }));
jest.mock('../models/Admin', () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock('../models/AbandonedCart', () => ({ findOne: jest.fn(), findOneAndUpdate: jest.fn() }));
jest.mock('../services/whatsappCloudAPI', () => ({ sendTemplateMessage: jest.fn() }));
jest.mock('../services/whatsappWebBot', () => ({ sendMessage: jest.fn().mockResolvedValue({ success: false, error: 'Bot not available or not ready' }) }));

const Template = require('../models/Template');
const Admin = require('../models/Admin');
const AbandonedCart = require('../models/AbandonedCart');
const whatsappCloudAPI = require('../services/whatsappCloudAPI');
const webhookService = require('../services/webhookService');

const order = { admin: 'm1', orderId: 'ORD-9', customerPhone: '919800000000', status: 'shipped', items: [], trackingNumber: 'AWB9' };
const template = { name: 'order_shipped_v1', language: 'en_US', businessAccountId: 'waba1', metaTemplateId: 'real-meta-id' };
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

test('cart reminder never sends without a Shopify recovery link', async () => {
  const result = await webhookService.sendCartRecoveryMessage({ admin: 'm1', customerPhone: '919800000000', checkoutUrl: null });
  expect(result.success).toBe(false);
  expect(result.error).toMatch(/recovery link/i);
  expect(whatsappCloudAPI.sendTemplateMessage).not.toHaveBeenCalled();
});

test('prefers the template from the sending number\'s WhatsApp account', async () => {
  Admin.findById.mockResolvedValue(connected);
  await webhookService.sendOrderConfirmation(order, { name: 'Riya' });
  expect(Template.findOne.mock.calls[0][0]).toMatchObject({ businessAccountId: 'waba1' });
  expect(whatsappCloudAPI.sendTemplateMessage.mock.calls[0][1]).toBe('order_shipped_v1');
});

test('a cached placeholder approval cannot send from the merchant number', async () => {
  Admin.findById.mockResolvedValue(connected);
  Template.findOne.mockResolvedValue({ ...template, metaTemplateId: 'meta_existing_order_confirmation_123' });
  await webhookService.sendOrderConfirmation(order, { name: 'Riya' });
  expect(whatsappCloudAPI.sendTemplateMessage).not.toHaveBeenCalled();
});

test('Shopify order uses the checkout recipient when a shared email points to another customer', () => {
  const mapped = webhookService.mapShopifyOrder({
    id: 123,
    email: 'chavdasamarth02+kwickbot-cart@gmail.com',
    customer: { first_name: 'Chavda', last_name: 'Parul', phone: '+91 9825020287', email: 'chavdasamarth02@gmail.com' },
    shipping_address: { name: 'Chavda Samarth', phone: '+91 8128420287' }
  });
  expect(mapped.customerName).toBe('Chavda Samarth');
  expect(mapped.customerPhone).toBe('918128420287');
  expect(mapped.customerEmail).toBe('chavdasamarth02+kwickbot-cart@gmail.com');
});

test('Shopify checkout keeps shipping contact and recovery URL', async () => {
  AbandonedCart.findOne.mockResolvedValue(null);
  AbandonedCart.findOneAndUpdate.mockImplementation(async (_query, update) => update);
  const cart = await webhookService.processCheckout('shopify', {
    token: 'test-cart',
    email: 'chavdasamarth02+kwickbot-cart@gmail.com',
    customer: { first_name: 'Chavda', last_name: 'Parul', phone: '+91 9825020287', email: 'chavdasamarth02@gmail.com' },
    shipping_address: { name: 'Chavda Samarth', phone: '+91 8128420287' },
    abandoned_checkout_url: 'https://example.myshopify.com/checkouts/test',
    line_items: [{ title: 'Test Mug', quantity: 1, price: '19.99' }],
    total_price: '19.99'
  }, 'merchant-1');
  expect(cart).toMatchObject({
    customerName: 'Chavda Samarth',
    customerPhone: '918128420287',
    customerEmail: 'chavdasamarth02+kwickbot-cart@gmail.com',
    checkoutUrl: 'https://example.myshopify.com/checkouts/test'
  });
});

test('checkout updates keep the recovery link and postpone a reminder', async () => {
  const oldTime = new Date('2026-01-01T00:00:00Z');
  AbandonedCart.findOne.mockResolvedValue({ status: 'abandoned', checkoutUrl: 'https://shop.example/recover', abandonedAt: oldTime });
  AbandonedCart.findOneAndUpdate.mockImplementation(async (_query, update) => update);

  const cart = await webhookService.processCheckout('shopify', {
    token: 'test-cart', phone: '+91 8128420287', total_price: '19.99'
  }, 'merchant-1');

  expect(cart.checkoutUrl).toBe('https://shop.example/recover');
  expect(cart.abandonedAt).toBeInstanceOf(Date);
  expect(cart.abandonedAt.getTime()).toBeGreaterThan(oldTime.getTime());
});

describe('Shopify fulfillment status', () => {
  test('a fulfilled Shopify order is shipped, not delivered, and keeps its tracking number', () => {
    const mapped = webhookService.mapShopifyOrder({
      id: 77,
      fulfillment_status: 'fulfilled',
      fulfillments: [{ tracking_number: '1Z999', shipment_status: null }]
    });
    expect(mapped.status).toBe('shipped');
    expect(mapped.trackingNumber).toBe('1Z999');
  });

  test('a Shopify order is delivered only when a fulfillment says so', () => {
    const mapped = webhookService.mapShopifyOrder({
      id: 78,
      fulfillment_status: 'fulfilled',
      fulfillments: [{ tracking_number: '1Z999', shipment_status: 'delivered' }]
    });
    expect(mapped.status).toBe('delivered');
  });

  test('a later update does not move a delivered order back to shipped', () => {
    expect(webhookService.isStatusDowngrade('delivered', 'shipped')).toBe(true);
    expect(webhookService.isStatusDowngrade('shipped', 'delivered')).toBe(false);
    expect(webhookService.isStatusDowngrade('delivered', 'cancelled')).toBe(false);
  });
});
