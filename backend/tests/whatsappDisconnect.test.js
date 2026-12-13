jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), delete: jest.fn() }));
jest.mock('../services/whatsappService', () => ({}));
jest.mock('../services/whatsappCloudAPI', () => ({}));
jest.mock('../services/aiService', () => ({}));
jest.mock('../models/Conversation', () => ({}));
jest.mock('../services/webhookRelayService', () => ({}));
jest.mock('../services/ngrokService', () => ({ getNgrokUrl: jest.fn().mockResolvedValue(null) }));
jest.mock('../models/Admin', () => ({ findById: jest.fn() }));

const axios = require('axios');
const Admin = require('../models/Admin');
const { disconnectWhatsApp, getStatus } = require('../controllers/public/webhookController');

const makeResponse = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

describe('WhatsApp disconnect', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: { is_on_biz_app: false } });
    axios.post.mockResolvedValue({ data: { success: true } });
    axios.delete.mockResolvedValue({ data: { success: true } });
  });

  test('removes a stale embedded-signup token even after the primary connection was cleared', async () => {
    const admin = {
      whatsappConnected: false,
      whatsappPhoneNumberId: null,
      whatsappConnections: [{ phoneNumberId: 'phone-a', accessToken: 'secret', isActive: true }],
      save: jest.fn().mockResolvedValue(undefined)
    };
    Admin.findById.mockResolvedValue(admin);
    const res = makeResponse();

    await disconnectWhatsApp({ admin: { _id: 'merchant-a' }, body: {} }, res);

    expect(admin.whatsappConnections).toEqual([]);
    expect(admin.whatsappAccessToken).toBeNull();
    expect(admin.whatsappPhoneNumberId).toBeNull();
    expect(admin.whatsappConnected).toBe(false);
    expect(admin.save).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  test('disconnects only the selected phone and promotes another active connection', async () => {
    const admin = {
      whatsappConnected: true,
      whatsappPhoneNumberId: 'phone-a',
      whatsappConnections: [
        { phoneNumberId: 'phone-a', accessToken: 'old-secret', isActive: true },
        { phoneNumberId: 'phone-b', accessToken: 'next-secret', businessAccountId: 'waba-b', displayPhoneNumber: '+91 222', businessName: 'Next', isActive: true }
      ],
      save: jest.fn().mockResolvedValue(undefined)
    };
    Admin.findById.mockResolvedValue(admin);
    const res = makeResponse();

    await disconnectWhatsApp({ admin: { _id: 'merchant-a' }, body: { phoneNumberId: 'phone-a' } }, res);

    expect(admin.whatsappConnections.map(connection => connection.phoneNumberId)).toEqual(['phone-b']);
    expect(admin.whatsappPhoneNumberId).toBe('phone-b');
    expect(admin.whatsappAccessToken).toBe('next-secret');
    expect(admin.whatsappConnected).toBe(true);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  test('refuses to guess which of multiple connections to delete', async () => {
    const admin = {
      whatsappPhoneNumberId: null,
      whatsappConnections: [{ phoneNumberId: 'phone-a' }, { phoneNumberId: 'phone-b' }],
      save: jest.fn()
    };
    Admin.findById.mockResolvedValue(admin);
    const res = makeResponse();

    await disconnectWhatsApp({ admin: { _id: 'merchant-a' }, body: {} }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(admin.save).not.toHaveBeenCalled();
  });

  test('status lists every number without exposing access tokens', async () => {
    Admin.findById.mockResolvedValue({
      role: 'admin',
      subscriptionPlan: 'starter',
      whatsappVerifyToken: 'verification-token',
      whatsappConnected: false,
      whatsappPhoneNumberId: 'phone-a',
      whatsappDisplayPhoneNumber: '+91 111',
      whatsappConnections: [
        { phoneNumberId: 'phone-a', businessAccountId: 'waba-a', accessToken: 'secret-a', isActive: true },
        { phoneNumberId: 'phone-b', displayPhoneNumber: '+91 222', businessAccountId: 'waba-b', accessToken: 'secret-b', isActive: true }
      ]
    });
    const res = makeResponse();
    await getStatus({ admin: { _id: 'merchant-a' }, protocol: 'https', get: () => 'kwickbot.in' }, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.connectionLimit).toBe(1);
    expect(payload.connections.map(connection => connection.phoneNumberId)).toEqual(['phone-a', 'phone-b']);
    expect(payload.connections[0].displayPhoneNumber).toBe('+91 111');
    expect(JSON.stringify(payload.connections)).not.toContain('secret-a');
    expect(JSON.stringify(payload.connections)).not.toContain('secret-b');
  });

  test('unsubscribes WABA webhooks and deregisters standard Cloud API number on disconnect', async () => {
    const admin = {
      whatsappConnected: true,
      whatsappPhoneNumberId: 'phone-cloud',
      whatsappBusinessAccountId: 'waba-cloud',
      whatsappAccessToken: 'cloud-token',
      whatsappConnections: [
        { phoneNumberId: 'phone-cloud', businessAccountId: 'waba-cloud', accessToken: 'cloud-token', isActive: true }
      ],
      save: jest.fn().mockResolvedValue(undefined)
    };
    Admin.findById.mockResolvedValue(admin);
    axios.get.mockResolvedValue({ data: { is_on_biz_app: false } });
    const res = makeResponse();

    await disconnectWhatsApp({ admin: { _id: 'merchant-a' }, body: { phoneNumberId: 'phone-cloud' } }, res);

    expect(axios.post).toHaveBeenCalledWith(
      'https://graph.facebook.com/v25.0/phone-cloud/deregister',
      {},
      expect.objectContaining({ headers: { Authorization: 'Bearer cloud-token' } })
    );
    expect(axios.delete).toHaveBeenCalledWith(
      'https://graph.facebook.com/v25.0/waba-cloud/subscribed_apps',
      expect.objectContaining({ params: { access_token: 'cloud-token' } })
    );
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      meta: {
        isCoexistence: false,
        deregistered: true,
        webhookUnsubscribed: true,
        requiresMobileAppDisconnect: false
      }
    }));
  });

  test('skips deregister for Coexistence number, unsubscribes WABA, and returns mobile app unlink instructions', async () => {
    const admin = {
      whatsappConnected: true,
      whatsappPhoneNumberId: 'phone-biz',
      whatsappBusinessAccountId: 'waba-biz',
      whatsappAccessToken: 'biz-token',
      whatsappConnections: [
        { phoneNumberId: 'phone-biz', businessAccountId: 'waba-biz', accessToken: 'biz-token', isActive: true }
      ],
      save: jest.fn().mockResolvedValue(undefined)
    };
    Admin.findById.mockResolvedValue(admin);
    axios.get.mockResolvedValue({ data: { is_on_biz_app: true } });
    const res = makeResponse();

    await disconnectWhatsApp({ admin: { _id: 'merchant-a' }, body: { phoneNumberId: 'phone-biz' } }, res);

    expect(axios.post).not.toHaveBeenCalled();
    expect(axios.delete).toHaveBeenCalledWith(
      'https://graph.facebook.com/v25.0/waba-biz/subscribed_apps',
      expect.objectContaining({ params: { access_token: 'biz-token' } })
    );
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      message: expect.stringMatching(/Business Platform > Disconnect/i),
      meta: {
        isCoexistence: true,
        deregistered: false,
        webhookUnsubscribed: true,
        requiresMobileAppDisconnect: true
      }
    }));
  });
});
