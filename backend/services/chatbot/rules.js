/**
 * Pure helpers for the merchant chatbot: keyword matching, working hours,
 * placeholders, input validation and the starter set of rules.
 * No database access here, so everything is easy to unit test.
 */

const REPLY_TYPES = ['text', 'buttons', 'template', 'order_status', 'ai', 'handover'];
const AI_REPLY_TYPES = new Set(['ai']);
const FALLBACK_MODES = ['ai', 'fixed', 'handover'];
const TONES = ['friendly', 'professional', 'short'];
const LANGUAGES = ['English', 'Hindi', 'Gujarati', 'Marathi', 'Tamil', 'Telugu', 'Kannada', 'Bengali', 'Punjabi', 'Malayalam'];
const PLACEHOLDERS = ['name', 'order_no', 'store_name'];

const LIMITS = {
  rules: 50,
  keywordsPerRule: 20,
  keywordLength: 60,
  buttons: 3,          // WhatsApp reply buttons
  buttonLength: 20,    // WhatsApp reply button title limit
  message: 1024,       // WhatsApp interactive body limit
  about: 2000
};

// Words that mean "let me talk to a person", in English and common Indian phrasing.
const HANDOVER_PHRASES = [
  'agent', 'human', 'real person', 'talk to person', 'call me', 'customer care', 'customer support',
  'talk to team', 'talk to our team', 'talk to someone', 'speak to someone', 'representative', 'executive'
];

const clean = (value) => (value === undefined || value === null ? '' : String(value).trim());

/** Lower-case, punctuation and emoji removed, spaces collapsed. Keeps any script (Hindi, Gujarati ...). */
function normaliseText(value) {
  return clean(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function keywordMatches(keyword, text, match) {
  const kw = normaliseText(keyword);
  if (!kw || !text) return false;
  if (match === 'exact') return text === kw;
  return ` ${text} `.includes(` ${kw} `);
}

/**
 * The best enabled rule for a message. An exact match wins, then the longest
 * matching keyword ("where is my order" beats "order"), then rule order.
 * Returns { rule, index, keyword } or null.
 */
function findRule(rules, message) {
  const text = normaliseText(message);
  if (!text) return null;
  let best = null;
  (rules || []).forEach((rule, index) => {
    if (!rule || rule.enabled === false) return;
    for (const keyword of rule.keywords || []) {
      if (!keywordMatches(keyword, text, rule.match)) continue;
      const score = (normaliseText(keyword) === text ? 1000 : 0) + normaliseText(keyword).length;
      if (!best || score > best.score) best = { rule, index, keyword: normaliseText(keyword), score };
    }
  });
  return best && { rule: best.rule, index: best.index, keyword: best.keyword };
}

function isHandoverRequest(message) {
  const text = normaliseText(message);
  return Boolean(text) && HANDOVER_PHRASES.some((phrase) => ` ${text} `.includes(` ${phrase} `));
}

function toMinutes(hhmm) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clean(hhmm));
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Day of week and minutes after midnight in the given timezone. */
function localTime(date, timezone) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value;
    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    const hour = Number(get('hour')) % 24;
    return { day, minutes: hour * 60 + Number(get('minute')) };
  } catch (error) {
    return { day: date.getUTCDay(), minutes: date.getUTCHours() * 60 + date.getUTCMinutes() };
  }
}

/** True when working hours are off, or the time is inside them. Handles overnight ranges. */
function withinWorkingHours(workingHours, date = new Date()) {
  if (!workingHours || !workingHours.enabled) return true;
  const start = toMinutes(workingHours.start);
  const end = toMinutes(workingHours.end);
  if (start === null || end === null || start === end) return true;
  const { day, minutes } = localTime(date, workingHours.timezone);
  const days = Array.isArray(workingHours.days) && workingHours.days.length ? workingHours.days : [0, 1, 2, 3, 4, 5, 6];
  if (start < end) return days.includes(day) && minutes >= start && minutes < end;
  // Overnight (e.g. 20:00 to 02:00): after midnight belongs to the previous day.
  if (minutes >= start) return days.includes(day);
  return minutes < end && days.includes((day + 6) % 7);
}

/** Replaces {{name}}, {{order_no}} and {{store_name}}. Unknown values become empty. */
function fillPlaceholders(message, values = {}) {
  return clean(message)
    .replace(/\{\{\s*(name|order_no|store_name)\s*\}\}/g, (_, key) => clean(values[key]))
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const asBool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);

function uniqueStrings(list, { max, maxLength, lower = false }) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    let value = clean(item).slice(0, maxLength);
    if (lower) value = value.toLowerCase();
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= max) break;
  }
  return out;
}

function sanitizeRule(input = {}, index, errors, aiAllowed) {
  const label = `Rule ${index + 1}`;
  const replyType = REPLY_TYPES.includes(input.replyType) ? input.replyType : 'text';
  const rule = {
    keywords: uniqueStrings(input.keywords, { max: LIMITS.keywordsPerRule, maxLength: LIMITS.keywordLength, lower: true }),
    match: input.match === 'exact' ? 'exact' : 'contains',
    replyType,
    message: clean(input.message).slice(0, LIMITS.message),
    buttons: uniqueStrings(input.buttons, { max: LIMITS.buttons, maxLength: LIMITS.buttonLength }),
    templateName: clean(input.templateName),
    templateLanguage: clean(input.templateLanguage) || 'en_US',
    enabled: asBool(input.enabled, true)
  };
  if (input._id) rule._id = input._id;
  if (!rule.keywords.length) errors.push(`${label}: add at least one word customers may type.`);
  if (['text', 'buttons'].includes(replyType) && !rule.message) errors.push(`${label}: write the reply message.`);
  if (replyType === 'buttons' && !rule.buttons.length) errors.push(`${label}: add at least one button.`);
  if (replyType === 'template' && !rule.templateName) errors.push(`${label}: choose an approved template.`);
  if (AI_REPLY_TYPES.has(replyType) && !aiAllowed) errors.push(`${label}: AI answers need the Growth or Premium plan.`);
  return rule;
}

/**
 * Cleans a chatbot create/update body. Only fields that are present are
 * returned when partial is true. aiAllowed comes from the merchant's plan.
 */
function sanitizeChatbotInput(input = {}, { partial = false, aiAllowed = true } = {}) {
  const errors = [];
  const out = {};
  const has = (key) => !partial || Object.prototype.hasOwnProperty.call(input, key);

  if (has('name')) out.name = clean(input.name).slice(0, 80) || 'Store assistant';
  if (has('phoneNumberId')) out.phoneNumberId = clean(input.phoneNumberId);
  if (has('languages')) {
    const languages = uniqueStrings(input.languages, { max: LANGUAGES.length, maxLength: 20 })
      .map((l) => LANGUAGES.find((known) => known.toLowerCase() === l.toLowerCase()))
      .filter(Boolean);
    out.languages = languages.length ? languages : ['English'];
  }
  if (has('tone')) out.tone = TONES.includes(input.tone) ? input.tone : 'friendly';
  if (has('about')) out.about = clean(input.about).slice(0, LIMITS.about);
  if (has('sources') && input.sources) {
    out.sources = {
      products: asBool(input.sources.products, true),
      websiteUrl: clean(input.sources.websiteUrl).slice(0, 300)
    };
    if (out.sources.websiteUrl && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(out.sources.websiteUrl)) {
      errors.push('Website: enter a full address starting with https://');
    }
  }
  if (has('rules')) {
    const rules = Array.isArray(input.rules) ? input.rules.slice(0, LIMITS.rules) : [];
    out.rules = rules.map((rule, index) => sanitizeRule(rule, index, errors, aiAllowed));
  }
  if (has('fallback') && input.fallback) {
    const mode = FALLBACK_MODES.includes(input.fallback.mode) ? input.fallback.mode : 'fixed';
    out.fallback = { mode, fixedMessage: clean(input.fallback.fixedMessage).slice(0, LIMITS.message) };
    if (mode === 'ai' && !aiAllowed) errors.push('When no keyword matches: AI answers need the Growth or Premium plan.');
    if (mode === 'fixed' && !out.fallback.fixedMessage) errors.push('When no keyword matches: write the fixed message.');
  }
  if (has('handover') && input.handover) {
    const misses = Number(input.handover.afterMisses);
    out.handover = {
      onRequest: asBool(input.handover.onRequest, true),
      onUnsure: asBool(input.handover.onUnsure, true),
      afterMisses: Number.isFinite(misses) ? Math.min(10, Math.max(0, Math.round(misses))) : 3,
      message: clean(input.handover.message).slice(0, LIMITS.message) || 'Connecting you to our team. Someone will reply here shortly.'
    };
  }
  if (has('workingHours') && input.workingHours) {
    const wh = input.workingHours;
    const days = Array.isArray(wh.days) ? [...new Set(wh.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] : [1, 2, 3, 4, 5, 6];
    out.workingHours = {
      enabled: asBool(wh.enabled, false),
      start: toMinutes(wh.start) === null ? '10:00' : clean(wh.start),
      end: toMinutes(wh.end) === null ? '19:00' : clean(wh.end),
      days: days.sort(),
      timezone: clean(wh.timezone) || 'Asia/Kolkata',
      outsideMessage: clean(wh.outsideMessage).slice(0, LIMITS.message) || 'Our team is offline right now. We will reply when we are back.'
    };
    if (out.workingHours.enabled && !out.workingHours.days.length) errors.push('Working hours: pick at least one day.');
  }
  return { value: out, errors };
}

/** What must be true before a chatbot can go live. */
function validateForLive(bot, { aiAllowed = true } = {}) {
  const errors = [];
  if (!bot.phoneNumberId) errors.push('Choose the WhatsApp number the chatbot replies on.');
  const enabled = (bot.rules || []).filter((r) => r.enabled !== false);
  if (!enabled.length && bot.fallback?.mode !== 'ai') errors.push('Turn on at least one keyword reply.');
  if (!aiAllowed) {
    if (bot.fallback?.mode === 'ai') errors.push('When no keyword matches: AI answers need the Growth or Premium plan.');
    if (enabled.some((r) => AI_REPLY_TYPES.has(r.replyType))) errors.push('Some rules use AI answers, which need the Growth or Premium plan.');
  }
  return errors;
}

/** The ready-made rules a new chatbot starts with. AI rules only when the plan allows them. */
function defaultChatbot({ storeName = '', aiAllowed = true } = {}) {
  const store = clean(storeName) || 'our store';
  const rules = [
    {
      keywords: ['hi', 'hello', 'hey', 'namaste', 'menu', 'start'],
      match: 'exact',
      replyType: 'buttons',
      message: `Hi {{name}}, welcome to ${store}! How can we help you today?`,
      buttons: ['Track my order', aiAllowed ? 'Ask a question' : 'Store info', 'Talk to our team']
    },
    { keywords: ['order status', 'track', 'track my order', 'where is my order', 'tracking'], replyType: 'order_status' },
    { keywords: ['agent', 'human', 'call me', 'talk to our team', 'customer care'], replyType: 'handover' }
  ];
  if (aiAllowed) {
    rules.push({ keywords: ['price', 'catalog', 'new arrivals', 'products'], replyType: 'ai' });
  } else {
    rules.push({
      keywords: ['store info', 'timing', 'store hours', 'contact'],
      replyType: 'text',
      message: `Thanks for contacting ${store}. Share your question and our team will help you.`
    });
  }
  return {
    name: `${clean(storeName) || 'Store'} assistant`.slice(0, 80),
    status: 'draft',
    languages: ['English'],
    tone: 'friendly',
    about: '',
    sources: { products: true, websiteUrl: '' },
    rules: rules.map((rule) => ({ match: 'contains', message: '', buttons: [], templateName: '', templateLanguage: 'en_US', enabled: true, ...rule })),
    fallback: { mode: aiAllowed ? 'ai' : 'fixed', fixedMessage: 'Thanks for your message! Our team will reply soon.' },
    handover: { onRequest: true, onUnsure: true, afterMisses: 3, message: 'Connecting you to our team. Someone will reply here shortly.' },
    workingHours: { enabled: false, start: '10:00', end: '19:00', days: [1, 2, 3, 4, 5, 6], timezone: 'Asia/Kolkata', outsideMessage: 'Our team is offline right now. We will reply when we are back.' }
  };
}

/** Short words from an unanswered question, used as keywords for a new rule. */
const STOP_WORDS = new Set(['the', 'a', 'an', 'is', 'are', 'do', 'does', 'you', 'your', 'to', 'for', 'of', 'in', 'on', 'can', 'i', 'me', 'my', 'we', 'it', 'what', 'how', 'any', 'have', 'there', 'please', 'and', 'or', 'ma', 'che', 'chhe', 'hai', 'ka', 'ki', 'ke']);
function keywordsFromQuestion(question) {
  const text = normaliseText(question);
  const words = text.split(' ').filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  const out = [];
  if (text && text.length <= LIMITS.keywordLength) out.push(text);
  for (const word of words) if (!out.includes(word)) out.push(word);
  return out.slice(0, 5);
}

module.exports = {
  REPLY_TYPES,
  FALLBACK_MODES,
  TONES,
  LANGUAGES,
  PLACEHOLDERS,
  LIMITS,
  normaliseText,
  findRule,
  isHandoverRequest,
  withinWorkingHours,
  fillPlaceholders,
  sanitizeChatbotInput,
  validateForLive,
  defaultChatbot,
  keywordsFromQuestion
};
