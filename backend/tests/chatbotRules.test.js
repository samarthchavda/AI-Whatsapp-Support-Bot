const {
  normaliseText, findRule, isHandoverRequest, withinWorkingHours, fillPlaceholders,
  sanitizeChatbotInput, validateForLive, defaultChatbot, keywordsFromQuestion
} = require('../services/chatbot/rules');

const rules = [
  { _id: 'r1', keywords: ['hi', 'hello'], match: 'exact', replyType: 'buttons', enabled: true },
  { _id: 'r2', keywords: ['order'], match: 'contains', replyType: 'text', enabled: true },
  { _id: 'r3', keywords: ['where is my order'], match: 'contains', replyType: 'order_status', enabled: true },
  { _id: 'r4', keywords: ['offer'], match: 'contains', replyType: 'template', enabled: false },
  { _id: 'r5', keywords: ['ઓર્ડર'], match: 'contains', replyType: 'order_status', enabled: true }
];

describe('keyword matching', () => {
  test('normalises case, punctuation and emoji, keeps other scripts', () => {
    expect(normaliseText('  Hi!! 👋  THERE ')).toBe('hi there');
    expect(normaliseText('મારો ઓર્ડર ક્યાં છે?')).toBe('મારો ઓર્ડર ક્યાં છે');
  });

  test('exact rules only match the whole message', () => {
    expect(findRule(rules, 'Hi!').rule._id).toBe('r1');
    expect(findRule(rules, 'hi where is my parcel')).toBeNull();
  });

  test('contains matches whole words, the longest keyword wins', () => {
    expect(findRule(rules, 'Where is my order?').rule._id).toBe('r3');
    expect(findRule(rules, 'order kab aayega').rule._id).toBe('r2');
    expect(findRule(rules, 'border town')).toBeNull();
  });

  test('switched-off rules are skipped; Gujarati keywords work', () => {
    expect(findRule(rules, 'any offer today')).toBeNull();
    expect(findRule(rules, 'મારો ઓર્ડર ક્યાં છે').rule._id).toBe('r5');
  });

  test('handover phrases', () => {
    expect(isHandoverRequest('Please connect me to a human')).toBe(true);
    expect(isHandoverRequest('call me back')).toBe(true);
    expect(isHandoverRequest('humanity sweatshirt')).toBe(false);
  });
});

describe('working hours (Asia/Kolkata)', () => {
  const hours = { enabled: true, start: '10:00', end: '19:00', days: [1, 2, 3, 4, 5, 6], timezone: 'Asia/Kolkata' };
  test('inside and outside the day', () => {
    expect(withinWorkingHours(hours, new Date('2026-12-07T06:00:00Z'))).toBe(true);   // Mon 11:30 IST
    expect(withinWorkingHours(hours, new Date('2026-12-07T15:00:00Z'))).toBe(false);  // Mon 20:30 IST
    expect(withinWorkingHours(hours, new Date('2026-12-06T06:00:00Z'))).toBe(false);  // Sunday
  });
  test('off means always open; overnight ranges work', () => {
    expect(withinWorkingHours({ ...hours, enabled: false }, new Date('2026-12-06T06:00:00Z'))).toBe(true);
    const night = { ...hours, start: '20:00', end: '02:00', days: [1] };
    expect(withinWorkingHours(night, new Date('2026-12-07T19:00:00Z'))).toBe(true);  // Tue 00:30 IST, Monday's shift
    expect(withinWorkingHours(night, new Date('2026-12-08T19:00:00Z'))).toBe(false); // Wed 00:30 IST
  });
});

test('placeholders', () => {
  expect(fillPlaceholders('Hi {{name}}, welcome to {{ store_name }}! {{order_no}}', { name: 'Riya', store_name: 'Riya Fashion' }))
    .toBe('Hi Riya, welcome to Riya Fashion!');
});

describe('input checks', () => {
  test('cleans rules and reports what is missing', () => {
    const { value, errors } = sanitizeChatbotInput({
      rules: [
        { keywords: [' Return ', 'return', 'EXCHANGE'], replyType: 'text', message: 'Return within 7 days' },
        { keywords: [], replyType: 'buttons', message: '', buttons: [] },
        { keywords: ['offer'], replyType: 'template' }
      ]
    }, { partial: true });
    expect(value.rules[0].keywords).toEqual(['return', 'exchange']);
    expect(errors).toEqual([
      'Rule 2: add at least one word customers may type.',
      'Rule 2: write the reply message.',
      'Rule 2: add at least one button.',
      'Rule 3: choose an approved template.'
    ]);
  });

  test('buttons are capped at 3 and 20 characters', () => {
    const { value } = sanitizeChatbotInput({ rules: [{ keywords: ['hi'], replyType: 'buttons', message: 'Hi', buttons: ['Track my order please now', 'B', 'C', 'D'] }] }, { partial: true });
    expect(value.rules[0].buttons).toEqual(['Track my order pleas', 'B', 'C']);
  });

  test('Starter plans cannot use AI answers', () => {
    const { errors } = sanitizeChatbotInput({
      rules: [{ keywords: ['price'], replyType: 'ai' }],
      fallback: { mode: 'ai' }
    }, { partial: true, aiAllowed: false });
    expect(errors).toEqual([
      'Rule 1: AI answers need the Growth or Premium plan.',
      'When no keyword matches: AI answers need the Growth or Premium plan.'
    ]);
    expect(validateForLive({ phoneNumberId: 'p1', rules: [{ keywords: ['x'], replyType: 'ai' }], fallback: { mode: 'fixed' } }, { aiAllowed: false }))
      .toEqual(['Some rules use AI answers, which need the Growth or Premium plan.']);
  });

  test('partial updates only touch the fields sent; bad website is rejected', () => {
    expect(sanitizeChatbotInput({ name: 'Bot' }, { partial: true }).value).toEqual({ name: 'Bot' });
    expect(sanitizeChatbotInput({ sources: { websiteUrl: 'not a site' } }, { partial: true }).errors).toEqual(['Website: enter a full address starting with https://']);
  });

  test('going live needs a number and a reply', () => {
    expect(validateForLive({ phoneNumberId: '', rules: [], fallback: { mode: 'fixed' } }))
      .toEqual(['Choose the WhatsApp number the chatbot replies on.', 'Turn on at least one keyword reply.']);
  });
});

test('ready-made rules follow the plan', () => {
  const ai = defaultChatbot({ storeName: 'Riya Fashion', aiAllowed: true });
  const manual = defaultChatbot({ storeName: 'Riya Fashion', aiAllowed: false });
  expect(ai.fallback.mode).toBe('ai');
  expect(ai.rules.some((r) => r.replyType === 'ai')).toBe(true);
  expect(manual.fallback.mode).toBe('fixed');
  expect(manual.rules.some((r) => r.replyType === 'ai')).toBe(false);
  expect(sanitizeChatbotInput(manual, { aiAllowed: false }).errors).toEqual([]);
  expect(sanitizeChatbotInput(ai, { aiAllowed: true }).errors).toEqual([]);
  // The welcome buttons lead to other rules
  expect(findRule(ai.rules, 'Track my order').rule.replyType).toBe('order_status');
  expect(findRule(ai.rules, 'Talk to our team').rule.replyType).toBe('handover');
});

test('keyword suggestions from an unanswered question', () => {
  expect(keywordsFromQuestion('Do you ship to Dubai?')).toEqual(['do you ship to dubai', 'ship', 'dubai']);
});
