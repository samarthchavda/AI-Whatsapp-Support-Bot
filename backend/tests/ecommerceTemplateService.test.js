const Integration = require('../models/Integration');
const Admin = require('../models/Admin');
const Template = require('../models/Template');
const whatsappCloudAPI = require('../services/whatsappCloudAPI');
const {
  STANDARD_ECOMMERCE_TEMPLATES,
  hasActiveEcommerceStore,
  provisionEcommerceTemplates,
  handleStoreDisconnection
} = require('../services/ecommerceTemplateService');

jest.mock('../models/Integration');
jest.mock('../models/Admin');
jest.mock('../models/Template');
jest.mock('../services/whatsappCloudAPI');

describe('E-commerce Template Provisioning & Protection Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('hasActiveEcommerceStore', () => {
    test('returns false if adminId is missing', async () => {
      const result = await hasActiveEcommerceStore(null);
      expect(result).toBe(false);
      expect(Integration.exists).not.toHaveBeenCalled();
    });

    test('returns true if active Shopify or WooCommerce store exists', async () => {
      Integration.exists.mockResolvedValue({ _id: 'store-123' });
      const result = await hasActiveEcommerceStore('507f1f77bcf86cd799439011');
      expect(result).toBe(true);
      expect(Integration.exists).toHaveBeenCalledWith({
        adminId: '507f1f77bcf86cd799439011',
        isActive: true,
        platform: { $in: ['shopify', 'woocommerce'] }
      });
    });

    test('returns false if no active store is found', async () => {
      Integration.exists.mockResolvedValue(null);
      const result = await hasActiveEcommerceStore('507f1f77bcf86cd799439011');
      expect(result).toBe(false);
    });
  });

  describe('provisionEcommerceTemplates guardrails', () => {
    test('STRICT RULE: Aborts immediately and submits NOTHING to Meta if no store is connected', async () => {
      Integration.exists.mockResolvedValue(null);

      const result = await provisionEcommerceTemplates('507f1f77bcf86cd799439011');

      expect(result).toEqual({
        success: false,
        reason: 'NO_ACTIVE_ECOMMERCE_STORE',
        message: 'No active e-commerce store connected. Templates will not be submitted to Meta.',
        provisioned: 0
      });
      expect(whatsappCloudAPI.createTemplate).not.toHaveBeenCalled();
      expect(Template.create).not.toHaveBeenCalled();
    });

    test('Aborts if store is connected but WhatsApp is not connected', async () => {
      Integration.exists.mockResolvedValue({ _id: 'store-123' });
      Admin.findById.mockResolvedValue({
        _id: '507f1f77bcf86cd799439011',
        whatsappConnected: false
      });

      const result = await provisionEcommerceTemplates('507f1f77bcf86cd799439011');

      expect(result.success).toBe(false);
      expect(result.reason).toBe('NO_WHATSAPP_CONNECTION');
      expect(whatsappCloudAPI.createTemplate).not.toHaveBeenCalled();
      expect(Template.create).not.toHaveBeenCalled();
    });

    test('Provisions and maps standard templates when both store and WhatsApp are connected', async () => {
      Integration.exists.mockResolvedValue({ _id: 'store-123' });
      Admin.findById.mockResolvedValue({
        _id: '507f1f77bcf86cd799439011',
        email: 'merchant@example.com',
        whatsappConnected: true,
        whatsappAccessToken: 'test_token',
        whatsappBusinessAccountId: 'waba_123',
        whatsappPhoneNumberId: 'phone_123',
        whatsappConnections: [
          {
            isActive: true,
            accessToken: 'test_token',
            businessAccountId: 'waba_123',
            phoneNumberId: 'phone_123'
          }
        ]
      });

      Template.findOne.mockResolvedValue(null);
      whatsappCloudAPI.createTemplate.mockResolvedValue({
        id: 'meta_tpl_999',
        status: 'APPROVED'
      });
      Template.create.mockImplementation((doc) => Promise.resolve({ _id: 'tpl_doc', ...doc }));

      const result = await provisionEcommerceTemplates('507f1f77bcf86cd799439011');

      expect(result.success).toBe(true);
      expect(result.provisioned).toBe(STANDARD_ECOMMERCE_TEMPLATES.length);
      expect(result.mapped).toBe(STANDARD_ECOMMERCE_TEMPLATES.length);

      // Verify that Meta API was called for UTILITY templates
      expect(whatsappCloudAPI.createTemplate).toHaveBeenCalledTimes(STANDARD_ECOMMERCE_TEMPLATES.length);
      const firstMetaCall = whatsappCloudAPI.createTemplate.mock.calls[0][0];
      expect(firstMetaCall.category).toBe('UTILITY');
      expect(firstMetaCall.language).toBe('en_US');

      // Verify Template.create saved isEcommerceTemplate = true
      expect(Template.create).toHaveBeenCalledTimes(STANDARD_ECOMMERCE_TEMPLATES.length);
      const firstCreatedTpl = Template.create.mock.calls[0][0];
      expect(firstCreatedTpl.isEcommerceTemplate).toBe(true);
      expect(firstCreatedTpl.mappedEvent).toBe('order_confirmation');
    });

    test('Ensures existing templates are tagged as ecommerce templates and properly mapped', async () => {
      Integration.exists.mockResolvedValue({ _id: 'store-123' });
      Admin.findById.mockResolvedValue({
        _id: '507f1f77bcf86cd799439011',
        whatsappConnected: true,
        whatsappAccessToken: 'token',
        whatsappBusinessAccountId: 'waba_1',
        whatsappPhoneNumberId: 'phone_1'
      });

      const updatedDocs = {};
      Template.findOne.mockImplementation(({ name }) => {
        const doc = {
          name,
          language: 'en_US',
          mappedEvent: null,
          isEcommerceTemplate: false,
          save: jest.fn().mockImplementation(function () {
            updatedDocs[name] = this;
            return Promise.resolve(true);
          })
        };
        return Promise.resolve(doc);
      });

      const result = await provisionEcommerceTemplates('507f1f77bcf86cd799439011');

      expect(result.success).toBe(true);
      expect(whatsappCloudAPI.createTemplate).not.toHaveBeenCalled();
      expect(updatedDocs['order_confirmation'].mappedEvent).toBe('order_confirmation');
      expect(updatedDocs['order_confirmation'].isEcommerceTemplate).toBe(true);
      expect(updatedDocs['order_confirmation'].save).toHaveBeenCalled();
    });
  });

  describe('handleStoreDisconnection', () => {
    test('Unmaps templates when all stores are disconnected', async () => {
      Integration.exists.mockResolvedValue(null);
      Template.updateMany.mockResolvedValue({ modifiedCount: 3 });

      await handleStoreDisconnection('507f1f77bcf86cd799439011');

      expect(Template.updateMany).toHaveBeenCalledWith(
        { adminId: '507f1f77bcf86cd799439011', isEcommerceTemplate: true },
        { $set: { mappedEvent: null } }
      );
    });

    test('Does not unmap if another active store still exists', async () => {
      Integration.exists.mockResolvedValue({ _id: 'another-store' });

      await handleStoreDisconnection('507f1f77bcf86cd799439011');

      expect(Template.updateMany).not.toHaveBeenCalled();
    });
  });
});
