import React from 'react';
import { useEffectiveAccess } from '../../../context/EffectiveAccessContext';
import TrialFeatureLockBanner from '../../../components/common/TrialFeatureLockBanner';
import { useRequiredPlanName } from '../../../utils/planRequirements';
import DeveloperBackLink from './DeveloperBackLink';

export default function DeveloperPlanGate({ title, children }) {
  const { loading, isDeveloperApiLocked } = useEffectiveAccess();
  const requiredPlan = useRequiredPlanName(['developerApi', 'apiKeys'], 'a plan with Developer API access', isDeveloperApiLocked);
  if (loading) return <p role="status">Checking Developer API access…</p>;
  if (!isDeveloperApiLocked) return children;
  return (
    <div className="dev-container">
      <DeveloperBackLink />
      <h1>{title}</h1>
      <TrialFeatureLockBanner title={`Available on ${requiredPlan}`} description="Upgrade in Billing to unlock this Developer API screen." ctaLabel="View plans in Billing" />
    </div>
  );
}
