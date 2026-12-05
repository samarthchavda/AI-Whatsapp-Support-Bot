/**
 * What happens after an automation message is sent: Meta delivery/read
 * receipts, and the customer tapping a quick reply button.
 * Both look up the message by its WhatsApp id, so they only ever touch
 * automation messages; everything else passes straight through.
 */
const mongoose = require('mongoose');
const AutomationMessage = require('../../models/AutomationMessage');
const Automation = require('../../models/Automation');
const Template = require('../../models/Template');
const Order = require('../../models/Order');
const Conversation = require('../../models/Conversation');
const Escalation = require('../../models/Escalation');
const AutomationRun = require('../../models/AutomationRun');

// Skip when there is no database (unit tests with mocked models elsewhere).
const dbReady = () => mongoose.connection.readyState === 1 || Boolean(AutomationMessage.findOne?.mock);

// Only move forward: sent -> delivered -> read. "failed" only replaces "sent".
const STATUS_FROM = {
  delivered: ['sent'],
  read: ['sent', 'delivered'],
  failed: ['sent']
};

function failureReason(errors) {
  const err = Array.isArray(errors) ? errors[0] : null;
  if (!err) return 'Delivery failed by WhatsApp / Meta';
  return `[Meta Error ${err.code}]: ${err.message || err.title || ''}`.trim().slice(0, 500);
}

/** Applies a Meta status receipt to the matching automation message, if any. */
async function recordMessageStatus(status = {}) {
  try {
    const waMessageId = status.id;
    const next = status.status;
    if (!waMessageId || !STATUS_FROM[next] || !dbReady()) return null;
    const at = status.timestamp ? new Date(Number(status.timestamp) * 1000) : new Date();
    const set = { status: next };
    if (next === 'delivered') set.deliveredAt = at;
    if (next === 'read') set.readAt = at;
    if (next === 'failed') {
      set.failedAt = at;
      set.reason = failureReason(status.errors);
    }
    const updated = await AutomationMessage.findOneAndUpdate(
      { waMessageId, status: { $in: STATUS_FROM[next] } },
      { $set: set },
      { new: true }
    );
    // A read message was delivered too, even if Meta skipped that receipt.
    if (updated && next === 'read' && !updated.deliveredAt) {
      await AutomationMessage.updateOne({ _id: updated._id }, { $set: { deliveredAt: at } });
    }
    return updated;
  } catch (error) {
    console.error('❌ Automation status update failed:', error.message);
    return null;
  }
}

function quickReplyTexts(template) {
  const block = (template?.components || []).find((c) => String(c.type).toUpperCase() === 'BUTTONS');
  return (block?.buttons || [])
    .filter((b) => String(b?.type).toUpperCase() === 'QUICK_REPLY')
    .map((b) => String(b.text || '').trim().toLowerCase());
}

async function openLiveChat({ adminId, customerPhone, customerName, channelPhoneNumberId }) {
  const query = { admin: adminId, customerPhone, isSuperAdminChat: { $ne: true }, status: { $in: ['active', 'escalated'] } };
  if (channelPhoneNumberId) query.channelPhoneNumberId = channelPhoneNumberId;
  let conversation = await Conversation.findOne(query);
  if (!conversation) {
    conversation = new Conversation({
      admin: adminId,
      customerPhone,
      customerName: customerName || customerPhone,
      channelPhoneNumberId: channelPhoneNumberId || null,
      messages: [],
      status: 'active'
    });
  }
  conversation.botPaused = true;
  conversation.escalated = true;
  conversation.status = 'escalated';
  conversation.escalationReason = 'customer_request';
  conversation.escalatedAt = new Date();
  await conversation.save();

  // An open escalation keeps the bot paused (the AI service un-pauses chats without one).
  const open = await Escalation.findOne({ conversationId: conversation._id, status: { $in: ['pending', 'in_progress'] } });
  if (!open) {
    await Escalation.create({
      conversationId: conversation._id,
      customerPhone,
      customerName: customerName || customerPhone,
      admin: adminId,
      reason: 'customer_request',
      priority: 'medium',
      description: 'Customer tapped a button on a WhatsApp automation message and asked for help.',
      status: 'pending'
    });
  }
  return conversation;
}

/**
 * Handles a quick reply tap on an automation message.
 * message: the incoming WhatsApp message (type "button" with context.id).
 * Returns { action, handled } or null when the tap is not for an automation.
 */
async function handleButtonReply({ adminId, message, customerName = '', channelPhoneNumberId = null }) {
  try {
    const repliedTo = message?.context?.id;
    const text = String(message?.button?.text || message?.button?.payload || '').trim();
    if (!adminId || !repliedTo || !text || !dbReady()) return null;

    const sent = await AutomationMessage.findOne({ adminId, waMessageId: repliedTo });
    if (!sent) return null;

    const automation = await Automation.findById(sent.automationId).lean();
    const step = automation?.steps?.[sent.stepIndex];
    const template = await Template.findOne({ adminId, name: sent.templateName, language: sent.templateLanguage }).lean();
    const index = quickReplyTexts(template).indexOf(text.toLowerCase());
    const action = (step?.buttonActions || []).find((b) => b.index === index)?.action || 'none';

    let result = 'clicked';
    if (action === 'mark_confirmed' || action === 'mark_cancel_requested') {
      result = action === 'mark_confirmed' ? 'confirmed' : 'cancel_requested';
      const run = sent.runId ? await AutomationRun.findById(sent.runId).lean() : null;
      if (run?.subject?.type === 'order' && run.subject.id) {
        await Order.updateOne(
          { _id: run.subject.id, admin: adminId },
          { $set: { customerConfirmation: { status: result, at: new Date(), source: 'whatsapp_automation' } } }
        );
      }
    }
    if (action === 'open_live_chat') {
      await openLiveChat({ adminId, customerPhone: message.from, customerName, channelPhoneNumberId });
    }

    // Keep "recovered" if the cart already turned into an order.
    if (sent.result !== 'recovered') {
      await AutomationMessage.updateOne({ _id: sent._id }, { $set: { result } });
    }
    // A tap means the message was read.
    if (['sent', 'delivered'].includes(sent.status)) {
      await AutomationMessage.updateOne({ _id: sent._id }, { $set: { status: 'read', readAt: new Date() } });
    }
    return { action, handled: true, result };
  } catch (error) {
    console.error('❌ Automation button reply failed:', error.message);
    return null;
  }
}

module.exports = { recordMessageStatus, handleButtonReply, quickReplyTexts };
