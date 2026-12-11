/**
 * One-off migration to the three public plans: Free Trial, Growth and Premium.
 *
 *   node database/migrations/setupStandardPlans.js           # dry run: prints what would change
 *   node database/migrations/setupStandardPlans.js --apply   # writes the changes
 *
 * What it does:
 * 1. Writes the Free Trial, Growth and Premium plan records from config/standardPlans.js
 *    (creates Premium; updates the existing Free Trial and Growth records in place).
 * 2. Takes the legacy Starter plan off the pricing page. It stays active, so nothing
 *    breaks for an account that is still on it.
 * 3. Makes sign-ups start on Free Trial with AI, store connect and knowledge base on.
 * 4. Moves accounts so nobody loses a feature:
 *    - old Growth (and "professional") accounts -> Premium, keeping the price they pay
 *    - Starter accounts on a paid subscription  -> Growth, keeping the price they pay
 *    - Starter accounts still on a trial        -> Free Trial, keeping their trial dates
 *    Pages an account already had stay allowed.
 *
 * Safe to run again: plans are only rewritten while their configurationVersion is
 * below the standard version, and accounts are moved only once (a GlobalSettings flag
 * records it).
 */
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const PricingPlan = require('../../models/PricingPlan');
const Admin = require('../../models/Admin');
const GlobalSettings = require('../../models/GlobalSettings');
const { STANDARD_PLANS, STANDARD_TRIAL_POLICY, PLAN_VERSION } = require('../../config/standardPlans');
const { TRIAL_POLICY_KEY } = require('../../services/selfServePreview');

const PLAN_FIELDS = [
  'slug', 'displayName', 'shortDescription', 'detailedDescription', 'category', 'currency',
  'monthlyPrice', 'yearlyPrice', 'setupFee', 'connectorMaintenanceFee', 'customPricing',
  'contactSales', 'trialEnabled', 'trialDays', 'badge', 'displayOrder', 'isPopular',
  'isActive', 'isPublished', 'allowedBillingCycles', 'permissionProfile', 'allowedPages',
  'supportLevel', 'configurationVersion'
];

function union(a, b) {
  return [...new Set([...(a || []), ...(b || [])])];
}

async function upsertPlans({ apply, log }) {
  const records = {};
  for (const def of STANDARD_PLANS) {
    let plan = await PricingPlan.findOne({ name: def.name });
    if (!plan) {
      log(`[plan] create ${def.name} (${def.displayName}) at ₹${def.monthlyPrice}`);
      if (apply) plan = await PricingPlan.create(def);
    } else if ((plan.configurationVersion || 0) < PLAN_VERSION) {
      log(`[plan] update ${def.name}: "${plan.displayName}" ₹${plan.monthlyPrice} -> "${def.displayName}" ₹${def.monthlyPrice}`);
      if (apply) {
        for (const field of PLAN_FIELDS) plan.set(field, def[field]);
        // Replace features and limits whole, so no old key keeps an old value.
        plan.set('features', def.features);
        plan.set('usageLimits', def.usageLimits);
        plan.markModified('features');
        plan.markModified('usageLimits');
        await plan.save();
      }
    } else {
      log(`[plan] ${def.name} already up to date`);
    }
    records[def.name] = plan;
  }

  const starter = await PricingPlan.findOne({ name: 'starter' });
  if (starter && starter.isPublished) {
    log('[plan] take legacy starter off the pricing page (it stays active)');
    if (apply) {
      starter.isPublished = false;
      await starter.save();
    }
  }
  return records;
}

async function applyTrialPolicy({ apply, log }) {
  const doc = await GlobalSettings.findOne({ key: TRIAL_POLICY_KEY });
  const current = doc && typeof doc.value === 'object' ? doc.value : {};
  const next = { ...current, ...STANDARD_TRIAL_POLICY };
  log(`[trial] sign-ups start on ${next.defaultPlan} for ${next.trialDays} days (AI, store connect and knowledge base on, preview mode off)`);
  if (apply) {
    await GlobalSettings.findOneAndUpdate(
      { key: TRIAL_POLICY_KEY },
      { $set: { value: next } },
      { upsert: true, new: true }
    );
    require('../../services/selfServePreview').invalidateTrialPolicyCache();
  }
}

// Set once the accounts have been moved, so a second run never moves the new
// Growth accounts (old Starter) on to Premium.
const ACCOUNTS_MOVED_KEY = 'standard_plans_v3_accounts_moved';

async function moveAccounts({ apply, log, plans }) {
  const done = await GlobalSettings.findOne({ key: ACCOUNTS_MOVED_KEY });
  if (done && done.value) {
    log(`[account] accounts were already moved on ${new Date(done.value).toISOString()}; nothing to do`);
    return ['accounts already moved'];
  }
  const moves = [
    { label: 'Growth -> Premium', filter: { subscriptionPlan: { $in: ['growth', 'professional', 'pro'] } }, to: 'premium' },
    { label: 'Starter (paid) -> Growth', filter: { subscriptionPlan: { $in: ['starter', 'basic'] }, subscriptionStatus: { $ne: 'trial' } }, to: 'growth' },
    { label: 'Starter (trial) -> Free Trial', filter: { subscriptionPlan: { $in: ['starter', 'basic'] }, subscriptionStatus: 'trial' }, to: 'free_trial' }
  ];

  const summary = [];
  // Read every group before moving anyone, so an account moved into "growth"
  // by the second rule is never picked up again by the first rule.
  const groups = [];
  for (const move of moves) {
    const admins = await Admin.find({ ...move.filter, role: { $ne: 'super_admin' } })
      .select('_id subscriptionPlan subscriptionStatus monthlyPrice allowedPages pricingPlanId');
    groups.push({ move, admins });
  }

  for (const { move, admins } of groups) {
    const target = plans[move.to] || await PricingPlan.findOne({ name: move.to });
    summary.push(`${move.label}: ${admins.length}`);
    for (const admin of admins) {
      log(`[account] ${admin._id} ${admin.subscriptionPlan}/${admin.subscriptionStatus} -> ${move.to} (keeps price ₹${admin.monthlyPrice ?? 'n/a'})`);
      if (!apply) continue;
      const update = {
        subscriptionPlan: move.to,
        allowedPages: union(admin.allowedPages, target ? target.allowedPages : [])
      };
      if (target) update.pricingPlanId = target._id;
      if (move.to === 'free_trial') update.selfSignupTrial = false;
      await Admin.updateOne({ _id: admin._id }, { $set: update });
    }
  }
  if (apply) {
    await GlobalSettings.findOneAndUpdate(
      { key: ACCOUNTS_MOVED_KEY },
      { $set: { value: new Date().toISOString() } },
      { upsert: true }
    );
  }
  return summary;
}

async function run({ apply = process.argv.includes('--apply'), quiet = false } = {}) {
  const log = quiet ? () => {} : (line) => console.log(line);
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
  }
  log(apply ? '== Applying standard plans ==' : '== Dry run (add --apply to write) ==');
  const plans = await upsertPlans({ apply, log });
  await applyTrialPolicy({ apply, log });
  const summary = await moveAccounts({ apply, log, plans });
  log(`== Done. ${summary.join(' | ')} ==`);
  return { apply, summary };
}

if (require.main === module) {
  run()
    .then(() => mongoose.disconnect())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Standard plan migration failed:', err);
      process.exit(1);
    });
}

module.exports = { run };
