jest.mock('../services/webhookRelayService', () => ({ relayStatusUpdate: jest.fn().mockResolvedValue({}), relayIncomingMessage: jest.fn() }));
jest.mock('../services/automation/replies', () => ({ recordMessageStatus: jest.fn().mockResolvedValue(null) }));
const Admin = require('../models/Admin');
const Broadcast = require('../models/Broadcast');
const Conversation = require('../models/Conversation');
const { handleWebhook } = require('../controllers/public/webhookController');

const send = async (messageId) => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await handleWebhook({ method: 'POST', body: { object: 'whatsapp_business_account', entry: [{ id: 'w', changes: [{ field: 'messages', value: {
    metadata: { phone_number_id: 'p1' }, statuses: [{ id: messageId, status: 'failed', recipient_id: '911234567890' }]
  } }] }] } }, res);
};

test('an order message status never changes a broadcast sent to the same customer', async () => {
  jest.spyOn(Admin, 'find').mockResolvedValue([{ _id: 'a', whatsappConnected: true, whatsappPhoneNumberId: 'p1' }]);
  jest.spyOn(Conversation, 'findOneAndUpdate').mockResolvedValue(null);
  const broadcast = { recipients: [{ phone: '911234567890', messageId: 'wamid.broadcast', status: 'sent' }], save: jest.fn() };
  const findOne = jest.spyOn(Broadcast, 'findOne').mockImplementation((q) => Promise.resolve(q['recipients.messageId'] === 'wamid.broadcast' ? broadcast : null));

  await send('wamid.order');
  expect(findOne).toHaveBeenCalledWith({ 'recipients.messageId': 'wamid.order' });
  expect(broadcast.save).not.toHaveBeenCalled();

  await send('wamid.broadcast');
  expect(broadcast.recipients[0].status).toBe('failed');
  expect(broadcast.save).toHaveBeenCalled();
});
