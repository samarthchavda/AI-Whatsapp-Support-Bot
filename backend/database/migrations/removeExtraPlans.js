/**
 * Keeps only the three Kwickbot plans (Free Trial, Growth, Premium) and deletes the rest.
 *
 *   node database/migrations/removeExtraPlans.js           # dry run: prints what would change
 *   node database/migrations/removeExtraPlans.js --apply   # writes the changes
 *
 * 1. Merchants on Scale (or "enterprise") move to Premium and keep the price they pay.
 * 2. Super Admin accounts get the Premium label (they are never limited by a plan).
 * 3. Every plan record other than the three is deleted, but only when no account
 *    is still on it by name or by plan link. A plan that still has accounts is kept
 *    and reported, so nobody is left without a plan.
 */
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const PricingPlan = require('../../models/PricingPlan');
const Admin = require('../../models/Admin');

const KEEP = ['free_trial', 'growth', 'premium'];
const TO_PREMIUM = ['scale', 'enterprise'];

async function run({ apply = process.argv.includes('--apply'), quiet = false } = {}) {
  const log = quiet ? () => {} : (line) => console.log(line);
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
  }
  log(apply ? '== Removing extra plans ==' : '== Dry run (add --apply to write) ==');

  const premium = await PricingPlan.findOne({ name: 'premium' });
  if (!premium) throw new Error('Premium plan record is missing; run setupStandardPlans.js first.');

  // 1. Merchants on Scale -> Premium, same price
  const scaleMerchants = await Admin.find({ role: { $ne: 'super_admin' }, subscriptionPlan: { $in: TO_PREMIUM } })
    .select('_id businessName email subscriptionPlan monthlyPrice');
  for (const a of scaleMerchants) {
    log(`[account] ${a.businessName || a.email}: ${a.subscriptionPlan} -> premium (keeps price ₹${a.monthlyPrice ?? 'n/a'})`);
    if (apply) {
      await Admin.updateOne({ _id: a._id }, { $set: { subscriptionPlan: 'premium', pricingPlanId: premium._id, allowedPages: premium.allowedPages } });
    }
  }

  // 2. Super Admins -> Premium label
  const superAdmins = await Admin.find({ role: 'super_admin', subscriptionPlan: { $nin: KEEP } }).select('_id email subscriptionPlan');
  for (const a of superAdmins) {
    log(`[super admin] ${a.email}: ${a.subscriptionPlan} -> premium (label only)`);
    if (apply) await Admin.updateOne({ _id: a._id }, { $set: { subscriptionPlan: 'premium', pricingPlanId: premium._id } });
  }

  // 3. Delete every other plan record that no account uses any more
  const extra = await PricingPlan.find({ name: { $nin: KEEP } });
  const kept = [];
  let deleted = 0;
  for (const plan of extra) {
    const users = await Admin.find({ $or: [{ subscriptionPlan: plan.name }, { pricingPlanId: plan._id }] }).select('_id businessName email subscriptionPlan pricingPlanId');
    // In a dry run, accounts that step 1 or 2 would move do not count.
    const stillOn = users.filter((u) => apply || !(
      [...scaleMerchants, ...superAdmins].some((m) => String(m._id) === String(u._id))
    ));
    if (stillOn.length) {
      kept.push(plan.name);
      log(`[plan] KEEP ${plan.name}: still used by ${stillOn.map((u) => u.businessName || u.email).join(', ')}`);
      continue;
    }
    log(`[plan] delete ${plan.name} (${plan.displayName})`);
    if (apply) await PricingPlan.deleteOne({ _id: plan._id });
    deleted++;
  }

  const summary = `moved to Premium: ${scaleMerchants.length} | super admins relabelled: ${superAdmins.length} | plans deleted: ${deleted}${kept.length ? ` | kept (in use): ${kept.join(', ')}` : ''}`;
  log(`== Done. ${summary} ==`);
  return { apply, moved: scaleMerchants.length, deleted, kept };
}

if (require.main === module) {
  run()
    .then(() => mongoose.disconnect())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Removing extra plans failed:', err.message);
      process.exit(1);
    });
}

module.exports = { run };
