/**
 * Client-side Country, Phone Detection, and Currency Formatting Utilities
 */

export const COUNTRIES = [
  { code: 'IN', name: 'India', dialCode: '+91', flag: '🇮🇳', defaultCurrency: 'INR', defaultTimezone: 'Asia/Kolkata', locale: 'en-IN' },
  { code: 'US', name: 'United States', dialCode: '+1', flag: '🇺🇸', defaultCurrency: 'USD', defaultTimezone: 'America/New_York', locale: 'en-US' },
  { code: 'CA', name: 'Canada', dialCode: '+1', flag: '🇨🇦', defaultCurrency: 'CAD', defaultTimezone: 'America/Toronto', locale: 'en-CA' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', flag: '🇬🇧', defaultCurrency: 'GBP', defaultTimezone: 'Europe/London', locale: 'en-GB' },
  { code: 'AE', name: 'United Arab Emirates', dialCode: '+971', flag: '🇦🇪', defaultCurrency: 'AED', defaultTimezone: 'Asia/Dubai', locale: 'en-AE' },
  { code: 'SA', name: 'Saudi Arabia', dialCode: '+966', flag: '🇸🇦', defaultCurrency: 'SAR', defaultTimezone: 'Asia/Riyadh', locale: 'en-SA' },
  { code: 'SG', name: 'Singapore', dialCode: '+65', flag: '🇸🇬', defaultCurrency: 'SGD', defaultTimezone: 'Asia/Singapore', locale: 'en-SG' },
  { code: 'AU', name: 'Australia', dialCode: '+61', flag: '🇦🇺', defaultCurrency: 'AUD', defaultTimezone: 'Australia/Sydney', locale: 'en-AU' },
  { code: 'NZ', name: 'New Zealand', dialCode: '+64', flag: '🇳🇿', defaultCurrency: 'NZD', defaultTimezone: 'Pacific/Auckland', locale: 'en-NZ' },
  { code: 'DE', name: 'Germany', dialCode: '+49', flag: '🇩🇪', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Berlin', locale: 'de-DE' },
  { code: 'FR', name: 'France', dialCode: '+33', flag: '🇫🇷', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Paris', locale: 'fr-FR' },
  { code: 'NL', name: 'Netherlands', dialCode: '+31', flag: '🇳🇱', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Amsterdam', locale: 'nl-NL' },
  { code: 'ES', name: 'Spain', dialCode: '+34', flag: '🇪🇸', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Madrid', locale: 'es-ES' },
  { code: 'IT', name: 'Italy', dialCode: '+39', flag: '🇮🇹', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Rome', locale: 'it-IT' },
  { code: 'IE', name: 'Ireland', dialCode: '+353', flag: '🇮🇪', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Dublin', locale: 'en-IE' },
  { code: 'PT', name: 'Portugal', dialCode: '+351', flag: '🇵🇹', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Lisbon', locale: 'pt-PT' },
  { code: 'CH', name: 'Switzerland', dialCode: '+41', flag: '🇨🇭', defaultCurrency: 'CHF', defaultTimezone: 'Europe/Zurich', locale: 'de-CH' },
  { code: 'SE', name: 'Sweden', dialCode: '+46', flag: '🇸🇪', defaultCurrency: 'SEK', defaultTimezone: 'Europe/Stockholm', locale: 'sv-SE' },
  { code: 'NO', name: 'Norway', dialCode: '+47', flag: '🇳🇴', defaultCurrency: 'NOK', defaultTimezone: 'Europe/Oslo', locale: 'nb-NO' },
  { code: 'DK', name: 'Denmark', dialCode: '+45', flag: '🇩🇰', defaultCurrency: 'DKK', defaultTimezone: 'Europe/Copenhagen', locale: 'da-DK' },
  { code: 'PL', name: 'Poland', dialCode: '+48', flag: '🇵🇱', defaultCurrency: 'PLN', defaultTimezone: 'Europe/Warsaw', locale: 'pl-PL' },
  { code: 'BR', name: 'Brazil', dialCode: '+55', flag: '🇧🇷', defaultCurrency: 'BRL', defaultTimezone: 'America/Sao_Paulo', locale: 'pt-BR' },
  { code: 'MX', name: 'Mexico', dialCode: '+52', flag: '🇲🇽', defaultCurrency: 'MXN', defaultTimezone: 'America/Mexico_City', locale: 'es-MX' },
  { code: 'AR', name: 'Argentina', dialCode: '+54', flag: '🇦🇷', defaultCurrency: 'ARS', defaultTimezone: 'America/Argentina/Buenos_Aires', locale: 'es-AR' },
  { code: 'CO', name: 'Colombia', dialCode: '+57', flag: '🇨🇴', defaultCurrency: 'COP', defaultTimezone: 'America/Bogota', locale: 'es-CO' },
  { code: 'CL', name: 'Chile', dialCode: '+56', flag: '🇨🇱', defaultCurrency: 'CLP', defaultTimezone: 'America/Santiago', locale: 'es-CL' },
  { code: 'PE', name: 'Peru', dialCode: '+51', flag: '🇵🇪', defaultCurrency: 'PEN', defaultTimezone: 'America/Lima', locale: 'es-PE' },
  { code: 'ID', name: 'Indonesia', dialCode: '+62', flag: '🇮🇩', defaultCurrency: 'IDR', defaultTimezone: 'Asia/Jakarta', locale: 'id-ID' },
  { code: 'MY', name: 'Malaysia', dialCode: '+60', flag: '🇲🇾', defaultCurrency: 'MYR', defaultTimezone: 'Asia/Kuala_Lumpur', locale: 'en-MY' },
  { code: 'TH', name: 'Thailand', dialCode: '+66', flag: '🇹🇭', defaultCurrency: 'THB', defaultTimezone: 'Asia/Bangkok', locale: 'th-TH' },
  { code: 'PH', name: 'Philippines', dialCode: '+63', flag: '🇵🇭', defaultCurrency: 'PHP', defaultTimezone: 'Asia/Manila', locale: 'en-PH' },
  { code: 'VN', name: 'Vietnam', dialCode: '+84', flag: '🇻🇳', defaultCurrency: 'VND', defaultTimezone: 'Asia/Ho_Chi_Minh', locale: 'vi-VN' },
  { code: 'JP', name: 'Japan', dialCode: '+81', flag: '🇯🇵', defaultCurrency: 'JPY', defaultTimezone: 'Asia/Tokyo', locale: 'ja-JP' },
  { code: 'KR', name: 'South Korea', dialCode: '+82', flag: '🇰🇷', defaultCurrency: 'KRW', defaultTimezone: 'Asia/Seoul', locale: 'ko-KR' },
  { code: 'PK', name: 'Pakistan', dialCode: '+92', flag: '🇵🇰', defaultCurrency: 'PKR', defaultTimezone: 'Asia/Karachi', locale: 'en-PK' },
  { code: 'BD', name: 'Bangladesh', dialCode: '+880', flag: '🇧🇩', defaultCurrency: 'BDT', defaultTimezone: 'Asia/Dhaka', locale: 'en-BD' },
  { code: 'LK', name: 'Sri Lanka', dialCode: '+94', flag: '🇱🇰', defaultCurrency: 'LKR', defaultTimezone: 'Asia/Colombo', locale: 'en-LK' },
  { code: 'NP', name: 'Nepal', dialCode: '+977', flag: '🇳🇵', defaultCurrency: 'NPR', defaultTimezone: 'Asia/Kathmandu', locale: 'ne-NP' },
  { code: 'QA', name: 'Qatar', dialCode: '+974', flag: '🇶🇦', defaultCurrency: 'QAR', defaultTimezone: 'Asia/Qatar', locale: 'en-QA' },
  { code: 'KW', name: 'Kuwait', dialCode: '+965', flag: '🇰🇼', defaultCurrency: 'KWD', defaultTimezone: 'Asia/Kuwait', locale: 'en-KW' },
  { code: 'BH', name: 'Bahrain', dialCode: '+973', flag: '🇧🇭', defaultCurrency: 'BHD', defaultTimezone: 'Asia/Bahrain', locale: 'en-BH' },
  { code: 'OM', name: 'Oman', dialCode: '+968', flag: '🇴🇲', defaultCurrency: 'OMR', defaultTimezone: 'Asia/Muscat', locale: 'en-OM' },
  { code: 'IL', name: 'Israel', dialCode: '+972', flag: '🇮🇱', defaultCurrency: 'ILS', defaultTimezone: 'Asia/Jerusalem', locale: 'he-IL' },
  { code: 'TR', name: 'Turkey', dialCode: '+90', flag: '🇹🇷', defaultCurrency: 'TRY', defaultTimezone: 'Europe/Istanbul', locale: 'tr-TR' },
  { code: 'NG', name: 'Nigeria', dialCode: '+234', flag: '🇳🇬', defaultCurrency: 'NGN', defaultTimezone: 'Africa/Lagos', locale: 'en-NG' },
  { code: 'ZA', name: 'South Africa', dialCode: '+27', flag: '🇿🇦', defaultCurrency: 'ZAR', defaultTimezone: 'Africa/Johannesburg', locale: 'en-ZA' },
  { code: 'KE', name: 'Kenya', dialCode: '+254', flag: '🇰🇪', defaultCurrency: 'KES', defaultTimezone: 'Africa/Nairobi', locale: 'en-KE' },
  { code: 'EG', name: 'Egypt', dialCode: '+20', flag: '🇪🇬', defaultCurrency: 'EGP', defaultTimezone: 'Africa/Cairo', locale: 'ar-EG' }
];

const COUNTRY_BY_CODE = Object.fromEntries(COUNTRIES.map((c) => [c.code, c]));

const CANADIAN_AREA_CODES = new Set([
  '204', '226', '236', '249', '250', '263', '289', '306', '343', '354',
  '365', '367', '368', '382', '403', '416', '418', '431', '437', '438',
  '450', '468', '474', '506', '514', '519', '548', '579', '581', '587',
  '604', '613', '639', '647', '672', '705', '709', '742', '753', '778',
  '780', '782', '807', '819', '825', '867', '873', '902', '905'
]);

const DIAL_ENTRIES = COUNTRIES
  .filter((c) => c.code !== 'CA')
  .map((c) => ({ ...c, dialDigits: c.dialCode.replace(/\D/g, '') }))
  .sort((a, b) => b.dialDigits.length - a.dialDigits.length);

export function getCountryInfo(code) {
  const upper = String(code || '').trim().toUpperCase();
  return COUNTRY_BY_CODE[upper] || {
    code: upper || 'IN',
    name: upper || 'India',
    dialCode: '',
    flag: '🌍',
    defaultCurrency: 'USD',
    defaultTimezone: 'UTC',
    locale: 'en-US'
  };
}

export function detectCountryFromPhone(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return null;
  const hasIntlPrefix = raw.startsWith('+') || raw.startsWith('00');
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('00')) digits = digits.slice(2);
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

const CURRENCY_LOCALES = {
  INR: 'en-IN',
  USD: 'en-US',
  GBP: 'en-GB',
  EUR: 'en-IE',
  CAD: 'en-CA',
  AUD: 'en-AU',
  AED: 'en-AE',
  SGD: 'en-SG'
};

export function formatCurrencyAmount(value, currency = 'INR', { minDecimals = 2, maxDecimals = 2 } = {}) {
  const curr = String(currency || 'INR').toUpperCase();
  const num = value != null && Number.isFinite(Number(value)) ? Number(value) : 0;
  const locale = CURRENCY_LOCALES[curr] || 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: curr,
      minimumFractionDigits: minDecimals,
      maximumFractionDigits: maxDecimals
    }).format(num);
  } catch (_) {
    const sym = curr === 'INR' ? '₹' : curr === 'USD' ? '$' : `${curr} `;
    return `${sym}${num.toFixed(maxDecimals)}`;
  }
}
