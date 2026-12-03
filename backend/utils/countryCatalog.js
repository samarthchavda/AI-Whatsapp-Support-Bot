/**
 * Canonical Country, Dial-Code, Currency, Locale, and Timezone Catalog
 * Used for automatic country detection from phone numbers at signup,
 * merchant profile editing, and country-wise Meta WhatsApp rate displays.
 */

const COUNTRIES = [
  { code: 'IN', name: 'India', dialCode: '+91', flag: '🇮🇳', defaultCurrency: 'INR', defaultTimezone: 'Asia/Kolkata', locale: 'en-IN', region: 'asia_pacific' },
  { code: 'US', name: 'United States', dialCode: '+1', flag: '🇺🇸', defaultCurrency: 'USD', defaultTimezone: 'America/New_York', locale: 'en-US', region: 'north_america' },
  { code: 'CA', name: 'Canada', dialCode: '+1', flag: '🇨🇦', defaultCurrency: 'CAD', defaultTimezone: 'America/Toronto', locale: 'en-CA', region: 'north_america' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', flag: '🇬🇧', defaultCurrency: 'GBP', defaultTimezone: 'Europe/London', locale: 'en-GB', region: 'western_europe' },
  { code: 'AE', name: 'United Arab Emirates', dialCode: '+971', flag: '🇦🇪', defaultCurrency: 'AED', defaultTimezone: 'Asia/Dubai', locale: 'en-AE', region: 'middle_east' },
  { code: 'SA', name: 'Saudi Arabia', dialCode: '+966', flag: '🇸🇦', defaultCurrency: 'SAR', defaultTimezone: 'Asia/Riyadh', locale: 'en-SA', region: 'middle_east' },
  { code: 'SG', name: 'Singapore', dialCode: '+65', flag: '🇸🇬', defaultCurrency: 'SGD', defaultTimezone: 'Asia/Singapore', locale: 'en-SG', region: 'asia_pacific' },
  { code: 'AU', name: 'Australia', dialCode: '+61', flag: '🇦🇺', defaultCurrency: 'AUD', defaultTimezone: 'Australia/Sydney', locale: 'en-AU', region: 'asia_pacific' },
  { code: 'NZ', name: 'New Zealand', dialCode: '+64', flag: '🇳🇿', defaultCurrency: 'NZD', defaultTimezone: 'Pacific/Auckland', locale: 'en-NZ', region: 'asia_pacific' },
  { code: 'DE', name: 'Germany', dialCode: '+49', flag: '🇩🇪', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Berlin', locale: 'de-DE', region: 'western_europe' },
  { code: 'FR', name: 'France', dialCode: '+33', flag: '🇫🇷', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Paris', locale: 'fr-FR', region: 'western_europe' },
  { code: 'NL', name: 'Netherlands', dialCode: '+31', flag: '🇳🇱', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Amsterdam', locale: 'nl-NL', region: 'western_europe' },
  { code: 'ES', name: 'Spain', dialCode: '+34', flag: '🇪🇸', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Madrid', locale: 'es-ES', region: 'western_europe' },
  { code: 'IT', name: 'Italy', dialCode: '+39', flag: '🇮🇹', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Rome', locale: 'it-IT', region: 'western_europe' },
  { code: 'IE', name: 'Ireland', dialCode: '+353', flag: '🇮🇪', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Dublin', locale: 'en-IE', region: 'western_europe' },
  { code: 'PT', name: 'Portugal', dialCode: '+351', flag: '🇵🇹', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Lisbon', locale: 'pt-PT', region: 'western_europe' },
  { code: 'CH', name: 'Switzerland', dialCode: '+41', flag: '🇨🇭', defaultCurrency: 'CHF', defaultTimezone: 'Europe/Zurich', locale: 'de-CH', region: 'western_europe' },
  { code: 'SE', name: 'Sweden', dialCode: '+46', flag: '🇸🇪', defaultCurrency: 'SEK', defaultTimezone: 'Europe/Stockholm', locale: 'sv-SE', region: 'western_europe' },
  { code: 'NO', name: 'Norway', dialCode: '+47', flag: '🇳🇴', defaultCurrency: 'NOK', defaultTimezone: 'Europe/Oslo', locale: 'nb-NO', region: 'western_europe' },
  { code: 'DK', name: 'Denmark', dialCode: '+45', flag: '🇩🇰', defaultCurrency: 'DKK', defaultTimezone: 'Europe/Copenhagen', locale: 'da-DK', region: 'western_europe' },
  { code: 'PL', name: 'Poland', dialCode: '+48', flag: '🇵🇱', defaultCurrency: 'PLN', defaultTimezone: 'Europe/Warsaw', locale: 'pl-PL', region: 'rest_of_europe' },
  { code: 'BR', name: 'Brazil', dialCode: '+55', flag: '🇧🇷', defaultCurrency: 'BRL', defaultTimezone: 'America/Sao_Paulo', locale: 'pt-BR', region: 'latin_america' },
  { code: 'MX', name: 'Mexico', dialCode: '+52', flag: '🇲🇽', defaultCurrency: 'MXN', defaultTimezone: 'America/Mexico_City', locale: 'es-MX', region: 'latin_america' },
  { code: 'AR', name: 'Argentina', dialCode: '+54', flag: '🇦🇷', defaultCurrency: 'ARS', defaultTimezone: 'America/Argentina/Buenos_Aires', locale: 'es-AR', region: 'latin_america' },
  { code: 'CO', name: 'Colombia', dialCode: '+57', flag: '🇨🇴', defaultCurrency: 'COP', defaultTimezone: 'America/Bogota', locale: 'es-CO', region: 'latin_america' },
  { code: 'CL', name: 'Chile', dialCode: '+56', flag: '🇨🇱', defaultCurrency: 'CLP', defaultTimezone: 'America/Santiago', locale: 'es-CL', region: 'latin_america' },
  { code: 'PE', name: 'Peru', dialCode: '+51', flag: '🇵🇪', defaultCurrency: 'PEN', defaultTimezone: 'America/Lima', locale: 'es-PE', region: 'latin_america' },
  { code: 'ID', name: 'Indonesia', dialCode: '+62', flag: '🇮🇩', defaultCurrency: 'IDR', defaultTimezone: 'Asia/Jakarta', locale: 'id-ID', region: 'asia_pacific' },
  { code: 'MY', name: 'Malaysia', dialCode: '+60', flag: '🇲🇾', defaultCurrency: 'MYR', defaultTimezone: 'Asia/Kuala_Lumpur', locale: 'en-MY', region: 'asia_pacific' },
  { code: 'TH', name: 'Thailand', dialCode: '+66', flag: '🇹🇭', defaultCurrency: 'THB', defaultTimezone: 'Asia/Bangkok', locale: 'th-TH', region: 'asia_pacific' },
  { code: 'PH', name: 'Philippines', dialCode: '+63', flag: '🇵🇭', defaultCurrency: 'PHP', defaultTimezone: 'Asia/Manila', locale: 'en-PH', region: 'asia_pacific' },
  { code: 'VN', name: 'Vietnam', dialCode: '+84', flag: '🇻🇳', defaultCurrency: 'VND', defaultTimezone: 'Asia/Ho_Chi_Minh', locale: 'vi-VN', region: 'asia_pacific' },
  { code: 'JP', name: 'Japan', dialCode: '+81', flag: '🇯🇵', defaultCurrency: 'JPY', defaultTimezone: 'Asia/Tokyo', locale: 'ja-JP', region: 'asia_pacific' },
  { code: 'KR', name: 'South Korea', dialCode: '+82', flag: '🇰🇷', defaultCurrency: 'KRW', defaultTimezone: 'Asia/Seoul', locale: 'ko-KR', region: 'asia_pacific' },
  { code: 'PK', name: 'Pakistan', dialCode: '+92', flag: '🇵🇰', defaultCurrency: 'PKR', defaultTimezone: 'Asia/Karachi', locale: 'en-PK', region: 'asia_pacific' },
  { code: 'BD', name: 'Bangladesh', dialCode: '+880', flag: '🇧🇩', defaultCurrency: 'BDT', defaultTimezone: 'Asia/Dhaka', locale: 'en-BD', region: 'asia_pacific' },
  { code: 'LK', name: 'Sri Lanka', dialCode: '+94', flag: '🇱🇰', defaultCurrency: 'LKR', defaultTimezone: 'Asia/Colombo', locale: 'en-LK', region: 'asia_pacific' },
  { code: 'NP', name: 'Nepal', dialCode: '+977', flag: '🇳🇵', defaultCurrency: 'NPR', defaultTimezone: 'Asia/Kathmandu', locale: 'ne-NP', region: 'asia_pacific' },
  { code: 'QA', name: 'Qatar', dialCode: '+974', flag: '🇶🇦', defaultCurrency: 'QAR', defaultTimezone: 'Asia/Qatar', locale: 'en-QA', region: 'middle_east' },
  { code: 'KW', name: 'Kuwait', dialCode: '+965', flag: '🇰🇼', defaultCurrency: 'KWD', defaultTimezone: 'Asia/Kuwait', locale: 'en-KW', region: 'middle_east' },
  { code: 'BH', name: 'Bahrain', dialCode: '+973', flag: '🇧🇭', defaultCurrency: 'BHD', defaultTimezone: 'Asia/Bahrain', locale: 'en-BH', region: 'middle_east' },
  { code: 'OM', name: 'Oman', dialCode: '+968', flag: '🇴🇲', defaultCurrency: 'OMR', defaultTimezone: 'Asia/Muscat', locale: 'en-OM', region: 'middle_east' },
  { code: 'IL', name: 'Israel', dialCode: '+972', flag: '🇮🇱', defaultCurrency: 'ILS', defaultTimezone: 'Asia/Jerusalem', locale: 'he-IL', region: 'middle_east' },
  { code: 'TR', name: 'Turkey', dialCode: '+90', flag: '🇹🇷', defaultCurrency: 'TRY', defaultTimezone: 'Europe/Istanbul', locale: 'tr-TR', region: 'middle_east' },
  { code: 'NG', name: 'Nigeria', dialCode: '+234', flag: '🇳🇬', defaultCurrency: 'NGN', defaultTimezone: 'Africa/Lagos', locale: 'en-NG', region: 'africa' },
  { code: 'ZA', name: 'South Africa', dialCode: '+27', flag: '🇿🇦', defaultCurrency: 'ZAR', defaultTimezone: 'Africa/Johannesburg', locale: 'en-ZA', region: 'africa' },
  { code: 'KE', name: 'Kenya', dialCode: '+254', flag: '🇰🇪', defaultCurrency: 'KES', defaultTimezone: 'Africa/Nairobi', locale: 'en-KE', region: 'africa' },
  { code: 'EG', name: 'Egypt', dialCode: '+20', flag: '🇪🇬', defaultCurrency: 'EGP', defaultTimezone: 'Africa/Cairo', locale: 'ar-EG', region: 'africa' }
];

const COUNTRY_BY_CODE = Object.fromEntries(COUNTRIES.map((c) => [c.code, c]));

const CANADIAN_AREA_CODES = new Set([
  '204', '226', '236', '249', '250', '263', '289', '306', '343', '354',
  '365', '367', '368', '382', '403', '416', '418', '431', '437', '438',
  '450', '468', '474', '506', '514', '519', '548', '579', '581', '587',
  '604', '613', '639', '647', '672', '705', '709', '742', '753', '778',
  '780', '782', '807', '819', '825', '867', '873', '902', '905'
]);

// Sort dial codes longest-first so +971 matches before +9, +880 before +8, etc.
const DIAL_ENTRIES = COUNTRIES
  .filter((c) => c.code !== 'CA') // CA shares +1 with US; handled explicitly via area codes
  .map((c) => ({ ...c, dialDigits: c.dialCode.replace(/\D/g, '') }))
  .sort((a, b) => b.dialDigits.length - a.dialDigits.length);

function normalizeCountryCode(code) {
  if (!code) return null;
  const upper = String(code).trim().toUpperCase();
  if (COUNTRY_BY_CODE[upper]) return upper;
  return /^[A-Z]{2}$/.test(upper) ? upper : null;
}

function getCountryInfo(code) {
  const normalized = normalizeCountryCode(code);
  if (normalized && COUNTRY_BY_CODE[normalized]) {
    return COUNTRY_BY_CODE[normalized];
  }
  if (normalized) {
    return {
      code: normalized,
      name: normalized,
      dialCode: '',
      flag: '🌍',
      defaultCurrency: 'USD',
      defaultTimezone: 'UTC',
      locale: 'en-US',
      region: 'other'
    };
  }
  return COUNTRY_BY_CODE.IN;
}

/**
 * Detect country from a phone number string.
 * Supports:
 * - Explicit "+" or "00" international prefix (e.g. "+91 98765 43210", "001 415...")
 * - Unambiguous E.164 digits without "+" (e.g. 12 digits starting with "91", 12 digits starting with "971")
 * Returns null if no reliable country prefix is detected.
 */
function detectCountryFromPhone(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return null;

  const hasIntlPrefix = raw.startsWith('+') || raw.startsWith('00');
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (!digits) return null;

  if (hasIntlPrefix) {
    if (digits.startsWith('1')) {
      const areaCode = digits.slice(1, 4);
      if (areaCode.length === 3 && CANADIAN_AREA_CODES.has(areaCode)) {
        return COUNTRY_BY_CODE.CA;
      }
      return COUNTRY_BY_CODE.US;
    }

    for (const entry of DIAL_ENTRIES) {
      if (digits.startsWith(entry.dialDigits)) {
        return COUNTRY_BY_CODE[entry.code];
      }
    }
    return null;
  }

  // Without explicit '+' / '00', only infer from unambiguous longer E.164 numbers
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return COUNTRY_BY_CODE.IN;
  }
  if (digits.length === 11 && digits.startsWith('1')) {
    const areaCode = digits.slice(1, 4);
    return CANADIAN_AREA_CODES.has(areaCode) ? COUNTRY_BY_CODE.CA : COUNTRY_BY_CODE.US;
  }
  if (digits.length >= 11) {
    for (const entry of DIAL_ENTRIES) {
      if (entry.dialDigits.length >= 2 && digits.startsWith(entry.dialDigits)) {
        return COUNTRY_BY_CODE[entry.code];
      }
    }
  }

  return null;
}

function resolveCountryForMerchant({ country, businessPhone } = {}) {
  const explicit = normalizeCountryCode(country);
  if (explicit) return explicit;
  const detected = detectCountryFromPhone(businessPhone);
  if (detected) return detected.code;
  return 'IN';
}

module.exports = {
  COUNTRIES,
  COUNTRY_BY_CODE,
  normalizeCountryCode,
  getCountryInfo,
  detectCountryFromPhone,
  resolveCountryForMerchant
};
