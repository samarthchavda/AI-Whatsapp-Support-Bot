jest.mock('../models/AbandonedCart', () => ({ findOne: jest.fn() }));
jest.mock('../services/webhookService', () => ({ sendCartRecoveryMessage: jest.fn() }));

const AbandonedCart = require('../models/AbandonedCart');
const webhookService = require('../services/webhookService');
const { sendManualReminder } = require('../controllers/merchant/abandonedCartController');

test('manual cart reminder cannot send without a valid recovery link', async () => {
  AbandonedCart.findOne.mockResolvedValue({ status: 'abandoned', checkoutUrl: null, customerPhone: '919800000000' });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

  await sendManualReminder({ params: { id: 'cart-1' }, admin: { _id: 'merchant-1' } }, res);

  expect(res.status).toHaveBeenCalledWith(409);
  expect(res.json.mock.calls[0][0].error).toMatch(/recovery link/i);
  expect(webhookService.sendCartRecoveryMessage).not.toHaveBeenCalled();
});
