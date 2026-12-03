/**
 * Client-side Country & Phone Dial-Code Catalog for Signup Auto-Detection
 */

export const COUNTRIES = [
  { code: 'IN', name: 'India', dialCode: '+91', flag: '🇮🇳', defaultCurrency: 'INR', defaultTimezone: 'Asia/Kolkata' },
  { code: 'US', name: 'United States', dialCode: '+1', flag: '🇺🇸', defaultCurrency: 'USD', defaultTimezone: 'America/New_York' },
  { code: 'CA', name: 'Canada', dialCode: '+1', flag: '🇨🇦', defaultCurrency: 'CAD', defaultTimezone: 'America/Toronto' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', flag: '🇬🇧', defaultCurrency: 'GBP', defaultTimezone: 'Europe/London' },
  { code: 'AE', name: 'United Arab Emirates', dialCode: '+971', flag: '🇦🇪', defaultCurrency: 'AED', defaultTimezone: 'Asia/Dubai' },
  { code: 'SA', name: 'Saudi Arabia', dialCode: '+966', flag: '🇸🇦', defaultCurrency: 'SAR', defaultTimezone: 'Asia/Riyadh' },
  { code: 'SG', name: 'Singapore', dialCode: '+65', flag: '🇸🇬', defaultCurrency: 'SGD', defaultTimezone: 'Asia/Singapore' },
  { code: 'AU', name: 'Australia', dialCode: '+61', flag: '🇦🇺', defaultCurrency: 'AUD', defaultTimezone: 'Australia/Sydney' },
  { code: 'NZ', name: 'New Zealand', dialCode: '+64', flag: '🇳🇿', defaultCurrency: 'NZD', defaultTimezone: 'Pacific/Auckland' },
  { code: 'DE', name: 'Germany', dialCode: '+49', flag: '🇩🇪', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Berlin' },
  { code: 'FR', name: 'France', dialCode: '+33', flag: '🇫🇷', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Paris' },
  { code: 'NL', name: 'Netherlands', dialCode: '+31', flag: '🇳🇱', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Amsterdam' },
  { code: 'ES', name: 'Spain', dialCode: '+34', flag: '🇪🇸', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Madrid' },
  { code: 'IT', name: 'Italy', dialCode: '+39', flag: '🇮🇹', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Rome' },
  { code: 'IE', name: 'Ireland', dialCode: '+353', flag: '🇮🇪', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Dublin' },
  { code: 'PT', name: 'Portugal', dialCode: '+351', flag: '🇵🇹', defaultCurrency: 'EUR', defaultTimezone: 'Europe/Lisbon' },
  { code: 'CH', name: 'Switzerland', dialCode: '+41', flag: '🇨🇭', defaultCurrency: 'CHF', defaultTimezone: 'Europe/Zurich' },
  { code: 'SE', name: 'Sweden', dialCode: '+46', flag: '🇸🇪', defaultCurrency: 'SEK', defaultTimezone: 'Europe/Stockholm' },
  { code: 'NO', name: 'Norway', dialCode: '+47', flag: '🇳🇴', defaultCurrency: 'NOK', defaultTimezone: 'Europe/Oslo' },
  { code: 'DK', name: 'Denmark', dialCode: '+45', flag: '🇩🇰', defaultCurrency: 'DKK', defaultTimezone: 'Europe/Copenhagen' },
  { code: 'PL', name: 'Poland', dialCode: '+48', flag: '🇵🇱', defaultCurrency: 'PLN', defaultTimezone: 'Europe/Warsaw' },
  { code: 'BR', name: 'Brazil', dialCode: '+55', flag: '🇧🇷', defaultCurrency: 'BRL', defaultTimezone: 'America/Sao_Paulo' },
  { code: 'MX', name: 'Mexico', dialCode: '+52', flag: '🇲🇽', defaultCurrency: 'MXN', defaultTimezone: 'America/Mexico_City' },
  { code: 'AR', name: 'Argentina', dialCode: '+54', flag: '🇦🇷', defaultCurrency: 'ARS', defaultTimezone: 'America/Argentina/Buenos_Aires' },
  { code: 'CO', name: 'Colombia', dialCode: '+57', flag: '🇨🇴', defaultCurrency: 'COP', defaultTimezone: 'America/Bogota' },
  { code: 'CL', name: 'Chile', dialCode: '+56', flag: '🇨🇱', defaultCurrency: 'CLP', defaultTimezone: 'America/Santiago' },
  { code: 'PE', name: 'Peru', dialCode: '+51', flag: '🇵🇪', defaultCurrency: 'PEN', defaultTimezone: 'America/Lima' },
  { code: 'ID', name: 'Indonesia', dialCode: '+62', flag: '🇮🇩', defaultCurrency: 'IDR', defaultTimezone: 'Asia/Jakarta' },
  { code: 'MY', name: 'Malaysia', dialCode: '+60', flag: '🇲🇾', defaultCurrency: 'MYR', defaultTimezone: 'Asia/Kuala_Lumpur' },
  { code: 'TH', name: 'Thailand', dialCode: '+66', flag: '🇹🇭', defaultCurrency: 'THB', defaultTimezone: 'Asia/Bangkok' },
  { code: 'PH', name: 'Philippines', dialCode: '+63', flag: '🇵🇭', defaultCurrency: 'PHP', defaultTimezone: 'Asia/Manila' },
  { code: 'VN', name: 'Vietnam', dialCode: '+84', flag: '🇻🇳', defaultCurrency: 'VND', defaultTimezone: 'Asia/Ho_Chi_Minh' },
  { code: 'JP', name: 'Japan', dialCode: '+81', flag: '🇯🇵', defaultCurrency: 'JPY', defaultTimezone: 'Asia/Tokyo' },
  { code: 'KR', name: 'South Korea', dialCode: '+82', flag: '🇰🇷', defaultCurrency: 'KRW', defaultTimezone: 'Asia/Seoul' },
  { code: 'PK', name: 'Pakistan', dialCode: '+92', flag: '🇵🇰', defaultCurrency: 'PKR', defaultTimezone: 'Asia/Karachi' },
  { code: 'BD', name: 'Bangladesh', dialCode: '+880', flag: '🇧🇩', defaultCurrency: 'BDT', defaultTimezone: 'Asia/Dhaka' },
  { code: 'LK', name: 'Sri Lanka', dialCode: '+94', flag: '🇱🇰', defaultCurrency: 'LKR', defaultTimezone: 'Asia/Colombo' },
  { code: 'NP', name: 'Nepal', dialCode: '+977', flag: '🇳🇵', defaultCurrency: 'NPR', defaultTimezone: 'Asia/Kathmandu' },
  { code: 'QA', name: 'Qatar', dialCode: '+974', flag: '🇶🇦', defaultCurrency: 'QAR', defaultTimezone: 'Asia/Qatar' },
  { code: 'KW', name: 'Kuwait', dialCode: '+965', flag: '🇰🇼', defaultCurrency: 'KWD', defaultTimezone: 'Asia/Kuwait' },
  { code: 'BH', name: 'Bahrain', dialCode: '+973', flag: '🇧🇭', defaultCurrency: 'BHD', defaultTimezone: 'Asia/Bahrain' },
  { code: 'OM', name: 'Oman', dialCode: '+968', flag: '🇴🇲', defaultCurrency: 'OMR', defaultTimezone: 'Asia/Muscat' },
  { code: 'IL', name: 'Israel', dialCode: '+972', flag: '🇮🇱', defaultCurrency: 'ILS', defaultTimezone: 'Asia/Jerusalem' },
  { code: 'TR', name: 'Turkey', dialCode: '+90', flag: '🇹🇷', defaultCurrency: 'TRY', defaultTimezone: 'Europe/Istanbul' },
  { code: 'NG', name: 'Nigeria', dialCode: '+234', flag: '🇳🇬', defaultCurrency: 'NGN', defaultTimezone: 'Africa/Lagos' },
  { code: 'ZA', name: 'South Africa', dialCode: '+27', flag: '🇿🇦', defaultCurrency: 'ZAR', defaultTimezone: 'Africa/Johannesburg' },
  { code: 'KE', name: 'Kenya', dialCode: '+254', flag: '🇰🇪', defaultCurrency: 'KES', defaultTimezone: 'Africa/Nairobi' },
  { code: 'EG', name: 'Egypt', dialCode: '+20', flag: '🇪🇬', defaultCurrency: 'EGP', defaultTimezone: 'Africa/Cairo' }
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

export function getCountryByCode(code) {
  return COUNTRY_BY_CODE[String(code || '').toUpperCase()] || null;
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
