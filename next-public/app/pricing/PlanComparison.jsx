'use client';

import React from 'react';
import { FaCheck, FaTimes } from 'react-icons/fa';
import { formatINR, isTrialPlan, isFeaturedPlan } from '../lib/planFeatures';

// Side-by-side comparison of the public plans. Every value comes from the live
// plan records (Plan Manager), so the table always matches what each plan gets.

const fmt = (v) => Number(v).toLocaleString('en-IN');
const isUnlimited = (v) => v === -1 || v === null || v === undefined;

const limit = (key, { trialSuffix = '' } = {}) => (plan) => {
  const value = plan.usageLimits?.[key];
  if (value === 0) return false;
  if (isUnlimited(value)) return 'Unlimited';
  return isTrialPlan(plan) && trialSuffix ? `${fmt(value)} ${trialSuffix}` : fmt(value);
};

const flag = (key) => (plan) => plan.features?.[key] === true;
const always = () => true;

const SECTIONS = [
  {
    title: 'WhatsApp and store',
    rows: [
      ['WhatsApp numbers', limit('maxWhatsAppConnections')],
      ['Shopify or WooCommerce stores', limit('maxIntegrations')],
      ['Keep using the WhatsApp Business app on the same number', always],
      ['WhatsApp Business App contact sync', flag('whatsappContactSync')],
      ['Website WhatsApp chat widget', always],
      ['Order messages: confirmed, shipped, delivered, cancelled', always],
      ['Abandoned-cart reminders', flag('abandonedCartRecovery')],
      ['Product catalog sync', flag('productCatalogSync')]
    ]
  },
  {
    title: 'AI chatbot',
    rows: [
      ['AI replies per month', limit('maxAiRepliesPerMonth', { trialSuffix: 'in the trial' })],
      ['Buy more AI replies', flag('aiTopupAvailable')],
      ['AI answers with your product prices', flag('productCatalogAi')],
      ['Replies in the customer’s language', always],
      ['Hand over to a human', flag('humanHandoff')],
      ['Knowledge base PDFs', limit('maxKbUploads')]
    ]
  },
  {
    title: 'Inbox and marketing',
    rows: [
      ['Live chat inbox', flag('liveChat')],
      ['Broadcast messages per month', limit('maxBroadcastMessages', { trialSuffix: 'in the trial' })],
      ['Broadcast campaigns per month', limit('maxBroadcastCampaigns', { trialSuffix: 'in the trial' })],
      ['Scheduled broadcasts', flag('scheduledBroadcasts')],
      ['Audience segments', flag('audienceSegmentation')],
      ['WhatsApp automations (COD confirm, review requests, win-back)', flag('whatsappAutomations')]
    ]
  },
  {
    title: 'Reports, API and support',
    rows: [
      ['Escalations and leads', flag('escalations')],
      ['Advanced analytics', flag('advancedAnalytics')],
      ['Developer API and webhooks', flag('developerApi')],
      ['Priority support', flag('prioritySupport')]
    ]
  }
];

function Cell({ value }) {
  if (value === true) {
    return <td className="yes"><FaCheck aria-hidden="true" /><span className="sr-only">Included</span></td>;
  }
  if (value === false) {
    return <td className="no"><FaTimes aria-hidden="true" /><span className="sr-only">Not included</span></td>;
  }
  return <td>{value}</td>;
}

function priceLabel(plan, billingCycle) {
  if (isTrialPlan(plan)) {
    const days = Number(plan.trialPolicy?.trialDays || plan.trialDays) || 14;
    return `${formatINR(0, plan.currency)} for ${days} days`;
  }
  if (billingCycle === 'yearly' && plan.yearlyPrice) return `${formatINR(plan.yearlyPrice, plan.currency)} / year`;
  return `${formatINR(plan.monthlyPrice, plan.currency)} / month`;
}

export default function PlanComparison({ plans, billingCycle = 'monthly' }) {
  if (!plans || plans.length === 0) return null;
  return (
    <section className="section-tight" aria-labelledby="compare-plans-heading">
      <div className="container">
        <div className="section-head center">
          <span className="eyebrow">Compare</span>
          <h2 id="compare-plans-heading">Compare every feature</h2>
          <p>What each plan includes, side by side.</p>
        </div>
        <div className="table-wrap">
          <table className="compare-table compare-table--plans">
            <thead>
              <tr>
                <th scope="col">Feature</th>
                {plans.map((plan) => (
                  <th scope="col" key={plan._id || plan.name}>
                    {plan.displayName}
                    {isFeaturedPlan(plan) && <span className="save-tag" style={{ marginLeft: 8 }}>Most popular</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Price</th>
                {plans.map((plan) => <td key={plan._id || plan.name}><strong>{priceLabel(plan, billingCycle)}</strong></td>)}
              </tr>
              {SECTIONS.map((section) => (
                <React.Fragment key={section.title}>
                  <tr>
                    <th scope="colgroup" colSpan={plans.length + 1} style={{ background: 'var(--mist)', color: 'var(--ink)' }}>
                      <span style={{ position: 'sticky', left: 18 }}>{section.title}</span>
                    </th>
                  </tr>
                  {section.rows.map(([label, read]) => (
                    <tr key={label}>
                      <th scope="row" style={{ fontWeight: 500 }}>{label}</th>
                      {plans.map((plan) => <Cell key={plan._id || plan.name} value={read(plan)} />)}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ textAlign: 'center', marginTop: 16, color: 'var(--muted)', fontSize: 14 }}>
          Meta bills WhatsApp message delivery to your WhatsApp account separately in every plan.
        </p>
      </div>
    </section>
  );
}
