/**
 * Merchant chatbot builder API (/api/chatbot).
 * One chatbot per connected WhatsApp number. Keyword replies are open to every
 * plan; AI answers need the `aiChatbot` plan feature (Growth, Scale ...).
 */
const mongoose = require('mongoose');
const Chatbot = require('../../models/Chatbot');
const ChatbotQuestion = require('../../models/ChatbotQuestion');
const Conversation = require('../../models/Conversation');
const Template = require('../../models/Template');
const KnowledgeBase = require('../../models/KnowledgeBase');
const KnowledgeBaseChunk = require('../../models/KnowledgeBaseChunk');
const engine = require('../../services/chatbot/engine');
const {
  sanitizeChatbotInput,
  validateForLive,
  defaultChatbot,
  keywordsFromQuestion,
  REPLY_TYPES,
  FALLBACK_MODES,
  TONES,
  LANGUAGES,
  PLACEHOLDERS,
  LIMITS
} = require('../../services/chatbot/rules');
const { countBodyVariables, templateHeaderFormat } = require('../../services/automation/rules');
const { getReceivingWhatsappCredentials, getDefaultSendingWhatsappCredentials } = require('../../services/whatsappConnectionLimit');

const isId = (value) => mongoose.Types.ObjectId.isValid(String(value || ''));
const fail = (res, status, error, extra = {}) => res.status(status).json({ success: false, error, ...extra });

async function findOwned(req) {
  if (!isId(req.params.id)) return null;
  return Chatbot.findOne({ _id: req.params.id, adminId: req.admin._id });
}

function ownsNumber(admin, phoneNumberId) {
  return Boolean(phoneNumberId && getReceivingWhatsappCredentials(admin, phoneNumberId));
}

/** Template replies must be approved and need no variables or media header. */
async function templateErrors(admin, rules) {
  const wanted = (rules || []).filter((r) => r.enabled !== false && r.replyType === 'template' && r.templateName);
  if (!wanted.length) return [];
  const templates = await Template.find({
    adminId: admin._id,
    name: { $in: [...new Set(wanted.map((r) => r.templateName))] },
    status: 'APPROVED'
  }).lean();
  const errors = [];
  for (const rule of wanted) {
    const template = templates.find((t) => t.name === rule.templateName && (t.language || 'en_US') === (rule.templateLanguage || 'en_US'))
      || templates.find((t) => t.name === rule.templateName);
    if (!template) {
      errors.push(`Template "${rule.templateName}" is not approved on your WhatsApp account.`);
    } else if (countBodyVariables(template) > 0 || ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(templateHeaderFormat(template))) {
      errors.push(`Template "${rule.templateName}" has variables or a media header. Chatbot replies can use templates without them.`);
    }
  }
  return errors;
}

async function setupStatus(admin) {
  const credentials = getDefaultSendingWhatsappCredentials(admin);
  const { hasActiveEcommerceStore } = require('../../services/ecommerceTemplateService');
  const [store, approvedTemplates] = await Promise.all([
    hasActiveEcommerceStore(admin._id),
    Template.countDocuments({ adminId: admin._id, status: 'APPROVED' })
  ]);
  return {
    whatsappConnected: Boolean(credentials?.phoneNumberId),
    defaultPhoneNumberId: credentials?.phoneNumberId || '',
    storeConnected: store,
    approvedTemplates,
    botRepliesOn: admin.aiBotEnabled !== false
  };
}

function catalog(aiAllowed) {
  return { replyTypes: REPLY_TYPES, fallbackModes: FALLBACK_MODES, tones: TONES, languages: LANGUAGES, placeholders: PLACEHOLDERS, limits: LIMITS, aiAllowed };
}

exports.listChatbots = async (req, res) => {
  try {
    const aiAllowed = engine.aiAllowedFor(req.admin);
    const [chatbots, setup] = await Promise.all([
      Chatbot.find({ adminId: req.admin._id }).sort({ createdAt: 1 }).lean(),
      setupStatus(req.admin)
    ]);
    res.json({
      success: true,
      data: chatbots,
      setup,
      catalog: catalog(aiAllowed),
      defaults: defaultChatbot({ storeName: req.admin.businessName, aiAllowed })
    });
  } catch (error) {
    console.error('List chatbots failed:', error);
    fail(res, 500, 'Could not load your chatbots.');
  }
};

exports.getChatbot = async (req, res) => {
  try {
    const chatbot = await findOwned(req);
    if (!chatbot) return fail(res, 404, 'Chatbot not found.');
    const aiAllowed = engine.aiAllowedFor(req.admin);
    res.json({ success: true, data: chatbot, catalog: catalog(aiAllowed) });
  } catch (error) {
    fail(res, 500, 'Could not load the chatbot.');
  }
};

exports.createChatbot = async (req, res) => {
  try {
    const aiAllowed = engine.aiAllowedFor(req.admin);
    const base = defaultChatbot({ storeName: req.admin.businessName, aiAllowed });
    const { value, errors } = sanitizeChatbotInput({ ...base, ...(req.body || {}) }, { aiAllowed });
    value.phoneNumberId = value.phoneNumberId || getDefaultSendingWhatsappCredentials(req.admin)?.phoneNumberId || '';
    if (value.phoneNumberId && !ownsNumber(req.admin, value.phoneNumberId)) errors.push('Choose one of your connected WhatsApp numbers.');
    errors.push(...await templateErrors(req.admin, value.rules));
    if (errors.length) return fail(res, 400, errors[0], { errors });
    if (await Chatbot.exists({ adminId: req.admin._id, phoneNumberId: value.phoneNumberId })) {
      return fail(res, 409, 'This WhatsApp number already has a chatbot. Edit that one instead.');
    }
    const chatbot = await Chatbot.create({ ...value, adminId: req.admin._id, status: 'draft' });
    res.status(201).json({ success: true, data: chatbot });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, 'This WhatsApp number already has a chatbot. Edit that one instead.');
    console.error('Create chatbot failed:', error);
    fail(res, 500, 'Could not create the chatbot.');
  }
};

exports.updateChatbot = async (req, res) => {
  try {
    const chatbot = await findOwned(req);
    if (!chatbot) return fail(res, 404, 'Chatbot not found.');
    const aiAllowed = engine.aiAllowedFor(req.admin);
    const { value, errors } = sanitizeChatbotInput(req.body || {}, { partial: true, aiAllowed });
    if (value.phoneNumberId !== undefined && value.phoneNumberId && !ownsNumber(req.admin, value.phoneNumberId)) {
      errors.push('Choose one of your connected WhatsApp numbers.');
    }
    if (value.rules) {
      // Keep rule usage numbers for rules that still exist.
      const old = new Map(chatbot.rules.map((r) => [String(r._id), r]));
      value.rules = value.rules.map((rule) => {
        const previous = rule._id && old.get(String(rule._id));
        return previous ? { ...rule, usedCount: previous.usedCount, lastUsedAt: previous.lastUsedAt } : (({ _id, ...rest }) => rest)(rule);
      });
      errors.push(...await templateErrors(req.admin, value.rules));
    }
    if (errors.length) return fail(res, 400, errors[0], { errors });
    if (value.sources) {
      value.sources = {
        ...chatbot.sources.toObject?.() ?? chatbot.sources,
        ...value.sources,
        ...(value.sources.websiteUrl !== chatbot.sources.websiteUrl ? { websiteScannedAt: null } : {})
      };
    }
    chatbot.set(value);
    if (chatbot.status === 'live') {
      const liveErrors = validateForLive(chatbot, { aiAllowed });
      if (liveErrors.length) return fail(res, 400, liveErrors[0], { errors: liveErrors });
    }
    await chatbot.save();
    res.json({ success: true, data: chatbot });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, 'This WhatsApp number already has a chatbot.');
    console.error('Update chatbot failed:', error);
    fail(res, 500, 'Could not save the chatbot.');
  }
};

exports.setStatus = async (req, res) => {
  try {
    const chatbot = await findOwned(req);
    if (!chatbot) return fail(res, 404, 'Chatbot not found.');
    const status = req.body?.status;
    if (!['live', 'paused'].includes(status)) return fail(res, 400, 'Status must be live or paused.');
    if (status === 'live') {
      const aiAllowed = engine.aiAllowedFor(req.admin);
      const errors = validateForLive(chatbot, { aiAllowed });
      if (!ownsNumber(req.admin, chatbot.phoneNumberId)) errors.push('The chatbot’s WhatsApp number is not connected anymore.');
      errors.push(...await templateErrors(req.admin, chatbot.rules));
      if (errors.length) return fail(res, 400, errors[0], { errors });
      if (!chatbot.liveSince) chatbot.liveSince = new Date();
    }
    chatbot.status = status;
    await chatbot.save();
    const warning = status === 'live' && req.admin.aiBotEnabled === false
      ? 'Bot replies are switched off for your account, so the chatbot will not reply until you turn them on.'
      : null;
    res.json({ success: true, data: chatbot, warning });
  } catch (error) {
    console.error('Chatbot status change failed:', error);
    fail(res, 500, 'Could not change the chatbot status.');
  }
};

exports.deleteChatbot = async (req, res) => {
  try {
    const chatbot = await findOwned(req);
    if (!chatbot) return fail(res, 404, 'Chatbot not found.');
    await ChatbotQuestion.deleteMany({ chatbotId: chatbot._id });
    await chatbot.deleteOne();
    res.json({ success: true });
  } catch (error) {
    fail(res, 500, 'Could not delete the chatbot.');
  }
};

/** Test chat. Body: { message, misses?, testPhone?, draft? } (draft = unsaved edits to try). */
exports.testChatbot = async (req, res) => {
  try {
    const chatbot = await findOwned(req);
    if (!chatbot) return fail(res, 404, 'Chatbot not found.');
    const message = String(req.body?.message || '').trim().slice(0, 1000);
    if (!message) return fail(res, 400, 'Type a message to test.');
    const aiAllowed = engine.aiAllowedFor(req.admin);
    let bot = chatbot.toObject();
    if (req.body?.draft && typeof req.body.draft === 'object') {
      const { value } = sanitizeChatbotInput(req.body.draft, { partial: true, aiAllowed });
      bot = { ...bot, ...value };
    }
    const reply = await engine.simulate({
      chatbot: bot,
      admin: req.admin,
      message,
      misses: Number(req.body?.misses) || 0,
      testPhone: req.body?.testPhone || '',
      customerName: req.admin.name || 'Customer'
    });
    res.json({ success: true, data: reply });
  } catch (error) {
    console.error('Chatbot test failed:', error);
    fail(res, 500, 'Could not run the test message.');
  }
};

/** Reads the chatbot's website address into the Knowledge Base (AI plans only). */
exports.scanWebsite = async (req, res) => {
  try {
    const chatbot = await findOwned(req);
    if (!chatbot) return fail(res, 404, 'Chatbot not found.');
    if (!engine.aiAllowedFor(req.admin)) return fail(res, 403, 'Reading your website for AI answers needs the Growth or Premium plan.');
    const url = chatbot.sources?.websiteUrl;
    if (!url) return fail(res, 400, 'Add your website address first.');

    const knowledgeBaseService = require('../../services/knowledgeBaseService');
    let text;
    try {
      text = await knowledgeBaseService.extractTextFromURL(url);
    } catch (error) {
      return fail(res, 400, 'Could not read that website. Check the address and try again.');
    }
    if (!text || text.trim().length < 50) return fail(res, 400, 'That page has too little text to use.');

    const oldId = chatbot.sources.websiteKnowledgeBaseId;
    const kb = new KnowledgeBase({
      title: `Website: ${url}`.slice(0, 200),
      description: `Read by the chatbot "${chatbot.name}"`,
      fileType: 'url',
      fileName: url,
      filePath: url,
      fileSize: text.length,
      extractedText: text,
      textLength: text.length,
      uploadedBy: req.admin._id,
      uploadedByName: req.admin.name
    });
    await kb.save();
    try {
      await knowledgeBaseService.processAndSaveChunks(kb);
    } catch (error) {
      console.error('Chatbot website chunking failed:', error.message);
    }
    if (oldId) {
      await KnowledgeBaseChunk.deleteMany({ knowledgeBaseId: oldId }).catch(() => {});
      await KnowledgeBase.deleteOne({ _id: oldId, uploadedBy: req.admin._id }).catch(() => {});
    }
    chatbot.sources.websiteKnowledgeBaseId = kb._id;
    chatbot.sources.websiteScannedAt = new Date();
    await chatbot.save();
    res.json({ success: true, data: { scannedAt: chatbot.sources.websiteScannedAt, characters: text.length } });
  } catch (error) {
    console.error('Chatbot website scan failed:', error);
    fail(res, 500, 'Could not read the website.');
  }
};

/** Live overview: rule usage, unanswered questions and recent chats on this number. */
exports.getOverview = async (req, res) => {
  try {
    const chatbot = await findOwned(req);
    if (!chatbot) return fail(res, 404, 'Chatbot not found.');
    const [questions, conversations] = await Promise.all([
      ChatbotQuestion.find({ chatbotId: chatbot._id, resolved: false }).sort({ count: -1, lastAskedAt: -1 }).limit(10).lean(),
      Conversation.find({ admin: req.admin._id, channelPhoneNumberId: chatbot.phoneNumberId, isSuperAdminChat: { $ne: true } })
        .sort({ updatedAt: -1 })
        .limit(8)
        .select('customerName customerPhone status botPaused updatedAt messages')
        .lean()
    ]);
    // Last 7 days on this number (since the bot went live, if that is later).
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const from = chatbot.liveSince && chatbot.liveSince > since ? chatbot.liveSince : since;
    const scope = { admin: req.admin._id, channelPhoneNumberId: chatbot.phoneNumberId, isSuperAdminChat: { $ne: true }, updatedAt: { $gte: from } };
    const [chats, handedOver] = await Promise.all([
      Conversation.countDocuments(scope),
      Conversation.countDocuments({ ...scope, $or: [{ escalated: true }, { botPaused: true }] })
    ]);
    const orderStatusReplies = chatbot.rules.filter((r) => r.replyType === 'order_status').reduce((sum, r) => sum + (r.usedCount || 0), 0);
    const stats = {
      chats,
      handedOver,
      answeredByBot: Math.max(0, chats - handedOver),
      answeredPercent: chats ? Math.round(((chats - handedOver) / chats) * 100) : 0,
      orderStatusReplies,
      since: from
    };
    const recent = conversations.map((c) => {
      const lastUser = [...(c.messages || [])].reverse().find((m) => m.role === 'user');
      return {
        id: c._id,
        customerName: c.customerName || c.customerPhone,
        customerPhone: c.customerPhone,
        lastMessage: lastUser?.content || '',
        updatedAt: c.updatedAt,
        handedOver: Boolean(c.botPaused || c.status === 'escalated')
      };
    });
    res.json({
      success: true,
      data: {
        chatbot,
        stats,
        rules: chatbot.rules.map((r) => ({
          id: r._id, keywords: r.keywords, replyType: r.replyType, enabled: r.enabled,
          message: r.message, templateName: r.templateName, usedCount: r.usedCount, lastUsedAt: r.lastUsedAt
        })),
        unanswered: questions.map((q) => ({ id: q._id, question: q.question, count: q.count, lastAskedAt: q.lastAskedAt, suggestedKeywords: keywordsFromQuestion(q.question) })),
        recent
      }
    });
  } catch (error) {
    console.error('Chatbot overview failed:', error);
    fail(res, 500, 'Could not load the overview.');
  }
};

/** Turns an unanswered question into a keyword reply. Body: { answer, keywords? }. */
exports.answerQuestion = async (req, res) => {
  try {
    const chatbot = await findOwned(req);
    if (!chatbot) return fail(res, 404, 'Chatbot not found.');
    if (!isId(req.params.questionId)) return fail(res, 404, 'Question not found.');
    const question = await ChatbotQuestion.findOne({ _id: req.params.questionId, chatbotId: chatbot._id });
    if (!question) return fail(res, 404, 'Question not found.');
    const keywords = Array.isArray(req.body?.keywords) && req.body.keywords.length ? req.body.keywords : keywordsFromQuestion(question.question);
    const aiAllowed = engine.aiAllowedFor(req.admin);
    const { value, errors } = sanitizeChatbotInput({
      rules: [{ keywords, replyType: 'text', message: req.body?.answer, match: 'contains', enabled: true }]
    }, { partial: true, aiAllowed });
    if (errors.length) return fail(res, 400, errors[0], { errors });
    if (chatbot.rules.length >= LIMITS.rules) return fail(res, 400, `A chatbot can have up to ${LIMITS.rules} keyword replies.`);
    chatbot.rules.push(value.rules[0]);
    await chatbot.save();
    question.resolved = true;
    await question.save();
    res.json({ success: true, data: chatbot });
  } catch (error) {
    console.error('Chatbot answer question failed:', error);
    fail(res, 500, 'Could not save the answer.');
  }
};

exports.dismissQuestion = async (req, res) => {
  try {
    const chatbot = await findOwned(req);
    if (!chatbot) return fail(res, 404, 'Chatbot not found.');
    if (!isId(req.params.questionId)) return fail(res, 404, 'Question not found.');
    await ChatbotQuestion.updateOne({ _id: req.params.questionId, chatbotId: chatbot._id }, { $set: { resolved: true } });
    res.json({ success: true });
  } catch (error) {
    fail(res, 500, 'Could not dismiss the question.');
  }
};
