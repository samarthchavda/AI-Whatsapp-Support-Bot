const whatsappService = require('../../services/whatsappService');
const whatsappCloudAPI = require('../../services/whatsappCloudAPI');
const aiService = require('../../services/aiService');
const Conversation = require('../../models/Conversation');
const webhookRelayService = require('../../services/webhookRelayService');

// Simple in-memory deduplication set for incoming message IDs
const processedMessageIds = new Set();

const normalizeHistoryStatus = (rawStatus) => {
  const status = String(rawStatus || '').trim().toLowerCase();
  if (status === 'sent' || status === 'pending') return 'sent';
  if (status === 'delivered') return 'delivered';
  if (status === 'read' || status === 'played') return 'read';
  if (status === 'failed' || status === 'error') return 'failed';
  return 'read';
};

const extractHistoryContent = (m) => {
  if (m.text?.body) return m.text.body;
  if (m.button?.text) return m.button.text;
  if (m.interactive?.button_reply?.title) return m.interactive.button_reply.title;
  if (m.interactive?.list_reply?.title) return m.interactive.list_reply.title;
  if (['image', 'video', 'audio', 'document', 'sticker'].includes(m.type)) {
    const media = m[m.type] || {};
    return media.caption || (m.type === 'document' ? (media.filename || '') : '');
  }
  return m.type ? `[${String(m.type).toUpperCase()}]` : '';
};

const extractMediaDescriptor = (m) => {
  if (!['image', 'video', 'audio', 'document', 'sticker'].includes(m?.type)) return undefined;
  const media = m[m.type];
  if (!media?.id) return undefined;
  return {
    id: media.id,
    type: m.type,
    mimeType: media.mime_type,
    filename: media.filename,
    caption: media.caption
  };
};

const applyMessageReaction = (conv, targetMessageId, emoji, role = 'user', from = '') => {
  if (!conv || !targetMessageId) return false;
  const target = conv.messages.find(item => item.messageId === targetMessageId);
  if (!target) return false;
  target.reactions = (target.reactions || []).filter(r => r.role !== role);
  if (emoji) {
    target.reactions.push({ emoji, from: from || role, role, timestamp: new Date() });
  }
  return true;
};

const emitConversationEvent = (adminId, event, payload) => {
  if (!global.io) return;
  const target = typeof global.io.to === 'function' && adminId
    ? global.io.to(`merchant:${adminId}`).to('super_admin_room')
    : global.io;
  target.emit(event, payload);
};

const findConversationByPhone = async (adminId, rawPhone) => {
  const raw = String(rawPhone || '').trim();
  const digits = raw.replace(/\D/g, '');
  const candidates = [...new Set([raw, digits, digits ? `+${digits}` : ''].filter(Boolean))];
  if (!candidates.length) return null;
  return Conversation.findOne({ admin: adminId, customerPhone: { $in: candidates } });
};


// Webhook for receiving WhatsApp messages (WhatsApp Cloud API)
exports.handleWebhook = async (req, res) => {
  try {
    const body = req.body;

    // Webhook verification
    if (req.method === 'GET') {
      const mode = req.query['hub.mode'];
      const token = req.query['hub.verify_token'];
      const challenge = req.query['hub.challenge'];
 
      if (mode === 'subscribe') {
        let globalVerifyToken = process.env.WEBHOOK_VERIFY_TOKEN;
        try {
          const GlobalSettings = require('../../models/GlobalSettings');
          const { decrypt } = require('../../services/whatsappCredentialService');
          const verifyTokenSetting = await GlobalSettings.findOne({ key: 'whatsapp_webhook_verify_token' });
          if (verifyTokenSetting && verifyTokenSetting.value) {
            globalVerifyToken = decrypt(verifyTokenSetting.value) || verifyTokenSetting.value;
          }
        } catch (err) {
          console.error('Error fetching dynamic WhatsApp webhook verify token from DB:', err.message);
        }

        const isGlobalMatch = token === globalVerifyToken;
        const Admin = require('../../models/Admin');
        const matchedMerchant = token ? await Admin.findOne({ whatsappVerifyToken: token }) : null;

        if (isGlobalMatch || matchedMerchant) {
          console.log(`✅ Webhook verified (matched: ${isGlobalMatch ? 'global' : matchedMerchant?.email})`);
          res.status(200).send(challenge);
          return;
        } else {
          console.warn(`❌ Webhook verification failed for token: ${token}`);
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
      }
    }

    // Handle incoming messages
    if (body.object === 'whatsapp_business_account') {
      const entries = Array.isArray(body.entry) ? body.entry : [];
      if (!entries.length) {
        return res.status(200).json({ success: true });
      }
      const allChanges = entries.flatMap((entry) =>
        (Array.isArray(entry?.changes) ? entry.changes : []).map((changes) => ({ entry, changes }))
      );
      if (!allChanges.length) {
        return res.status(200).json({ success: true });
      }
      let lastResponse = { status: 200, body: { success: true } };
      for (const { entry, changes } of allChanges) {
        lastResponse = await processWebhookChange(entry, changes);
      }
      return res.status(lastResponse.status).json(lastResponse.body);
    } else {
      res.status(400).json({ error: 'Invalid webhook object' });
    }
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).json({ error: error.message });
  }
};

async function processWebhookChange(entry, changes) {
  const webhookValue = changes.value || {};

      // 1. Handle Coexistence account_update webhook (PARTNER_REMOVED, ACCOUNT_OFFBOARDED, ACCOUNT_RECONNECTED)
      if (changes.field === 'account_update') {
        const eventType = webhookValue.event;
        const wabaId = webhookValue.waba_info?.waba_id || entry.id;
        console.log(`📢 [WhatsApp Account Update] Event: ${eventType} for WABA: ${wabaId}`);
        
        const Admin = require('../../models/Admin');
        const { encrypt } = require('../../services/whatsappCredentialService');
        const encWaba = encrypt(wabaId, true);
        const matchedAdmins = await Admin.find({
          $or: [
            { whatsappBusinessAccountId: encWaba },
            { whatsappBusinessAccountId: wabaId },
            { 'whatsappConnections.businessAccountId': wabaId }
          ]
        });

        const isRemoval = ['PARTNER_REMOVED', 'ACCOUNT_OFFBOARDED', 'PARTNER_APP_UNINSTALLED'].includes(eventType);
        const eventTime = Number(entry.time) > 0 ? Number(entry.time) * 1000 : null;
        const lastConnected = (admin) => Math.max(0, ...(admin.whatsappConnections || [])
          .filter(connection => String(connection.businessAccountId) === String(wabaId))
          .map(connection => new Date(connection.connectedAt || 0).getTime() || 0));

        // The same WABA can remain on an older account. A removal affects every
        // account that uses it; a reconnect belongs only to the latest owner.
        const adminDocs = isRemoval
          ? matchedAdmins
          : [...matchedAdmins].sort((a, b) => lastConnected(b) - lastConnected(a)).slice(0, 1);

        for (const adminDoc of adminDocs) {
          const connections = adminDoc.whatsappConnections || [];
          const affectedConnections = connections.filter(connection => String(connection.businessAccountId) === String(wabaId));
          const primaryAffected = String(adminDoc.whatsappBusinessAccountId || '') === String(wabaId);
          if (isRemoval) {
            const connectedAt = Math.max(0, ...affectedConnections.map(connection => new Date(connection.connectedAt || 0).getTime() || 0),
              primaryAffected ? new Date(adminDoc.whatsappConnectedAt || 0).getTime() || 0 : 0);
            // Meta can deliver an old removal after the merchant has already reconnected
            if (eventTime && eventTime < connectedAt) continue;
            const wasLive = affectedConnections.some(connection => connection.isActive !== false) || (primaryAffected && adminDoc.whatsappConnected === true);
            if (!wasLive) continue;
            affectedConnections.forEach(connection => { connection.isActive = false; });
            if (primaryAffected || (!adminDoc.whatsappPhoneNumberId && affectedConnections.length)) {
              const nextConnection = connections.find(connection => connection.isActive !== false);
              if (nextConnection) {
                adminDoc.whatsappAccessToken = nextConnection.accessToken || null;
                adminDoc.whatsappPhoneNumberId = nextConnection.phoneNumberId;
                adminDoc.whatsappBusinessAccountId = nextConnection.businessAccountId;
                adminDoc.whatsappDisplayPhoneNumber = nextConnection.displayPhoneNumber || null;
                adminDoc.whatsappBusinessName = nextConnection.businessName || null;
                adminDoc.whatsappConnected = true;
                adminDoc.whatsappConnectedAt = nextConnection.connectedAt || new Date();
              } else {
                adminDoc.whatsappConnected = false;
              }
            } else if (!affectedConnections.length && !primaryAffected) {
              adminDoc.whatsappConnected = false;
            }
            adminDoc.whatsappStatus = adminDoc.whatsappConnected ? 'connected' : 'disconnected';
            await adminDoc.save();
            console.log(`🔌 [Coexistence] Updated WhatsApp connection status for admin ${adminDoc._id} due to ${eventType}`);
            if (global.io) {
              global.io.emit('whatsapp_status_updated', { adminId: adminDoc._id, connected: adminDoc.whatsappConnected });
            }
            const lostNumber = affectedConnections[0]?.displayPhoneNumber || null;
            require('../../services/whatsappOfflineAlert').sendWhatsappOfflineAlert(adminDoc, {
              reason: `Meta removed Kwickbot's access to ${lostNumber || 'your WhatsApp number'}. Kwickbot cannot send or receive messages on it until you connect it again.`
            }).catch(error => console.error('WhatsApp offline email failed:', error.message));
          } else if (eventType === 'ACCOUNT_RECONNECTED') {
            affectedConnections.forEach(connection => { connection.isActive = true; });
            if (primaryAffected || !adminDoc.whatsappConnected) {
              const restored = affectedConnections[0];
              if (restored) {
                adminDoc.whatsappAccessToken = restored.accessToken || null;
                adminDoc.whatsappPhoneNumberId = restored.phoneNumberId;
                adminDoc.whatsappBusinessAccountId = restored.businessAccountId;
                adminDoc.whatsappDisplayPhoneNumber = restored.displayPhoneNumber || null;
                adminDoc.whatsappBusinessName = restored.businessName || null;
                adminDoc.whatsappConnectedAt = restored.connectedAt || new Date();
              }
              adminDoc.whatsappConnected = true;
            }
            adminDoc.whatsappStatus = adminDoc.whatsappConnected ? 'connected' : 'disconnected';
            await adminDoc.save();
            console.log(`🔌 [Coexistence] WhatsApp marked reconnected for admin ${adminDoc._id}`);
            if (global.io) {
              global.io.emit('whatsapp_status_updated', { adminId: adminDoc._id, connected: true });
            }
          }
        }
        return { status: 200, body: { success: true, event: eventType } };
      }

      // Extract customer name safely
      const contactName = webhookValue.contacts?.[0]?.profile?.name || 'Customer';

      // Extract phone number ID from metadata to identify target merchant/admin connection
      const phoneMetadata = webhookValue.metadata;
      const incomingPhoneNumberId = phoneMetadata?.phone_number_id;

      if (!incomingPhoneNumberId) {
        console.warn('🔒 [SECURITY] Webhook payload missing phone_number_id metadata. Fail-closed: skipping AI processing.');
        return { status: 200, body: { success: true, message: 'Missing phone_number_id metadata' } };
      }

      // Find the corresponding admin account strictly by receiving phone number ID across all accounts
      const Admin = require('../../models/Admin');
      const { encrypt } = require('../../services/whatsappCredentialService');
      const encryptedPhoneId = encrypt(incomingPhoneNumberId, true);
      const matchingAdmins = await Admin.find({
        $or: [
          { whatsappPhoneNumberId: encryptedPhoneId },
          { whatsappPhoneNumberId: incomingPhoneNumberId },
          { 'whatsappConnections.phoneNumberId': incomingPhoneNumberId }
        ]
      });

      // A historical connection entry can remain on an older account after a
      // number is connected to its current owner. Always prefer the active
      // account whose primary credential is this exact phone ID. This prevents
      // an inbound message being processed against the stale tenant.
      const primaryActiveMatches = (matchingAdmins || []).filter((admin) => (
        admin.whatsappConnected === true &&
        admin.whatsappPhoneNumberId === incomingPhoneNumberId
      ));
      const activeConnectionMatches = (matchingAdmins || []).filter((admin) => (
        admin.whatsappConnected === true &&
        (admin.whatsappConnections || []).some((connection) => (
          connection.phoneNumberId === incomingPhoneNumberId && connection.isActive !== false
        ))
      ));
      const matchedAdmin = primaryActiveMatches.length === 1
        ? primaryActiveMatches[0]
        : activeConnectionMatches.length === 1
          ? activeConnectionMatches[0]
          : null;

      // Fail-closed enforcement: if receiving connection is not registered, stop processing immediately
      if (!matchedAdmin) {
        const reason = matchingAdmins.length > 1 ? 'Ambiguous recipient connection' : 'Unrecognized recipient connection';
        console.warn(`🔒 [SECURITY] ${reason} (${incomingPhoneNumberId}). Fail-closed: skipping AI processing.`);
        return { status: 200, body: { success: true, message: reason } };
      }

      // 2. Handle Coexistence smb_message_echoes (messages sent by merchant from WhatsApp Business app)
      if (changes.field === 'smb_message_echoes' || webhookValue.message_echoes) {
        const echoes = webhookValue.message_echoes || [];
        console.log(`📱 [SMB Echoes] Processing ${echoes.length} message echo(s) for Admin: ${matchedAdmin._id}`);
        for (const echo of echoes) {
          await handleSmbMessageEcho(echo, matchedAdmin, incomingPhoneNumberId);
        }
        return { status: 200, body: { success: true, count: echoes.length } };
      }

      // 3. Handle Coexistence smb_app_state_sync (contacts synced from WhatsApp Business app)
      if (changes.field === 'smb_app_state_sync' || webhookValue.state_sync) {
        const syncList = webhookValue.state_sync || [];
        const { canUseGrowthContactSync } = require('../../services/growthContactSync');
        if (!canUseGrowthContactSync(matchedAdmin)) {
          return { status: 200, body: { success: true, count: 0 } };
        }
        console.log(`👥 [SMB State Sync] Processing ${syncList.length} contact updates for Admin: ${matchedAdmin._id}`);
        for (const item of syncList) {
          if (item.type === 'contact' && item.contact && item.action !== 'remove') {
            const rawPhone = String(item.contact.phone_number || item.contact.wa_id || '');
            const cPhone = rawPhone.replace(/\D/g, '');
            const cName = item.contact.full_name || item.contact.first_name || cPhone;
            if (cPhone.length >= 7 && cPhone.length <= 15) {
              let conv = await Conversation.findOne({ admin: matchedAdmin._id, customerPhone: { $in: [cPhone, `+${cPhone}`, rawPhone] } });
              if (!conv) {
                await Conversation.create({
                  admin: matchedAdmin._id,
                  customerPhone: cPhone,
                  customerName: cName,
                  channelPhoneNumberId: incomingPhoneNumberId,
                  syncedFromWhatsAppApp: true,
                  messages: []
                });
                console.log(`👤 [Coexistence] Contact synced from WhatsApp Business app: ${cName} (${cPhone})`);
              } else {
                if (cName && (conv.customerName === conv.customerPhone || conv.customerName === 'Customer')) conv.customerName = cName;
                conv.syncedFromWhatsAppApp = true;
                if (!conv.channelPhoneNumberId) conv.channelPhoneNumberId = incomingPhoneNumberId;
                await conv.save();
              }
            }
          }
        }
        return { status: 200, body: { success: true, count: syncList.length } };
      }

      // 4. Handle Coexistence history (chat history synced from WhatsApp Business app)
      if (changes.field === 'history' || webhookValue.history) {
        const historyList = webhookValue.history || [];
        console.log(`📜 [Coexistence History] Processing history sync for Admin: ${matchedAdmin._id}`);
        let syncedThreads = 0;
        for (const historyItem of historyList) {
          if (Array.isArray(historyItem.errors) && historyItem.errors.length > 0) {
            console.warn(`⚠️ [Coexistence History] Meta reported history sync error(s) for Admin ${matchedAdmin._id}:`, JSON.stringify(historyItem.errors));
          }
          const threads = historyItem.threads || [];
          for (const thread of threads) {
            try {
              const rawCustomerPhone = thread.peer_recipient_id || thread.id || thread.context?.wa_id;
              const normalizedPhone = String(rawCustomerPhone || '').replace(/\D/g, '');
              const customerPhone = normalizedPhone || String(rawCustomerPhone || '').trim();
              if (!customerPhone) continue;

              const inboundMessages = (thread.messages || []).map((m) => ({ ...m, _forceEcho: false }));
              const echoMessages = (thread.message_echoes || []).map((m) => ({ ...m, _forceEcho: true }));
              const threadMessages = [...inboundMessages, ...echoMessages];

              let conv = await findConversationByPhone(matchedAdmin._id, rawCustomerPhone);
              if (!conv && threadMessages.length === 0) continue;
              if (!conv) {
                conv = new Conversation({
                  admin: matchedAdmin._id,
                  customerPhone,
                  customerName: thread.context?.username || customerPhone,
                  channelPhoneNumberId: incomingPhoneNumberId,
                  syncedFromWhatsAppApp: true,
                  messages: []
                });
              } else {
                if (!conv.channelPhoneNumberId) conv.channelPhoneNumberId = incomingPhoneNumberId;
                conv.syncedFromWhatsAppApp = true;
                if (thread.context?.username && (conv.customerName === conv.customerPhone || conv.customerName === 'Customer')) {
                  conv.customerName = thread.context.username;
                }
              }

              let addedCount = 0;
              for (const m of threadMessages) {
                const mId = m.id;
                if (['errors', 'unsupported', 'system'].includes(m.type) && !m.text?.body) continue;
                const fromDigits = String(m.from || '').replace(/\D/g, '');
                const isUser = m._forceEcho
                  ? false
                  : (typeof m.history_context?.from_me === 'boolean'
                    ? !m.history_context.from_me
                    : (m.from === rawCustomerPhone || (normalizedPhone && fromDigits === normalizedPhone)));

                if (m.type === 'reaction' && m.reaction?.message_id) {
                  if (applyMessageReaction(conv, m.reaction.message_id, m.reaction.emoji || '', isUser ? 'user' : 'system', isUser ? customerPhone : 'agent')) {
                    addedCount += 1;
                  }
                  continue;
                }

                if (!mId || conv.messages.some(existing => existing.messageId === mId)) continue;
                const textContent = extractHistoryContent(m);
                const msgMedia = extractMediaDescriptor(m);

                conv.messages.push({
                  role: isUser ? 'user' : 'assistant',
                  content: textContent,
                  ...(msgMedia ? { media: msgMedia } : {}),
                  messageId: mId,
                  timestamp: m.timestamp ? new Date(parseInt(m.timestamp, 10) * 1000) : new Date(),
                  status: normalizeHistoryStatus(m.history_context?.status)
                });
                addedCount += 1;
              }
              if (addedCount === 0 && !conv.isNew) continue;
              conv.messages.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
              if (conv.messages.length > 0) {
                conv.lastMessageAt = conv.messages[conv.messages.length - 1].timestamp;
              }
              await conv.save();
              syncedThreads += 1;
              emitConversationEvent(matchedAdmin._id, 'conversation_updated', conv);
            } catch (threadErr) {
              console.error('⚠️ [Coexistence History] Failed saving history thread:', threadErr.message);
            }
          }
        }
        if (global.io && syncedThreads > 0) {
          const target = typeof global.io.to === 'function'
            ? global.io.to(`merchant:${matchedAdmin._id}`).to('super_admin_room')
            : global.io;
          target.emit('new_message', { syncedThreads });
        }
        return { status: 200, body: { success: true, syncedThreads } };
      }

      // Handle messages
      if (webhookValue.messages) {
        // Replies must use the credentials of the number that received this message.
        const { getReceivingWhatsappCredentials } = require('../../services/whatsappConnectionLimit');
        const receivingCredentials = getReceivingWhatsappCredentials(matchedAdmin, incomingPhoneNumberId);
        if (!receivingCredentials?.accessToken) {
          console.warn(`🔒 [SECURITY] No active credentials for recipient ${incomingPhoneNumberId}. Skipping AI replies.`);
        }
        const requestContext = {
          contextType: matchedAdmin.role === 'super_admin' ? 'super_admin' : 'merchant',
          receivingPhoneNumberId: incomingPhoneNumberId,
          adminId: matchedAdmin._id,
          role: matchedAdmin.role,
          credentials: receivingCredentials
        };
        for (const message of webhookValue.messages) {
          if (!receivingCredentials?.accessToken && !['edit', 'revoke'].includes(message.type)) continue;
          handleIncomingMessage(message, contactName, matchedAdmin, requestContext).catch(err => {
            console.error('Error handling incoming message:', err);
          });
        }
      }

      // Handle status updates
      if (webhookValue.statuses) {
        for (const status of webhookValue.statuses) {
          handleStatusUpdate(status, matchedAdmin).catch(err => {
            console.error('Error handling status update:', err);
          });
        }
      }

      // Mark webhook as received
      return { status: 200, body: { success: true } };
}

// Process incoming message
async function handleIncomingMessage(message, contactName, matchedAdmin, requestContext) {
  try {
    const customerPhone = message.from;
    const messageId = message.id;

    // Handle Coexistence Message Edit
    if (message.type === 'edit' && message.edit?.original_message_id) {
      const origId = message.edit.original_message_id;
      const newText = message.edit.message?.text?.body || message.edit.message?.image?.caption || '[Edited Message]';
      console.log(`✏️ [Message Edit] Original message ${origId} edited to: "${newText}"`);
      const conv = await Conversation.findOne({ admin: matchedAdmin._id, customerPhone });
      if (conv) {
        const targetMsg = conv.messages.find(m => m.messageId === origId);
        if (targetMsg) {
          targetMsg.content = `${newText} (edited)`;
          await conv.save();
          if (global.io) {
            global.io.emit('conversation_updated', conv);
          }
        }
      }
      return;
    }

    // Handle Coexistence Message Revoke (Delete)
    if (message.type === 'revoke' && message.revoke?.original_message_id) {
      const origId = message.revoke.original_message_id;
      console.log(`🗑️ [Message Revoke] Original message ${origId} was deleted`);
      const conv = await Conversation.findOne({ admin: matchedAdmin._id, customerPhone });
      if (conv) {
        const targetMsg = conv.messages.find(m => m.messageId === origId);
        if (targetMsg) {
          targetMsg.content = '[This message was deleted]';
          await conv.save();
          if (global.io) {
            global.io.emit('conversation_updated', conv);
          }
        }
      }
      return;
    }

    // Handle WhatsApp message reaction without invoking AI reply
    if (message.type === 'reaction' && message.reaction?.message_id) {
      const conv = await findConversationByPhone(matchedAdmin._id, customerPhone);
      if (conv && applyMessageReaction(conv, message.reaction.message_id, message.reaction.emoji || '', 'user', customerPhone)) {
        await conv.save();
        emitConversationEvent(matchedAdmin._id, 'conversation_updated', conv);
      }
      return;
    }
    
    // Deduplication check
    if (processedMessageIds.has(messageId)) {
      console.log(`♻️ Duplicate message ID ${messageId} ignored.`);
      return;
    }
    processedMessageIds.add(messageId);

    // Asynchronously relay incoming message to developer webhook if configured
    if (matchedAdmin) {
      webhookRelayService.relayIncomingMessage(matchedAdmin, message, contactName).catch(err => {
        console.warn('⚠️ Webhook relay incoming message warning:', err.message);
      });
    }

    // Keep the set size under control (limit to last 1000 messages)
    if (processedMessageIds.size > 1000) {
      const firstItem = processedMessageIds.values().next().value;
      processedMessageIds.delete(firstItem);
    }

    const timestamp = message.timestamp;
    let messageContent = '';

    // Extract message content based on type
    if (message.type === 'text') {
      messageContent = message.text.body;
    } else if (message.type === 'button') {
      messageContent = message.button.text;
    } else if (message.type === 'interactive') {
      if (message.interactive.button_reply) {
        messageContent = message.interactive.button_reply.title;
      } else if (message.interactive.list_reply) {
        messageContent = message.interactive.list_reply.title;
      } else {
        messageContent = '[INTERACTIVE] Choice selected';
      }
    } else if (['image', 'video', 'audio', 'document', 'sticker'].includes(message.type)) {
      const media = message[message.type] || {};
      messageContent = `[${message.type}] ${media.caption || media.filename || 'Attachment received'}`;
    } else {
      messageContent = `[${message.type.toUpperCase()}] Message received`;
    }

    console.log(`📨 Message on Connection (${requestContext.contextType.toUpperCase()}:${requestContext.receivingPhoneNumberId}) from ${customerPhone}: ${messageContent}`);

    const customCredentials = requestContext.credentials && requestContext.credentials.accessToken && requestContext.credentials.phoneNumberId
      ? requestContext.credentials
      : null;

    // Mark message as read using connection credentials
    await whatsappCloudAPI.markAsRead(messageId, customCredentials);

    // FLOW B: SUPER ADMIN CONNECTION FLOW
    if (requestContext.contextType === 'super_admin') {
      console.log(`👑 [SUPER ADMIN FLOW] Message received on Super Admin Connection (${requestContext.receivingPhoneNumberId}) from ${customerPhone}`);
      const superAdminBotService = require('../../services/superAdminBotService');
      const isAuthorized = superAdminBotService.isAuthorizedSender(customerPhone);
      
      if (isAuthorized) {
        console.log(`✅ Sender ${customerPhone} is AUTHORIZED Super Admin (+91 8128420287)`);
        await superAdminBotService.handleSuperAdminQuery(requestContext, customerPhone, messageContent);
      } else {
        console.warn(`⛔ Sender ${customerPhone} is NOT authorized to access Super Admin AI Assistant.`);
        await whatsappCloudAPI.sendMessage(
          customerPhone,
          "Hello! For support or inquiries regarding Kwickbot AI, please visit https://kwickbot.in",
          customCredentials
        );
      }
      return;
    }

    // FLOW A: MERCHANT / ADMIN CONNECTION FLOW ONLY
    console.log(`🏪 [MERCHANT FLOW] Message received on Merchant Connection (${requestContext.receivingPhoneNumberId}) for Admin ${matchedAdmin._id} from ${customerPhone}`);

    // Determine if it is a platform system number message (to bypass merchant disconnected status check)
    let isSystemNumber = false;
    try {
      let systemPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      const GlobalSettings = require('../../models/GlobalSettings');
      const phoneIdSetting = await GlobalSettings.findOne({ key: 'whatsapp_phone_number_id' });
      if (phoneIdSetting && phoneIdSetting.value) systemPhoneId = phoneIdSetting.value;
      isSystemNumber = !!(requestContext.receivingPhoneNumberId && requestContext.receivingPhoneNumberId === systemPhoneId);
    } catch (err) {
      console.error('Error detecting system number flag:', err.message);
    }

    // Quick reply tap on a WhatsApp automation message: run its button action
    // (e.g. hand over to live chat, which pauses the AI reply below).
    if (message.type === 'button' && message.context?.id) {
      await require('../../services/automation/replies').handleButtonReply({
        adminId: matchedAdmin._id,
        message,
        customerName: contactName,
        channelPhoneNumberId: requestContext.receivingPhoneNumberId
      });
    }

    // Process with Merchant AI service (strictly Merchant context)
    const aiResponse = await aiService.processMessage({
      customerPhone,
      customerName: contactName,
      message: messageContent,
      messageId,
      adminId: matchedAdmin._id,
      isSystemNumber,
      requestContext
    });

    const savedConversation = await Conversation.findOne({ admin: matchedAdmin._id, customerPhone, channelPhoneNumberId: requestContext.receivingPhoneNumberId }).sort({ updatedAt: -1 });
    if (savedConversation) {
      savedConversation.channelPhoneNumberId = requestContext.receivingPhoneNumberId;
      const savedMessage = savedConversation.messages.find(item => item.messageId === messageId);
      const incomingMedia = message[message.type];
      if (savedMessage && ['image', 'video', 'audio', 'document', 'sticker'].includes(message.type) && incomingMedia?.id) {
        savedMessage.media = { id: incomingMedia.id, type: message.type, mimeType: incomingMedia.mime_type, filename: incomingMedia.filename, caption: incomingMedia.caption };
      }
      await savedConversation.save();
    }

    if (aiResponse.botPaused) {
      if (aiResponse.message) {
        console.log(`🤖 Sending system/limit message: ${aiResponse.message}`);
        await whatsappCloudAPI.sendMessage(customerPhone, aiResponse.message, customCredentials);
      }
      console.log(`🔕 Conversation for ${customerPhone} is in agent takeover/paused. AI response skipped.`);
      return;
    }

    console.log(`🤖 AI Response: ${aiResponse.message}`);

    // Send reply (using custom credentials if matched)
    let sendResult;
    if (aiResponse.template?.name) {
      // Chatbot keyword rule that replies with an approved template
      console.log(`📄 Sending chatbot template ${aiResponse.template.name} to ${customerPhone}`);
      sendResult = await whatsappCloudAPI.sendTemplateMessage(
        customerPhone,
        aiResponse.template.name,
        aiResponse.template.language || 'en_US',
        [],
        customCredentials
      );
    } else if (aiResponse.listMessage) {
      console.log(`📋 Sending interactive list message response to ${customerPhone}`);
      sendResult = await whatsappCloudAPI.sendInteractiveListMessage(
        customerPhone,
        aiResponse.listMessage.header,
        aiResponse.message || aiResponse.listMessage.body,
        aiResponse.listMessage.footer || 'Select an option below:',
        aiResponse.listMessage.buttonLabel || 'View Options',
        aiResponse.listMessage.sections,
        customCredentials
      );
    } else if (aiResponse.buttons && aiResponse.buttons.length > 0) {
      console.log(`🔘 Sending interactive button response to ${customerPhone} with buttons: ${aiResponse.buttons.join(', ')}`);
      
      // WhatsApp interactive messages have a strict 1024 character limit.
      // If the message is long (> 1000 chars), send full text message first, then interactive buttons prompt.
      if (aiResponse.message && aiResponse.message.length > 1000) {
        await whatsappCloudAPI.sendMessage(customerPhone, aiResponse.message, customCredentials);
        sendResult = await whatsappCloudAPI.sendInteractiveMessage(
          customerPhone,
          null,
          'Select an option below:',
          undefined,
          aiResponse.buttons,
          customCredentials
        );
      } else {
        sendResult = await whatsappCloudAPI.sendInteractiveMessage(
          customerPhone,
          null,
          aiResponse.message,
          'Select an option below:',
          aiResponse.buttons,
          customCredentials
        );
      }

      // Fail-safe: If interactive button send fails, fall back to standard text message so response is never dropped
      if (!sendResult || !sendResult.success) {
        console.warn('⚠️ Interactive button send failed. Falling back to plain text reply...');
        sendResult = await whatsappCloudAPI.sendMessage(customerPhone, aiResponse.message, customCredentials);
      }
    } else {
      sendResult = await whatsappCloudAPI.sendMessage(customerPhone, aiResponse.message, customCredentials);
    }
    
    if (!sendResult.success) {
      console.error('❌ Failed to send WhatsApp reply:', sendResult.error);
      console.error('💡 Check WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in .env or merchant database');
    } else {
      console.log('✅ Reply sent successfully');
      
      // Update assistant message with outgoing message ID
      if (sendResult.messageId) {
        const query = { customerPhone };
        if (matchedAdmin) {
          query.admin = matchedAdmin._id;
        }
        const conversation = await Conversation.findOne(query).sort({ updatedAt: -1 });
        if (conversation && conversation.messages.length > 0) {
          for (let i = conversation.messages.length - 1; i >= 0; i--) {
            if (conversation.messages[i].role === 'assistant') {
              conversation.messages[i].messageId = sendResult.messageId;
              conversation.messages[i].status = 'sent';
              await conversation.save();
              break;
            }
          }
        }
      }
    }

  } catch (error) {
    console.error('❌ Error processing message:', error);
  }
}

// Handle status updates
async function handleStatusUpdate(status, matchedAdmin = null) {
  try {
    const messageId = status.id;
    const statusType = status.status; // sent, delivered, read, failed
    const recipientId = status.recipient_id;

    console.log(`📊 Message ${messageId} (Recipient: ${recipientId || 'N/A'}) - Status: ${statusType}`);

    // Asynchronously relay status update to developer webhook if configured
    if (matchedAdmin) {
      webhookRelayService.relayStatusUpdate(matchedAdmin, status).catch(err => {
        console.warn('⚠️ Webhook relay status update warning:', err.message);
      });
    }

    // Update conversation message status using messageId and notify Live Chat
    const normalizedStatus = normalizeHistoryStatus(statusType);
    const updatedConv = typeof Conversation.findOneAndUpdate === 'function'
      ? await Conversation.findOneAndUpdate(
          { 'messages.messageId': messageId },
          { $set: { 'messages.$.status': normalizedStatus } },
          { new: true }
        )
      : (await Conversation.updateOne(
          { 'messages.messageId': messageId },
          { $set: { 'messages.$.status': normalizedStatus } }
        ), null);
    if (updatedConv) {
      emitConversationEvent(updatedConv.admin || matchedAdmin?._id, 'message_status_updated', {
        conversationId: updatedConv._id,
        customerPhone: updatedConv.customerPhone,
        messageId,
        status: normalizedStatus
      });
      emitConversationEvent(updatedConv.admin || matchedAdmin?._id, 'conversation_updated', updatedConv);
    }

    // WhatsApp automation message receipts (only matches automation sends)
    await require('../../services/automation/replies').recordMessageStatus(status);

    // Update the broadcast this message belongs to. Match the message id only:
    // the same customer also gets order updates and replies outside broadcasts.
    const Broadcast = require('../../models/Broadcast');
    if (messageId) {
      const broadcast = await Broadcast.findOne({ 'recipients.messageId': messageId });

      if (broadcast) {
        const recipientIndex = broadcast.recipients.findIndex(r => r.messageId === messageId);

        if (recipientIndex !== -1) {
          const recipient = broadcast.recipients[recipientIndex];
          const oldStatus = recipient.status;

          if (statusType === 'failed') {
            let errorMsg = 'Delivery failed by WhatsApp / Meta';
            if (status.errors && status.errors.length > 0) {
              const errObj = status.errors[0];
              const metaCode = errObj.code;
              const metaMsg = errObj.message || errObj.title || '';
              if (metaCode === 131047 || metaCode === 131026) {
                errorMsg = `Outside 24-hour window: Approved Meta template required. (${metaMsg})`;
              } else {
                errorMsg = `[Meta Error ${metaCode}]: ${metaMsg}`;
              }
            }
            recipient.status = 'failed';
            recipient.error = errorMsg;
          } else if (statusType === 'delivered' || statusType === 'read') {
            recipient.status = 'sent';
          }

          // Recalculate exact sentCount and failedCount from recipients array
          broadcast.sentCount = broadcast.recipients.filter(r => r.status === 'sent' || r.status === 'delivered' || r.status === 'read').length;
          broadcast.failedCount = broadcast.recipients.filter(r => r.status === 'failed').length;

          await broadcast.save();
          console.log(`📌 Updated Broadcast ${broadcast._id} recipient ${recipient.phone} status to ${statusType}`);
        }
      }
    }

    return { messageId, status: statusType };
  } catch (error) {
    console.error('Error handling status:', error);
  }
}

// Send message via WhatsApp Cloud API
exports.sendMessage = async (req, res) => {
  try {
    const { phoneNumber, message, messageType = 'text' } = req.body;

    if (!phoneNumber || !message) {
      return res.status(400).json({
        error: 'Phone number and message are required'
      });
    }

    const Admin = require('../../models/Admin');
    const adminDoc = await Admin.findById(req.admin._id);
    let customCredentials = null;
    if (adminDoc && adminDoc.whatsappAccessToken && adminDoc.whatsappPhoneNumberId) {
      customCredentials = {
        accessToken: adminDoc.whatsappAccessToken,
        phoneNumberId: adminDoc.whatsappPhoneNumberId,
        businessAccountId: adminDoc.whatsappBusinessAccountId
      };
    }

    let result;

    if (messageType === 'template') {
      result = await whatsappCloudAPI.sendTemplateMessage(phoneNumber, message, 'en_US', [], customCredentials);
    } else if (messageType === 'interactive') {
      result = await whatsappCloudAPI.sendInteractiveMessage(
        phoneNumber,
        message.header,
        message.body,
        message.footer,
        message.buttons,
        customCredentials
      );
    } else {
      result = await whatsappCloudAPI.sendMessage(phoneNumber, message, customCredentials);
    }

    if (result.success) {
      res.json({ success: true, message: 'Message sent successfully', messageId: result.messageId });
    } else {
      res.status(500).json({ success: false, error: result.error });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Get WhatsApp status
exports.getStatus = async (req, res) => {
  try {
    const Admin = require('../../models/Admin');
    const adminDoc = await Admin.findById(req.admin._id);
    
    // Determine configuration strictly using custom credentials (except for default demo admin)
    const hasCustomCreds = !!(adminDoc && adminDoc.whatsappAccessToken && adminDoc.whatsappPhoneNumberId);
    const isConfigured = hasCustomCreds || (adminDoc?.email === 'demo@store.com' && whatsappCloudAPI.isConfigured);
    const isConnected = adminDoc ? adminDoc.whatsappConnected === true : false;
    
    let phoneDetails = null;
    if (isConfigured) {
      if (hasCustomCreds) {
        phoneDetails = await whatsappCloudAPI.getPhoneNumberDetails({
          accessToken: adminDoc.whatsappAccessToken,
          phoneNumberId: adminDoc.whatsappPhoneNumberId
        });
      } else {
        phoneDetails = await whatsappCloudAPI.getPhoneNumberDetails();
      }
    }

    // Load webBotEnabled setting for the specific admin account
    const webBotEnabled = adminDoc ? adminDoc.webBotEnabled === true : false;

    // Generate secure unique webhook verification token if not set
    if (adminDoc && !adminDoc.whatsappVerifyToken) {
      const crypto = require('crypto');
      adminDoc.whatsappVerifyToken = 'wh_vt_' + crypto.randomBytes(16).toString('hex');
      await adminDoc.save();
    }

    // Try to auto-detect ngrok URL for local development
    try {
      const ngrokService = require('../../services/ngrokService');
      const ngrokUrl = await ngrokService.getNgrokUrl();
      if (ngrokUrl) {
        process.env.BACKEND_URL = ngrokUrl;
      }
    } catch (err) {
      console.log('Error detecting ngrok URL:', err.message);
    }

    const { getWhatsappConnectionLimit } = require('../../services/whatsappConnectionLimit');
    const primaryPhoneId = String(adminDoc?.whatsappPhoneNumberId || '');
    const connections = (adminDoc?.whatsappConnections || []).map(connection => ({
      phoneNumberId: connection.phoneNumberId,
      displayPhoneNumber: connection.displayPhoneNumber || (String(connection.phoneNumberId) === primaryPhoneId
        ? adminDoc.whatsappDisplayPhoneNumber || phoneDetails?.display_phone_number || '' : ''),
      businessName: connection.businessName || '',
      businessAccountId: connection.businessAccountId || '',
      isActive: connection.isActive !== false,
      isPrimary: String(connection.phoneNumberId) === primaryPhoneId,
      connectedAt: connection.connectedAt || null
    }));
    if (primaryPhoneId && !connections.some(connection => String(connection.phoneNumberId) === primaryPhoneId)) {
      connections.unshift({
        phoneNumberId: primaryPhoneId,
        displayPhoneNumber: adminDoc.whatsappDisplayPhoneNumber || phoneDetails?.display_phone_number || '',
        businessName: adminDoc.whatsappBusinessName || phoneDetails?.verified_name || '',
        businessAccountId: adminDoc.whatsappBusinessAccountId || '',
        isActive: isConnected,
        isPrimary: true,
        connectedAt: adminDoc.whatsappConnectedAt || null
      });
    }
 
    res.json({
      service: 'WhatsApp Cloud API',
      status: (isConfigured && isConnected) ? 'active' : 'disconnected',
      isConfigured,
      phoneNumber: phoneDetails?.phone_number || adminDoc?.whatsappPhoneNumberId || 'N/A',
      verified: phoneDetails?.verified_name || 'Not verified',
      displayName: phoneDetails?.display_phone_number || 'N/A',
      webBotEnabled,
      isConnected,
      connections,
      connectionLimit: getWhatsappConnectionLimit(adminDoc),
      webhookUrl: `${process.env.BACKEND_URL || (req.protocol + '://' + req.get('host'))}/api/webhook/whatsapp`,
      verifyToken:
        adminDoc?.whatsappVerifyToken ||
        require('../../services/runtimeConfigService').getSync('whatsapp_webhook_verify_token') ||
        'secure_webhook_token_123',
      credentials: {
        whatsappPhoneNumberId: adminDoc?.whatsappPhoneNumberId || '',
        whatsappBusinessAccountId: adminDoc?.whatsappBusinessAccountId || '',
        whatsappAccessToken: adminDoc?.whatsappAccessToken ? '••••••••' : '' // Masked for security
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Disconnect WhatsApp
exports.disconnectWhatsApp = async (req, res) => {
  try {
    const Admin = require('../../models/Admin');
    const admin = await Admin.findById(req.admin._id);
    if (!admin) {
      return res.status(404).json({ success: false, error: 'Admin not found' });
    }

    const connections = admin.whatsappConnections || [];
    const requestedPhoneId = String(req.body?.phoneNumberId || '').trim();
    const primaryPhoneId = admin.whatsappPhoneNumberId || '';
    const phoneNumberId = requestedPhoneId || primaryPhoneId ||
      (connections.length === 1 ? connections[0].phoneNumberId : '');

    if (!phoneNumberId && connections.length > 1) {
      return res.status(400).json({
        success: false,
        error: 'More than one WhatsApp connection exists. Select a phone number to disconnect.'
      });
    }
    if (requestedPhoneId && requestedPhoneId !== primaryPhoneId &&
        !connections.some(connection => connection.phoneNumberId === requestedPhoneId)) {
      return res.status(404).json({ success: false, error: 'WhatsApp connection not found' });
    }

    const { getReceivingWhatsappCredentials } = require('../../services/whatsappConnectionLimit');
    const targetCredentials = phoneNumberId ? getReceivingWhatsappCredentials(admin, phoneNumberId) : null;
    const remainingConnections = connections.filter(connection => connection.phoneNumberId !== phoneNumberId);

    let isCoexistence = false;
    let deregistered = false;
    let webhookUnsubscribed = false;

    if (phoneNumberId && targetCredentials?.accessToken) {
      const axios = require('axios');
      const headers = { Authorization: `Bearer ${targetCredentials.accessToken}` };

      try {
        const phoneMetaRes = await axios.get(`https://graph.facebook.com/v25.0/${phoneNumberId}`, {
          params: { fields: 'is_on_biz_app' },
          headers,
          timeout: 5000
        });
        isCoexistence = phoneMetaRes.data?.is_on_biz_app === true;
      } catch (metaCheckErr) {
        console.warn(`⚠️ [Disconnect] Could not check is_on_biz_app for ${phoneNumberId}:`, metaCheckErr.response?.data?.error?.message || metaCheckErr.message);
      }

      if (!isCoexistence) {
        try {
          await axios.post(
            `https://graph.facebook.com/v25.0/${phoneNumberId}/deregister`,
            {},
            { headers, timeout: 5000 }
          );
          deregistered = true;
          console.log(`🔌 [Disconnect] Deregistered Cloud API phone ${phoneNumberId} on Meta`);
        } catch (deregisterErr) {
          console.warn(`⚠️ [Disconnect] Meta deregister skipped/failed for ${phoneNumberId}:`, deregisterErr.response?.data?.error?.message || deregisterErr.message);
        }
      }

      const targetWabaId = targetCredentials.businessAccountId || admin.whatsappBusinessAccountId;
      const wabaStillUsed = targetWabaId && remainingConnections.some(
        connection => connection.isActive !== false && String(connection.businessAccountId || '') === String(targetWabaId)
      );
      if (targetWabaId && !wabaStillUsed) {
        try {
          await axios.delete(`https://graph.facebook.com/v25.0/${targetWabaId}/subscribed_apps`, {
            params: { access_token: targetCredentials.accessToken },
            timeout: 5000
          });
          webhookUnsubscribed = true;
          console.log(`🔌 [Disconnect] Unsubscribed Kwickbot webhook from Meta WABA ${targetWabaId}`);
        } catch (unsubErr) {
          console.warn(`⚠️ [Disconnect] Meta webhook unsubscribe skipped/failed for WABA ${targetWabaId}:`, unsubErr.response?.data?.error?.message || unsubErr.message);
        }
      }
    }

    // Embedded signup stores a second copy of the token in this array. Clear
    // that copy too; otherwise developer API calls can still use a supposedly
    // disconnected phone number and the plan's connection slot stays occupied.
    admin.whatsappConnections = remainingConnections;

    if (!primaryPhoneId || primaryPhoneId === phoneNumberId) {
      const nextConnection = admin.whatsappConnections.find(connection => connection.isActive !== false);
      admin.whatsappConnected = Boolean(nextConnection);
      admin.whatsappConnectedAt = nextConnection?.connectedAt || null;
      admin.whatsappAccessToken = nextConnection?.accessToken || null;
      admin.whatsappPhoneNumberId = nextConnection?.phoneNumberId || null;
      admin.whatsappBusinessAccountId = nextConnection?.businessAccountId || null;
      admin.whatsappBusinessId = null;
      admin.whatsappAppId = null;
      admin.whatsappDisplayPhoneNumber = nextConnection?.displayPhoneNumber || null;
      admin.whatsappBusinessName = nextConnection?.businessName || null;
    }
    await admin.save();

    res.json({
      success: true,
      message: isCoexistence
        ? 'Disconnected from Kwickbot and unsubscribed Meta webhooks. To completely unlink from Meta, also open WhatsApp Business App > Settings > Account > Business Platform > Disconnect on your phone.'
        : 'WhatsApp disconnected successfully',
      meta: {
        isCoexistence,
        deregistered,
        webhookUnsubscribed,
        requiresMobileAppDisconnect: isCoexistence
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Connect WhatsApp
exports.connectWhatsApp = async (req, res) => {
  try {
    const Admin = require('../../models/Admin');
    const admin = await Admin.findById(req.admin._id);
    if (!admin) {
      return res.status(404).json({ success: false, error: 'Admin not found' });
    }

    admin.whatsappConnected = true;
    admin.whatsappConnectedAt = new Date();
    await admin.save();

    // Auto-subscribe Kwickbot app to this merchant's WABA webhook events
    if (admin.whatsappBusinessAccountId && admin.whatsappAccessToken) {
      try {
        const axios = require('axios');
        const subRes = await axios.post(
          `https://graph.facebook.com/v18.0/${admin.whatsappBusinessAccountId}/subscribed_apps`,
          {},
          { params: { access_token: admin.whatsappAccessToken } }
        );
        if (subRes.data?.success) {
          console.log(`✅ [Webhook] Auto-subscribed Kwickbot app to WABA for ${admin.email}`);
        }
      } catch (subErr) {
        console.warn(`⚠️ [Webhook] WABA auto-subscribe failed: ${subErr.response?.data?.error?.message || subErr.message}`);
      }
    }

    // Auto-provision standard e-commerce WhatsApp templates if merchant has an active store
    try {
      const { provisionEcommerceTemplates } = require('../../services/ecommerceTemplateService');
      provisionEcommerceTemplates(admin._id).catch(provErr => {
        console.warn('Background e-commerce template auto-provisioning notice:', provErr.message);
      });
    } catch (provErr) {
      console.warn('Failed to trigger e-commerce template auto-provisioning on WhatsApp connect:', provErr.message);
    }

    res.json({
      success: true,
      message: 'WhatsApp connected successfully'
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Save WhatsApp Custom Credentials
exports.saveCredentials = async (req, res) => {
  try {
    const { whatsappAccessToken, whatsappPhoneNumberId, whatsappBusinessAccountId } = req.body;
    
    const Admin = require('../../models/Admin');
    const admin = await Admin.findById(req.admin._id);
    if (!admin) {
      return res.status(404).json({ success: false, error: 'Admin not found' });
    }

    admin.whatsappAccessToken = whatsappAccessToken || null;
    admin.whatsappPhoneNumberId = whatsappPhoneNumberId || null;
    admin.whatsappBusinessAccountId = whatsappBusinessAccountId || null;
    
    // Automatically enable connection if valid credentials are saved
    if (whatsappAccessToken && whatsappPhoneNumberId && whatsappBusinessAccountId) {
      admin.whatsappConnected = true;
      admin.whatsappConnectedAt = new Date();
    } else {
      admin.whatsappConnected = false;
      admin.whatsappConnectedAt = null;
    }

    await admin.save();

    // Auto-subscribe the Kwickbot app to this merchant's WABA webhook events
    // This ensures Meta sends incoming message events to our server (not just the test app)
    if (admin.whatsappConnected && whatsappBusinessAccountId && whatsappAccessToken) {
      try {
        const axios = require('axios');
        const subscribeRes = await axios.post(
          `https://graph.facebook.com/v18.0/${whatsappBusinessAccountId}/subscribed_apps`,
          {},
          { params: { access_token: whatsappAccessToken } }
        );
        if (subscribeRes.data?.success) {
          console.log(`✅ [Webhook] Auto-subscribed app to WABA ${whatsappBusinessAccountId} for admin ${admin.email}`);
        }
      } catch (subErr) {
        // Non-fatal: log but don't fail the save
        console.warn(`⚠️ [Webhook] Could not auto-subscribe app to WABA: ${subErr.response?.data?.error?.message || subErr.message}`);
      }
    }

    // Auto-provision standard e-commerce WhatsApp templates if merchant has an active store
    if (admin.whatsappConnected) {
      try {
        const { provisionEcommerceTemplates } = require('../../services/ecommerceTemplateService');
        provisionEcommerceTemplates(admin._id).catch(provErr => {
          console.warn('Background e-commerce template auto-provisioning notice:', provErr.message);
        });
      } catch (provErr) {
        console.warn('Failed to trigger e-commerce template auto-provisioning on credentials save:', provErr.message);
      }
    }

    res.json({
      success: true,
      message: 'WhatsApp credentials saved successfully',
      data: {
        whatsappConnected: admin.whatsappConnected,
        whatsappPhoneNumberId: admin.whatsappPhoneNumberId,
        whatsappBusinessAccountId: admin.whatsappBusinessAccountId
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Handle Coexistence SMB Message Echoes (messages sent by merchant from WhatsApp Business app)
async function handleSmbMessageEcho(echo, matchedAdmin, incomingPhoneNumberId = null) {
  try {
    const rawCustomerPhone = echo.to;
    const customerPhone = String(rawCustomerPhone || '').replace(/\D/g, '') || rawCustomerPhone;
    const messageId = echo.id;
    if (!customerPhone || !messageId) return;

    if (processedMessageIds.has(messageId)) return;
    processedMessageIds.add(messageId);

    let conversation = await findConversationByPhone(matchedAdmin._id, rawCustomerPhone);

    if (echo.type === 'reaction' && echo.reaction?.message_id) {
      if (conversation && applyMessageReaction(conversation, echo.reaction.message_id, echo.reaction.emoji || '', 'system', 'agent')) {
        await conversation.save();
        emitConversationEvent(matchedAdmin._id, 'conversation_updated', conversation);
      }
      return;
    }

    const echoMedia = extractMediaDescriptor(echo);
    const echoText = extractHistoryContent(echo) || (echo.type && !echoMedia ? `[${echo.type.toUpperCase()}] sent from mobile app` : '');
    console.log(`📱 [SMB Echo] Merchant ${matchedAdmin._id} sent message to ${customerPhone}: "${echoText}"`);

    if (!conversation) {
      conversation = new Conversation({
        admin: matchedAdmin._id,
        customerPhone,
        customerName: customerPhone,
        ...(incomingPhoneNumberId ? { channelPhoneNumberId: incomingPhoneNumberId } : {}),
        messages: []
      });
    } else if (incomingPhoneNumberId && !conversation.channelPhoneNumberId) {
      conversation.channelPhoneNumberId = incomingPhoneNumberId;
    }

    const isDuplicate = conversation.messages.some(m => m.messageId === messageId);
    if (!isDuplicate) {
      conversation.messages.push({
        role: 'system',
        content: echoText,
        ...(echoMedia ? { media: echoMedia } : {}),
        messageId,
        timestamp: echo.timestamp ? new Date(parseInt(echo.timestamp, 10) * 1000) : new Date(),
        status: 'sent'
      });
      // Pause AI bot since the human merchant is actively chatting with the customer on their phone
      conversation.botPaused = true;
      conversation.lastMessageAt = new Date();
      await conversation.save();

      if (global.io) {
        global.io.emit('new_message', {
          conversationId: conversation._id,
          message: conversation.messages[conversation.messages.length - 1],
          conversation
        });
        global.io.emit('conversation_updated', conversation);
      }
    }
  } catch (echoErr) {
    console.error('Error handling SMB message echo:', echoErr);
  }
}
