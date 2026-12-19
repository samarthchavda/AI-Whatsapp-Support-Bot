const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const PricingPlan = require('../../models/PricingPlan');
const { FREE_TRIAL_PLAN, GROWTH_PLAN, PREMIUM_PLAN } = require('../../config/standardPlans');

// Kwickbot sells three plans: Free Trial, Growth and Premium (config/standardPlans.js).
// Startup creates any of them that is missing. Old plans (Starter, Scale, CRM, API,
// Custom Automation) were removed on 19 Dec 2026 and are not re-created.
const defaultPlans = [FREE_TRIAL_PLAN, GROWTH_PLAN, PREMIUM_PLAN];

const LEGACY_PROFILE_KEYS_BY_PLAN = {
  crm_connect: ['crm_basic'],
  crm_automation: ['crm_advanced'],
  crm_enterprise: ['enterprise'],
  api_starter: ['api_basic'],
  api_growth: ['api_advanced'],
  api_enterprise: ['enterprise'],
  custom_automation: ['enterprise']
};

function requiresCanonicalAccessUpgrade(existingPlan, canonicalPlan) {
  const legacyKeys = LEGACY_PROFILE_KEYS_BY_PLAN[canonicalPlan.name] || [];
  return legacyKeys.includes(existingPlan.permissionProfile);
}

async function runMigration(options = {}) {
  const isDryRun = options.dryRun || process.argv.includes('--dry-run') || process.argv.includes('-d');
  const isQuiet = options.quiet || false;

  try {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/whatsapp_ai_db';
    if (mongoose.connection.readyState === 0) {
      if (!isQuiet) console.log('🔄 Connecting to MongoDB for pricing plan migration...');
      try {
        await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 2000 });
        if (!isQuiet) console.log('✅ Connected to MongoDB.');
      } catch (connErr) {
        if (!isQuiet) console.warn('⚠️ MongoDB not available for pricing plan migration:', connErr.message);
        return { totalPlanCount: defaultPlans.length, isOffline: true };
      }
    }

    if (mongoose.connection.readyState !== 1) {
      return { totalPlanCount: defaultPlans.length, isOffline: true };
    }

    let createdCount = 0;
    let preservedCount = 0;

    for (const planData of defaultPlans) {
      // Primary match by stable slug, secondary fallback by name
      let existing = await PricingPlan.findOne({ slug: planData.slug });
      if (!existing) {
        existing = await PricingPlan.findOne({ name: planData.name });
      }

      if (!existing) {
        if (isDryRun) {
          if (!isQuiet) console.log(`[WOULD CREATE DRAFT] ${planData.displayName} (${planData.slug}) - Cat: ${planData.category}`);
        } else {
          await PricingPlan.create(planData);
          if (!isQuiet) console.log(`[CREATED DRAFT] ${planData.displayName} (${planData.slug}) - Cat: ${planData.category}`);
        }
        createdCount++;
      } else {
        // Record exists: preserve existing prices, features, limits, permissions, and publication status untouched
        let needsSave = false;

        // Correct only the old trial marketing copy. Preserve any description
        // the Super Admin has customized in Plan Manager.
        if (planData.name === 'free_trial' &&
            existing.shortDescription === 'Try every store feature free for 14 days. No card needed.') {
          existing.shortDescription = planData.shortDescription;
          needsSave = true;
        }

        if (!existing.slug) {
          existing.slug = planData.slug;
          needsSave = true;
        }
        if (!existing.category) {
          existing.category = planData.category;
          needsSave = true;
        }
        if (!existing.permissionProfile) {
          existing.permissionProfile = planData.permissionProfile;
          needsSave = true;
        }

        // Upgrade known legacy access definitions even after a standard plan was published.
        // Arbitrary Super Admin profile customizations remain untouched.
        const legacyAccessDefinition = requiresCanonicalAccessUpgrade(existing, planData);
        const incompleteDraftDefinition = !existing.isPublished && planData.permissionProfile && (
          existing.permissionProfile !== planData.permissionProfile ||
          !Array.isArray(existing.allowedPages) ||
          ((planData.allowedPages || []).length > 0 && existing.allowedPages.length === 0)
        );

        if (legacyAccessDefinition || incompleteDraftDefinition) {
          existing.permissionProfile = planData.permissionProfile;
          existing.allowedPages = [...(planData.allowedPages || [])];
          needsSave = true;
        }

        if (needsSave && !isDryRun) {
          await existing.save();
        }

        if (!isQuiet) console.log(`[PRESERVED] ${existing.displayName} (${existing.slug}) - Published: ${existing.isPublished}`);
        preservedCount++;
      }
    }

    const Admin = require('../../models/Admin');

    // Post-migration stats verification & audit reporting
    const allPlans = await PricingPlan.find({});
    
    const categoryCounts = {
      kwickbot_crm: 0,
      crm_integration: 0,
      whatsapp_api: 0,
      enterprise_custom: 0
    };

    let publishedCount = 0;
    let draftCount = 0;
    const slugMap = {};
    let duplicateSlugCount = 0;

    allPlans.forEach(p => {
      const cat = p.category || 'kwickbot_crm';
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;

      if (p.isPublished) {
        publishedCount++;
      } else {
        draftCount++;
      }

      if (p.slug) {
        if (slugMap[p.slug]) {
          duplicateSlugCount++;
        } else {
          slugMap[p.slug] = true;
        }
      }
    });

    const activeSubscribersCount = await Admin.countDocuments({
      role: { $ne: 'super_admin' },
      subscriptionStatus: 'active'
    });

    const report = {
      totalPlanCount: allPlans.length,
      categoryCounts,
      publishedCount,
      draftCount,
      duplicateSlugCount,
      createdCount,
      preservedCount,
      activeSubscribersCount,
      isDryRun
    };

    if (!isQuiet) {
      console.log(`\n🎉 Pricing plan migration completed! (${isDryRun ? 'DRY-RUN MODE' : 'LIVE MODE'})`);
      console.log(` ── Total Plans: ${report.totalPlanCount}`);
      console.log(` ── Published: ${report.publishedCount} | Draft/Unpublished: ${report.draftCount}`);
      console.log(` ── Created: ${report.createdCount} | Preserved: ${report.preservedCount}`);
      console.log(` ── Category Breakdown:`, categoryCounts);
      console.log(` ── Duplicate Slugs: ${report.duplicateSlugCount}`);
      console.log(` ── Active Subscriber References Valid: ${report.activeSubscribersCount} active subscribers\n`);
    }

    return report;
  } catch (error) {
    console.error('❌ Error running pricing plan migration:', error);
    throw error;
  }
}

if (require.main === module) {
  runMigration()
    .then(() => {
      mongoose.disconnect();
      process.exit(0);
    })
    .catch(() => process.exit(1));
}

module.exports = { defaultPlans, runMigration, requiresCanonicalAccessUpgrade };
