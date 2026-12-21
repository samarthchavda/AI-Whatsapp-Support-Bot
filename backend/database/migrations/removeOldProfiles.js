/**
 * Removes the permission profiles of the deleted plans and sets up one per current plan.
 *
 *   node database/migrations/removeOldProfiles.js           # dry run: prints what would change
 *   node database/migrations/removeOldProfiles.js --apply   # writes the changes
 *
 * Only the old built-in profiles are deleted, and only when no plan and no merchant uses
 * them. Profiles a Super Admin created are never touched. Safe to run again.
 */
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const PermissionProfile = require('../../models/PermissionProfile');
const PricingPlan = require('../../models/PricingPlan');
const Admin = require('../../models/Admin');
const { DEFAULT_PROFILES_META, seedProfiles } = require('../seeders/seedPermissionProfiles');

const OLD_KEYS = [
  'starter', 'scale', 'crm_connect', 'crm_automation', 'crm_enterprise',
  'api_starter', 'api_growth', 'api_enterprise', 'custom_automation'
];

async function run({ apply = process.argv.includes('--apply'), log = console.log } = {}) {
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
  }
  log(apply ? '== Removing old profiles ==' : '== Dry run (add --apply to write) ==');

  const kept = [];
  let deleted = 0;
  for (const profile of await PermissionProfile.find({ key: { $in: OLD_KEYS } })) {
    const plans = await PricingPlan.countDocuments({ permissionProfile: profile.key });
    const merchants = await Admin.countDocuments({ customPermissionProfile: profile.key });
    if (plans || merchants) {
      kept.push(profile.key);
      log(`[profile] KEEP ${profile.key}: used by ${plans} plan(s) and ${merchants} merchant(s)`);
      continue;
    }
    log(`[profile] delete ${profile.key} (${profile.name})`);
    if (apply) await PermissionProfile.deleteOne({ _id: profile._id });
    deleted++;
  }

  const seeded = await seedProfiles(!apply);

  // The old Growth profile opened more pages than the Growth plan has now
  const growth = DEFAULT_PROFILES_META.find((p) => p.key === 'growth');
  const current = await PermissionProfile.findOne({ key: 'growth' });
  const samePages = current && [...current.pages].sort().join() === [...growth.pages].sort().join();
  if (current && !samePages) {
    log(`[profile] growth: pages ${current.pages.length} -> ${growth.pages.length} (same as the Growth plan)`);
    if (apply) {
      current.set({ name: growth.name, description: growth.description, pages: growth.pages, permissions: growth.permissions, features: growth.features });
      await current.save();
    }
  }

  log(`== Done. deleted: ${deleted} | created: ${seeded.created}${kept.length ? ` | kept (in use): ${kept.join(', ')}` : ''} ==`);
  return { deleted, created: seeded.created, kept };
}

if (require.main === module) {
  run()
    .then(() => mongoose.disconnect())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Removing old profiles failed:', err.message);
      process.exit(1);
    });
}

module.exports = { run, OLD_KEYS };
