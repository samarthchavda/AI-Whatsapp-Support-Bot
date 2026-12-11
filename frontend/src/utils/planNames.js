// Plan names and plan checks shared by the merchant dashboard.

const PLAN_LABELS = {
  free_trial: 'Free Trial',
  starter: 'Starter',
  growth: 'Growth',
  professional: 'Growth',
  pro: 'Growth',
  premium: 'Premium',
  scale: 'Scale',
  enterprise: 'Scale'
};

/** "free_trial" -> "Free Trial", "premium" -> "Premium"; unknown keys are title-cased. */
export function planLabel(planKey) {
  const key = String(planKey || 'starter').toLowerCase().trim();
  if (PLAN_LABELS[key]) return PLAN_LABELS[key];
  return key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Banner title for a trial account: "Free Trial:" or "Growth Trial:". */
export function trialTitle(planKey) {
  const label = planLabel(planKey);
  return /trial/i.test(label) ? label : `${label} Trial`;
}

// Plans that include WhatsApp Business App contact sync (Contacts page).
const CONTACT_SYNC_PLANS = ['free_trial', 'growth', 'professional', 'pro', 'premium'];

/** Same rule as backend services/growthContactSync.js: a plan with contact sync, active or on trial, not expired. */
export function hasContactSync(admin) {
  const plan = String(admin?.subscriptionPlan || '').toLowerCase();
  return CONTACT_SYNC_PLANS.includes(plan) &&
    ['active', 'trial'].includes(admin?.subscriptionStatus) &&
    admin?.isActive !== false &&
    (!admin?.subscriptionEndDate || new Date(admin.subscriptionEndDate) > new Date());
}
