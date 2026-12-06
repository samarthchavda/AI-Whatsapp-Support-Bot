jest.mock('../models/Template', () => ({ find: jest.fn(), deleteMany: jest.fn(), findOne: jest.fn() }));
jest.mock('../services/whatsappCloudAPI', () => ({ fetchTemplates: jest.fn() }));

const Template = require('../models/Template');
const whatsappCloudAPI = require('../services/whatsappCloudAPI');
const { getTemplateConnections, getTemplates, syncTemplates } = require('../controllers/merchant/whatsappController');

const admin = {
  _id: 'merchant-1', role: 'admin', whatsappConnected: true,
  whatsappPhoneNumberId: 'phone-1', whatsappBusinessAccountId: 'waba-1',
  whatsappAccessToken: 'primary-secret', whatsappDisplayPhoneNumber: '+911111111111',
  whatsappConnections: [
    { phoneNumberId: 'phone-1', businessAccountId: 'waba-1', accessToken: 'primary-secret', displayPhoneNumber: '+911111111111' },
    { phoneNumberId: 'phone-2', businessAccountId: 'waba-2', accessToken: 'secondary-secret', displayPhoneNumber: '+912222222222' }
  ]
};

const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

describe('templates by connected WhatsApp number', () => {
  beforeEach(() => jest.clearAllMocks());

  test('lists phone numbers without access tokens', async () => {
    const res = response();
    await getTemplateConnections({ admin }, res);
    expect(res.json.mock.calls[0][0].data).toHaveLength(2);
    expect(res.json.mock.calls[0][0].data.map(connection => connection.isDefault)).toEqual([true, false]);
    expect(JSON.stringify(res.json.mock.calls[0][0])).not.toContain('secret');
  });

  test('scopes secondary-number templates to its WABA', async () => {
    Template.find.mockReturnValue({ sort: jest.fn().mockResolvedValue([]) });
    const res = response();
    await getTemplates({ admin, query: { phoneNumberId: 'phone-2' } }, res);
    expect(Template.find).toHaveBeenCalledWith({ adminId: 'merchant-1', businessAccountId: 'waba-2' });
  });

  test('rejects a phone number outside the merchant account', async () => {
    const res = response();
    await getTemplates({ admin, query: { phoneNumberId: 'another-phone' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(Template.find).not.toHaveBeenCalled();
  });

  test('returns no templates after all WhatsApp numbers are disconnected', async () => {
    const disconnectedAdmin = {
      ...admin,
      whatsappConnected: false,
      whatsappConnections: [],
      whatsappPhoneNumberId: null,
      whatsappAccessToken: null,
      whatsappBusinessAccountId: null
    };
    const res = response();
    await getTemplates({ admin: disconnectedAdmin, query: {} }, res);
    expect(res.json).toHaveBeenCalledWith({ success: true, data: [] });
    expect(Template.find).not.toHaveBeenCalled();
  });

  test('Meta sync removes false approval from absent e-commerce templates', async () => {
    const stale = { name: 'order_confirmation', language: 'en_US', status: 'APPROVED', save: jest.fn().mockResolvedValue(true) };
    whatsappCloudAPI.fetchTemplates.mockResolvedValue([]);
    Template.deleteMany.mockResolvedValue({ deletedCount: 0 });
    Template.find.mockResolvedValue([stale]);
    const res = response();

    await syncTemplates({ admin, body: { phoneNumberId: 'phone-1' } }, res);

    expect(stale.status).toBe('PENDING');
    expect(stale.save).toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].success).toBe(true);
  });
});
