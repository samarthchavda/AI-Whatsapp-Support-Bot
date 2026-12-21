const mongoose = require('mongoose');
const PermissionProfile = require('../../models/PermissionProfile');
const { PERMISSION_PROFILES } = require('../../constants/permissionProfiles');
const { STANDARD_PLANS } = require('../../config/standardPlans');
require('dotenv').config({ path: require('path').resolve(__dirname, '../../../.env') });

// One profile per current plan, with the same pages and features as the plan
const DEFAULT_PROFILES_META = STANDARD_PLANS.map((plan) => ({
  key: plan.permissionProfile,
  name: plan.displayName,
  description: `The pages and features of the ${plan.displayName.replace(/ Plan$/, '')} plan.`,
  category: plan.category,
  isSystemDefault: true,
  pages: [...plan.allowedPages],
  permissions: PERMISSION_PROFILES[plan.permissionProfile].permissions,
  features: { ...plan.features }
}));

async function seedProfiles(dryRun = false) {
  const isDirectRun = require.main === module;
  if (isDirectRun) {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/kwickbot';
    await mongoose.connect(mongoUri);
    console.log('Connected to MongoDB for permission profiles seeding.');
  }

  const results = {
    created: 0,
    updated: 0,
    unchanged: 0
  };

  for (const p of DEFAULT_PROFILES_META) {
    const existing = await PermissionProfile.findOne({ key: p.key });
    if (!existing) {
      if (!dryRun) {
        await PermissionProfile.create(p);
      }
      console.log(`[CREATED] Profile '${p.name}' (${p.key})`);
      results.created++;
    } else {
      if (!dryRun) {
        existing.isSystemDefault = true;
        // Preserve Super Admin customizations; only backfill pages/permissions if completely empty
        if (existing.pages.length === 0 && p.pages.length > 0) {
          existing.pages = p.pages;
          existing.permissions = p.permissions;
        }
        await existing.save();
      }
      console.log(`[PRESERVED/UPDATED] Profile '${p.name}' (${p.key})`);
      results.updated++;
    }
  }

  if (isDirectRun) {
    await mongoose.disconnect();
    console.log('Finished permission profile seeding:', results);
  }

  return results;
}

if (require.main === module) {
  const isDryRun = process.argv.includes('--dry-run');
  seedProfiles(isDryRun).catch(err => {
    console.error('Error seeding profiles:', err);
    process.exit(1);
  });
}

module.exports = {
  seedProfiles,
  DEFAULT_PROFILES_META
};
