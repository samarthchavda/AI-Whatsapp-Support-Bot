/**
 * Merchant chatbot: decides how to answer one incoming WhatsApp message.
 *
 * Called from aiService.processMessage after the usual checks (paused chat,
 * bot switched off, plan limits). Returns null when the merchant has no live
 * chatbot on that number, so the old AI reply flow runs exactly as before.
 *
 * Decision kinds:
 *   reply        send this text (and optional buttons)
 *   template     send an approved WhatsApp template
 *   order_status let the existing order-status lookup answer
 *   ai           let the existing AI flow answer (Knowledge Base, products ...)
 *   handover     pause the bot and move the chat to Live Chat
 */
const Chatbot = require('../../models/Chatbot');
const ChatbotQuestion = require('../../models/ChatbotQuestion');
const subscriptionService = require('../subscriptionService');
const {
  findRule,
  isHandoverRequest,
  withinWorkingHours,
  fillPlaceholders,
  normaliseText
} = require('./rules');

const PLAN_FEATURE = 'aiChatbot';

function aiAllowedFor(admin) {
  if (!admin) return false;
  if (admin.role === 'super_admin') return true;
  return subscriptionService.isFeatureAllowed(admin.subscriptionPlan, PLAN_FEATURE);
}

/** The live chatbot for this merchant and number, or null. */
async function findLiveChatbot(adminId, channelPhoneNumberId) {
  if (!adminId || !channelPhoneNumberId) return null;
  return Chatbot.findOne({ adminId, status: 'live', phoneNumberId: String(channelPhoneNumberId) }).lean();
}

function placeholderValues({ customerName, admin, chatbot }) {
  const firstName = String(customerName || '').trim().split(/\s+/)[0] || 'there';
  return {
    name: firstName,
    store_name: admin?.businessName || admin?.name || chatbot?.name || '',
    order_no: ''
  };
}

function handoverDecision(chatbot, reason, label = 'HANDOVER') {
  const offline = !withinWorkingHours(chatbot.workingHours);
  return {
    kind: 'handover',
    label,
    reason,
    message: offline ? chatbot.workingHours.outsideMessage : chatbot.handover?.message,
    outsideHours: offline
  };
}

/**
 * Pure decision for one message. `misses` is the count of unmatched messages
 * in a row before this one. Returns { decision, misses, matched }.
 */
function decide({ chatbot, message, customerName, admin, misses = 0, aiAllowed = aiAllowedFor(admin) }) {
  const values = placeholderValues({ customerName, admin, chatbot });
  const matched = findRule(chatbot.rules, message);

  if (matched) {
    const { rule, keyword } = matched;
    const label = `KEYWORD · ${keyword}`;
    let decision;
    switch (rule.replyType) {
      case 'buttons':
        decision = { kind: 'reply', label, message: fillPlaceholders(rule.message, values), buttons: rule.buttons || [] };
        break;
      case 'template':
        decision = { kind: 'template', label, template: { name: rule.templateName, language: rule.templateLanguage || 'en_US' } };
        break;
      case 'order_status':
        decision = { kind: 'order_status', label: 'ORDER STATUS' };
        break;
      case 'ai':
        decision = aiAllowed
          ? { kind: 'ai', label: 'AI ANSWER' }
          : fallbackDecision(chatbot, values, false);
        break;
      case 'handover':
        decision = handoverDecision(chatbot, 'customer_request', label);
        break;
      default:
        decision = { kind: 'reply', label, message: fillPlaceholders(rule.message, values), buttons: [] };
    }
    return { decision, misses: 0, matched };
  }

  if (chatbot.handover?.onRequest !== false && isHandoverRequest(message)) {
    return { decision: handoverDecision(chatbot, 'customer_request'), misses: 0, matched: null };
  }

  const fallback = fallbackDecision(chatbot, values, aiAllowed);
  // An AI answer is only a miss when the AI could not answer (see afterAiAnswer).
  if (fallback.kind !== 'reply') return { decision: fallback, misses, matched: null };
  const nextMisses = misses + 1;
  if (stuck(chatbot, nextMisses)) {
    return { decision: handoverDecision(chatbot, 'unresolved', 'HANDOVER · CUSTOMER STUCK'), misses: 0, matched: null };
  }
  return { decision: fallback, misses: nextMisses, matched: null };
}

function stuck(chatbot, misses) {
  const limit = Number(chatbot.handover?.afterMisses) || 0;
  return limit > 0 && misses >= limit;
}

/**
 * After the AI answered a message the chatbot passed to it: when the answer
 * says it could not find the information, remember the question and decide
 * whether to hand over. Returns { handover: decision|null, misses }.
 */
function afterAiAnswer({ chatbot, answerFound, misses = 0 }) {
  if (answerFound) return { handover: null, misses: 0 };
  const nextMisses = misses + 1;
  if (chatbot.handover?.onUnsure !== false) {
    return { handover: handoverDecision(chatbot, 'unresolved', 'HANDOVER · AI NOT SURE'), misses: 0 };
  }
  if (stuck(chatbot, nextMisses)) {
    return { handover: handoverDecision(chatbot, 'unresolved', 'HANDOVER · CUSTOMER STUCK'), misses: 0 };
  }
  return { handover: null, misses: nextMisses };
}

function fallbackDecision(chatbot, values, aiAllowed) {
  const mode = chatbot.fallback?.mode;
  if (mode === 'ai' && aiAllowed) return { kind: 'ai', label: 'AI ANSWER', fallback: true };
  if (mode === 'handover') return handoverDecision(chatbot, 'unresolved');
  return {
    kind: 'reply',
    label: 'NO MATCH · FIXED MESSAGE',
    message: fillPlaceholders(chatbot.fallback?.fixedMessage || 'Thanks for your message! Our team will reply soon.', values),
    buttons: [],
    fallback: true
  };
}

/** Counts a rule use. Never throws. */
async function recordRuleUse(chatbotId, ruleId) {
  if (!chatbotId || !ruleId) return;
  try {
    await Chatbot.updateOne(
      { _id: chatbotId, 'rules._id': ruleId },
      { $inc: { 'rules.$.usedCount': 1 }, $set: { 'rules.$.lastUsedAt': new Date() } }
    );
  } catch (error) {
    console.warn('Chatbot rule stats update failed:', error.message);
  }
}

/** Remembers a question the bot could not answer. Never throws. */
async function recordUnanswered(chatbot, question) {
  const key = normaliseText(question).slice(0, 300);
  if (!chatbot?._id || !key || key.length < 3) return;
  try {
    await ChatbotQuestion.updateOne(
      { chatbotId: chatbot._id, key },
      {
        $inc: { count: 1 },
        $set: { lastAskedAt: new Date(), resolved: false, question: String(question).trim().slice(0, 500) },
        $setOnInsert: { adminId: chatbot.adminId }
      },
      { upsert: true }
    );
  } catch (error) {
    console.warn('Chatbot unanswered question save failed:', error.message);
  }
}

/**
 * Live entry point used by aiService. Updates the chat's miss counter on the
 * conversation document (the caller saves it) and the rule stats.
 * Returns { chatbot, decision } or null when no chatbot is live.
 */
async function decideForConversation({ adminDoc, conversation, channelPhoneNumberId, message, translation, customerName }) {
  try {
    const chatbot = await findLiveChatbot(adminDoc?._id || conversation?.admin, channelPhoneNumberId);
    if (!chatbot) return null;
    const misses = Number(conversation?.chatbotMisses) || 0;
    let result = decide({ chatbot, message, customerName, admin: adminDoc, misses });
    // A message in another language may match an English keyword once translated.
    if (!result.matched && translation && translation !== message) {
      const translated = decide({ chatbot, message: translation, customerName, admin: adminDoc, misses });
      if (translated.matched) result = translated;
    }
    if (conversation) conversation.chatbotMisses = result.misses;
    if (result.matched?.rule?._id) recordRuleUse(chatbot._id, result.matched.rule._id);
    return { chatbot, decision: result.decision };
  } catch (error) {
    console.error('Chatbot decision failed, using the normal AI flow:', error.message);
    return null;
  }
}

/**
 * Test mode: what the chatbot would reply, without sending anything on
 * WhatsApp, saving chats or counting rule use. `misses` carries the
 * unmatched-in-a-row count between test messages.
 */
/** Language the AI should reply in, detected the same way as in a real chat. */
async function replyLanguage(message) {
  try {
    const result = await require('../translationService').detectAndTranslate(message, 'English');
    if (result.requestedLanguage) return result.requestedLanguage;
    if (!result.isLanguageNeutral && result.detectedLanguage) return result.detectedLanguage;
  } catch (error) {
    console.error('Chatbot test language detection failed:', error.message);
  }
  return 'English';
}

async function simulate({ chatbot, admin, message, misses = 0, testPhone = '', customerName = 'Customer' }) {
  const aiAllowed = aiAllowedFor(admin);
  const result = decide({ chatbot, message, customerName, admin, misses, aiAllowed });
  const { decision } = result;
  const reply = { label: decision.label, kind: decision.kind, message: '', buttons: [], template: null, misses: result.misses };

  if (decision.kind === 'reply') {
    return { ...reply, message: decision.message, buttons: decision.buttons || [] };
  }
  if (decision.kind === 'template') {
    return { ...reply, template: decision.template, message: `Sends approved template: ${decision.template.name}` };
  }
  if (decision.kind === 'handover') {
    return { ...reply, message: decision.message, handover: true, outsideHours: Boolean(decision.outsideHours) };
  }

  const aiService = require('../aiService');
  if (decision.kind === 'order_status') {
    const digits = String(testPhone || '').replace(/\D/g, '');
    if (!digits) {
      return { ...reply, message: 'Finds the customer’s latest order by their WhatsApp number and sends its status. Add a test phone number to try it with a real order.' };
    }
    const order = await aiService.handleOrderStatusQuery(digits, message, admin._id);
    return { ...reply, message: order.message };
  }

  // AI answer from the merchant's knowledge. Same setup as a real chat:
  // load the AI keys from settings and reply in the customer's language.
  if (typeof aiService.ensureRuntimeConfig === 'function') await aiService.ensureRuntimeConfig();
  const targetLanguage = await replyLanguage(message);
  const ai = await aiService.handleGeneralInquiry(message, customerName, [], admin._id, null, { chatbot, targetLanguage });
  const answerFound = !require('../knowledgeBaseService').isNotFoundAnswer(ai.message);
  const after = afterAiAnswer({ chatbot, answerFound, misses });
  if (after.handover) {
    return { ...reply, label: after.handover.label, kind: 'handover', message: after.handover.message, handover: true, misses: after.misses, aiAnswer: ai.message };
  }
  return { ...reply, message: ai.message, misses: after.misses, answerFound };
}

module.exports = {
  simulate,
  PLAN_FEATURE,
  aiAllowedFor,
  findLiveChatbot,
  decide,
  afterAiAnswer,
  decideForConversation,
  recordRuleUse,
  recordUnanswered
};
