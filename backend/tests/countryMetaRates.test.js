jest.mock('axios', () => ({ get: jest.fn() }));
jest.mock('../models/Admin', () => ({ findById: jest.fn() }));
jest.mock('../models/Conversation', () => ({ aggregate: jest.fn() }));

const Admin = require('../models/Admin');
const Conversation = require('../models/Conversation');
const whatsappCloudAPI = require('../services/whatsappCloudAPI');
const whatsappController = require('../controllers/merchant/whatsappController');
const { detectCountryFromPhone, resolveCountryForMerchant } = require('../utils/countryCatalog');
const { getMetaRateCardForCountry } = require('../config/metaRateCards');
const { summarize } = require('../services/metaCostAnalytics');

describe('Country Detection & Country-Wise Meta Rate Cards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Conversation.aggregate.mockResolvedValue([]);
  });

  test('detectCountryFromPhone detects country reliably from international prefixes', () => {
    expect(detectCountryFromPhone('+91 98765 43210')?.code).toBe('IN');
    expect(detectCountryFromPhone('+1 415 555 0100')?.code).toBe('US');
    expect(detectCountryFromPhone('+1 416 555 0100')?.code).toBe('CA');
    expect(detectCountryFromPhone('+971 50 123 4567')?.code).toBe('AE');
    expect(detectCountryFromPhone('+44 7700 900077')?.code).toBe('GB');
    expect(detectCountryFromPhone('9876543210')).toBeNull();
  });

  test('resolveCountryForMerchant respects explicit country over phone fallback', () => {
    expect(resolveCountryForMerchant({ country: 'GB', businessPhone: '+91 98765 43210' })).toBe('GB');
    expect(resolveCountryForMerchant({ country: null, businessPhone: '+1 212 555 0100' })).toBe('US');
    expect(resolveCountryForMerchant({ country: null, businessPhone: '9876543210' })).toBe('IN');
  });

  test('getMetaRateCardForCountry returns accurate currency and category rates per country', () => {
    const inCard = getMetaRateCardForCountry('IN');
    expect(inCard.currency).toBe('INR');
    expect(inCard.rates.marketing).toBeGreaterThan(0);
    expect(inCard.rates.service).toBeNull();
    expect(inCard.serviceWindowNote).toMatch(/1,000 service messages per business number/);

    const usCard = getMetaRateCardForCountry('US');
    expect(usCard.currency).toBe('USD');
    expect(usCard.rates.marketing).toBe(0.025);

    const uaeCard = getMetaRateCardForCountry('AE');
    expect(uaeCard.countryCode).toBe('AE');
    expect(uaeCard.currency).toBe('USD');
  });

  test('summarize builds per-country breakdown from Meta pricing analytics points', () => {
    const result = summarize([
      { start: 1791763200, pricing_category: 'MARKETING', pricing_type: 'REGULAR', country: 'IN', volume: 5, cost: 4.0 },
      { start: 1791763200, pricing_category: 'UTILITY', pricing_type: 'REGULAR', country: 'US', volume: 2, cost: 0.01 }
    ], { period: 'this_month', currency: 'USD' });

    expect(result.countryBreakdown).toEqual([
      { country: 'IN', marketing: 5, utility: 0, authentication: 0, service: 0, totalCount: 5, cost: 4 },
      { country: 'US', marketing: 0, utility: 2, authentication: 0, service: 0, totalCount: 2, cost: 0.01 }
    ]);
  });

  test('returns countryRateCard automatically even before WhatsApp is connected', async () => {
    Admin.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({
        _id: 'merchant-us',
        whatsappConnected: false,
        country: 'US',
        businessPhone: '+1 415 555 0100'
      })
    });

    const data = await whatsappCloudAPI.getEstimatedCosts('merchant-us', 'this_month');
    expect(data.source).toBe('not_connected');
    expect(data.countryCode).toBe('US');
    expect(data.countryRateCard.countryName).toBe('United States');
    expect(data.countryRateCard.currency).toBe('USD');
  });

  test('controller allows country preview override via query param', async () => {
    jest.spyOn(whatsappCloudAPI, 'getEstimatedCosts').mockResolvedValue({
      source: 'not_connected',
      countryCode: 'IN',
      countryRateCard: getMetaRateCardForCountry('IN')
    });
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await whatsappController.getCostAnalytics({ query: { period: 'this_month', country: 'AE' }, admin: { _id: 'm1' } }, res);

    const payload = res.json.mock.calls[0][0].data;
    expect(payload.countryCode).toBe('AE');
    expect(payload.countryRateCard.countryName).toBe('United Arab Emirates');
  });
});
