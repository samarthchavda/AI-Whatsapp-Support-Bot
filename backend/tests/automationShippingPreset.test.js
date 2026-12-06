jest.mock('../models/Automation', () => ({ create: jest.fn((doc) => Promise.resolve(doc)) }));
jest.mock('../models/Template', () => ({ find: jest.fn() }));

const Template = require('../models/Template');
const Automation = require('../models/Automation');
const controller = require('../controllers/merchant/automationController');
const { buildSubjectData, resolveVariables } = require('../services/automation/rules');
const { contextFromPayload } = require('../services/automation/storeEvents');
const { getCatalog } = require('../services/automation/catalog');

const shippedTemplate = {
  _id: 't1', name: 'order_shipped', language: 'en_US', category: 'UTILITY', mappedEvent: 'order_shipped', status: 'APPROVED',
  components: [{ type: 'BODY', text: 'Hi {{1}}, good news! Your order {{2}} has been shipped via {{3}}. Tracking number: {{4}}.' }]
};
const res = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() });
const createPreset = async (presetKey) => {
  await controller.createFromPreset({ body: { presetKey }, admin: { _id: 'm1', timezone: 'Asia/Kolkata' } }, res());
  return Automation.create.mock.calls[Automation.create.mock.calls.length - 1][0];
};

beforeEach(() => jest.clearAllMocks());

test('the catalog offers a Courier name variable for orders', () => {
  expect(getCatalog().variableSources).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'carrier', label: 'Courier name', subjects: ['order'] })
  ]));
});

test('shipping preset fills name, order, courier and tracking in template order', async () => {
  Template.find.mockReturnValue({ lean: () => Promise.resolve([shippedTemplate]) });
  const automation = await createPreset('shipping_update');
  expect(automation.steps[0].variables.map((v) => v.source)).toEqual(['customer_first_name', 'order_number', 'carrier', 'tracking_number']);

  const data = buildSubjectData('order', { customerName: 'Riya Shah', orderId: 'ORD-9', trackingNumber: 'AWB9' }, { carrier: 'Delhivery' });
  expect(resolveVariables(automation.steps[0].variables, data).parameters).toEqual(['Riya', 'ORD-9', 'Delhivery', 'AWB9']);

  const noCourier = buildSubjectData('order', { customerName: 'Riya', orderId: 'ORD-9' }, {});
  expect(resolveVariables(automation.steps[0].variables, noCourier)).toEqual({ parameters: ['Riya', 'ORD-9', 'our courier partner', 'N/A'], missing: [] });
});

test('other presets keep their old variable order', async () => {
  Template.find.mockReturnValue({ lean: () => Promise.resolve([{ ...shippedTemplate, name: 'order_confirmation', mappedEvent: 'order_confirmation', components: [{ type: 'BODY', text: 'Hello {{1}}, order {{2}}' }] }]) });
  const automation = await createPreset('order_confirmation');
  expect(automation.steps[0].variables.map((v) => v.source)).toEqual(['customer_first_name', 'order_number']);
  expect(controller.presetVariableDefaults('abandoned_cart', 'cart').slice(0, 2).map((v) => v.source)).toEqual(['customer_first_name', 'checkout_url']);
});

test('courier name comes from the fulfillment, or from a Shopify order payload', () => {
  expect(contextFromPayload('shopify', {}, { carrier: 'Blue Dart' }).carrier).toBe('Blue Dart');
  expect(contextFromPayload('shopify', { fulfillments: [{ tracking_company: 'Delhivery' }] }).carrier).toBe('Delhivery');
  expect(contextFromPayload('woocommerce', {}).carrier).toBeUndefined();
});
