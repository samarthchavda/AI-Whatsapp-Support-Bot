import { useEffect, useState } from 'react';
import { getPricingPlans } from '../services/api';

let cachedPlans = null;
let plansRequest = null;

export function requiredPlanName(plans, featureKeys) {
  const keys = Array.isArray(featureKeys) ? featureKeys : [featureKeys];
  const eligible = (plans || []).filter((plan) =>
    plan.category === 'kwickbot_crm' &&
    plan.isActive !== false && plan.isPublished !== false &&
    Number(plan.monthlyPrice) > 0 &&
    keys.some((key) => plan.features?.[key] === true)
  );
  eligible.sort((a, b) => Number(a.monthlyPrice) - Number(b.monthlyPrice) || Number(a.displayOrder || 0) - Number(b.displayOrder || 0));
  return eligible[0]?.displayName || null;
}

function loadPlans() {
  if (cachedPlans) return Promise.resolve(cachedPlans);
  if (!plansRequest) {
    plansRequest = getPricingPlans().then((response) => {
      cachedPlans = response.data?.data || [];
      return cachedPlans;
    }).finally(() => { plansRequest = null; });
  }
  return plansRequest;
}

/** The same published plan records used by Billing determine upgrade labels. */
export function useRequiredPlanName(featureKeys, fallback = 'a plan with this feature', enabled = true) {
  const keys = Array.isArray(featureKeys) ? featureKeys.join(',') : featureKeys;
  const [name, setName] = useState(() => cachedPlans && requiredPlanName(cachedPlans, keys.split(',')));
  useEffect(() => {
    if (!enabled) return undefined;
    let mounted = true;
    loadPlans().then((plans) => {
      if (mounted) setName(requiredPlanName(plans, keys.split(',')));
    }).catch(() => {
      if (mounted) setName(null);
    });
    return () => { mounted = false; };
  }, [keys, enabled]);
  return name || fallback;
}
