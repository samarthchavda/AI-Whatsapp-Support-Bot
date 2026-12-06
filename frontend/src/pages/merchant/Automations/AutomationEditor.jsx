import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CirclePlay, Eye, Plus, Send, Trash2 } from 'lucide-react';
import api from '../../../services/api';
import { automationPath, errorText, formatWait, newAutomation, normalizeAutomation, quickReplies, remapVariables, templateBody, templateVariables } from './automationUi';

const PANELS = ['Setup', 'Conditions', 'Messages', 'Rules', 'Review'];
const emptyStep = () => ({ delayMinutes: 0, templateName: '', templateLanguage: 'en_US', variables: [], buttonActions: [], headerMediaUrl: '' });
const sampleBody = (body, values) => body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, slot) => values[Number(slot) - 1] || `{{${slot}}}`);

export default function AutomationEditor({ id, admin }) {
  const navigate = useNavigate();
  const [catalog, setCatalog] = useState(null);
  const [form, setForm] = useState(newAutomation);
  const [connections, setConnections] = useState([]);
  const [selectedPhone, setSelectedPhone] = useState('');
  const [templates, setTemplates] = useState([]);
  const [panel, setPanel] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState(null);
  const [testPhone, setTestPhone] = useState('');
  const [testStep, setTestStep] = useState(0);
  const [saved, setSaved] = useState(Boolean(id));

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const requests = [api.get('/automations/catalog'), api.get('/whatsapp/connections')];
      if (id) requests.push(api.get(`/automations/${id}`));
      const [options, phones, detail] = await Promise.all(requests);
      setCatalog(options.data.data);
      const list = phones.data.data || [];
      setConnections(list);
      const preferredId = admin?.whatsappConnected && admin.whatsappPhoneNumberId
        ? admin.whatsappPhoneNumberId
        : admin?.whatsappConnections?.find(c => c.isActive !== false && c.isDefault)?.phoneNumberId;
      setSelectedPhone(list.find(c => c.isDefault)?.phoneNumberId || list.find(c => c.phoneNumberId === preferredId)?.phoneNumberId || list[0]?.phoneNumberId || '');
      if (detail) setForm(normalizeAutomation(detail.data.data));
    } catch (err) { setError(errorText(err, 'Could not load the workflow editor.')); }
    finally { setLoading(false); }
  }, [id, admin]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!selectedPhone) { setTemplates([]); return; }
    let cancelled = false;
    api.get('/whatsapp/templates', { params: { phoneNumberId: selectedPhone } })
      .then(response => { if (!cancelled) setTemplates((response.data.data || []).filter(item => item.status === 'APPROVED')); })
      .catch(err => { if (!cancelled) { setTemplates([]); setError(errorText(err, 'Could not load approved templates.')); } });
    return () => { cancelled = true; };
  }, [selectedPhone]);

  const subject = catalog?.triggers?.find(item => item.key === form.trigger.event)?.subject || 'order';
  const fields = (catalog?.conditionFields || []).filter(item => item.subjects.includes(subject));
  const sources = (catalog?.variableSources || []).filter(item => item.subjects.includes(subject));
  const pickTemplate = useCallback((step) => templates.find(item => item.name === step.templateName && item.language === step.templateLanguage), [templates]);
  const selectedTemplates = useMemo(() => form.steps.map(pickTemplate), [form.steps, pickTemplate]);

  const update = (patch) => { setForm(prev => ({ ...prev, ...patch })); setSaved(false); setPreview(null); };
  const updateStep = (index, patch) => update({ steps: form.steps.map((step, i) => i === index ? { ...step, ...patch } : step) });
  const updateRules = (patch) => update({ rules: { ...form.rules, ...patch } });
  const updateQuiet = (patch) => updateRules({ quietHours: { ...form.rules.quietHours, ...patch } });

  const selectTemplate = (index, key) => {
    const template = templates.find(item => `${item.name}|${item.language}` === key);
    if (!template) { updateStep(index, { templateName: '', templateLanguage: 'en_US', variables: [], buttonActions: [] }); return; }
    const variables = templateVariables(template).map(slot => ({ slot: String(slot), source: sources[0]?.key || 'static_text', fallback: '' }));
    updateStep(index, { templateId: template._id, templateName: template.name, templateLanguage: template.language, templateCategory: template.category, variables, buttonActions: [] });
  };

  const save = async () => {
    if (!form.name.trim()) { setPanel(0); setError('Give this workflow a name before saving.'); return null; }
    setBusy('save'); setError(''); setNotice('');
    try {
      const { name, description, trigger, conditions, steps, rules, phonePriority } = form;
      const payload = { name, description, trigger, conditions, steps, rules, phonePriority };
      const response = id ? await api.patch(`/automations/${id}`, payload) : await api.post('/automations', payload);
      setSaved(true); setForm(normalizeAutomation(response.data.data)); setNotice('Draft saved.');
      if (!id) navigate(automationPath(response.data.data._id), { replace: true });
      return response.data.data;
    } catch (err) { setError(errorText(err)); return null; }
    finally { setBusy(''); }
  };

  const activate = async () => {
    if (!id || !saved) { setError('Save your changes before turning this workflow on.'); return; }
    setBusy('activate'); setError('');
    try { const response = await api.post(`/automations/${id}/activate`); setForm(normalizeAutomation(response.data.data)); setNotice('Workflow is active. New matching store events can start it when the platform engine is enabled.'); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(''); }
  };

  const pause = async () => {
    setBusy('pause'); setError('');
    try { const response = await api.post(`/automations/${id}/pause`); setForm(normalizeAutomation(response.data.data)); setNotice('Workflow paused. Waiting messages were stopped.'); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(''); }
  };

  const showPreview = async () => {
    if (!id || !saved) { setError('Save your changes before previewing.'); return; }
    setBusy('preview'); setError('');
    try { const response = await api.get(`/automations/${id}/preview`); setPreview(response.data.data); setNotice('Preview uses your latest order or sample data.'); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(''); }
  };

  const sendTest = async () => {
    if (!id || !saved) { setError('Save your changes before sending a test.'); return; }
    if (!window.confirm(`Send a real WhatsApp test message to ${testPhone}? Meta message charges may apply.`)) return;
    setBusy('test'); setError('');
    try { await api.post(`/automations/${id}/test`, { phone: testPhone, stepIndex: Number(testStep) }); setNotice(`Test message sent to ${testPhone}.`); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(''); }
  };

  if (loading) return <div className="auto-loading" role="status">Loading workflow editor…</div>;
  if (!catalog) return <div className="auto-error" role="alert">{error || 'Editor unavailable.'} <button type="button" onClick={load}>Retry</button><Link to={automationPath()}>Back</Link></div>;

  return <>
    <Link className="auto-back" to={automationPath()}><ArrowLeft size={16} /> All automations</Link>
    <div className="auto-heading"><div><span className="auto-eyebrow">WORKFLOW BUILDER</span><h1 className="page-title">{id ? form.name || 'Edit automation' : 'Create automation'}</h1><p className="page-subtitle">Choose an event, define the audience and send approved WhatsApp templates.</p></div><span className={`auto-status auto-status-${form.status || 'draft'}`}>{form.status || 'Draft'}</span></div>
    {error && <div className="auto-error" role="alert">{error}</div>}
    {notice && <div className="auto-notice" role="status">{notice}</div>}
    {catalog.engineEnabled === false && <div className="auto-rollout-note" role="status"><strong>Automatic sending is paused by Kwickbot.</strong> Your draft and test tools work; an active workflow will not send on store events until the platform enables the engine.</div>}
    <div className="auto-builder">
      <nav className="auto-steps" aria-label="Workflow setup">{PANELS.map((name, index) => <button key={name} type="button" className={panel === index ? 'active' : ''} onClick={() => { setPanel(index); setError(''); }}><span>{index + 1}</span>{name}</button>)}</nav>
      <div className="auto-builder-main">
        {panel === 0 && <section className="auto-panel"><div className="auto-panel-head"><div><h2>Set up your workflow</h2><p>Tell Kwickbot when this flow should begin.</p></div></div><div className="auto-form-grid"><label className="auto-field auto-span">Workflow name<input maxLength="120" value={form.name} onChange={e => update({ name: e.target.value })} placeholder="e.g. Shipping updates" /></label><label className="auto-field auto-span">Description<textarea maxLength="300" rows="2" value={form.description || ''} onChange={e => update({ description: e.target.value })} placeholder="What will this workflow do?" /></label><label className="auto-field">Trigger<select value={form.trigger.event} onChange={e => { const trigger = catalog.triggers.find(t => t.key === e.target.value); update({ trigger: { ...form.trigger, event: e.target.value }, conditions: [], steps: form.steps.map(step => ({ ...step, variables: remapVariables(step.variables, catalog, trigger?.subject) })), rules: { ...form.rules, stopOnOrder: trigger?.subject === 'cart' } }); }}>{catalog.triggers.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}</select><small>{catalog.triggers.find(t => t.key === form.trigger.event)?.description}</small></label><label className="auto-field">Store<select value={form.trigger.platform || 'any'} onChange={e => update({ trigger: { ...form.trigger, platform: e.target.value } })}><option value="any">Any connected store</option><option value="shopify">Shopify only</option><option value="woocommerce">WooCommerce only</option></select></label></div></section>}
        {panel === 1 && <section className="auto-panel"><div className="auto-panel-head"><div><h2>Who should enter?</h2><p>All conditions must match. Leave this empty to reach every matching order or cart.</p></div><button type="button" className="auto-button" disabled={form.conditions.length >= 10} onClick={() => update({ conditions: [...form.conditions, { field: fields[0]?.key || 'order_total', operator: 'gte', value: '' }] })}><Plus size={16} /> Add condition</button></div>{form.conditions.length ? <div className="auto-conditions">{form.conditions.map((condition, index) => { const field = fields.find(f => f.key === condition.field) || fields[0]; const operators = catalog.operators[field?.type] || []; return <div className="auto-condition" key={index}><span className="auto-condition-index">AND</span><label>Field<select value={condition.field} onChange={e => { const nextField = fields.find(f => f.key === e.target.value); update({ conditions: form.conditions.map((c, i) => i === index ? { field: e.target.value, operator: catalog.operators[nextField.type][0], value: '' } : c) }); }}>{fields.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}</select></label><label>Rule<select value={condition.operator} onChange={e => update({ conditions: form.conditions.map((c, i) => i === index ? { ...c, operator: e.target.value } : c) })}>{operators.map(op => <option key={op} value={op}>{catalog.operatorLabels[op] || op}</option>)}</select></label><label>Value{field?.options && ['eq', 'neq'].includes(condition.operator) ? <select value={condition.value} onChange={e => update({ conditions: form.conditions.map((c, i) => i === index ? { ...c, value: e.target.value } : c) })}><option value="">Choose status</option>{field.options.map(option => <option key={option}>{option}</option>)}</select> : <input type={field?.type === 'number' ? 'number' : 'text'} value={condition.value} onChange={e => update({ conditions: form.conditions.map((c, i) => i === index ? { ...c, value: e.target.value } : c) })} placeholder={field?.type === 'number' ? 'e.g. 1000' : 'Enter a value'} />}</label><button type="button" className="auto-icon-button" aria-label={`Remove condition ${index + 1}`} onClick={() => update({ conditions: form.conditions.filter((_, i) => i !== index) })}><Trash2 size={17} /></button></div>; })}</div> : <p className="auto-soft-note">No conditions added. This flow will run for every matching event.</p>}</section>}
        {panel === 2 && <section className="auto-panel"><div className="auto-panel-head"><div><h2>WhatsApp messages</h2><p>Add up to {catalog.limits.maxSteps} approved templates. Each delay starts after the previous message.</p></div></div>{!connections.length && <div className="auto-soft-note">Connect WhatsApp to choose approved templates. <Link to="/dashboard/whatsapp-connect">Connect WhatsApp</Link></div>}{connections.length > 0 && <div className="auto-soft-note">Sending number: <strong>{connections.find(c => c.phoneNumberId === selectedPhone)?.displayPhoneNumber || selectedPhone}</strong>. Automations use your default connected number.</div>}{form.steps.map((step, index) => { const template = selectedTemplates[index]; const replies = quickReplies(template); const header = template?.components?.find(c => String(c.type).toUpperCase() === 'HEADER'); return <div className="auto-message" key={step._id || index}><div className="auto-message-head"><span className="auto-message-index">{index + 1}</span><div><strong>Message {index + 1}</strong><small>{formatWait(step.delayMinutes)}</small></div>{form.steps.length > 1 && <button type="button" className="auto-icon-button" aria-label={`Remove message ${index + 1}`} onClick={() => update({ steps: form.steps.filter((_, i) => i !== index) })}><Trash2 size={17} /></button>}</div><div className="auto-form-grid"><label className="auto-field">Wait before sending (minutes)<input type="number" min="0" max={catalog.limits.maxDelayMinutes} value={step.delayMinutes} onChange={e => updateStep(index, { delayMinutes: Number(e.target.value) })} /><small>60 = 1 hour, 1440 = 1 day.</small></label><label className="auto-field">Approved template<select value={template ? `${template.name}|${template.language}` : ''} onChange={e => selectTemplate(index, e.target.value)}><option value="">Choose a template</option>{templates.map(t => <option key={t._id} value={`${t.name}|${t.language}`}>{t.name} · {t.language}</option>)}</select>{step.templateName && !template && <small className="auto-field-warning">Template unavailable on this WhatsApp account: {step.templateName}</small>}</label></div>{template && <><div className="auto-template-preview"><span>MESSAGE PREVIEW</span><p>{sampleBody(templateBody(template), step.variables.map(v => sources.find(s => s.key === v.source)?.sample || v.fallback)) || 'This template has no body text.'}</p></div>{header && !['TEXT', ''].includes(String(header.format || '').toUpperCase()) && <label className="auto-field">{header.format} header URL<input type="url" value={step.headerMediaUrl || ''} onChange={e => updateStep(index, { headerMediaUrl: e.target.value })} placeholder="https://…" /></label>}{step.variables.length > 0 && <div className="auto-variable-list"><h3>Fill template variables</h3>{step.variables.map((v, vi) => <div className="auto-variable" key={v.slot}><strong>{`{{${v.slot}}}`}</strong><label>Use<select value={v.source} onChange={e => updateStep(index, { variables: step.variables.map((item, i) => i === vi ? { ...item, source: e.target.value } : item) })}>{sources.map(source => <option key={source.key} value={source.key}>{source.label}</option>)}</select></label><label>Fallback text<input value={v.fallback || ''} onChange={e => updateStep(index, { variables: step.variables.map((item, i) => i === vi ? { ...item, fallback: e.target.value } : item) })} placeholder="If missing" /></label></div>)}</div>}{replies.length > 0 && <div className="auto-variable-list"><h3>Quick reply actions</h3>{replies.map((reply, ri) => <label className="auto-reply" key={ri}><span>{reply.text || `Button ${ri + 1}`}</span><select value={step.buttonActions?.find(b => b.index === ri)?.action || 'none'} onChange={e => updateStep(index, { buttonActions: [...(step.buttonActions || []).filter(b => b.index !== ri), { index: ri, action: e.target.value }] })}>{catalog.buttonActions.map(action => <option key={action.key} value={action.key}>{action.label}</option>)}</select></label>)}</div>}</>}</div>; })}<button type="button" className="auto-button auto-add-message" disabled={form.steps.length >= catalog.limits.maxSteps} onClick={() => update({ steps: [...form.steps, emptyStep()] })}><Plus size={16} /> Add another message</button></section>}
        {panel === 3 && <section className="auto-panel"><div className="auto-panel-head"><div><h2>Sending safeguards</h2><p>Prevent messages at the wrong time or too frequently.</p></div></div><div className="auto-form-grid">{subject === 'cart' && <label className="auto-switch auto-span"><input type="checkbox" checked={form.rules.stopOnOrder} onChange={e => updateRules({ stopOnOrder: e.target.checked })} /><span><strong>Stop reminders when the customer places an order</strong><small>Waiting cart messages are cancelled.</small></span></label>}<label className="auto-field">Frequency cap (days)<input type="number" min="0" max="365" value={form.rules.frequencyCapDays} onChange={e => updateRules({ frequencyCapDays: Number(e.target.value) })} /><small>0 allows every qualifying event.</small></label>{subject === 'cart' && <label className="auto-field">Minimum cart value<input type="number" min="0" value={form.rules.minCartValue} onChange={e => updateRules({ minCartValue: Number(e.target.value) })} /></label>}<label className="auto-switch auto-span"><input type="checkbox" checked={form.rules.quietHours.enabled} onChange={e => updateQuiet({ enabled: e.target.checked })} /><span><strong>Pause messages during quiet hours</strong><small>Messages wait until quiet hours end.</small></span></label>{form.rules.quietHours.enabled && <><label className="auto-field">From<input type="time" value={form.rules.quietHours.start} onChange={e => updateQuiet({ start: e.target.value })} /></label><label className="auto-field">Until<input type="time" value={form.rules.quietHours.end} onChange={e => updateQuiet({ end: e.target.value })} /></label><label className="auto-field auto-span">Timezone<input value={form.rules.quietHours.timezone} onChange={e => updateQuiet({ timezone: e.target.value })} placeholder="Asia/Kolkata" /></label></>}</div></section>}
        {panel === 4 && <section className="auto-panel"><div className="auto-panel-head"><div><h2>Review and test</h2><p>Save your draft, preview sample values, then turn it on when ready.</p></div></div><div className="auto-review"><div><span>Trigger</span><strong>{catalog.triggers.find(t => t.key === form.trigger.event)?.label || '—'}</strong></div><div><span>Store</span><strong>{form.trigger.platform === 'any' ? 'Any connected store' : form.trigger.platform}</strong></div><div><span>Conditions</span><strong>{form.conditions.length || 'None'}</strong></div><div><span>Messages</span><strong>{form.steps.length}</strong></div></div><div className="auto-review-actions"><button type="button" className="auto-button" disabled={busy || !id || !saved} onClick={showPreview}><Eye size={16} /> Preview messages</button>{id && <Link className="auto-button" to={`${automationPath(id)}/report`}>View report <ArrowRight size={16} /></Link>}</div>{preview && <div className="auto-preview"><h3>{preview.source === 'sample' ? 'Sample data preview' : 'Latest store data preview'}</h3><p>Conditions {preview.conditionsMet ? 'match' : 'do not match'} this example. The real event will be checked when it arrives.</p>{preview.steps?.map(step => <div key={step.index}><strong>Message {step.index + 1} · {formatWait(step.delayMinutes)}</strong><p>{step.body || (step.templateFound ? 'Template has no body text.' : 'Choose an approved template for this step.')}</p>{step.missing?.length > 0 && <small>Missing values: {step.missing.join(', ')}</small>}</div>)}</div>}<div className="auto-test"><h3>Send a test WhatsApp message</h3><p>This sends a real approved template to your test number. Meta charges may apply.</p><div><label>WhatsApp number with country code<input type="tel" value={testPhone} onChange={e => setTestPhone(e.target.value)} placeholder="919800000000" /></label><label>Message<select value={testStep} onChange={e => setTestStep(Number(e.target.value))}>{form.steps.map((step, index) => <option key={index} value={index}>Message {index + 1}</option>)}</select></label><button type="button" className="auto-button" disabled={busy || !testPhone || !id || !saved} onClick={sendTest}><Send size={16} /> Send test</button></div></div></section>}
        <div className="auto-editor-footer"><div>{panel > 0 && <button type="button" className="auto-button" onClick={() => setPanel(panel - 1)}><ArrowLeft size={16} /> Back</button>}</div><div><button type="button" className="auto-button" disabled={Boolean(busy)} onClick={save}>{busy === 'save' ? 'Saving…' : form.status === 'active' ? 'Save changes' : 'Save draft'}</button>{panel < PANELS.length - 1 ? <button type="button" className="auto-button auto-primary" onClick={() => setPanel(panel + 1)}>Continue <ArrowRight size={16} /></button> : form.status === 'active' ? <button type="button" className="auto-button" disabled={Boolean(busy)} onClick={pause}>Pause workflow</button> : <button type="button" className="auto-button auto-primary" disabled={Boolean(busy) || !id || !saved} onClick={activate}><CirclePlay size={16} /> Turn on workflow</button>}</div></div>
      </div>
    </div>
  </>;
}
