jest.mock('../models/Chatbot', () => ({ findOne: jest.fn(), updateOne: jest.fn().mockResolvedValue({}) }));
jest.mock('../models/ChatbotQuestion', () => ({ updateOne: jest.fn().mockResolvedValue({}) }));
jest.mock('../services/aiService', () => ({ handleOrderStatusQuery: jest.fn(), handleGeneralInquiry: jest.fn(), ensureRuntimeConfig: jest.fn().mockResolvedValue() }));
jest.mock('../services/translationService', () => ({ detectAndTranslate: jest.fn().mockResolvedValue({ detectedLanguage: 'English', isLanguageNeutral: true }) }));

const Chatbot = require('../models/Chatbot');
const ChatbotQuestion = require('../models/ChatbotQuestion');
const aiService = require('../services/aiService');
const translationService = require('../services/translationService');
const engine = require('../services/chatbot/engine');
const { defaultChatbot } = require('../services/chatbot/rules');

const growth = { _id: 'm1', subscriptionPlan: 'growth', businessName: 'Riya Fashion' };
const starter = { _id: 'm1', subscriptionPlan: 'starter', businessName: 'Riya Fashion' };
const bot = (overrides = {}) => ({
  _id: 'b1', adminId: 'm1', phoneNumberId: 'p1', status: 'live',
  ...defaultChatbot({ storeName: 'Riya Fashion', aiAllowed: true }),
  rules: [
    { _id: 'r1', keywords: ['hi'], match: 'exact', replyType: 'buttons', message: 'Hi {{name}}, welcome to {{store_name}}!', buttons: ['Track my order'], enabled: true },
    { _id: 'r2', keywords: ['track my order'], match: 'contains', replyType: 'order_status', enabled: true },
    { _id: 'r3', keywords: ['offer'], match: 'contains', replyType: 'template', templateName: 'diwali_offer', templateLanguage: 'en_US', enabled: true },
    { _id: 'r4', keywords: ['price'], match: 'contains', replyType: 'ai', enabled: true }
  ],
  ...overrides
});

beforeEach(() => jest.clearAllMocks());

describe('decide', () => {
  test('keyword replies fill placeholders and keep buttons', () => {
    const { decision, misses } = engine.decide({ chatbot: bot(), message: 'Hi', customerName: 'Priya Shah', admin: growth, misses: 2 });
    expect(decision).toEqual({ kind: 'reply', label: 'KEYWORD · hi', message: 'Hi Priya, welcome to Riya Fashion!', buttons: ['Track my order'] });
    expect(misses).toBe(0);
  });

  test('order status, template and AI rules', () => {
    expect(engine.decide({ chatbot: bot(), message: 'Track my order', admin: growth }).decision.kind).toBe('order_status');
    expect(engine.decide({ chatbot: bot(), message: 'any offer?', admin: growth }).decision.template).toEqual({ name: 'diwali_offer', language: 'en_US' });
    expect(engine.decide({ chatbot: bot(), message: 'price of kurta', admin: growth }).decision.kind).toBe('ai');
  });

  test('Starter never reaches the AI, even with an AI rule saved before a downgrade', () => {
    const chatbot = bot({ fallback: { mode: 'ai', fixedMessage: 'Our team will reply soon.' } });
    const rule = engine.decide({ chatbot, message: 'price of kurta', admin: starter });
    expect(rule.decision).toMatchObject({ kind: 'reply', message: 'Our team will reply soon.' });
    const other = engine.decide({ chatbot, message: 'do you ship abroad', admin: starter });
    expect(other.decision.kind).toBe('reply');
  });

  test('asking for a person hands over, with the offline message outside working hours', () => {
    const chatbot = bot({ workingHours: { enabled: true, start: '10:00', end: '10:01', days: [], timezone: 'Asia/Kolkata', outsideMessage: 'We are offline.' } });
    const { decision } = engine.decide({ chatbot, message: 'I want to talk to a human', admin: growth });
    expect(decision).toMatchObject({ kind: 'handover', reason: 'customer_request', message: 'We are offline.', outsideHours: true });
  });

  test('fixed fallback counts misses and hands over when the customer is stuck', () => {
    const chatbot = bot({ fallback: { mode: 'fixed', fixedMessage: 'Thanks!' }, handover: { onRequest: true, onUnsure: true, afterMisses: 3, message: 'Connecting you.' } });
    expect(engine.decide({ chatbot, message: 'blah', admin: growth, misses: 0 })).toMatchObject({ misses: 1, decision: { kind: 'reply', message: 'Thanks!' } });
    expect(engine.decide({ chatbot, message: 'blah', admin: growth, misses: 2 })).toMatchObject({ misses: 0, decision: { kind: 'handover', label: 'HANDOVER · CUSTOMER STUCK' } });
  });

  test('AI fallback does not count as a miss until the AI is unsure', () => {
    expect(engine.decide({ chatbot: bot(), message: 'blah', admin: growth, misses: 2 })).toMatchObject({ misses: 2, decision: { kind: 'ai', fallback: true } });
    expect(engine.afterAiAnswer({ chatbot: bot(), answerFound: true, misses: 2 })).toEqual({ handover: null, misses: 0 });
    expect(engine.afterAiAnswer({ chatbot: bot(), answerFound: false }).handover).toMatchObject({ kind: 'handover', label: 'HANDOVER · AI NOT SURE' });
    const patient = bot({ handover: { onRequest: true, onUnsure: false, afterMisses: 2, message: 'x' } });
    expect(engine.afterAiAnswer({ chatbot: patient, answerFound: false, misses: 0 })).toEqual({ handover: null, misses: 1 });
    expect(engine.afterAiAnswer({ chatbot: patient, answerFound: false, misses: 1 }).handover.label).toBe('HANDOVER · CUSTOMER STUCK');
  });
});

describe('decideForConversation', () => {
  test('no live chatbot on the number means the old flow (null)', async () => {
    Chatbot.findOne.mockReturnValue({ lean: () => Promise.resolve(null) });
    expect(await engine.decideForConversation({ adminDoc: growth, conversation: {}, channelPhoneNumberId: 'p1', message: 'hi' })).toBeNull();
    expect(Chatbot.findOne).toHaveBeenCalledWith({ adminId: 'm1', status: 'live', phoneNumberId: 'p1' });
    expect(await engine.decideForConversation({ adminDoc: growth, conversation: {}, channelPhoneNumberId: '', message: 'hi' })).toBeNull();
  });

  test('counts the rule use, resets misses, matches a translated message', async () => {
    Chatbot.findOne.mockReturnValue({ lean: () => Promise.resolve(bot()) });
    const conversation = { chatbotMisses: 2 };
    const result = await engine.decideForConversation({ adminDoc: growth, conversation, channelPhoneNumberId: 'p1', message: 'mane offer kaho', translation: 'tell me the offer' });
    expect(result.decision.kind).toBe('template');
    expect(conversation.chatbotMisses).toBe(0);
    expect(Chatbot.updateOne).toHaveBeenCalledWith({ _id: 'b1', 'rules._id': 'r3' }, expect.objectContaining({ $inc: { 'rules.$.usedCount': 1 } }));
  });

  test('a database error falls back to the old flow', async () => {
    Chatbot.findOne.mockReturnValue({ lean: () => Promise.reject(new Error('db down')) });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await engine.decideForConversation({ adminDoc: growth, conversation: {}, channelPhoneNumberId: 'p1', message: 'hi' })).toBeNull();
  });
});

test('unanswered questions are grouped by their wording', async () => {
  await engine.recordUnanswered(bot(), 'Do you ship to Dubai?');
  expect(ChatbotQuestion.updateOne).toHaveBeenCalledWith(
    { chatbotId: 'b1', key: 'do you ship to dubai' },
    expect.objectContaining({ $inc: { count: 1 }, $setOnInsert: { adminId: 'm1' } }),
    { upsert: true }
  );
});

describe('simulate (test mode)', () => {
  test('keyword, template and handover replies send nothing', async () => {
    expect(await engine.simulate({ chatbot: bot(), admin: growth, message: 'hi' })).toMatchObject({ label: 'KEYWORD · hi', buttons: ['Track my order'] });
    expect(await engine.simulate({ chatbot: bot(), admin: growth, message: 'offer' })).toMatchObject({ message: 'Sends approved template: diwali_offer' });
    expect(await engine.simulate({ chatbot: bot(), admin: growth, message: 'call me' })).toMatchObject({ handover: true });
    expect(Chatbot.updateOne).not.toHaveBeenCalled();
  });

  test('order status uses the test phone; AI answer can hand over when unsure', async () => {
    expect((await engine.simulate({ chatbot: bot(), admin: growth, message: 'track my order' })).message).toMatch(/Add a test phone number/);
    aiService.handleOrderStatusQuery.mockResolvedValue({ message: 'Order #1044 is shipped.' });
    expect((await engine.simulate({ chatbot: bot(), admin: growth, message: 'track my order', testPhone: '+91 98765 00000' })).message).toBe('Order #1044 is shipped.');
    expect(aiService.handleOrderStatusQuery).toHaveBeenCalledWith('919876500000', 'track my order', 'm1');

    aiService.handleGeneralInquiry.mockResolvedValue({ message: 'Yes, COD is available.' });
    expect(await engine.simulate({ chatbot: bot(), admin: growth, message: 'cod available?' })).toMatchObject({ label: 'AI ANSWER', message: 'Yes, COD is available.' });
    aiService.handleGeneralInquiry.mockResolvedValue({ message: "I'm sorry, I couldn't find information about that." });
    expect(await engine.simulate({ chatbot: bot(), admin: growth, message: 'ship to dubai?' })).toMatchObject({ kind: 'handover', label: 'HANDOVER · AI NOT SURE' });
  });
});

test('test chat loads the AI keys and answers in the customer language', async () => {
  const growth = { _id: 'a1', subscriptionPlan: 'growth' };
  const chatbot = { ...defaultChatbot({ storeName: 'Riya', aiAllowed: true }), _id: 'b1', status: 'live' };
  translationService.detectAndTranslate.mockResolvedValueOnce({ detectedLanguage: 'Gujarati', isLanguageNeutral: false });
  aiService.handleGeneralInquiry.mockResolvedValueOnce({ message: 'હા, અમારી પાસે છે.' });
  aiService.ensureRuntimeConfig.mockClear();
  const reply = await engine.simulate({ chatbot, admin: growth, message: 'mane hiking boots joie che' });
  expect(aiService.ensureRuntimeConfig).toHaveBeenCalled();
  expect(aiService.handleGeneralInquiry.mock.calls.at(-1)[5]).toMatchObject({ targetLanguage: 'Gujarati' });
  expect(reply).toMatchObject({ label: 'AI ANSWER', message: 'હા, અમારી પાસે છે.' });
});
