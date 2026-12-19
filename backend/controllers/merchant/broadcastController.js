const Broadcast = require('../../models/Broadcast');
const { addBroadcastToQueue, getQueueStats } = require('../../services/broadcastQueue');
const { scheduleBroadcast, cancelScheduledBroadcast } = require('../../services/broadcastScheduler');
const fs = require('fs').promises;
const csv = require('csv-parser');
const { createReadStream } = require('fs');
const Admin = require('../../models/Admin');
const { isSelfServePreview, getTrialPolicy } = require('../../services/selfServePreview');
const { getDefaultSendingWhatsappCredentials } = require('../../services/whatsappConnectionLimit');

const isCrmAutomationPlan = (plan) => ['crm_automation', 'crm-automation'].includes(
  String(plan || '').trim().toLowerCase()
);

const removeUploadedFiles = async (req) => {
  const uploadedFiles = [
    ...(req.file ? [req.file] : []),
    ...Object.values(req.files || {}).flat()
  ];
  await Promise.all(uploadedFiles.map((file) => fs.unlink(file.path).catch(() => {})));
};

// Create new broadcast
exports.createBroadcast = async (req, res) => {
  let previewReserved = false;
  try {
    const { title, message, scheduledFor } = req.body;
    const recipientSource = req.body.recipientSource || 'csv';
    const preview = isSelfServePreview(req.admin);
    const trialPolicy = preview ? await getTrialPolicy() : null;
    let recipients = [];
    let csvFileName = 'Imported from CRM/Orders';

    // Validate required fields
    if (!title || !message) {
      if (req.file) await fs.unlink(req.file.path).catch(() => {});
      return res.status(400).json({
        success: false,
        error: 'Title and message are required'
      });
    }

    // Verify merchant WhatsApp connection upfront (primary or active multi-number connection)
    const activeWaCreds = getDefaultSendingWhatsappCredentials(req.admin);
    if (!activeWaCreds?.accessToken || !activeWaCreds?.phoneNumberId) {
      await removeUploadedFiles(req);
      return res.status(400).json({
        success: false,
        error: 'Your WhatsApp Business account is not connected. Please connect your WhatsApp account in WhatsApp Connect before sending broadcasts.'
      });
    }

    const subscriptionService = require('../../services/subscriptionService');
    const isBroadcastingAllowed = subscriptionService.isFeatureAllowed(req.admin.subscriptionPlan, 'broadcastingAccess');
    if (!isBroadcastingAllowed) {
      if (req.file) await fs.unlink(req.file.path).catch(() => {});
      return res.status(403).json({
        success: false,
        error: 'WhatsApp Broadcasting is not available on your current plan. Please upgrade to Growth or Premium to run broadcast campaigns.'
      });
    }

    if (subscriptionService.normalizePlanName(req.admin.subscriptionPlan) === 'starter' && recipientSource === 'abandoned_carts') {
      await removeUploadedFiles(req);
      return res.status(403).json({
        success: false,
        error: 'Abandoned-cart audiences are not included in the Starter plan.'
      });
    }
    if (preview && (recipientSource !== 'csv' || req.body.reuseFromId || scheduledFor)) {
      await removeUploadedFiles(req);
      return res.status(403).json({ success: false, error: 'Test broadcasts use a CSV audience and send immediately. Activate a plan for imports, reuse and scheduling.' });
    }

    // The CRM Automation offering currently accepts an intentional, explicit
    // CSV audience only. Do not let API callers bypass the UI and pull store
    // orders, abandoned carts, or a previous campaign's recipient list.
    if (isCrmAutomationPlan(req.admin.subscriptionPlan) &&
      (recipientSource !== 'csv' || req.body.reuseFromId)) {
      await removeUploadedFiles(req);
      return res.status(400).json({
        success: false,
        error: 'CRM Automation broadcasts currently accept recipients via CSV upload only.'
      });
    }

    // Check campaign limit
    const maxCampaigns = subscriptionService.getPlanLimit(req.admin.subscriptionPlan, 'maxBroadcastCampaigns');
    const campaignsUsed = req.admin.broadcastCampaignsUsed || 0;
    if (maxCampaigns !== -1 && maxCampaigns !== Infinity && campaignsUsed >= maxCampaigns) {
      if (req.file) await fs.unlink(req.file.path).catch(() => {});
      return res.status(403).json({
        success: false,
        error: `You have reached your monthly broadcast campaign limit (${campaignsUsed}/${maxCampaigns}). Please upgrade to the Scale plan for unlimited campaigns.`
      });
    }

    if (recipientSource === 'crm') {
      // Delete uploaded file if it was sent by mistake
      if (req.file) {
        await fs.unlink(req.file.path).catch(() => {});
      }

      // Fetch from orders
      const Order = require('../../models/Order');
      const orders = await Order.find({ admin: req.admin._id });
      
      const contactsMap = new Map();
      orders.forEach(order => {
        if (order.customerPhone) {
          let phone = order.customerPhone.toString().trim().replace(/\D/g, '');
          if (phone.length === 11 && phone.startsWith('0')) phone = phone.substring(1);
          if (phone.length === 10 && /^[6-9]/.test(phone)) phone = '91' + phone;
          // Filter out missing, invalid, or obviously placeholder numbers (e.g. less than 6 digits)
          if (phone && phone.length > 7 && !phone.includes('undefined') && !phone.includes('null')) {
            const name = order.customerName || 'Customer';
            contactsMap.set(phone, name);
          }
        }
      });

      if (contactsMap.size === 0) {
        return res.status(400).json({
          success: false,
          error: 'No customer contacts with valid phone numbers found in your orders database.'
        });
      }

      csvFileName = 'Imported from Orders';
      contactsMap.forEach((name, phone) => {
        recipients.push({ phone, name });
      });

    } else if (recipientSource === 'abandoned_carts') {
      // Delete uploaded file if it was sent by mistake
      if (req.file) {
        await fs.unlink(req.file.path).catch(() => {});
      }

      // Fetch from abandoned carts
      const AbandonedCart = require('../../models/AbandonedCart');
      const carts = await AbandonedCart.find({ admin: req.admin._id });

      const contactsMap = new Map();
      carts.forEach(cart => {
        if (cart.customerPhone) {
          let phone = cart.customerPhone.toString().trim().replace(/\D/g, '');
          if (phone.length === 11 && phone.startsWith('0')) phone = phone.substring(1);
          if (phone.length === 10 && /^[6-9]/.test(phone)) phone = '91' + phone;
          if (phone && phone.length > 7 && !phone.includes('undefined') && !phone.includes('null')) {
            const name = cart.customerName || 'Customer';
            // Only set if not already present (deduplication — first entry wins)
            if (!contactsMap.has(phone)) {
              contactsMap.set(phone, name);
            }
          }
        }
      });

      if (contactsMap.size === 0) {
        return res.status(400).json({
          success: false,
          error: 'No customer contacts with valid phone numbers found in your abandoned carts.'
        });
      }

      csvFileName = 'Imported from Abandoned Carts';
      contactsMap.forEach((name, phone) => {
        recipients.push({ phone, name });
      });

    } else if (recipientSource === 'reuse' || req.body.reuseFromId) {
      if (req.file) await fs.unlink(req.file.path).catch(() => {});
      const sourceId = req.body.reuseFromId;
      const sourceBroadcast = await Broadcast.findOne({ _id: sourceId, admin: req.admin._id });
      if (!sourceBroadcast || !sourceBroadcast.recipients || sourceBroadcast.recipients.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'Original broadcast or recipients not found to reuse'
        });
      }
      recipients = sourceBroadcast.recipients.map(r => ({ phone: r.phone, name: r.name || '' }));
      csvFileName = `Reused from: ${sourceBroadcast.title}`;

    } else {
      // Parse CSV file if uploaded
      const targetCsv = (req.files && req.files.csvFile && req.files.csvFile[0]) ? req.files.csvFile[0] : (req.file || null);
      if (targetCsv) {
        recipients = await parseCSVFile(targetCsv.path);
        
        if (recipients.length === 0) {
          await fs.unlink(targetCsv.path).catch(() => {});
          return res.status(400).json({
            success: false,
            error: 'No valid recipients found in CSV file'
          });
        }
        csvFileName = targetCsv.originalname;
      } else {
        return res.status(400).json({
          success: false,
          error: 'CSV file with recipients is required'
        });
      }
    }

    // Check broadcast message quota
    if (preview && trialPolicy && recipients.length > trialPolicy.testRecipientLimit) {
      await removeUploadedFiles(req);
      return res.status(403).json({ success: false, error: `Test broadcasts can have at most ${trialPolicy.testRecipientLimit} recipients. Activate a plan for larger audiences.` });
    }
    const maxMessages = subscriptionService.getPlanLimit(req.admin.subscriptionPlan, 'maxBroadcastMessages');
    const messagesUsed = req.admin.broadcastMessagesUsed || 0;
    if (maxMessages !== -1 && maxMessages !== Infinity && (messagesUsed + recipients.length) > maxMessages) {
      if (req.file) await fs.unlink(req.file.path).catch(() => {});
      return res.status(403).json({
        success: false,
        error: `This campaign (${recipients.length} recipients) exceeds your monthly broadcast message quota. You have used ${messagesUsed.toLocaleString()}/${maxMessages.toLocaleString()} broadcast messages.`
      });
    }

    let finalTemplateName = req.body.templateName || null;
    let finalTemplateLanguage = req.body.templateLanguage || null;
    let finalTemplateParams = [];
    if (req.body.templateParamsJson) {
      try {
        const parsedParams = JSON.parse(req.body.templateParamsJson);
        if (Array.isArray(parsedParams)) {
          finalTemplateParams = parsedParams.map(v => String(v ?? '').trim());
        }
      } catch (_) {}
    } else if (req.body.templateParams !== undefined) {
      finalTemplateParams = (Array.isArray(req.body.templateParams) ? req.body.templateParams : [req.body.templateParams])
        .map(v => String(v ?? '').trim());
    }

    const Template = require('../../models/Template');
    let resolvedTemplateDoc = null;
    if (req.body.templateId) {
      resolvedTemplateDoc = await Template.findOne({ _id: req.body.templateId, adminId: req.admin._id, status: 'APPROVED' }).catch(() => null);
      if (resolvedTemplateDoc) {
        finalTemplateName = resolvedTemplateDoc.name;
        finalTemplateLanguage = resolvedTemplateDoc.language || finalTemplateLanguage || 'en_US';
      }
    }

    if (finalTemplateName && !resolvedTemplateDoc) {
      resolvedTemplateDoc = await Template.findOne({
        adminId: req.admin._id,
        name: finalTemplateName,
        ...(finalTemplateLanguage ? { language: finalTemplateLanguage } : {}),
        ...(preview ? { status: 'APPROVED' } : {})
      }).catch(() => null);

      if (!resolvedTemplateDoc && finalTemplateLanguage) {
        resolvedTemplateDoc = await Template.findOne({
          adminId: req.admin._id,
          name: finalTemplateName,
          ...(preview ? { status: 'APPROVED' } : {})
        }).catch(() => null);
      }

      if (resolvedTemplateDoc && !finalTemplateLanguage) {
        finalTemplateLanguage = resolvedTemplateDoc.language || 'en_US';
      }
    }
    if (finalTemplateName && !finalTemplateLanguage) {
      finalTemplateLanguage = 'en_US';
    }

    if (!finalTemplateName) {
      const approvedTemplates = await Template.find({ adminId: req.admin._id, status: 'APPROVED' }).catch(() => []);
      const getKeywords = (txt) => (txt || '').toLowerCase().replace(/\{\{[^}]+\}\}/g, ' ').replace(/[^a-z0-9]/g, ' ').split(/\s+/).filter(w => w.length > 3);
      const msgWords = new Set(getKeywords(message));
      let maxScore = 0;

      for (const tpl of approvedTemplates) {
        const bodyComp = (tpl.components || []).find(c => c.type === 'BODY');
        if (bodyComp && bodyComp.text) {
          const tplWords = getKeywords(bodyComp.text);
          let score = 0;
          for (const w of tplWords) {
            if (msgWords.has(w)) score++;
          }
          if (score >= 3 && score > maxScore) {
            maxScore = score;
            finalTemplateName = tpl.name;
            finalTemplateLanguage = tpl.language || 'en_US';
            resolvedTemplateDoc = tpl;
          }
        }
      }
      if (finalTemplateName) {
        console.log(`✨ Auto-matched message to approved template "${finalTemplateName}" (score: ${maxScore})`);
      } else if (approvedTemplates.length === 1) {
        // If merchant only has 1 approved template, safely default to it to guarantee 24h delivery
        finalTemplateName = approvedTemplates[0].name;
        finalTemplateLanguage = approvedTemplates[0].language || 'en_US';
        resolvedTemplateDoc = approvedTemplates[0];
        console.log(`✨ Single approved template found: defaulting broadcast to "${finalTemplateName}" (${finalTemplateLanguage})`);
      }
    }

    if (!finalTemplateLanguage) {
      finalTemplateLanguage = 'en_US';
    }
    if (preview) {
      const approvedTemplate = (resolvedTemplateDoc && resolvedTemplateDoc.status === 'APPROVED')
        ? resolvedTemplateDoc
        : (finalTemplateName && await Template.findOne({ adminId: req.admin._id, name: finalTemplateName, status: 'APPROVED' }));
      if (!approvedTemplate) {
        await removeUploadedFiles(req);
        return res.status(400).json({ success: false, error: 'Choose a Meta-approved template before sending a test broadcast.' });
      }
      resolvedTemplateDoc = approvedTemplate;
      finalTemplateLanguage = approvedTemplate.language || finalTemplateLanguage;
    }

    let headerImageUrl = req.body.headerImageUrl ? String(req.body.headerImageUrl).trim() : null;
    const uploadedHeaderImg = req.files && req.files.headerImage ? req.files.headerImage[0] : null;
    const uploadedCsvFile = req.files && req.files.csvFile ? req.files.csvFile[0] : (req.file || null);

    if (uploadedHeaderImg) {
      const reqHost = req.get?.('host') || '';
      const envBackend = process.env.BACKEND_URL || '';
      const isEnvLocalTunnel = /loca\.lt|ngrok|localhost|127\.0\.0\.1/i.test(envBackend);
      const isReqLiveHost = reqHost && !/localhost|127\.0\.0\.1/i.test(reqHost);
      const domain = (!envBackend || (isEnvLocalTunnel && isReqLiveHost))
        ? `${req.protocol || 'https'}://${reqHost}`
        : envBackend.replace(/\/$/, '');
      headerImageUrl = `${domain}/uploads/${uploadedHeaderImg.filename}`;
    }

    // Validate selected template's required media header and variables before sending to Meta
    if (resolvedTemplateDoc && Array.isArray(resolvedTemplateDoc.components)) {
      const mediaHeader = resolvedTemplateDoc.components.find(
        c => c.type === 'HEADER' && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(String(c.format || '').toUpperCase())
      );
      if (mediaHeader && !headerImageUrl) {
        await removeUploadedFiles(req);
        return res.status(400).json({
          success: false,
          error: `Selected template "${resolvedTemplateDoc.name}" requires a ${String(mediaHeader.format).toLowerCase()} header URL or file upload.`
        });
      }

      const bodyComp = resolvedTemplateDoc.components.find(c => c.type === 'BODY');
      if (bodyComp?.text) {
        const varNums = [...new Set([...bodyComp.text.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
        if (varNums.length > 1) {
          // If template has {{2}}, {{3}}, ... ensure caller supplied non-empty values for extra variables
          const suppliedCount = finalTemplateParams.length;
          const needsAllSlots = suppliedCount >= varNums.length;
          for (let idx = 1; idx < varNums.length; idx++) {
            const val = needsAllSlots ? finalTemplateParams[idx] : finalTemplateParams[idx - 1];
            if (!val || !String(val).trim()) {
              await removeUploadedFiles(req);
              return res.status(400).json({
                success: false,
                error: `Template "${resolvedTemplateDoc.name}" requires a value for variable {{${varNums[idx]}}}.`
              });
            }
          }
        }
      }
    }

    // Create broadcast
    const broadcast = new Broadcast({
      title,
      message,
      headerImageUrl,
      recipients: recipients.map(r => ({
        phone: r.phone,
        name: r.name || '',
        status: 'pending'
      })),
      totalRecipients: recipients.length,
      createdBy: req.admin._id,
      createdByName: req.admin.name,
      admin: req.admin._id,
      csvFileName: csvFileName,
      templateName: finalTemplateName,
      templateLanguage: finalTemplateLanguage,
      templateParams: finalTemplateParams
    });

    if (preview && trialPolicy) {
      const limitCount = trialPolicy.testBroadcastLimit;
      const reserved = await Admin.findOneAndUpdate(
        { _id: req.admin._id, selfSignupTrial: true, trialBroadcastsUsed: { $lt: limitCount } },
        { $inc: { trialBroadcastsUsed: 1 } },
        { new: true }
      );
      if (!reserved) {
        await removeUploadedFiles(req);
        const limitWord = limitCount === 2 ? 'two' : limitCount;
        return res.status(403).json({ success: false, error: `Your ${limitWord} test broadcasts are used. Activate a plan in Billing to send more.` });
      }
      previewReserved = true;
    }

    // Handle scheduling
    if (scheduledFor) {
      const isScheduledAllowed = subscriptionService.isFeatureAllowed(req.admin.subscriptionPlan, 'scheduledBroadcasts');
      if (!isScheduledAllowed) {
        if (req.file) await fs.unlink(req.file.path).catch(() => {});
        return res.status(403).json({
          success: false,
          error: 'Scheduled Broadcasts are not available on your current plan. Please upgrade to Growth or Premium.'
        });
      }

      const scheduledDate = new Date(scheduledFor);
      const now = new Date();

      if (scheduledDate <= now) {
        if (req.file) await fs.unlink(req.file.path).catch(() => {});
        return res.status(400).json({
          success: false,
          error: 'Scheduled time must be in the future'
        });
      }

      broadcast.status = 'scheduled';
      broadcast.scheduledFor = scheduledDate;
      await broadcast.save();
      await Admin.findByIdAndUpdate(req.admin._id, { $inc: { broadcastCampaignsUsed: 1 } }).catch(() => {});

      // Schedule the broadcast
      scheduleBroadcast(broadcast._id, scheduledDate);

      // Delete CSV file after processing
      if (req.file) {
        await fs.unlink(req.file.path).catch(() => {});
      }

      return res.status(201).json({
        success: true,
        message: `Broadcast scheduled for ${scheduledDate.toLocaleString()}`,
        data: {
          id: broadcast._id,
          title: broadcast.title,
          totalRecipients: broadcast.totalRecipients,
          scheduledFor: broadcast.scheduledFor,
          status: broadcast.status
        }
      });
    }

    // Send immediately
    await broadcast.save();
    // Once a test campaign is persisted, this attempt is consumed even if the
    // queue later reports a delivery error. It must not be refundable and sent again.
    previewReserved = false;
    await Admin.findByIdAndUpdate(req.admin._id, { $inc: { broadcastCampaignsUsed: 1 } }).catch(() => {});

    // Delete CSV file after processing
    if (req.file) {
      await fs.unlink(req.file.path).catch(() => {});
    }

    // Send immediately (await small campaigns for instant delivery feedback; run large campaigns asynchronously)
    let sentCount = 0;
    let failedCount = 0;
    let finalStatus = broadcast.status;
    let firstFailureReason = null;

    if (recipients.length <= 15) {
      await addBroadcastToQueue(broadcast._id);
      const refreshed = await Broadcast.findById(broadcast._id).select('status sentCount failedCount recipients').lean().catch(() => null);
      if (refreshed) {
        finalStatus = refreshed.status;
        sentCount = refreshed.sentCount || 0;
        failedCount = refreshed.failedCount || 0;
        const failedRecipient = (refreshed.recipients || []).find(r => r.status === 'failed' && r.error);
        if (failedRecipient) firstFailureReason = failedRecipient.error;
      }
    } else {
      addBroadcastToQueue(broadcast._id).catch((err) => {
        console.error('Error executing large background broadcast:', err);
      });
    }

    res.status(201).json({
      success: true,
      message: failedCount > 0 && sentCount === 0
        ? `Broadcast processed, but all ${failedCount} messages failed: ${firstFailureReason || 'Check campaign log for Meta error'}`
        : 'Broadcast started successfully',
      data: {
        id: broadcast._id,
        title: broadcast.title,
        totalRecipients: broadcast.totalRecipients,
        sentCount,
        failedCount,
        firstFailureReason,
        status: finalStatus
      }
    });
  } catch (error) {
    if (previewReserved) {
      await Admin.findByIdAndUpdate(req.admin._id, { $inc: { trialBroadcastsUsed: -1 } }).catch(() => {});
    }
    // Delete uploaded file if error occurs
    if (req.file) {
      try {
        await fs.unlink(req.file.path);
      } catch (unlinkError) {
        console.error('Error deleting file:', unlinkError);
      }
    }

    console.error('Error creating broadcast:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create broadcast',
      message: error.message
    });
  }
};

// Parse CSV file
async function parseCSVFile(filePath) {
  return new Promise((resolve, reject) => {
    const recipients = [];
    
    createReadStream(filePath)
      .pipe(csv())
      .on('data', (row) => {
        // Support multiple column name variations
        const phone = row.phone || row.Phone || row.phoneNumber || row.PhoneNumber || row.number || row.Number;
        const name = row.name || row.Name || row.customerName || row.CustomerName || '';

        if (phone) {
          // Normalize phone number
          let normalizedPhone = phone.toString().trim().replace(/\D/g, '');
          if (normalizedPhone.length === 11 && normalizedPhone.startsWith('0')) {
            normalizedPhone = normalizedPhone.substring(1);
          }
          if (normalizedPhone.length === 10 && /^[6-9]/.test(normalizedPhone)) {
            normalizedPhone = '91' + normalizedPhone;
          }
          if (normalizedPhone && normalizedPhone.length >= 8) {
            recipients.push({
              phone: normalizedPhone,
              name: name.toString().trim()
            });
          }
        }
      })
      .on('end', () => {
        resolve(recipients);
      })
      .on('error', (error) => {
        reject(error);
      });
  });
}

// Get all broadcasts
exports.getAllBroadcasts = async (req, res) => {
  try {
    const { page = 1, limit = 20, status } = req.query;
    const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));

    const query = { admin: req.admin._id };
    if (status) {
      query.status = status;
    }

    // Count recipient outcomes in MongoDB without sending large recipient arrays
    // over the wire or writing to the database during a history read.
    const recipientCount = (statuses) => ({
      $size: { $filter: {
        input: { $ifNull: ['$recipients', []] }, as: 'recipient',
        cond: { $in: ['$$recipient.status', statuses] }
      } }
    });
    const [broadcasts, count] = await Promise.all([
      Broadcast.aggregate([
        { $match: query },
        { $sort: { createdAt: -1 } },
        { $skip: (pageNumber - 1) * pageSize },
        { $limit: pageSize },
        { $addFields: {
          sentCount: { $cond: [{ $gt: [{ $size: { $ifNull: ['$recipients', []] } }, 0] }, recipientCount(['sent', 'delivered', 'read']), '$sentCount'] },
          failedCount: { $cond: [{ $gt: [{ $size: { $ifNull: ['$recipients', []] } }, 0] }, recipientCount(['failed']), '$failedCount'] }
        } },
        { $project: { recipients: 0 } }
      ]),
      Broadcast.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: broadcasts,
      totalPages: Math.ceil(count / pageSize),
      currentPage: pageNumber,
      total: count
    });
  } catch (error) {
    console.error('Error fetching broadcasts:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch broadcasts'
    });
  }
};

// Get single broadcast by ID
exports.getBroadcastById = async (req, res) => {
  try {
    const broadcast = await Broadcast.findOne({
      _id: req.params.id,
      admin: req.admin._id
    });

    if (!broadcast) {
      return res.status(404).json({
        success: false,
        error: 'Broadcast not found'
      });
    }

    if (broadcast.recipients && broadcast.recipients.length > 0) {
      const realSent = broadcast.recipients.filter(r => r.status === 'sent' || r.status === 'delivered' || r.status === 'read').length;
      const realFailed = broadcast.recipients.filter(r => r.status === 'failed').length;
      if (broadcast.sentCount !== realSent || broadcast.failedCount !== realFailed) {
        broadcast.sentCount = realSent;
        broadcast.failedCount = realFailed;
        await broadcast.save();
      }
    }

    res.json({
      success: true,
      data: broadcast
    });
  } catch (error) {
    console.error('Error fetching broadcast:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch broadcast'
    });
  }
};

// Cancel broadcast
exports.cancelBroadcast = async (req, res) => {
  try {
    const broadcast = await Broadcast.findOne({
      _id: req.params.id,
      admin: req.admin._id
    });

    if (!broadcast) {
      return res.status(404).json({
        success: false,
        error: 'Broadcast not found'
      });
    }

    if (broadcast.status === 'completed') {
      return res.status(400).json({
        success: false,
        error: 'Cannot cancel completed broadcast'
      });
    }

    // Cancel scheduled broadcast
    if (broadcast.status === 'scheduled') {
      cancelScheduledBroadcast(broadcast._id);
    }

    broadcast.status = 'cancelled';
    await broadcast.save();

    res.json({
      success: true,
      message: 'Broadcast cancelled successfully',
      data: broadcast
    });
  } catch (error) {
    console.error('Error cancelling broadcast:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to cancel broadcast'
    });
  }
};

// Send broadcast now (immediate dispatch)
exports.sendBroadcastNow = async (req, res) => {
  let previewReserved = false;
  try {
    const { isFeatureEnabled } = require('../../services/featureFlagService');
    if (!(await isFeatureEnabled('broadcastsEnabled'))) {
      return res.status(403).json({
        success: false,
        error: 'Campaign broadcasting is temporarily paused by the platform administrator.'
      });
    }

    const broadcast = await Broadcast.findOne({
      _id: req.params.id,
      admin: req.admin._id
    });

    if (!broadcast) {
      return res.status(404).json({
        success: false,
        error: 'Broadcast not found'
      });
    }

    if (broadcast.status === 'completed' || broadcast.status === 'sending') {
      return res.status(400).json({
        success: false,
        error: `Broadcast is already ${broadcast.status}`
      });
    }
    if (isSelfServePreview(req.admin)) {
      const trialPolicy = await getTrialPolicy();
      const maxRecipients = trialPolicy.testRecipientLimit;
      const maxBroadcasts = trialPolicy.testBroadcastLimit;
      if (!req.admin.whatsappConnected || !req.admin.whatsappAccessToken || !req.admin.whatsappPhoneNumberId) {
        return res.status(400).json({ success: false, error: 'Connect WhatsApp before sending a test broadcast.' });
      }
      if (Math.max(broadcast.totalRecipients || 0, broadcast.recipients?.length || 0) > maxRecipients) {
        return res.status(403).json({ success: false, error: `Test broadcasts can have at most ${maxRecipients} recipients.` });
      }
      const Template = require('../../models/Template');
      const approved = broadcast.templateName && await Template.findOne({ adminId: req.admin._id, name: broadcast.templateName, status: 'APPROVED' });
      if (!approved) {
        return res.status(400).json({ success: false, error: 'Choose a Meta-approved template before sending a test broadcast.' });
      }
      const reserved = await Admin.findOneAndUpdate(
        { _id: req.admin._id, selfSignupTrial: true, trialBroadcastsUsed: { $lt: maxBroadcasts } },
        { $inc: { trialBroadcastsUsed: 1 } },
        { new: true }
      );
      if (!reserved) {
        const limitWord = maxBroadcasts === 2 ? 'two' : maxBroadcasts;
        return res.status(403).json({ success: false, error: `Your ${limitWord} test broadcasts are used. Activate a plan in Billing to send more.` });
      }
      previewReserved = true;
    }

    // Cancel scheduled task if it was scheduled
    if (broadcast.status === 'scheduled') {
      cancelScheduledBroadcast(broadcast._id);
    }

    // Atomically move to "sending" so a double click or a racing scheduler cannot send twice
    const claimed = await Broadcast.findOneAndUpdate(
      { _id: broadcast._id, status: { $nin: ['completed', 'sending', 'cancelled'] } },
      { $set: { status: 'sending', startedAt: new Date() } },
      { new: true }
    );
    if (!claimed) {
      if (previewReserved) await Admin.findByIdAndUpdate(req.admin._id, { $inc: { trialBroadcastsUsed: -1 } }).catch(() => {});
      return res.status(409).json({ success: false, error: 'Broadcast is already being sent' });
    }
    previewReserved = false;
    broadcast.status = claimed.status;

    // Trigger queue sending in background without blocking HTTP response
    addBroadcastToQueue(broadcast._id, { claimed: true }).catch((err) => {
      console.error('Error executing immediate background broadcast:', err);
    });

    res.json({
      success: true,
      message: 'Broadcast triggered successfully',
      data: broadcast
    });
  } catch (error) {
    if (previewReserved) await Admin.findByIdAndUpdate(req.admin._id, { $inc: { trialBroadcastsUsed: -1 } }).catch(() => {});
    console.error('Error triggering broadcast:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to send broadcast'
    });
  }
};

// Delete broadcast
exports.deleteBroadcast = async (req, res) => {
  try {
    const broadcast = await Broadcast.findOne({
      _id: req.params.id,
      admin: req.admin._id
    });

    if (!broadcast) {
      return res.status(404).json({
        success: false,
        error: 'Broadcast not found'
      });
    }

    // Cancel if scheduled
    if (broadcast.status === 'scheduled') {
      cancelScheduledBroadcast(broadcast._id);
    }

    await Broadcast.findByIdAndDelete(req.params.id);

    res.json({
      success: true,
      message: 'Broadcast deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting broadcast:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete broadcast'
    });
  }
};

// Get broadcast statistics
exports.getBroadcastStats = async (req, res) => {
  try {
    const adminQuery = { admin: req.admin._id };
    
    const total = await Broadcast.countDocuments(adminQuery);
    const scheduled = await Broadcast.countDocuments({ ...adminQuery, status: 'scheduled' });
    const sending = await Broadcast.countDocuments({ ...adminQuery, status: 'sending' });
    const completed = await Broadcast.countDocuments({ ...adminQuery, status: 'completed' });

    // Total messages sent
    const sentAgg = await Broadcast.aggregate([
      { $match: adminQuery },
      { $group: { _id: null, totalSent: { $sum: '$sentCount' } } }
    ]);
    const totalSent = sentAgg.length > 0 ? sentAgg[0].totalSent : 0;

    // Queue stats
    const queueStats = await getQueueStats();

    res.json({
      success: true,
      data: {
        total,
        scheduled,
        sending,
        completed,
        totalSent,
        queue: queueStats
      }
    });
  } catch (error) {
    console.error('Error fetching broadcast stats:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch statistics'
    });
  }
};

// Reuse / fetch broadcast recipients for re-sending
exports.reuseBroadcast = async (req, res) => {
  try {
    const broadcast = await Broadcast.findOne({
      _id: req.params.id,
      admin: req.admin._id
    });

    if (!broadcast) {
      return res.status(404).json({
        success: false,
        error: 'Broadcast not found'
      });
    }

    res.json({
      success: true,
      data: {
        id: broadcast._id,
        title: broadcast.title,
        csvFileName: broadcast.csvFileName,
        totalRecipients: broadcast.recipients ? broadcast.recipients.length : 0,
        recipients: (broadcast.recipients || []).map(r => ({ phone: r.phone, name: r.name || '' }))
      }
    });
  } catch (error) {
    console.error('Error reusing broadcast recipients:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch broadcast recipients for reuse'
    });
  }
};
