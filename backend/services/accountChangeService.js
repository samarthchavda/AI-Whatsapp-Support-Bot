// Records who changed a merchant's plan, price or status, with old and new
// values, in the existing audit log. Also reads that history back, and flags
// accounts that are active without a payment.
const AuditLog = require('../models/AuditLog');
const { logAction } = require('./auditLogService');

const TRACKED_FIELDS = [
  'subscriptionPlan',
  'subscriptionStatus',
  'monthlyPrice',
  'billingCycle',
  'customDiscount',
  'geminiTokensLimit',
  'subscriptionEndDate',
  'isActive',
  'isTestAccount'
];

const CHANGE_ACTIONS = [
  'account_plan_changed',
  'account_status_changed',
  'account_discount_changed',
  'account_payment_applied',
  'account_test_flag_changed',
  'account_trial_followup_sent'
];

// Entries the audit middleware wrote before old values were recorded
const OLDER_ACTIONS = ['update_users_subscription', 'create_users_toggle_status', 'create_users_apply_discount'];

const plain = (value) => (value instanceof Date ? value.toISOString() : (value ?? null));

function accountSnapshot(user) {
  return Object.fromEntries(TRACKED_FIELDS.map((field) => [field, plain(user?.[field])]));
}

function diffSnapshots(before, after) {
  return TRACKED_FIELDS
    .filter((field) => before[field] !== after[field])
    .map((field) => ({ field, from: before[field], to: after[field] }));
}

// Call after save(). With nothing changed, the audit middleware still writes its usual entry.
async function recordAccountChange({ req, actor, user, before, action, extra = {} }) {
  const changes = diffSnapshots(before, accountSnapshot(user));
  if (changes.length === 0) return null;
  return logAction({
    action,
    actor: actor || req?.admin,
    target: String(user._id),
    details: { merchant: user.businessName || user.email || null, changes, ...extra },
    req
  });
}

function olderEntryChanges(log) {
  const payload = log.details?.payload || {};
  return ['subscriptionPlan', 'subscriptionStatus', 'monthlyPrice', 'customDiscount']
    .filter((field) => payload[field] !== undefined)
    .map((field) => ({ field, to: payload[field] }));
}

async function getAccountHistory(userId, limit = 50) {
  const logs = await AuditLog.find({
    target: String(userId),
    action: { $in: [...CHANGE_ACTIONS, ...OLDER_ACTIONS] }
  }).sort({ createdAt: -1 }).limit(limit).lean();

  return logs.map((log) => ({
    _id: log._id,
    action: log.action,
    actorEmail: log.actorEmail,
    createdAt: log.createdAt,
    invoiceNumber: log.details?.invoiceNumber || null,
    oldValuesRecorded: CHANGE_ACTIONS.includes(log.action),
    changes: CHANGE_ACTIONS.includes(log.action) ? (log.details?.changes || []) : olderEntryChanges(log)
  }));
}

// Only merchants with an active subscription get flags. `paid` is the total of their paid invoices.
function billingFlags(user, { paid = 0, plan = null } = {}) {
  const active = user.role !== 'super_admin' && !user.isTestAccount && user.subscriptionStatus === 'active';
  if (!active) return { activeWithoutPayment: false, customPrice: false, listPrice: null };

  const listPrice = plan
    ? (user.billingCycle === 'yearly' && plan.yearlyPrice ? plan.yearlyPrice : plan.monthlyPrice)
    : null;
  // Yearly accounts store either the yearly price or its monthly share
  const listPrices = [listPrice, user.billingCycle === 'yearly' && listPrice ? Math.round((listPrice / 12) * 100) / 100 : null]
    .filter((price) => price !== null && price !== undefined).map(Number);
  return {
    activeWithoutPayment: !(paid > 0),
    customPrice: listPrices.length > 0 && !listPrices.includes(Number(user.monthlyPrice || 0)),
    listPrice: listPrice ?? null
  };
}

module.exports = { accountSnapshot, diffSnapshots, recordAccountChange, getAccountHistory, billingFlags };
