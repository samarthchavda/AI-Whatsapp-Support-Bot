import { useEffect, useState } from 'react';
import Card from '../../components/Card';
import api, { errorMessage } from '../../lib/saApi';
import { formatINR, formatNumber, formatDate } from '../../lib/format';

// Reads GET /super-admin/users/:id/changes: every plan, price and status change
// with who made it. Entries from before old values were kept show only the saved values.
const FIELD_LABELS = {
  subscriptionPlan: 'Plan',
  subscriptionStatus: 'Status',
  monthlyPrice: 'Price',
  billingCycle: 'Billing cycle',
  customDiscount: 'Discount',
  geminiTokensLimit: 'AI token limit',
  subscriptionEndDate: 'Period ends',
  isActive: 'Account',
  isTestAccount: 'Test account'
};

const ACTION_LABELS = {
  account_plan_changed: 'Plan and billing changed',
  account_status_changed: 'Account status changed',
  account_discount_changed: 'Discount changed',
  account_payment_applied: 'Payment received',
  account_test_flag_changed: 'Test account flag changed',
  account_trial_followup_sent: 'Trial follow-up email sent',
  update_users_subscription: 'Plan and billing saved',
  create_users_toggle_status: 'Account activated or deactivated',
  create_users_apply_discount: 'Discount changed'
};

const titleCase = (v = '') => String(v).replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export function formatChangeValue(field, value, planNames = {}) {
  if (value === null || value === undefined || value === '') return 'none';
  if (field === 'monthlyPrice') return formatINR(value);
  if (field === 'customDiscount') return `${value}%`;
  if (field === 'geminiTokensLimit') return Number(value) === -1 ? 'no limit' : formatNumber(value);
  if (field === 'subscriptionEndDate') return formatDate(value);
  if (field === 'isTestAccount') return value ? 'Yes' : 'No';
  if (field === 'isActive') return value ? 'Active' : 'Deactivated';
  if (field === 'subscriptionPlan') return planNames[value] || titleCase(value);
  return titleCase(value);
}

const formatWhen = (value) => new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function ChangeHistoryCard({ userId, plans = [], refreshKey }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.get(`/super-admin/users/${userId}/changes`)
      .then((res) => {
        if (cancelled) return;
        setEntries(res.data?.data || []);
        setError('');
      })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, 'Could not load the change history.')); });
    return () => {
      cancelled = true;
    };
  }, [userId, refreshKey]);

  const planNames = Object.fromEntries(plans.map((p) => [p.name, p.displayName]));

  return (
    <Card title="Change history">
      {error ? (
        <p className="sa-secondary" role="alert">{error}</p>
      ) : entries === null ? (
        <span className="sa-skeleton" style={{ display: 'block', height: 40 }} />
      ) : entries.length === 0 ? (
        <p className="sa-secondary">No plan, price or status changes recorded yet</p>
      ) : (
        <div className="sa-rows-actions">
          {entries.map((entry) => (
            <div className="sa-action-row" key={entry._id}>
              <div className="sa-action-text">
                <div className="sa-action-title">
                  {ACTION_LABELS[entry.action] || titleCase(entry.action)}
                  {entry.invoiceNumber ? ` · ${entry.invoiceNumber}` : ''}
                </div>
                {entry.changes.map((c) => (
                  <div className="sa-action-desc" key={c.field}>
                    {FIELD_LABELS[c.field] || titleCase(c.field)}:{' '}
                    {entry.oldValuesRecorded
                      ? `${formatChangeValue(c.field, c.from, planNames)} → ${formatChangeValue(c.field, c.to, planNames)}`
                      : formatChangeValue(c.field, c.to, planNames)}
                  </div>
                ))}
                {!entry.oldValuesRecorded && <div className="sa-action-desc">Old values were not recorded</div>}
              </div>
              <div className="sa-action-desc" style={{ textAlign: 'right' }}>
                <div>{entry.actorEmail}</div>
                <div className="sa-num">{formatWhen(entry.createdAt)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
