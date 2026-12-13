jest.mock('../services/broadcastQueue', () => {
  const actual = jest.requireActual('../services/broadcastQueue');
  return {
    ...actual,
    addBroadcastToQueue: jest.fn().mockResolvedValue(undefined)
  };
});

jest.mock('../services/broadcastScheduler', () => ({
  scheduleBroadcast: jest.fn(),
  cancelScheduledBroadcast: jest.fn()
}));

const fs = require('fs');
const os = require('os');
const path = require('path');
const axios = require('axios');
const Admin = require('../models/Admin');
const Broadcast = require('../models/Broadcast');
const Template = require('../models/Template');
const Conversation = require('../models/Conversation');
const whatsappCloudAPI = require('../services/whatsappCloudAPI');
const { sendBroadcastWithoutQueue } = require('../services/broadcastQueue');
const { createBroadcast, getAllBroadcasts } = require('../controllers/merchant/broadcastController');

function mockRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
  };
}

describe('broadcast template dispatch & multi-variable support', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  test('history reads counts without loading or saving recipient documents', async () => {
    const aggregate = jest.spyOn(Broadcast, 'aggregate').mockResolvedValue([{ _id: 'broadcast-1', sentCount: 2, failedCount: 1 }]);
    jest.spyOn(Broadcast, 'countDocuments').mockResolvedValue(1);
    const res = mockRes();

    await getAllBroadcasts({ admin: { _id: 'merchant-1' }, query: { page: '1', limit: '20' } }, res);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true, data: [{ _id: 'broadcast-1', sentCount: 2, failedCount: 1 }], total: 1
    }));
    const pipeline = aggregate.mock.calls[0][0];
    expect(pipeline).toEqual(expect.arrayContaining([{ $project: { recipients: 0 } }]));
    expect(pipeline.find((stage) => stage.$addFields)?.$addFields).toHaveProperty('sentCount');
  });

  test('whatsappCloudAPI.sendTemplateMessage supports typed media headers and legacy URL strings', async () => {
    const postSpy = jest.spyOn(axios, 'post').mockResolvedValue({
      data: { messages: [{ id: 'wamid.test1' }] }
    });

    await whatsappCloudAPI.sendTemplateMessage(
      '919876543210',
      'bridal_video',
      'en',
      ['Asha', '20%'],
      { accessToken: 'tok-1', phoneNumberId: 'ph-1' },
      { url: 'https://cdn.example.com/reel.mp4', type: 'video' }
    );

    expect(postSpy).toHaveBeenCalledTimes(1);
    const firstPayload = postSpy.mock.calls[0][1];
    expect(firstPayload.template.components[0]).toEqual({
      type: 'header',
      parameters: [{ type: 'video', video: { link: 'https://cdn.example.com/reel.mp4' } }]
    });
    expect(firstPayload.template.components[1].parameters).toEqual([
      { type: 'text', text: 'Asha' },
      { type: 'text', text: '20%' }
    ]);

    await whatsappCloudAPI.sendTemplateMessage(
      '919876543210',
      'bridal_img',
      'en_US',
      ['Priya'],
      { accessToken: 'tok-1', phoneNumberId: 'ph-1' },
      'https://cdn.example.com/banner.jpg'
    );

    const secondPayload = postSpy.mock.calls[1][1];
    expect(secondPayload.template.components[0]).toEqual({
      type: 'header',
      parameters: [{ type: 'image', image: { link: 'https://cdn.example.com/banner.jpg' } }]
    });
  });

  test('sendBroadcastWithoutQueue resolves multi-variable unique placeholders, language match, and whatsappConnections fallback', async () => {
    const postSpy = jest.spyOn(axios, 'post').mockResolvedValue({
      data: { messages: [{ id: 'wamid.multi1' }] }
    });

    const broadcastDoc = {
      _id: 'b-multi-1',
      admin: 'merchant-1',
      title: 'Bridal VIP Blast',
      message: 'Hi {{name}}, enjoy {{2}} on {{3}}. Welcome back {{name}}!',
      headerImageUrl: 'https://cdn.example.com/offer.jpg',
      templateName: 'jewellery_bridal_offer',
      templateLanguage: 'en',
      templateParams: ['{{name}}', '20% OFF', 'Bridal Gold'],
      status: 'sending',
      recipients: [
        { phone: '919876543210', name: 'Meera', status: 'pending' }
      ],
      totalRecipients: 1,
      sentCount: 0,
      failedCount: 0,
      save: jest.fn().mockResolvedValue(true)
    };

    jest.spyOn(Broadcast, 'findOneAndUpdate').mockResolvedValue(broadcastDoc);
    jest.spyOn(Admin, 'findById').mockResolvedValue({
      _id: 'merchant-1',
      whatsappConnected: true,
      whatsappAccessToken: null,
      whatsappPhoneNumberId: null,
      whatsappConnections: [
        {
          isActive: true,
          accessToken: 'conn-token',
          phoneNumberId: 'conn-phone-1',
          wabaId: 'waba-1',
          isDefault: true
        }
      ]
    });
    jest.spyOn(Admin, 'findByIdAndUpdate').mockResolvedValue({});

    jest.spyOn(Template, 'findOne')
      .mockResolvedValueOnce({
        _id: 'tpl-en',
        name: 'jewellery_bridal_offer',
        language: 'en',
        components: [
          { type: 'HEADER', format: 'IMAGE' },
          { type: 'BODY', text: 'Hi {{1}}, enjoy {{2}} on {{3}}. Welcome back {{1}}!' }
        ]
      });

    jest.spyOn(Conversation, 'findOne').mockResolvedValue(null);
    jest.spyOn(Conversation.prototype, 'save').mockResolvedValue({});

    const result = await sendBroadcastWithoutQueue('b-multi-1');

    expect(result).toEqual({ success: true, sentCount: 1 });
    expect(broadcastDoc.sentCount).toBe(1);
    expect(broadcastDoc.failedCount).toBe(0);
    expect(broadcastDoc.status).toBe('completed');

    expect(postSpy).toHaveBeenCalledTimes(1);
    const [url, payload] = postSpy.mock.calls[0];
    expect(url).toContain('/conn-phone-1/messages');
    expect(payload.template.name).toBe('jewellery_bridal_offer');
    expect(payload.template.language.code).toBe('en');
    // Unique sorted variable count = 3 ({{1}}, {{2}}, {{3}}) even though {{1}} appeared twice
    expect(payload.template.components).toEqual([
      {
        type: 'header',
        parameters: [{ type: 'image', image: { link: 'https://cdn.example.com/offer.jpg' } }]
      },
      {
        type: 'body',
        parameters: [
          { type: 'text', text: 'Meera' },
          { type: 'text', text: '20% OFF' },
          { type: 'text', text: 'Bridal Gold' }
        ]
      }
    ]);
  });

  test('createBroadcast rejects missing media header or missing extra template variables with HTTP 400', async () => {
    const tmpCsv1 = path.join(os.tmpdir(), `broadcast-test-1-${Date.now()}.csv`);
    const tmpCsv2 = path.join(os.tmpdir(), `broadcast-test-2-${Date.now()}.csv`);
    fs.writeFileSync(tmpCsv1, 'phone,name\n919876543210,Samarth\n');
    fs.writeFileSync(tmpCsv2, 'phone,name\n919876543210,Samarth\n');

    try {
      jest.spyOn(Template, 'findOne').mockResolvedValue({
        _id: 'tpl-img-2',
        name: 'jewellery_bridal_offer',
        language: 'en',
        status: 'APPROVED',
        components: [
          { type: 'HEADER', format: 'IMAGE' },
          { type: 'BODY', text: 'Hi {{1}}, discount code is {{2}}.' }
        ]
      });

      const baseReq = {
        admin: {
          _id: 'merchant-1',
          whatsappConnected: true,
          whatsappAccessToken: 'tok-1',
          whatsappPhoneNumberId: 'ph-1',
          subscriptionStatus: 'active',
          subscriptionEndDate: new Date(Date.now() + 86400000)
        },
        protocol: 'https',
        get: () => 'kwickbot.in',
        files: { csvFile: [{ path: tmpCsv1 }] },
        body: {
          title: 'Missing Media',
          message: 'Hi {{name}}, discount code is OFF20.',
          recipientSource: 'csv',
          templateId: 'tpl-img-2',
          templateName: 'jewellery_bridal_offer',
          templateLanguage: 'en',
          templateParamsJson: JSON.stringify(['{{name}}', 'OFF20'])
        }
      };

      const res1 = mockRes();
      await createBroadcast(baseReq, res1);
      expect(res1.status).toHaveBeenCalledWith(400);
      expect(res1.json.mock.calls[0][0].error).toMatch(/IMAGE header/i);

      // Now pass headerImageUrl, but omit {{2}} variable
      const res2 = mockRes();
      await createBroadcast({
        ...baseReq,
        files: { csvFile: [{ path: tmpCsv2 }] },
        body: {
          ...baseReq.body,
          title: 'Missing Var 2',
          headerImageUrl: 'https://kwickbot.in/uploads/banner.jpg',
          templateParamsJson: JSON.stringify(['{{name}}', ''])
        }
      }, res2);
      expect(res2.status).toHaveBeenCalledWith(400);
      expect(res2.json.mock.calls[0][0].error).toMatch(/\{\{2\}\}/);
    } finally {
      if (fs.existsSync(tmpCsv1)) fs.unlinkSync(tmpCsv1);
      if (fs.existsSync(tmpCsv2)) fs.unlinkSync(tmpCsv2);
    }
  });
});
