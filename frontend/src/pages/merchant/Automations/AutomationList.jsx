import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, CirclePause, CirclePlay, Plus, Search, Trash2, Workflow } from 'lucide-react';
import api from '../../../services/api';
import { automationPath, errorText, formatWait } from './automationUi';

const statusLabel = { active: 'Active', paused: 'Paused', draft: 'Draft' };

export default function AutomationList() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [list, totals, options] = await Promise.all([
        api.get('/automations'), api.get('/automations/summary'), api.get('/automations/catalog')
      ]);
      setItems(list.data.data || []);
      setSummary(totals.data.data || null);
      setCatalog(options.data.data || null);
      setLocked(false);
    } catch (err) {
      setLocked(err.response?.status === 403);
      setError(errorText(err, 'Could not load automations.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => items.filter(item =>
    (filter === 'all' || item.status === filter) &&
    `${item.name} ${item.trigger?.event || ''}`.toLowerCase().includes(search.toLowerCase().trim())
  ), [items, filter, search]);

  const mutate = async (item, action) => {
    if (action === 'delete' && !window.confirm(`Delete “${item.name}”? Scheduled messages for this workflow will stop.`)) return;
    setBusy(item._id);
    setNotice('');
    try {
      if (action === 'delete') await api.delete(`/automations/${item._id}`);
      else await api.post(`/automations/${item._id}/${action}`);
      await load();
      setNotice(action === 'activate' ? 'Workflow activated.' : action === 'pause' ? 'Workflow paused.' : 'Workflow deleted.');
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(''); }
  };

  const createPreset = async (presetKey) => {
    setBusy(presetKey);
    setError('');
    try {
      const response = await api.post('/automations/from-preset', { presetKey });
      navigate(automationPath(response.data.data._id));
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(''); }
  };

  if (locked) return <div className="auto-locked"><Workflow size={30} /><h1>Automations are not in your plan</h1><p>{error}</p><Link className="auto-button auto-primary" to="/dashboard/billing">View plans</Link></div>;

  return <>
    <div className="auto-heading">
      <div><span className="auto-eyebrow">WHATSAPP WORKFLOWS</span><h1 className="page-title">Automations</h1><p className="page-subtitle">Send the right message when an order or cart changes.</p></div>
      <Link className="auto-button auto-primary" to={automationPath('new')}><Plus size={17} /> Create automation</Link>
    </div>
    {notice && <div className="auto-notice" role="status">{notice}</div>}
    {error && <div className="auto-error" role="alert">{error} <button type="button" onClick={load}>Retry</button></div>}
    {catalog?.engineEnabled === false && <div className="auto-rollout-note" role="status"><strong>Sending is paused by Kwickbot.</strong> You can prepare and test workflows now. Automatic messages will start only after the platform enables the automation engine.</div>}
    {loading ? <div className="auto-loading" role="status">Loading automations…</div> : <>
      <div className="auto-stats">
        <div><span>Total workflows</span><strong>{summary?.automations?.total ?? items.length}</strong></div>
        <div><span>Active</span><strong>{summary?.automations?.active ?? 0}</strong></div>
        <div><span>Messages sent · 30 days</span><strong>{summary?.messages?.totalSent ?? 0}</strong></div>
        <div><span>Delivered · 30 days</span><strong>{summary?.deliveryRate ?? 0}%</strong></div>
      </div>
      <section className="auto-panel auto-list-panel" aria-label="Your automations">
        <div className="auto-panel-head"><div><h2>Your workflows</h2><p>Create, review and pause store messages in one place.</p></div></div>
        <div className="auto-toolbar">
          <div className="auto-filters" role="group" aria-label="Filter automations">{['all', 'active', 'draft', 'paused'].map(key => <button key={key} type="button" className={filter === key ? 'selected' : ''} onClick={() => setFilter(key)}>{key === 'all' ? 'All' : statusLabel[key]}</button>)}</div>
          <label className="auto-search"><Search size={17} /><span className="sr-only">Search workflows</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search workflows" /></label>
        </div>
        {filtered.length ? <div className="auto-table-wrap"><table className="auto-table"><thead><tr><th>Workflow</th><th>Trigger</th><th>Messages</th><th>Status</th><th>Sent</th><th>Actions</th></tr></thead><tbody>{filtered.map(item => <tr key={item._id}>
          <td><Link className="auto-row-name" to={automationPath(item._id)}>{item.name}</Link><span className="auto-row-description">{item.description || 'Custom WhatsApp workflow'}</span></td>
          <td>{catalog?.triggers?.find(t => t.key === item.trigger?.event)?.label || item.trigger?.event || '—'}<span className="auto-row-description">{item.trigger?.platform === 'any' ? 'Any connected store' : item.trigger?.platform}</span></td>
          <td>{item.steps?.length || 0}<span className="auto-row-description">{formatWait(item.steps?.[0]?.delayMinutes)}</span></td>
          <td><span className={`auto-status auto-status-${item.status}`}>{statusLabel[item.status] || item.status}</span></td>
          <td>{item.stats?.totalSent ?? 0}</td>
          <td><div className="auto-row-actions"><Link title="Edit workflow" to={automationPath(item._id)}>Edit</Link><Link title="View report" to={`${automationPath(item._id)}/report`}><BarChart3 size={16} /><span className="sr-only">Report for {item.name}</span></Link><button type="button" disabled={busy === item._id} title={item.status === 'active' ? 'Pause workflow' : 'Activate workflow'} aria-label={`${item.status === 'active' ? 'Pause' : 'Activate'} ${item.name}`} onClick={() => mutate(item, item.status === 'active' ? 'pause' : 'activate')}>{item.status === 'active' ? <CirclePause size={17} /> : <CirclePlay size={17} />}</button><button type="button" disabled={busy === item._id} title="Delete workflow" aria-label={`Delete ${item.name}`} onClick={() => mutate(item, 'delete')}><Trash2 size={16} /></button></div></td>
        </tr>)}</tbody></table></div> : <div className="auto-empty"><Workflow size={28} /><h3>{items.length ? 'No matching workflows' : 'No workflows yet'}</h3><p>{items.length ? 'Try another search or filter.' : 'Start from a proven flow or create one for your store.'}</p></div>}
      </section>
      <section className="auto-presets" aria-label="Ready-made workflows"><div className="auto-section-title"><div><h2>Start with a template</h2><p>Each preset creates a draft you can review before turning it on.</p></div></div><div className="auto-preset-grid">{(catalog?.presets || []).map(preset => <button type="button" className="auto-preset" key={preset.key} disabled={Boolean(busy)} onClick={() => createPreset(preset.key)}><span className="auto-preset-icon"><Workflow size={18} /></span><strong>{preset.name}</strong><span>{preset.description}</span><small>{preset.stepCount} message{preset.stepCount === 1 ? '' : 's'} <ArrowRight size={14} /></small></button>)}</div></section>
    </>}
  </>;
}
