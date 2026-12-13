import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FaBullhorn,
  FaCreditCard,
  FaExternalLinkAlt,
  FaGlobe,
  FaHeadset,
  FaInfoCircle,
  FaKey,
  FaRegClock,
  FaShippingFast,
  FaSyncAlt
} from 'react-icons/fa';
import { getWhatsAppCostAnalytics } from '../../../services/api';
import { COUNTRIES, formatCurrencyAmount, getCountryInfo } from '../../../utils/countryCatalog';
import './MetaCostTracker.css';

const periods = [
  { value: 'today', label: 'Today' },
  { value: 'last_7_days', label: 'Last 7 days' },
  { value: 'last_30_days', label: 'Last 30 days' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' }
];

const money = (value, currency = 'INR') => {
  if (value === null || value === undefined) return '—';
  return formatCurrencyAmount(value, currency || 'INR', { minDecimals: 2, maxDecimals: 2 });
};

const formatRate = (value, currency = 'USD') => {
  if (value === 0) return 'Free';
  if (value === null || value === undefined) return '—';
  const num = Number(value);
  const maxDecimals = num < 0.05 ? 4 : num < 1 ? 3 : 2;
  return formatCurrencyAmount(num, currency || 'USD', { minDecimals: 2, maxDecimals });
};

const count = (value) => Number(value || 0).toLocaleString();

function MetaCostTracker({ admin }) {
  const [period, setPeriod] = useState('this_month');
  const [selectedCountry, setSelectedCountry] = useState(() => admin?.country || '');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  useEffect(() => {
    if (admin?.country) {
      setSelectedCountry(admin.country);
    }
  }, [admin?.country]);

  const load = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      if (typeof getWhatsAppCostAnalytics === 'function') {
        const response = await getWhatsAppCostAnalytics(period, selectedCountry || null);
        if (requestId.current === currentRequest) {
          const data = response.data?.data || null;
          setAnalytics(data);
          if (!selectedCountry && data?.countryCode) {
            setSelectedCountry(data.countryCode);
          }
        }
      }
    } catch (_) {
      if (requestId.current === currentRequest) {
        setError('Meta analytics could not be loaded. Please retry.');
      }
    } finally {
      if (requestId.current === currentRequest) {
        setLoading(false);
      }
    }
  }, [period, selectedCountry]);

  useEffect(() => {
    load();
    return () => { requestId.current += 1; };
  }, [load]);

  const source = analytics?.source;
  const connected = Boolean(admin?.whatsappConnected || admin?.whatsappConnections?.some(connection => connection.isActive !== false));
  const billingConnectionUnavailable = source === 'not_connected' ? connected : source === 'unavailable' && !analytics?.wabaId;
  const categories = analytics?.categories || {};
  const rateCard = analytics?.countryRateCard || null;
  const activeCountryCode = selectedCountry || rateCard?.countryCode || admin?.country || 'IN';
  const activeCountryInfo = getCountryInfo(activeCountryCode);
  const periodLabel = periods.find((item) => item.value === period)?.label || 'This month';
  const metaBillingUrl = analytics?.metaBillingUrl || (analytics?.wabaId
    ? `https://business.facebook.com/latest/billing_hub/accounts/?asset_id=${analytics.wabaId}`
    : 'https://business.facebook.com/latest/billing_hub/accounts');

  return (
    <section className="meta-cost-tracker" aria-label="Meta WhatsApp messaging costs">
      <div className="meta-cost-header">
        <div>
          <span className="meta-cost-eyebrow">META CLOUD API · MESSAGING CHARGES</span>
          <h2 className="meta-cost-title">Know what your messages cost.</h2>
          <p className="meta-cost-subtitle">
            Country-wise Meta WhatsApp Cloud API rates and delivered-message charges for your business account.
          </p>
        </div>
        <div className="meta-cost-actions">
          <div className="meta-cost-period-group">
            <label htmlFor="meta-cost-country">Country</label>
            <select
              id="meta-cost-country"
              value={activeCountryCode}
              onChange={(event) => setSelectedCountry(event.target.value)}
              aria-label="Preview Meta rates by country"
            >
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>{c.flag} {c.name}</option>
              ))}
            </select>
          </div>
          <div className="meta-cost-period-group">
            <label htmlFor="meta-cost-period">Period</label>
            <select id="meta-cost-period" value={period} onChange={(event) => setPeriod(event.target.value)}>
              {periods.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </div>
          <button type="button" className="meta-cost-refresh-btn" onClick={load} disabled={loading} aria-label="Refresh Meta charges">
            <FaSyncAlt className={loading ? 'meta-cost-spin' : ''} /> Refresh
          </button>
          <a
            href={metaBillingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="meta-cost-billing-link"
          >
            View invoices & balance in Meta <FaExternalLinkAlt />
          </a>
        </div>
      </div>

      {/* Country-Wise Meta Per-Message Pricing Card (Automatic based on Account Country) */}
      {rateCard && (
        <div className="meta-rate-card-panel">
          <div className="meta-rate-card-head">
            <div className="meta-rate-card-title-row">
              <FaGlobe />
              <div>
                <strong>
                  Meta WhatsApp Rates · {rateCard.flag || activeCountryInfo.flag} {rateCard.countryName || activeCountryInfo.name} ({rateCard.currency})
                </strong>
                <span>
                  Per delivered message · {rateCard.serviceWindowNote}
                </span>
              </div>
            </div>
            <Link to="/dashboard/profile" className="meta-rate-edit-link">
              Edit default country in Profile →
            </Link>
          </div>
          <div className="meta-rate-grid">
            <div className="meta-rate-item">
              <span><FaBullhorn /> Marketing</span>
              <strong>{formatRate(rateCard.rates?.marketing, rateCard.currency)}</strong>
              {rateCard.currency !== 'USD' && rateCard.usdRates?.marketing != null && (
                <small>≈ {formatRate(rateCard.usdRates.marketing, 'USD')} / msg</small>
              )}
            </div>
            <div className="meta-rate-item">
              <span><FaShippingFast /> Utility</span>
              <strong>{formatRate(rateCard.rates?.utility, rateCard.currency)}</strong>
              {rateCard.currency !== 'USD' && rateCard.usdRates?.utility != null ? (
                <small>≈ {formatRate(rateCard.usdRates.utility, 'USD')} / msg</small>
              ) : (
                <small>Per delivered message</small>
              )}
            </div>
            <div className="meta-rate-item">
              <span><FaKey /> Authentication</span>
              <strong>{formatRate(rateCard.rates?.authentication, rateCard.currency)}</strong>
              {rateCard.currency !== 'USD' && rateCard.usdRates?.authentication != null && (
                <small>≈ {formatRate(rateCard.usdRates.authentication, 'USD')} / msg</small>
              )}
            </div>
            <div className="meta-rate-item">
              <span><FaHeadset /> Service</span>
              <strong><a href="https://whatsappbusiness.com/resources/faq/" target="_blank" rel="noopener noreferrer">Meta pricing</a></strong>
              <small>First 1,000 free per number monthly</small>
            </div>
          </div>
        </div>
      )}

      {loading && (
        <div className="meta-cost-state" role="status">
          <FaRegClock /> Loading Meta messaging charges…
        </div>
      )}

      {!loading && error && (
        <div className="meta-cost-state" role="alert">
          <p>{error}</p>
          <button type="button" onClick={load}>Retry</button>
        </div>
      )}

      {!loading && !error && source === 'not_connected' && !connected && (
        <div className="meta-cost-state">
          <FaCreditCard />
          <h3>Connect WhatsApp to see live messaging charges</h3>
          <p>Connect your Meta WhatsApp API credentials to track real-time usage and Meta billing in your account currency.</p>
          <Link to="/dashboard/whatsapp-connect">Connect WhatsApp</Link>
        </div>
      )}

      {!loading && !error && billingConnectionUnavailable && (
        <div className="meta-cost-state" role="status">
          <h3>Meta billing data unavailable</h3>
          <p>WhatsApp is connected. Check messaging charges in Meta Business Suite.</p>
          <a href={metaBillingUrl} target="_blank" rel="noopener noreferrer">Open Meta billing</a>
        </div>
      )}

      {!loading && !error && analytics && source !== 'not_connected' && !billingConnectionUnavailable && (
        <>
          <div className="meta-cost-source">
            <span className="meta-cost-source-pill">
              {source === 'meta_analytics'
                ? 'Meta-reported live charges'
                : source === 'rate_card_estimate'
                ? 'Rate-card estimated charges'
                : 'Meta Cloud API Charges'}
            </span>
            {analytics?.accountName && (
              <span className="meta-cost-account-pill">
                Account: <strong>{analytics.accountName}</strong> {analytics?.wabaId ? `(ID: ${analytics.wabaId})` : ''}
              </span>
            )}
            {!analytics?.accountName && analytics?.wabaId && (
              <span className="meta-cost-account-pill">
                WABA ID: <strong>{analytics.wabaId}</strong>
              </span>
            )}
            <span className="meta-cost-source-period">· {periodLabel} (UTC)</span>
          </div>

          {period === 'this_month' && analytics.freeTier?.used != null && analytics.freeTier?.limit > 0 && (
            <div className="meta-cost-allowance">
              <strong>{count(analytics.freeTier.used)} / {count(analytics.freeTier.limit)} free service messages recorded by Meta this month</strong>
              <div className="meta-cost-track" role="progressbar" aria-label="Free service message allowance"
                aria-valuemin={0} aria-valuemax={analytics.freeTier.limit} aria-valuenow={Math.min(analytics.freeTier.used, analytics.freeTier.limit)}>
                <span style={{ width: `${Math.min(100, analytics.freeTier.used / analytics.freeTier.limit * 100)}%` }} />
              </div>
            </div>
          )}
          <div className="meta-cost-metrics">
            <div className="meta-cost-metric primary">
              <FaCreditCard />
              <span>Meta messaging spend</span>
              <strong>{money(analytics.totalEstimatedCost, analytics.currency)}</strong>
              <small>{analytics.currency ? `${analytics.currency} · Meta WABA billing currency` : 'Billing currency unavailable'}</small>
            </div>
            <div className="meta-cost-metric">
              <FaBullhorn />
              <span>Marketing</span>
              <strong>{money(categories.marketing?.cost, analytics.currency)}</strong>
              <small>{count(categories.marketing?.count)} delivered messages</small>
            </div>
            <div className="meta-cost-metric">
              <FaShippingFast />
              <span>Utility & order updates</span>
              <strong>{money(categories.utility?.cost, analytics.currency)}</strong>
              <small>{count(categories.utility?.count)} delivered messages</small>
            </div>
            <div className="meta-cost-metric">
              <FaHeadset />
              <span>Customer support</span>
              <strong>{money(categories.service?.cost, analytics.currency)}</strong>
              <small>{count(categories.service?.totalCount || categories.service?.count)} service messages</small>
            </div>
          </div>



          {Array.isArray(analytics.countryBreakdown) && analytics.countryBreakdown.length > 0 && (
            <div className="meta-cost-breakdown">
              <div className="meta-cost-breakdown-head">
                <h3>Country breakdown</h3>
                <span>Recipient market distribution ({analytics.countryBreakdown.length} {analytics.countryBreakdown.length === 1 ? 'country' : 'countries'})</span>
              </div>
              <div className="meta-cost-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Country</th>
                      <th>Marketing</th>
                      <th>Utility</th>
                      <th>Auth</th>
                      <th>Service</th>
                      <th>Cost ({analytics.currency || 'Meta'})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.countryBreakdown.map((row) => {
                      const info = getCountryInfo(row.country);
                      return (
                        <tr key={row.country}>
                          <td>{info.flag} {info.name} ({row.country})</td>
                          <td>{count(row.marketing)}</td>
                          <td>{count(row.utility)}</td>
                          <td>{count(row.authentication)}</td>
                          <td>{count(row.service)}</td>
                          <td>{money(row.cost, analytics.currency)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="meta-cost-breakdown">
            <div className="meta-cost-breakdown-head">
              <h3>Daily breakdown</h3>
              <span>
                Authentication: {count(categories.authentication?.count)} messages · {money(categories.authentication?.cost, analytics.currency)}
              </span>
            </div>
            {analytics.dailyBreakdown?.length ? (
              <div className="meta-cost-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date (UTC)</th>
                      <th>Marketing</th>
                      <th>Utility</th>
                      <th>Service</th>
                      <th>Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.dailyBreakdown.map((day) => (
                      <tr key={day.date}>
                        <td>{day.date}</td>
                        <td>{count(day.marketing)}</td>
                        <td>{count(day.utility)}</td>
                        <td>{count(day.service)}</td>
                        <td>{money(day.cost, analytics.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="meta-cost-no-activity">No Meta messaging charges reported for this period ({periodLabel}) yet.</p>
            )}
          </div>

          {analytics.warning && (
            <div className="meta-cost-warning" role="status">
              <FaInfoCircle className="meta-cost-warning-icon" />
              <span>{analytics.warning}</span>
            </div>
          )}

          <div className="meta-cost-billing-note">
            <FaInfoCircle />
            <div>
              <strong>Billing Note:</strong> The balance in your Meta Billing Hub reflects total unpaid charges awaiting Meta&apos;s auto-debit threshold in your WABA currency. The cards above show delivered message charges for <strong>{periodLabel}</strong>.
            </div>
          </div>
        </>
      )}

      <p className="meta-cost-disclaimer">
        These message charges are billed by Meta separately from your Kwickbot subscription. If you pay Meta directly, Meta charges your configured card, prepaid balance, or credit line; partner-billed accounts may differ. The Meta invoice is the final payable amount.
      </p>
    </section>
  );
}

export default MetaCostTracker;
