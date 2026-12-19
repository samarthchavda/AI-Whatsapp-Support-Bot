export const chatbotPath = (id = '', suffix = '') => `/dashboard/chatbot${id ? `/${id}` : ''}${suffix}`;

export function errorText(error, fallback = 'Something went wrong. Please try again.') {
  return error?.response?.data?.error || error?.message || fallback;
}

export const REPLY_TYPES = [
  { key: 'text', label: 'Text', hint: 'Send a written reply.' },
  { key: 'buttons', label: 'Buttons', hint: 'Reply with up to 3 tap buttons.' },
  { key: 'template', label: 'Template', hint: 'Send an approved WhatsApp template.' },
  { key: 'order_status', label: 'Order status', hint: 'Finds the customer’s latest order by their WhatsApp number and sends its status with tracking.' },
  { key: 'ai', label: 'AI answer', hint: 'The AI answers from your business details, website, files and store products.' },
  { key: 'handover', label: 'Hand over', hint: 'Moves the chat to Live Chat and the bot stays quiet until your team closes it.' }
];

export const replyTypeLabel = (key) => REPLY_TYPES.find((t) => t.key === key)?.label || 'Text';

export const TONES = [
  { key: 'friendly', label: 'Friendly' },
  { key: 'professional', label: 'Professional' },
  { key: 'short', label: 'Short & simple' }
];

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const STEPS = [
  { key: 1, label: 'Basics & knowledge' },
  { key: 2, label: 'Keyword replies' },
  { key: 3, label: 'Test & go live' }
];

export const emptyRule = () => ({
  keywords: [], match: 'contains', replyType: 'text', message: '', buttons: [], templateName: '', templateLanguage: 'en_US', enabled: true
});

/** The fields the API accepts, from a saved chatbot or the defaults. */
export function toForm(bot = {}) {
  return {
    name: bot.name || '',
    phoneNumberId: bot.phoneNumberId || '',
    languages: bot.languages?.length ? bot.languages : ['English'],
    tone: bot.tone || 'friendly',
    about: bot.about || '',
    sources: { products: bot.sources?.products !== false, websiteUrl: bot.sources?.websiteUrl || '' },
    rules: (bot.rules || []).map((rule) => ({ ...emptyRule(), ...rule, keywords: [...(rule.keywords || [])], buttons: [...(rule.buttons || [])] })),
    fallback: { mode: bot.fallback?.mode || 'fixed', fixedMessage: bot.fallback?.fixedMessage || '' },
    handover: {
      onRequest: bot.handover?.onRequest !== false,
      onUnsure: bot.handover?.onUnsure !== false,
      afterMisses: bot.handover?.afterMisses ?? 3,
      message: bot.handover?.message || ''
    },
    workingHours: {
      enabled: Boolean(bot.workingHours?.enabled),
      start: bot.workingHours?.start || '10:00',
      end: bot.workingHours?.end || '19:00',
      days: bot.workingHours?.days || [1, 2, 3, 4, 5, 6],
      timezone: bot.workingHours?.timezone || 'Asia/Kolkata',
      outsideMessage: bot.workingHours?.outsideMessage || ''
    }
  };
}

/** Adds a keyword; ignores blanks and duplicates. */
export function addKeyword(list, value) {
  const keyword = String(value || '').trim().toLowerCase().slice(0, 60);
  if (!keyword || list.includes(keyword)) return list;
  return [...list, keyword];
}

/** Text placeholders shown in previews. */
export function fillPreview(message, values = {}) {
  return String(message || '').replace(/\{\{\s*(name|order_no|store_name)\s*\}\}/g, (_, key) => values[key] || '');
}

/** Short summary of what a rule replies, for the rule list. */
export function ruleSummary(rule) {
  if (rule.replyType === 'template') return rule.templateName ? `Sends approved template: ${rule.templateName}` : 'Choose a template';
  if (['text', 'buttons'].includes(rule.replyType)) return rule.message || 'Write the reply';
  return REPLY_TYPES.find((t) => t.key === rule.replyType)?.hint || '';
}

/** Problems that stop a rule from being saved, matching the server checks. */
export function ruleProblems(rule, aiAllowed = true) {
  const problems = [];
  if (!rule.keywords.length) problems.push('Add at least one word customers may type.');
  if (['text', 'buttons'].includes(rule.replyType) && !rule.message.trim()) problems.push('Write the reply message.');
  if (rule.replyType === 'buttons' && !rule.buttons.some((b) => b.trim())) problems.push('Add at least one button.');
  if (rule.replyType === 'template' && !rule.templateName) problems.push('Choose an approved template.');
  if (rule.replyType === 'ai' && !aiAllowed) problems.push('AI answers need the Growth or Premium plan.');
  return problems;
}

/** Templates a chatbot can send: approved, no {{n}} variables, no media header. */
export function usableTemplate(template) {
  if (template?.status !== 'APPROVED') return false;
  const components = template.components || [];
  const body = components.find((c) => String(c.type).toUpperCase() === 'BODY')?.text || '';
  const header = components.find((c) => String(c.type).toUpperCase() === 'HEADER');
  const media = header && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(String(header.format || '').toUpperCase());
  return !/\{\{\s*\d+\s*\}\}/.test(body) && !media;
}

/** "2 min ago", "3 h ago", "5 days ago". */
export function timeAgo(value, now = Date.now()) {
  if (!value) return '—';
  const seconds = Math.max(0, Math.round((now - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** Which badge colour a reply label gets in test chat and lists. */
export function labelTone(label = '') {
  if (/HANDOVER/.test(label)) return 'handover';
  if (/ORDER/.test(label)) return 'order';
  if (/AI/.test(label)) return 'ai';
  if (/NO MATCH/.test(label)) return 'neutral';
  return 'keyword';
}

/** Ids of numbers that already have a chatbot (other than `exceptId`). One chatbot per number. */
export function usedNumbers(chatbots = [], exceptId = '') {
  return new Set(chatbots.filter((bot) => String(bot._id) !== String(exceptId)).map((bot) => bot.phoneNumberId));
}

/** Connected numbers that do not have a chatbot yet, default number first. */
export function freeNumbers(connections = [], chatbots = []) {
  const used = usedNumbers(chatbots);
  return connections
    .filter((c) => c.phoneNumberId && !used.has(c.phoneNumberId))
    .sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
}
