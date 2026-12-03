/**
 * Country-Wise Meta WhatsApp Cloud API Indicative Per-Message Rate Cards
 * Reflects Meta's per-delivered-message pricing model across categories:
 * - Marketing
 * - Utility (note: free inside 24h customer service window since Apr 2025)
 * - Authentication
 * - Service (free inside 24h customer service window; 1,000 free/mo tier tracked)
 *
 * Used to display automatic country-specific Meta rate guides on the merchant Dashboard.
 * Live billing analytics always prioritize actual Meta Graph API `COST` and `currency`.
 */

const { getCountryInfo, normalizeCountryCode } = require('../utils/countryCatalog');

const EFFECTIVE_DATE = '2026-07-01';

// Official market rates per delivered message (USD primary reference + INR for India)
const COUNTRY_RATE_OVERRIDES = {
  IN: {
    currency: 'INR',
    marketing: 0.7846,
    utility: 0.115,
    authentication: 0.115,
    service: 0,
    usd: { marketing: 0.0107, utility: 0.0014, authentication: 0.0014, service: 0 }
  },
  US: { currency: 'USD', marketing: 0.025, utility: 0.004, authentication: 0.004, service: 0 },
  CA: { currency: 'USD', marketing: 0.025, utility: 0.004, authentication: 0.004, service: 0 },
  GB: { currency: 'USD', marketing: 0.0529, utility: 0.022, authentication: 0.022, service: 0 },
  AE: { currency: 'USD', marketing: 0.0499, utility: 0.0157, authentication: 0.0157, service: 0 },
  SA: { currency: 'USD', marketing: 0.0455, utility: 0.0115, authentication: 0.0115, service: 0 },
  SG: { currency: 'USD', marketing: 0.0732, utility: 0.0113, authentication: 0.0113, service: 0 },
  AU: { currency: 'USD', marketing: 0.0732, utility: 0.0113, authentication: 0.0113, service: 0 },
  DE: { currency: 'USD', marketing: 0.1365, utility: 0.055, authentication: 0.055, service: 0 },
  FR: { currency: 'USD', marketing: 0.1432, utility: 0.03, authentication: 0.03, service: 0 },
  NL: { currency: 'USD', marketing: 0.1597, utility: 0.05, authentication: 0.05, service: 0 },
  ES: { currency: 'USD', marketing: 0.0615, utility: 0.02, authentication: 0.02, service: 0 },
  IT: { currency: 'USD', marketing: 0.0691, utility: 0.03, authentication: 0.03, service: 0 },
  BR: { currency: 'USD', marketing: 0.0625, utility: 0.0068, authentication: 0.0068, service: 0 },
  MX: { currency: 'USD', marketing: 0.0305, utility: 0.0085, authentication: 0.0085, service: 0 },
  ID: { currency: 'USD', marketing: 0.0411, utility: 0.02, authentication: 0.02, service: 0 },
  MY: { currency: 'USD', marketing: 0.086, utility: 0.014, authentication: 0.014, service: 0 },
  PK: { currency: 'USD', marketing: 0.0473, utility: 0.0253, authentication: 0.0253, service: 0 },
  NG: { currency: 'USD', marketing: 0.0516, utility: 0.0067, authentication: 0.0067, service: 0 },
  ZA: { currency: 'USD', marketing: 0.0379, utility: 0.0076, authentication: 0.0076, service: 0 },
  EG: { currency: 'USD', marketing: 0.1073, utility: 0.0036, authentication: 0.0036, service: 0 }
};

const REGION_DEFAULT_RATES = {
  north_america: { currency: 'USD', marketing: 0.025, utility: 0.004, authentication: 0.004, service: 0 },
  western_europe: { currency: 'USD', marketing: 0.0592, utility: 0.03, authentication: 0.03, service: 0 },
  rest_of_europe: { currency: 'USD', marketing: 0.086, utility: 0.03, authentication: 0.03, service: 0 },
  middle_east: { currency: 'USD', marketing: 0.0341, utility: 0.0091, authentication: 0.0091, service: 0 },
  asia_pacific: { currency: 'USD', marketing: 0.0732, utility: 0.0113, authentication: 0.0113, service: 0 },
  latin_america: { currency: 'USD', marketing: 0.074, utility: 0.0113, authentication: 0.0113, service: 0 },
  africa: { currency: 'USD', marketing: 0.0225, utility: 0.0061, authentication: 0.0061, service: 0 },
  other: { currency: 'USD', marketing: 0.0604, utility: 0.0077, authentication: 0.0077, service: 0 }
};

function getMetaRateCardForCountry(countryCode) {
  const code = normalizeCountryCode(countryCode) || 'IN';
  const info = getCountryInfo(code);
  const override = COUNTRY_RATE_OVERRIDES[code];
  const rates = override || REGION_DEFAULT_RATES[info.region] || REGION_DEFAULT_RATES.other;

  return {
    countryCode: info.code,
    countryName: info.name,
    flag: info.flag,
    dialCode: info.dialCode,
    currency: rates.currency || 'USD',
    effectiveDate: EFFECTIVE_DATE,
    rates: {
      marketing: rates.marketing,
      utility: rates.utility,
      authentication: rates.authentication,
      service: rates.service
    },
    usdRates: rates.usd || {
      marketing: rates.marketing,
      utility: rates.utility,
      authentication: rates.authentication,
      service: rates.service
    },
    serviceWindowNote: 'Customer Service replies within 24 hours are free; Utility templates sent inside an active 24h service window are also free.'
  };
}

module.exports = {
  EFFECTIVE_DATE,
  getMetaRateCardForCountry
};
