/**
 * Automation engine: turns store events into scheduled runs, and sends each
 * due step. The global switch or an explicit test-merchant allowlist enables
 * the engine; the merchant's plan must also allow `whatsappAutomations`.
 */
const mongoose = require('mongoose');
const Automation = require('../../models/Automation');
const AutomationRun = require('../../models/AutomationRun');
const AutomationMessage = require('../../models/AutomationMessage');
const Admin = require('../../models/Admin');
const Order = require('../../models/Order');
const AbandonedCart = require('../../models/AbandonedCart');
const Template = require('../../models/Template');
const whatsappCloudAPI = require('../whatsappCloudAPI');
const { isFeatureEnabled } = require('../featureFlagService');
const { getDefaultSendingWhatsappCredentials } = require('../whatsappConnectionLimit');
const { TRIGGER_MAP } = require('./catalog');
const {
  buildSubjectData,
  evaluateConditions,
  resolveVariables,
  quietHoursEnd,
  pickPhone,
  phoneKey
} = require('./rules');

const ENGINE_FLAG = 'automationEngineEnabled';
const PLAN_FEATURE = 'whatsappAutomations';
const STALE_LOCK_MS = 10 * 60 * 1000;
// Events older than this never start automations (protects against store
// syncs back-filling old orders and messaging customers about them).
const MAX_EVENT_AGE_MS = 24 * 60 * 60 * 1000;

function testMerchantIds() {
  return String(process.env.AUTOMATION_TEST_MERCHANT_IDS || '').split(',')
    .map((id) => id.trim()).filter((id) => mongoose.Types.ObjectId.isValid(id));
}

async function engineEnabledFor(adminId) {
  if (await isFeatureEnabled(ENGINE_FLAG)) return true;
  return Boolean(adminId && testMerchantIds().includes(String(adminId)));
}

function planAllows(admin) {
  if (!admin) return false;
  if (admin.role === 'super_admin') return true;
  const subscriptionService = require('../subscriptionService');
  if (!subscriptionService.validateSubscriptionStatus(admin).valid) return false;
  return subscriptionService.isFeatureAllowed(admin.subscriptionPlan, PLAN_FEATURE);
}

async function loadSubject(subjectType, subjectId) {
  if (!subjectId) return null;
  if (subjectType === 'order') return Order.findById(subjectId).lean();
  if (subjectType === 'cart') return AbandonedCart.findById(subjectId).lean();
  return null;
}

const addMinutes = (date, minutes) => new Date(date.getTime() + (Number(minutes) || 0) * 60000);

/**
 * Starts matching automations for one store event.
 * event: { adminId, event, subjectType: 'order'|'cart', subjectId, externalId,
 *          platform, context, doc } (doc is optional; loaded when missing)
 * Returns one result per active automation: started / skipped (with reason).
 */
async function handleEvent(event = {}, { now = new Date() } = {}) {
  if (!(await engineEnabledFor(event.adminId))) return { started: 0, results: [], reason: 'engine_off' };
  const trigger = TRIGGER_MAP.get(event.event);
  if (!trigger || !event.adminId) return { started: 0, results: [], reason: 'invalid_event' };
  const occurredAt = event.occurredAt ? new Date(event.occurredAt) : now;
  if (Number.isNaN(occurredAt.getTime()) || now.getTime() - occurredAt.getTime() > MAX_EVENT_AGE_MS) {
    return { started: 0, results: [], reason: 'event_too_old' };
  }

  const admin = await Admin.findById(event.adminId).lean();
  if (!planAllows(admin)) return { started: 0, results: [], reason: 'plan_not_allowed' };

  const platform = event.platform || 'any';
  const automations = await Automation.find({
    adminId: event.adminId,
    'trigger.event': event.event,
    status: 'active',
    deletedAt: null
  }).lean();
  const matching = automations.filter((a) => !a.trigger?.platform || a.trigger.platform === 'any' || a.trigger.platform === platform);
  if (!matching.length) return { started: 0, results: [], reason: 'no_automations' };

  const subjectType = trigger.subject;
  const doc = event.doc || (await loadSubject(subjectType, event.subjectId));
  const data = buildSubjectData(subjectType, doc || {}, event.context, admin);
  const subjectKey = String(event.subjectId || event.externalId || '');
  const results = [];

  for (const automation of matching) {
    const result = { automationId: automation._id, name: automation.name };
    results.push(result);

    if (!automation.steps?.length) { result.skipped = 'no_steps'; continue; }
    // Only events that happened after the automation was switched on.
    if (automation.activatedAt && occurredAt < new Date(automation.activatedAt)) { result.skipped = 'before_activation'; continue; }
    if (!subjectKey) { result.skipped = 'missing_subject'; continue; }

    const { passed } = evaluateConditions(automation.conditions, data);
    if (!passed) { result.skipped = 'conditions_not_met'; continue; }

    const minValue = Number(automation.rules?.minCartValue) || 0;
    if (minValue > 0 && data.total < minValue) { result.skipped = 'below_min_value'; continue; }

    const phone = pickPhone(data, automation.phonePriority);
    if (!phone) { result.skipped = 'no_phone'; continue; }

    const capDays = Number(automation.rules?.frequencyCapDays) || 0;
    if (capDays > 0) {
      const recent = await AutomationRun.findOne({
        automationId: automation._id,
        phoneKey: phoneKey(phone),
        status: { $nin: ['skipped'] },
        createdAt: { $gte: addMinutes(now, -capDays * 24 * 60) }
      }).select('_id').lean();
      if (recent) { result.skipped = 'frequency_cap'; continue; }
    }

    try {
      const run = await AutomationRun.create({
        adminId: event.adminId,
        automationId: automation._id,
        triggerEvent: event.event,
        subject: { type: subjectType, id: event.subjectId || null, externalId: event.externalId || null },
        customerPhone: phone,
        phoneKey: phoneKey(phone),
        customerName: data.customerName,
        context: event.context || {},
        currentStep: 0,
        status: 'scheduled',
        nextRunAt: addMinutes(now, automation.steps[0].delayMinutes),
        idempotencyKey: `${automation._id}:${event.event}:${subjectKey}`
      });
      result.runId = run._id;
      result.started = true;
    } catch (error) {
      if (error && error.code === 11000) result.skipped = 'already_started';
      else {
        result.skipped = 'error';
        console.error(`❌ Automation ${automation._id} could not start:`, error.message);
      }
    }
  }

  return { started: results.filter((r) => r.started).length, results };
}

/**
 * Stops waiting runs for a customer when they place an order (for
 * automations with "stop when the customer orders" on).
 */
async function stopRunsForCustomer(adminId, phone, reason = 'customer_ordered') {
  const key = phoneKey(phone);
  if (!adminId || !key) return 0;
  const stoppable = await Automation.find({ adminId, 'rules.stopOnOrder': true }).select('_id').lean();
  if (!stoppable.length) return 0;
  const res = await AutomationRun.updateMany(
    { adminId, phoneKey: key, status: 'scheduled', automationId: { $in: stoppable.map((a) => a._id) } },
    { $set: { status: 'stopped', stopReason: reason, nextRunAt: null } }
  );
  return res.modifiedCount || 0;
}

async function finishRun(run, status, stopReason = null) {
  await AutomationRun.updateOne(
    { _id: run._id },
    { $set: { status, stopReason, nextRunAt: null, lockedAt: null } }
  );
  return { runId: run._id, status, stopReason };
}

async function logMessage(fields) {
  try {
    return await AutomationMessage.create(fields);
  } catch (error) {
    console.error('❌ Automation message log failed:', error.message);
    return null;
  }
}

/**
 * Sends one template message for a step. Always uses the merchant's own
 * WhatsApp number; never falls back to platform credentials.
 */
async function sendStep({ admin, automation, step, stepIndex, phone, data, runId = null, isTest = false }) {
  const base = {
    adminId: admin._id,
    automationId: automation._id,
    runId,
    stepIndex,
    isTest,
    customerPhone: phone,
    customerName: data.customerName,
    templateName: step.templateName,
    templateLanguage: step.templateLanguage
  };

  const credentials = getDefaultSendingWhatsappCredentials(admin);
  if (!credentials) {
    await logMessage({ ...base, status: 'skipped', reason: 'whatsapp_not_connected' });
    return { success: false, reason: 'whatsapp_not_connected' };
  }

  const approvedTemplate = credentials.businessAccountId && await Template.findOne({
    adminId: admin._id,
    businessAccountId: credentials.businessAccountId,
    name: step.templateName,
    language: step.templateLanguage || 'en_US',
    status: 'APPROVED'
  }).lean();
  if (!approvedTemplate?.metaTemplateId || /^meta_(existing|err|auto)_/.test(approvedTemplate.metaTemplateId)) {
    await logMessage({ ...base, status: 'skipped', reason: 'template_not_approved_in_sending_waba' });
    return { success: false, reason: 'template_not_approved_in_sending_waba' };
  }

  const { parameters, missing } = resolveVariables(step.variables, data);
  if (missing.length) {
    const reason = `missing_variables:${missing.join(',')}`;
    await logMessage({ ...base, parameters, status: 'skipped', reason });
    return { success: false, reason };
  }

  let result;
  try {
    result = await whatsappCloudAPI.sendTemplateMessage(
      phone,
      step.templateName,
      step.templateLanguage || 'en_US',
      parameters,
      credentials,
      step.headerMediaUrl || null
    );
  } catch (error) {
    result = { success: false, error: error.message };
  }

  const now = new Date();
  if (!result?.success) {
    const reason = String(result?.error || 'send_failed').slice(0, 500);
    await logMessage({ ...base, parameters, status: 'failed', reason, failedAt: now });
    return { success: false, reason };
  }

  const message = await logMessage({ ...base, parameters, status: 'sent', waMessageId: result.messageId || null, sentAt: now });
  return { success: true, messageId: result.messageId || null, logId: message?._id || null };
}

/** Sends the current step of one claimed run and schedules the next. */
async function processRun(run, { now = new Date() } = {}) {
  const automation = await Automation.findById(run.automationId).lean();
  if (!automation || automation.deletedAt) return finishRun(run, 'stopped', 'automation_deleted');
  if (automation.status !== 'active') return finishRun(run, 'stopped', 'automation_paused');

  const admin = await Admin.findById(run.adminId).lean();
  if (!planAllows(admin)) return finishRun(run, 'stopped', 'plan_not_allowed');

  const step = automation.steps?.[run.currentStep];
  if (!step) return finishRun(run, 'completed');
  if (!step.templateName) return finishRun(run, 'failed', 'no_template');

  const doc = await loadSubject(run.subject?.type, run.subject?.id);
  if (run.subject?.type === 'cart' && automation.rules?.stopOnOrder && doc?.status === 'recovered') {
    return finishRun(run, 'stopped', 'cart_recovered');
  }
  if (run.subject?.type === 'order' && run.triggerEvent !== 'order_cancelled' && doc?.status === 'cancelled') {
    return finishRun(run, 'stopped', 'order_cancelled');
  }

  const quietUntil = quietHoursEnd(now, automation.rules?.quietHours);
  if (quietUntil) {
    await AutomationRun.updateOne({ _id: run._id }, { $set: { status: 'scheduled', nextRunAt: quietUntil, lockedAt: null } });
    return { runId: run._id, status: 'scheduled', delayedUntil: quietUntil };
  }

  // Fall back to what was saved on the run if the order/cart was removed since.
  const context = { customerName: run.customerName, customerPhone: run.customerPhone, ...(run.context || {}) };
  const data = buildSubjectData(run.subject?.type, doc || {}, context, admin);
  const sent = await sendStep({
    admin, automation, step, stepIndex: run.currentStep, phone: run.customerPhone, data, runId: run._id
  });
  if (!sent.success) return finishRun(run, 'failed', sent.reason);

  const nextIndex = run.currentStep + 1;
  const nextStep = automation.steps[nextIndex];
  if (!nextStep) return finishRun(run, 'completed');

  await AutomationRun.updateOne(
    { _id: run._id },
    { $set: { status: 'scheduled', currentStep: nextIndex, nextRunAt: addMinutes(now, nextStep.delayMinutes), lockedAt: null } }
  );
  return { runId: run._id, status: 'scheduled', currentStep: nextIndex };
}

/**
 * Claims due runs one at a time (atomic, so two workers never send the same
 * step) and processes them. Runs stuck in "processing" are marked failed
 * rather than retried, so a crash never double-sends.
 */
async function processDueRuns({ now = new Date(), limit = 50 } = {}) {
  const globalEnabled = await isFeatureEnabled(ENGINE_FLAG);
  const allowedIds = globalEnabled ? [] : testMerchantIds();
  if (!globalEnabled && !allowedIds.length) return { processed: 0, reason: 'engine_off' };
  const adminFilter = globalEnabled ? {} : { adminId: { $in: allowedIds } };

  await AutomationRun.updateMany(
    { ...adminFilter, status: 'processing', lockedAt: { $lt: new Date(now.getTime() - STALE_LOCK_MS) } },
    { $set: { status: 'failed', stopReason: 'interrupted', nextRunAt: null, lockedAt: null } }
  );

  const results = [];
  for (let i = 0; i < limit; i += 1) {
    const run = await AutomationRun.findOneAndUpdate(
      { ...adminFilter, status: 'scheduled', nextRunAt: { $lte: now } },
      { $set: { status: 'processing', lockedAt: now } },
      { sort: { nextRunAt: 1 }, new: true }
    ).lean();
    if (!run) break;
    try {
      results.push(await processRun(run, { now }));
    } catch (error) {
      console.error(`❌ Automation run ${run._id} failed:`, error.message);
      results.push(await finishRun(run, 'failed', 'error'));
    }
  }
  return { processed: results.length, results };
}

let workerTask = null;
let ticking = false;

/** Runs processDueRuns every minute. Call only on the job worker (worker 0). */
function startAutomationWorker(cron) {
  if (workerTask) return workerTask;
  workerTask = cron.schedule('* * * * *', async () => {
    if (ticking) return;
    ticking = true;
    try {
      const { processed } = await processDueRuns();
      if (processed) console.log(`🤖 Automations: processed ${processed} run(s)`);
    } catch (error) {
      console.error('❌ Automation worker failed:', error.message);
    } finally {
      ticking = false;
    }
  });
  return workerTask;
}

module.exports = {
  ENGINE_FLAG,
  PLAN_FEATURE,
  engineEnabledFor,
  planAllows,
  handleEvent,
  stopRunsForCustomer,
  sendStep,
  processRun,
  processDueRuns,
  startAutomationWorker
};
