const mongoose = require('mongoose');
const Automation = require('../../models/Automation');
const AutomationRun = require('../../models/AutomationRun');
const AutomationMessage = require('../../models/AutomationMessage');
const Template = require('../../models/Template');
const Order = require('../../models/Order');
const AbandonedCart = require('../../models/AbandonedCart');
const { getCatalog, PRESET_MAP, TRIGGER_MAP, VARIABLE_SOURCES } = require('../../services/automation/catalog');
const {
  sanitizeAutomationInput,
  validateForActivation,
  buildSubjectData,
  resolveVariables,
  evaluateConditions,
  countBodyVariables,
  normalisePhone
} = require('../../services/automation/rules');
const engine = require('../../services/automation/engine');
const { getDefaultSendingWhatsappCredentials } = require('../../services/whatsappConnectionLimit');

const isId = (id) => mongoose.Types.ObjectId.isValid(String(id || ''));
const fail = (res, status, error, extra = {}) => res.status(status).json({ success: false, error, ...extra });

async function findOwned(req) {
  if (!isId(req.params.id)) return null;
  return Automation.findOne({ _id: req.params.id, adminId: req.admin._id, deletedAt: null });
}

/** Templates for the steps, keyed "name|language", preferring the sending WABA. */
async function templatesForSteps(admin, steps) {
  const names = [...new Set((steps || []).map((s) => s.templateName).filter(Boolean))];
  if (!names.length) return new Map();
  const credentials = getDefaultSendingWhatsappCredentials(admin);
  const waba = credentials?.businessAccountId || null;
  const templates = await Template.find({ adminId: admin._id, name: { $in: names } }).lean();
  const map = new Map();
  for (const template of templates) {
    const key = `${template.name}|${template.language}`;
    const current = map.get(key);
    if (!current || (waba && template.businessAccountId === waba && current.businessAccountId !== waba)) {
      map.set(key, template);
    }
  }
  return map;
}

const STAT_STATUSES = ['sent', 'delivered', 'read', 'failed', 'skipped'];

async function statsFor(adminId, automationIds, since = null) {
  if (!automationIds.length) return new Map();
  const match = { adminId: new mongoose.Types.ObjectId(String(adminId)), automationId: { $in: automationIds }, isTest: { $ne: true } };
  if (since) match.createdAt = { $gte: since };
  const rows = await AutomationMessage.aggregate([
    { $match: match },
    {
      $group: {
        _id: { automationId: '$automationId', status: '$status' },
        count: { $sum: 1 },
        recovered: { $sum: { $cond: [{ $eq: ['$result', 'recovered'] }, 1, 0] } },
        revenue: { $sum: { $cond: [{ $eq: ['$result', 'recovered'] }, '$resultValue', 0] } }
      }
    }
  ]);
  const map = new Map();
  for (const row of rows) {
    const key = String(row._id.automationId);
    const stat = map.get(key) || { sent: 0, delivered: 0, read: 0, failed: 0, skipped: 0, recovered: 0, revenue: 0 };
    if (STAT_STATUSES.includes(row._id.status)) stat[row._id.status] += row.count;
    stat.recovered += row.recovered;
    stat.revenue += row.revenue;
    map.set(key, stat);
  }
  // "delivered" and "read" messages were also sent; "read" were also delivered.
  for (const stat of map.values()) {
    stat.totalSent = stat.sent + stat.delivered + stat.read;
    stat.totalDelivered = stat.delivered + stat.read;
  }
  return map;
}

const emptyStats = () => ({ sent: 0, delivered: 0, read: 0, failed: 0, skipped: 0, recovered: 0, revenue: 0, totalSent: 0, totalDelivered: 0 });

exports.getCatalog = async (req, res) => {
  const { isFeatureEnabled } = require('../../services/featureFlagService');
  const engineEnabled = await isFeatureEnabled(engine.ENGINE_FLAG);
  res.json({ success: true, data: { ...getCatalog(), engineEnabled } });
};

exports.listAutomations = async (req, res) => {
  try {
    const query = { adminId: req.admin._id, deletedAt: null };
    if (req.query.status && ['draft', 'active', 'paused'].includes(req.query.status)) query.status = req.query.status;
    if (req.query.trigger && TRIGGER_MAP.has(req.query.trigger)) query['trigger.event'] = req.query.trigger;
    const automations = await Automation.find(query).sort({ updatedAt: -1 }).lean();
    const stats = await statsFor(req.admin._id, automations.map((a) => a._id));
    res.json({
      success: true,
      data: automations.map((a) => ({ ...a, stats: stats.get(String(a._id)) || emptyStats() }))
    });
  } catch (error) {
    console.error('List automations failed:', error);
    fail(res, 500, 'Could not load automations.');
  }
};

exports.getSummary = async (req, res) => {
  try {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const automations = await Automation.find({ adminId: req.admin._id, deletedAt: null }).select('_id status').lean();
    const stats = await statsFor(req.admin._id, automations.map((a) => a._id), since);
    const total = emptyStats();
    for (const stat of stats.values()) for (const key of Object.keys(total)) total[key] += stat[key] || 0;
    res.json({
      success: true,
      data: {
        days,
        automations: {
          total: automations.length,
          active: automations.filter((a) => a.status === 'active').length,
          paused: automations.filter((a) => a.status === 'paused').length,
          draft: automations.filter((a) => a.status === 'draft').length
        },
        messages: total,
        deliveryRate: total.totalSent ? Math.round((total.totalDelivered / total.totalSent) * 1000) / 10 : 0,
        readRate: total.totalSent ? Math.round((total.read / total.totalSent) * 1000) / 10 : 0
      }
    });
  } catch (error) {
    console.error('Automation summary failed:', error);
    fail(res, 500, 'Could not load the automation summary.');
  }
};

exports.createAutomation = async (req, res) => {
  try {
    const { value, errors } = sanitizeAutomationInput(req.body || {});
    if (errors.length) return fail(res, 400, errors[0], { errors });
    const automation = await Automation.create({ ...value, adminId: req.admin._id, status: 'draft' });
    res.status(201).json({ success: true, data: automation });
  } catch (error) {
    console.error('Create automation failed:', error);
    fail(res, 500, 'Could not create the automation.');
  }
};

/**
 * Which value goes in each {{n}} of the store's ready-made templates, in the
 * same order the old fixed messages use (see ecommerceTemplateService).
 */
function presetVariableDefaults(mappedEvent, subject) {
  const name = { source: 'customer_first_name', fallback: 'there' };
  if (mappedEvent === 'order_shipped') {
    return [name, { source: 'order_number' }, { source: 'carrier', fallback: 'our courier partner' }, { source: 'tracking_number', fallback: 'N/A' }];
  }
  if (subject === 'cart') return [name, { source: 'checkout_url' }, { source: 'order_total' }, { source: 'store_name' }];
  return [name, { source: 'order_number' }, { source: 'order_total' }, { source: 'store_name' }];
}
exports.presetVariableDefaults = presetVariableDefaults;

exports.createFromPreset = async (req, res) => {
  try {
    const preset = PRESET_MAP.get(String(req.body?.presetKey || ''));
    if (!preset) return fail(res, 400, 'Choose a valid preset.');

    // Use the merchant's approved template already mapped to this event, if any.
    const mapped = await Template.find({
      adminId: req.admin._id,
      status: 'APPROVED',
      mappedEvent: { $in: preset.steps.map((s) => s.mappedEvent).filter(Boolean) }
    }).lean();
    const subject = TRIGGER_MAP.get(preset.trigger.event).subject;
    const steps = preset.steps.map((step) => {
      const template = mapped.find((t) => t.mappedEvent === step.mappedEvent);
      const count = template ? countBodyVariables(template) : 0;
      const defaults = presetVariableDefaults(step.mappedEvent, subject);
      const variables = Array.from({ length: count }, (_, i) => ({
        slot: String(i + 1),
        source: defaults[i]?.source || 'static_text',
        fallback: defaults[i]?.fallback || ''
      }));
      return {
        delayMinutes: step.delayMinutes,
        templateId: template?._id || null,
        templateName: template?.name || '',
        templateLanguage: template?.language || 'en_US',
        templateCategory: template?.category || '',
        variables,
        buttonActions: step.buttonActions || []
      };
    });

    const automation = await Automation.create({
      adminId: req.admin._id,
      name: String(req.body?.name || preset.name).trim().slice(0, 120) || preset.name,
      description: preset.description,
      presetKey: preset.key,
      status: 'draft',
      trigger: preset.trigger,
      conditions: preset.conditions,
      steps,
      rules: {
        stopOnOrder: preset.rules?.stopOnOrder ?? true,
        frequencyCapDays: preset.rules?.frequencyCapDays || 0,
        minCartValue: 0,
        quietHours: {
          enabled: Boolean(preset.rules?.quietHours?.enabled),
          start: preset.rules?.quietHours?.start || '21:00',
          end: preset.rules?.quietHours?.end || '09:00',
          timezone: req.admin.timezone && req.admin.timezone !== 'UTC' ? req.admin.timezone : 'Asia/Kolkata'
        }
      }
    });
    res.status(201).json({ success: true, data: automation });
  } catch (error) {
    console.error('Create automation from preset failed:', error);
    fail(res, 500, 'Could not create the automation.');
  }
};

exports.getAutomation = async (req, res) => {
  try {
    const automation = await findOwned(req);
    if (!automation) return fail(res, 404, 'Automation not found.');
    const stats = await statsFor(req.admin._id, [automation._id]);
    res.json({ success: true, data: { ...automation.toObject(), stats: stats.get(String(automation._id)) || emptyStats() } });
  } catch (error) {
    console.error('Get automation failed:', error);
    fail(res, 500, 'Could not load the automation.');
  }
};

exports.updateAutomation = async (req, res) => {
  try {
    const automation = await findOwned(req);
    if (!automation) return fail(res, 404, 'Automation not found.');
    // Conditions, variables and steps are checked against the trigger, so send the current one along.
    const body = { ...(req.body || {}) };
    if (body.trigger === undefined && (body.conditions !== undefined || body.steps !== undefined)) {
      body.trigger = automation.trigger.toObject ? automation.trigger.toObject() : automation.trigger;
    }
    const { value, errors } = sanitizeAutomationInput(body, { partial: true });
    if (errors.length) return fail(res, 400, errors[0], { errors });

    if (automation.status === 'active') {
      const next = { ...automation.toObject(), ...value };
      const templates = await templatesForSteps(req.admin, next.steps);
      const check = validateForActivation(next, templates, { whatsappConnected: Boolean(getDefaultSendingWhatsappCredentials(req.admin)) });
      if (!check.valid) return fail(res, 400, check.errors[0], { errors: check.errors });
    }

    automation.set(value);
    await automation.save();
    res.json({ success: true, data: automation });
  } catch (error) {
    console.error('Update automation failed:', error);
    fail(res, 500, 'Could not save the automation.');
  }
};

exports.activateAutomation = async (req, res) => {
  try {
    const automation = await findOwned(req);
    if (!automation) return fail(res, 404, 'Automation not found.');
    const templates = await templatesForSteps(req.admin, automation.steps);
    const check = validateForActivation(automation.toObject(), templates, {
      whatsappConnected: Boolean(getDefaultSendingWhatsappCredentials(req.admin))
    });
    if (!check.valid) return fail(res, 400, check.errors[0], { errors: check.errors });

    // Keep the template category on each step for reporting.
    automation.steps.forEach((step) => {
      const template = templates.get(`${step.templateName}|${step.templateLanguage}`);
      if (template) {
        step.templateId = template._id;
        step.templateCategory = template.category;
      }
    });
    automation.status = 'active';
    automation.activatedAt = new Date();
    await automation.save();
    res.json({ success: true, data: automation });
  } catch (error) {
    console.error('Activate automation failed:', error);
    fail(res, 500, 'Could not turn on the automation.');
  }
};

exports.pauseAutomation = async (req, res) => {
  try {
    const automation = await findOwned(req);
    if (!automation) return fail(res, 404, 'Automation not found.');
    automation.status = 'paused';
    await automation.save();
    const stopped = await AutomationRun.updateMany(
      { automationId: automation._id, status: 'scheduled' },
      { $set: { status: 'stopped', stopReason: 'automation_paused', nextRunAt: null } }
    );
    res.json({ success: true, data: automation, stoppedRuns: stopped.modifiedCount || 0 });
  } catch (error) {
    console.error('Pause automation failed:', error);
    fail(res, 500, 'Could not pause the automation.');
  }
};

exports.deleteAutomation = async (req, res) => {
  try {
    const automation = await findOwned(req);
    if (!automation) return fail(res, 404, 'Automation not found.');
    automation.status = 'paused';
    automation.deletedAt = new Date();
    await automation.save();
    await AutomationRun.updateMany(
      { automationId: automation._id, status: 'scheduled' },
      { $set: { status: 'stopped', stopReason: 'automation_deleted', nextRunAt: null } }
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Delete automation failed:', error);
    fail(res, 500, 'Could not delete the automation.');
  }
};

/** Sample data for previews: the merchant's latest order/cart, else made-up sample values. */
async function sampleData(admin, subjectType) {
  const doc = subjectType === 'cart'
    ? await AbandonedCart.findOne({ admin: admin._id }).sort({ createdAt: -1 }).lean()
    : await Order.findOne({ admin: admin._id }).sort({ createdAt: -1 }).lean();
  if (doc) return { data: buildSubjectData(subjectType, doc, {}, admin), source: subjectType === 'cart' ? 'latest_cart' : 'latest_order' };

  const sample = Object.fromEntries(VARIABLE_SOURCES.map((v) => [v.key, v.sample]));
  return {
    source: 'sample',
    data: buildSubjectData(subjectType, {
      customerName: sample.customer_name,
      customerPhone: '919800000000',
      externalOrderNumber: sample.order_number,
      totalAmount: 1499,
      items: [{ productName: 'Cotton Kurta', quantity: 1 }],
      status: 'shipped',
      trackingNumber: sample.tracking_number,
      shippingAddress: { city: sample.shipping_city },
      checkoutUrl: sample.checkout_url
    }, { paymentMethod: sample.payment_method, trackingUrl: sample.tracking_url }, admin)
  };
}

function fillBody(template, parameters) {
  const body = (template?.components || []).find((c) => String(c.type).toUpperCase() === 'BODY');
  return String(body?.text || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => parameters[Number(n) - 1] || m);
}

exports.previewAutomation = async (req, res) => {
  try {
    const automation = await findOwned(req);
    if (!automation) return fail(res, 404, 'Automation not found.');
    const subjectType = TRIGGER_MAP.get(automation.trigger.event)?.subject || 'order';
    const { data, source } = await sampleData(req.admin, subjectType);
    const templates = await templatesForSteps(req.admin, automation.steps);
    const steps = automation.steps.map((step, index) => {
      const template = templates.get(`${step.templateName}|${step.templateLanguage}`);
      const { parameters, missing } = resolveVariables(step.variables, data);
      return {
        index,
        delayMinutes: step.delayMinutes,
        templateName: step.templateName,
        templateFound: Boolean(template),
        parameters,
        missing,
        body: template ? fillBody(template, parameters) : ''
      };
    });
    res.json({
      success: true,
      data: { source, conditionsMet: evaluateConditions(automation.conditions, data).passed, steps }
    });
  } catch (error) {
    console.error('Preview automation failed:', error);
    fail(res, 500, 'Could not build the preview.');
  }
};

/**
 * Sends one step to a phone number the merchant types in, using sample
 * data. Works for drafts too; it does not need the engine switch.
 */
exports.sendTest = async (req, res) => {
  try {
    const automation = await findOwned(req);
    if (!automation) return fail(res, 404, 'Automation not found.');
    const phone = normalisePhone(req.body?.phone);
    if (!phone) return fail(res, 400, 'Enter a valid WhatsApp number with country code.');
    const stepIndex = Math.max(0, Number(req.body?.stepIndex) || 0);
    const step = automation.steps[stepIndex];
    if (!step || !step.templateName) return fail(res, 400, 'This message has no template yet.');

    const templates = await templatesForSteps(req.admin, [step]);
    const template = templates.get(`${step.templateName}|${step.templateLanguage}`);
    if (!template || template.status !== 'APPROVED') return fail(res, 400, 'Choose an approved template before sending a test.');

    const subjectType = TRIGGER_MAP.get(automation.trigger.event)?.subject || 'order';
    const { data } = await sampleData(req.admin, subjectType);
    const result = await engine.sendStep({
      admin: req.admin, automation, step, stepIndex, phone, data, isTest: true
    });
    if (!result.success) {
      const message = result.reason === 'whatsapp_not_connected'
        ? 'Connect WhatsApp before sending a test.'
        : result.reason.startsWith('missing_variables')
          ? 'Some variables have no value. Add a fallback and try again.'
          : `WhatsApp did not accept the message: ${result.reason}`;
      return fail(res, 400, message, { reason: result.reason });
    }
    res.json({ success: true, data: { messageId: result.messageId } });
  } catch (error) {
    console.error('Send test automation failed:', error);
    fail(res, 500, 'Could not send the test message.');
  }
};

exports.getReport = async (req, res) => {
  try {
    const automation = await findOwned(req);
    if (!automation) return fail(res, 404, 'Automation not found.');
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const [stats, byStep, runs, daily] = await Promise.all([
      statsFor(req.admin._id, [automation._id], since),
      AutomationMessage.aggregate([
        { $match: { automationId: automation._id, isTest: { $ne: true }, createdAt: { $gte: since } } },
        { $group: { _id: { step: '$stepIndex', status: '$status' }, count: { $sum: 1 } } }
      ]),
      AutomationRun.aggregate([
        { $match: { automationId: automation._id, createdAt: { $gte: since } } },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      AutomationMessage.aggregate([
        { $match: { automationId: automation._id, isTest: { $ne: true }, createdAt: { $gte: since }, status: { $in: ['sent', 'delivered', 'read'] } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, sent: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ])
    ]);

    const steps = automation.steps.map((step, index) => {
      const row = { index, templateName: step.templateName, sent: 0, delivered: 0, read: 0, failed: 0, skipped: 0 };
      byStep.filter((b) => b._id.step === index).forEach((b) => { row[b._id.status] = b.count; });
      return row;
    });

    res.json({
      success: true,
      data: {
        days,
        totals: stats.get(String(automation._id)) || emptyStats(),
        runs: Object.fromEntries(runs.map((r) => [r._id, r.count])),
        steps,
        daily: daily.map((d) => ({ date: d._id, sent: d.sent }))
      }
    });
  } catch (error) {
    console.error('Automation report failed:', error);
    fail(res, 500, 'Could not load the report.');
  }
};

exports.getMessages = async (req, res) => {
  try {
    const automation = await findOwned(req);
    if (!automation) return fail(res, 404, 'Automation not found.');
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const query = { automationId: automation._id, adminId: req.admin._id };
    if (req.query.status && STAT_STATUSES.includes(req.query.status)) query.status = req.query.status;
    if (req.query.includeTests !== 'true') query.isTest = { $ne: true };
    const [messages, total] = await Promise.all([
      AutomationMessage.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AutomationMessage.countDocuments(query)
    ]);
    res.json({ success: true, data: messages, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error('Automation messages failed:', error);
    fail(res, 500, 'Could not load messages.');
  }
};
