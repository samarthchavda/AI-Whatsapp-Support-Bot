import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BarChart3 } from 'lucide-react';
import api from '../../../services/api';
import { automationPath, errorText } from './automationUi';

const statusNames = { sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Failed', skipped: 'Skipped' };

export default function AutomationReport({ id }) {
  const [automation, setAutomation] = useState(null);
  const [report, setReport] = useState(null);
  const [messages, setMessages] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [days, setDays] = useState(30);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [detail, totals, log] = await Promise.all([
        api.get(`/automations/${id}`),
        api.get(`/automations/${id}/report`, { params: { days } }),
        api.get(`/automations/${id}/messages`, { params: { page, limit: 20, ...(status === 'all' ? {} : { status }) } })
      ]);
      setAutomation(detail.data.data);
      setReport(totals.data.data);
      setMessages(log.data.data || []);
      setPagination(log.data.pagination);
    } catch (err) { setError(errorText(err, 'Could not load this report.')); }
    finally { setLoading(false); }
  }, [id, days, page, status]);

  useEffect(() => { load(); }, [load]);

  return <>
    <Link className="auto-back" to={automationPath(id)}><ArrowLeft size={16} /> Back to workflow</Link>
    <div className="auto-heading"><div><span className="auto-eyebrow">WORKFLOW PERFORMANCE</span><h1 className="page-title">{automation?.name || 'Automation report'}</h1><p className="page-subtitle">See messages, delivery and customer responses for this workflow.</p></div><label className="auto-report-range">Period<select value={days} onChange={e => { setDays(Number(e.target.value)); setPage(1); }}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select></label></div>
    {error && <div className="auto-error" role="alert">{error} <button type="button" onClick={load}>Retry</button></div>}
    {loading ? <div className="auto-loading" role="status">Loading report…</div> : report && <>
      <div className="auto-stats"><div><span>Messages sent</span><strong>{report.totals?.totalSent || 0}</strong></div><div><span>Delivered</span><strong>{report.totals?.totalDelivered || 0}</strong></div><div><span>Read</span><strong>{report.totals?.read || 0}</strong></div><div><span>Recovered revenue</span><strong>₹{Number(report.totals?.revenue || 0).toLocaleString('en-IN')}</strong></div></div>
      <div className="auto-report-grid"><section className="auto-panel"><div className="auto-panel-head"><div><h2>Message activity</h2><p>Sent messages by day</p></div></div>{report.daily?.length ? <div className="auto-bars">{report.daily.map(day => <div key={day.date}><span>{day.date}</span><div className="auto-bar-track"><span style={{ width: `${Math.max(4, day.sent / Math.max(...report.daily.map(d => d.sent), 1) * 100)}%` }} /></div><strong>{day.sent}</strong></div>)}</div> : <div className="auto-empty"><BarChart3 size={26} /><p>No sent messages in this period.</p></div>}</section><section className="auto-panel"><div className="auto-panel-head"><div><h2>By message</h2><p>Where each step reaches customers</p></div></div><div className="auto-step-report">{report.steps?.map(step => <div key={step.index}><strong>Message {step.index + 1}</strong><span>{step.templateName || 'No template'}</span><small>{(step.sent || 0) + (step.delivered || 0) + (step.read || 0)} sent · {step.failed || 0} failed</small></div>)}</div></section></div>
      <section className="auto-panel auto-list-panel"><div className="auto-panel-head"><div><h2>Message log</h2><p>Customer-level delivery outcomes. Test messages are excluded.</p></div><label className="auto-report-range">Status<select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="all">All</option>{Object.entries(statusNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label></div>{messages.length ? <div className="auto-table-wrap"><table className="auto-table"><thead><tr><th>Customer</th><th>Template</th><th>Step</th><th>Status</th><th>Sent at</th></tr></thead><tbody>{messages.map(message => <tr key={message._id}><td>{message.customerPhone || '—'}</td><td>{message.templateName || '—'}</td><td>{Number(message.stepIndex) + 1}</td><td><span className={`auto-status auto-status-${message.status}`}>{statusNames[message.status] || message.status}</span></td><td>{message.createdAt ? new Date(message.createdAt).toLocaleString() : '—'}</td></tr>)}</tbody></table></div> : <div className="auto-empty">No messages match this filter.</div>}{pagination?.pages > 1 && <div className="auto-pagination"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {pagination.pages}</span><button type="button" disabled={page >= pagination.pages} onClick={() => setPage(page + 1)}>Next</button></div>}</section>
    </>}
  </>;
}
