import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Bot, Check, FileText, Globe, Hand, LayoutList, Lock, MessageSquare, Package, Plus,
  RotateCcw, Rocket, ShoppingBag, Sparkles, Trash2, X
} from 'lucide-react';
import api from '../../../services/api';
import WhatsAppPreview from './WhatsAppPreview';
import {
  DAYS, REPLY_TYPES, STEPS, TONES, addKeyword, chatbotPath, emptyRule, errorText, fillPreview, replyTypeLabel,
  freeNumbers, ruleProblems, ruleSummary, timeAgo, toForm, usableTemplate, usedNumbers
} from './chatbotUi';

const TYPE_ICON = { text: MessageSquare, buttons: LayoutList, template: FileText, order_status: Package, ai: Sparkles, handover: Hand };
const TYPE_PILL = { order_status: 'cb-pill-order', ai: 'cb-pill-ai', handover: 'cb-pill-handover', template: 'cb-pill-neutral', text: 'cb-pill-keyword', buttons: 'cb-pill-keyword' };
const clock = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function Switch({ checked, onChange, label, disabled }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="cb-switch" disabled={disabled} onClick={() => onChange(!checked)} />;
}

function TagInput({ values, onChange, placeholder, label }) {
  const [draft, setDraft] = useState('');
  const commit = () => { onChange(addKeyword(values, draft)); setDraft(''); };
  return (
    <div className="cb-tag-input">
      {values.map((value) => (
        <span className="cb-keyword" key={value}>{value}
          <button type="button" aria-label={`Remove ${value}`} onClick={() => onChange(values.filter((v) => v !== value))}><X size={12} /></button>
        </span>
      ))}
      <input
        value={draft}
        aria-label={label}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft.trim() && commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); }
          if (e.key === 'Backspace' && !draft && values.length) onChange(values.slice(0, -1));
        }}
      />
    </div>
  );
}

export default function ChatbotBuilder({ id, admin }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const step = Math.min(3, Math.max(1, Number(params.get('step')) || 1));
  const setStep = (next) => setParams({ step: String(next) }, { replace: true });

  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null);       // last saved chatbot from the server
  const [savedAt, setSavedAt] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [catalog, setCatalog] = useState({ aiAllowed: true });
  const [setup, setSetup] = useState({});
  const [connections, setConnections] = useState([]);
  const [otherBots, setOtherBots] = useState([]);   // chatbots on other numbers
  const [files, setFiles] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [errors, setErrors] = useState([]);
  const [notice, setNotice] = useState('');

  const [selected, setSelected] = useState(null);  // index of the rule being edited, or 'new'
  const [ruleDraft, setRuleDraft] = useState(null);
  const [ruleError, setRuleError] = useState('');

  const [chat, setChat] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [misses, setMisses] = useState(0);
  const [testPhone, setTestPhone] = useState('');
  const [typing, setTyping] = useState(false);

  const aiAllowed = catalog.aiAllowed !== false;

  // Load everything the builder needs.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, one, conns, kb] = await Promise.all([
          api.get('/chatbot'),
          id ? api.get(`/chatbot/${id}`) : Promise.resolve(null),
          api.get('/whatsapp/connections').catch(() => ({ data: { data: [] } })),
          api.get('/knowledge-base').catch(() => ({ data: { data: [] } }))
        ]);
        if (cancelled) return;
        setCatalog(list.data.catalog || { aiAllowed: true });
        setSetup(list.data.setup || {});
        setConnections(conns.data.data || []);
        setOtherBots((list.data.data || []).filter((bot) => String(bot._id) !== String(id || '')));
        setFiles((kb.data.data || []).filter((doc) => doc.isActive !== false && doc.fileType !== 'product'));
        if (one) {
          setSaved(one.data.data);
          setForm(toForm(one.data.data));
          setSavedAt(one.data.data.updatedAt);
        } else {
          const bots = list.data.data || [];
          const open = freeNumbers(conns.data.data || [], bots);
          if (bots.length && !open.length) {
            // Every connected number already has a chatbot: open the one on the default number.
            const existing = bots.find((bot) => bot.phoneNumberId === list.data.setup?.defaultPhoneNumberId) || bots[0];
            navigate(chatbotPath(existing._id, '/edit'), { replace: true });
            return;
          }
          setForm(toForm({ ...list.data.defaults, phoneNumberId: open[0]?.phoneNumberId || list.data.setup?.defaultPhoneNumberId || '' }));
        }
      } catch (err) {
        if (!cancelled) setError(errorText(err, 'Could not load the chatbot.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, navigate]);

  // Approved templates for the chosen number (template replies).
  const phoneNumberId = form?.phoneNumberId;
  useEffect(() => {
    if (!phoneNumberId) { setTemplates([]); return undefined; }
    let cancelled = false;
    api.get('/whatsapp/templates', { params: { phoneNumberId } })
      .then((res) => { if (!cancelled) setTemplates((res.data.data || []).filter(usableTemplate)); })
      .catch(() => { if (!cancelled) setTemplates([]); });
    return () => { cancelled = true; };
  }, [phoneNumberId]);

  const update = (patch) => { setForm((f) => ({ ...f, ...patch })); setDirty(true); };
  const updateIn = (key, patch) => { setForm((f) => ({ ...f, [key]: { ...f[key], ...patch } })); setDirty(true); };

  /** Saves the form. Creates the chatbot first time. Returns the chatbot id, or null on error. */
  const save = useCallback(async (nextForm = form, { quiet = false, nextStep } = {}) => {
    setBusy('save');
    setError('');
    setErrors([]);
    try {
      const res = id ? await api.put(`/chatbot/${id}`, nextForm) : await api.post('/chatbot', nextForm);
      const bot = res.data.data;
      setSaved(bot);
      setForm(toForm(bot));
      setSavedAt(new Date().toISOString());
      setDirty(false);
      if (!quiet) setNotice('Draft saved.');
      if (!id) {
        navigate(`${chatbotPath(bot._id, '/edit')}?step=${nextStep || step}`, { replace: true });
      } else if (nextStep) {
        setStep(nextStep);
      }
      return bot._id;
    } catch (err) {
      setError(errorText(err, 'Could not save the chatbot.'));
      setErrors(err.response?.data?.errors || []);
      return null;
    } finally {
      setBusy('');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, id, navigate, step]);

  const goLive = async (status = 'live') => {
    const botId = dirty || !id ? await save(form, { quiet: true }) : id;
    if (!botId) return;
    setBusy('status');
    try {
      const res = await api.post(`/chatbot/${botId}/status`, { status });
      if (status === 'live') {
        navigate(chatbotPath(botId), { replace: false });
        return;
      }
      setSaved(res.data.data);
      setNotice('Chatbot paused.');
    } catch (err) {
      setError(errorText(err));
      setErrors(err.response?.data?.errors || []);
    } finally {
      setBusy('');
    }
  };

  const scanWebsite = async () => {
    const botId = dirty || !id ? await save(form, { quiet: true }) : id;
    if (!botId || !id) return;
    setBusy('scan');
    try {
      const res = await api.post(`/chatbot/${botId}/website/scan`);
      setSaved((s) => ({ ...s, sources: { ...s.sources, websiteScannedAt: res.data.data.scannedAt } }));
      setNotice(`Website read: ${res.data.data.characters.toLocaleString()} characters added to your knowledge.`);
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(''); }
  };

  // Rules
  const openRule = (index) => {
    setSelected(index);
    setRuleError('');
    setRuleDraft(index === 'new' ? emptyRule() : { ...form.rules[index], keywords: [...form.rules[index].keywords], buttons: [...form.rules[index].buttons] });
  };
  const closeRule = () => { setSelected(null); setRuleDraft(null); setRuleError(''); };
  const saveRule = async () => {
    const clean = { ...ruleDraft, buttons: ruleDraft.buttons.map((b) => b.trim()).filter(Boolean) };
    const problems = ruleProblems(clean, aiAllowed);
    if (problems.length) { setRuleError(problems[0]); return; }
    const rules = selected === 'new' ? [...form.rules, clean] : form.rules.map((r, i) => (i === selected ? clean : r));
    const ok = await save({ ...form, rules }, { quiet: true });
    if (ok) { setNotice('Keyword rule saved.'); closeRule(); }
  };
  const deleteRule = async () => {
    if (selected === 'new') { closeRule(); return; }
    if (!window.confirm('Delete this keyword rule?')) return;
    const ok = await save({ ...form, rules: form.rules.filter((_, i) => i !== selected) }, { quiet: true });
    if (ok) { setNotice('Keyword rule deleted.'); closeRule(); }
  };
  const toggleRule = (index, enabled) => save({ ...form, rules: form.rules.map((r, i) => (i === index ? { ...r, enabled } : r)) }, { quiet: true });

  // Test chat
  const sendTest = async () => {
    const message = chatInput.trim();
    if (!message || !id) return;
    setChat((c) => [...c, { from: 'me', text: message, time: clock() }]);
    setChatInput('');
    setTyping(true);
    try {
      const res = await api.post(`/chatbot/${id}/test`, { message, misses, testPhone, draft: form });
      const reply = res.data.data;
      setMisses(reply.misses || 0);
      setChat((c) => [...c, { from: 'bot', label: reply.label, text: reply.message, buttons: reply.buttons, handover: reply.handover, time: clock() }]);
    } catch (err) {
      setChat((c) => [...c, { from: 'bot', label: 'ERROR', text: errorText(err, 'The test message failed.'), time: clock() }]);
    } finally {
      setTyping(false);
    }
  };

  const number = useMemo(() => connections.find((c) => c.phoneNumberId === form?.phoneNumberId), [connections, form]);
  const storeName = admin?.businessName || form?.name || 'Your store';
  const welcome = form?.rules.find((r) => r.enabled && ['buttons', 'text'].includes(r.replyType) && r.keywords.some((k) => ['hi', 'hello'].includes(k)));

  if (loading) return <div className="cb-loading"><div className="spinner" /></div>;
  if (!form) return <div className="cb-error" role="alert"><span>{error || 'Chatbot not found.'}</span> <Link to={chatbotPath()}>Back</Link></div>;

  const enabledRules = form.rules.filter((r) => r.enabled).length;
  const status = saved?.status || 'draft';
  const knowledgeParts = [
    form.sources.products && setup.storeConnected ? 'store products' : null,
    form.sources.websiteUrl ? 'website' : null,
    files.length ? `${files.length} file${files.length === 1 ? '' : 's'}` : null,
    form.about ? 'business details' : null
  ].filter(Boolean);

  return (
    <>
      <header className="cb-heading">
        <div>
          <span className="cb-eyebrow"><Bot size={13} aria-hidden="true" /> AI chatbot</span>
          <h1 className="page-title">{id ? (status === 'draft' ? 'Create chatbot' : 'Edit chatbot') : 'Create chatbot'}</h1>
          <p>Step {step} of 3 — {step === 1 ? 'tell the chatbot about your business.' : step === 2 ? 'set what the bot replies when customers type certain words.' : 'test the bot, set handover to your team, then go live.'}</p>
        </div>
        <div className="cb-actions">
          {id && status !== 'draft' && <Link className="cb-button" to={chatbotPath(id)}>Overview</Link>}
          <span className="cb-saved">{dirty ? 'Unsaved changes' : savedAt ? `${status === 'draft' ? 'Draft' : status === 'live' ? 'Live' : 'Paused'} · saved ${timeAgo(savedAt)}` : 'Not saved yet'}</span>
        </div>
      </header>

      <nav className="cb-stepper" aria-label="Chatbot setup steps">
        {STEPS.map((item, index) => (
          <React.Fragment key={item.key}>
            {index > 0 && <span className={`cb-stepper-line ${step > index ? 'done' : ''}`} />}
            <button type="button" className={step === item.key ? 'active' : step > item.key ? 'done' : ''} aria-current={step === item.key ? 'step' : undefined}
              onClick={() => (!id && item.key > 1 ? save(form, { quiet: true, nextStep: item.key }) : setStep(item.key))}>
              <span>{step > item.key ? <Check size={14} /> : item.key}</span>
              <div><small>STEP {item.key}</small><strong>{item.label}</strong></div>
            </button>
          </React.Fragment>
        ))}
      </nav>

      {error && (
        <div className="cb-error" role="alert">
          <span>{error}{errors.length > 1 && <><br />{errors.slice(1).map((e) => <React.Fragment key={e}>{e}<br /></React.Fragment>)}</>}</span>
          <button type="button" onClick={() => { setError(''); setErrors([]); }}>Dismiss</button>
        </div>
      )}
      {notice && <div className="cb-notice" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice('')}>Dismiss</button></div>}

      {step === 1 && (
        <div className="cb-grid">
          <div>
            <section className="cb-card">
              <div className="cb-card-head"><div><h2>Basics</h2><p>Name your chatbot and pick the WhatsApp number it will reply on.</p></div></div>
              <div className="cb-form-grid">
                <label className="cb-field">Chatbot name
                  <input value={form.name} maxLength={80} onChange={(e) => update({ name: e.target.value })} placeholder="e.g. Riya Fashion Assistant" />
                  <small>Only you see this name.</small>
                </label>
                <label className="cb-field">WhatsApp number
                  <select value={form.phoneNumberId} onChange={(e) => update({ phoneNumberId: e.target.value })} disabled={Boolean(id && status === 'live')}>
                    {!connections.length && <option value="">No WhatsApp number connected</option>}
                    {connections.map((c) => {
                      const taken = usedNumbers(otherBots).has(c.phoneNumberId);
                      return <option key={c.phoneNumberId} value={c.phoneNumberId} disabled={taken}>{c.displayPhoneNumber}{c.isDefault ? ' (default)' : ''}{taken ? ' · has a chatbot' : ''}</option>;
                    })}
                  </select>
                  <small>{connections.length ? 'The bot replies to every chat on this number.' : <>Connect a number first: <Link to="/dashboard/whatsapp-connect">Connect WhatsApp</Link></>}</small>
                </label>
              </div>
              <div style={{ marginTop: 18 }}>
                <p className="cb-label">Reply languages</p>
                <div className="cb-chips">
                  {(catalog.languages || ['English', 'Hindi', 'Gujarati']).map((language) => {
                    const on = form.languages.includes(language);
                    return (
                      <button key={language} type="button" className={`cb-chip ${on ? 'on' : ''}`} aria-pressed={on}
                        onClick={() => update({ languages: on ? (form.languages.length > 1 ? form.languages.filter((l) => l !== language) : form.languages) : [...form.languages, language] })}>
                        {on && <Check size={13} />}{language}
                      </button>
                    );
                  })}
                </div>
                <small className="cb-hint">The bot replies in the language the customer writes in, from the ones you pick.</small>
              </div>
              <div style={{ marginTop: 18 }}>
                <p className="cb-label">Reply tone</p>
                <div className="cb-segment" role="radiogroup" aria-label="Reply tone">
                  {TONES.map((tone) => (
                    <button key={tone.key} type="button" role="radio" aria-checked={form.tone === tone.key} className={form.tone === tone.key ? 'on' : ''} onClick={() => update({ tone: tone.key })}>{tone.label}</button>
                  ))}
                </div>
              </div>
            </section>

            <section className="cb-card">
              <div className="cb-card-head"><div><h2>Business knowledge</h2><p>The AI uses this to answer questions that don’t match a keyword.</p></div></div>
              {!aiAllowed && <div className="cb-lock"><Lock size={13} style={{ verticalAlign: '-2px' }} /> AI answers from your business knowledge are on the Growth and Premium plans. Keyword replies, buttons, templates, order status and handover work on your plan. <Link to="/dashboard/billing">See plans</Link></div>}
              <label className="cb-field">About your business
                <textarea rows="4" maxLength={2000} value={form.about} disabled={!aiAllowed} onChange={(e) => update({ about: e.target.value })}
                  placeholder="We sell handmade cotton kurtas from Ahmedabad. Free shipping above ₹999. COD available across India. Delivery in 3–5 days." />
                <small>Write it like you would explain it to a new staff member.</small>
              </label>
              <p className="cb-label">Knowledge sources</p>
              <div className="cb-source">
                <span className="cb-icon"><ShoppingBag size={17} /></span>
                <div><strong>Store products & order status</strong><small>{setup.storeConnected ? 'Store connected · the bot can share order status' : 'No store connected yet'}</small></div>
                {setup.storeConnected
                  ? <Switch checked={form.sources.products} label="Use store products" onChange={(v) => updateIn('sources', { products: v })} />
                  : <Link className="cb-link" to="/dashboard/shopify">Connect</Link>}
              </div>
              <div className="cb-source" style={{ flexWrap: 'wrap' }}>
                <span className="cb-icon"><Globe size={17} /></span>
                <div>
                  <strong>Website</strong>
                  <small>{saved?.sources?.websiteScannedAt && saved.sources.websiteUrl === form.sources.websiteUrl ? `Read ${timeAgo(saved.sources.websiteScannedAt)}` : 'One page, like your home or FAQ page'}</small>
                  <div className="cb-source-input">
                    <input className="cb-input" type="url" value={form.sources.websiteUrl} disabled={!aiAllowed} placeholder="https://yourstore.in/faq" aria-label="Website address"
                      onChange={(e) => updateIn('sources', { websiteUrl: e.target.value })} />
                    <button type="button" className="cb-button" disabled={!aiAllowed || !form.sources.websiteUrl || busy === 'scan' || !id} onClick={scanWebsite}
                      title={!id ? 'Save the draft first' : undefined}>
                      {busy === 'scan' ? 'Reading…' : saved?.sources?.websiteScannedAt ? 'Re-scan' : 'Read website'}
                    </button>
                  </div>
                </div>
              </div>
              <div className="cb-source">
                <span className="cb-icon"><FileText size={17} /></span>
                <div><strong>FAQ & policy files</strong><small>PDF files from your Knowledge Base</small></div>
                <Link className="cb-button cb-soft cb-small" to="/dashboard/knowledge-base">Manage files</Link>
              </div>
              {files.length > 0 && <div className="cb-files">{files.map((f) => <span className="cb-file" key={f._id}><FileText size={12} />{f.title}</span>)}</div>}
            </section>
          </div>

          <div className="cb-side">
            <section className="cb-card">
              <div className="cb-card-head"><div><h2>Live preview</h2><p>How the first reply will look.</p></div></div>
              <WhatsAppPreview
                title={storeName}
                messages={welcome ? [
                  { from: 'me', text: 'Hi', time: '10:41 AM' },
                  { from: 'bot', label: `KEYWORD · ${welcome.keywords[0]}`, text: fillPreview(welcome.message, { name: 'Priya', store_name: storeName }), buttons: welcome.buttons, time: '10:41 AM' }
                ] : [{ from: 'me', text: 'Hi', time: '10:41 AM' }]}
              />
            </section>
            <div className="cb-note"><strong>Tip</strong><br />Add your return policy and size chart. These are the questions customers ask most.</div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="cb-grid">
          <div>
            <section className="cb-card">
              <div className="cb-card-head">
                <div><h2>Keyword replies</h2><p>When a message contains one of these words, the bot sends this reply.</p></div>
                <button type="button" className="cb-button cb-primary" onClick={() => openRule('new')}><Plus size={16} /> Add keyword rule</button>
              </div>
              {form.rules.length ? (
                <div className="cb-rules">
                  <div className="cb-rules-head"><span>Customer types</span><span>Bot replies</span><span>On</span></div>
                  {form.rules.map((rule, index) => (
                    <div key={rule._id || index} role="button" tabIndex={0} className={`cb-rule ${selected === index ? 'selected' : ''} ${rule.enabled ? '' : 'off'}`}
                      onClick={() => openRule(index)} onKeyDown={(e) => { if (e.key === 'Enter') openRule(index); }}>
                      <div className="cb-keywords">{rule.keywords.slice(0, 5).map((k) => <span className="cb-keyword" key={k}>{k}</span>)}{rule.keywords.length > 5 && <span className="cb-hint">+{rule.keywords.length - 5}</span>}</div>
                      <div className="cb-rule-reply">
                        <span className={`cb-pill cb-pill-dot ${TYPE_PILL[rule.replyType]}`}>{replyTypeLabel(rule.replyType)}{rule.replyType === 'ai' && !aiAllowed ? ' · upgrade' : ''}</span>
                        <p>{ruleSummary(rule)}</p>
                        {rule.replyType === 'buttons' && rule.buttons.length > 0 && <div className="cb-rule-buttons">{rule.buttons.map((b) => <span key={b}>{b}</span>)}</div>}
                      </div>
                      <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} role="presentation">
                        <Switch checked={rule.enabled} label={`Turn ${rule.enabled ? 'off' : 'on'} rule ${rule.keywords[0] || index + 1}`} disabled={busy === 'save'} onChange={(v) => toggleRule(index, v)} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : <div className="cb-empty">No keyword replies yet. Add your first rule.</div>}
            </section>

            <section className="cb-card">
              <div className="cb-card-head"><div><h2>When no keyword matches</h2><p>What the bot does with any other message.</p></div></div>
              <div className="cb-options" role="radiogroup" aria-label="When no keyword matches">
                {[
                  { mode: 'ai', title: 'Let AI answer from business knowledge', text: 'Uses your business details, website, files and store products.', locked: !aiAllowed },
                  { mode: 'fixed', title: 'Send a fixed message', text: 'For example: “Thanks! Our team will reply soon.”' },
                  { mode: 'handover', title: 'Hand over to your team', text: 'Every unmatched message goes to Live Chat.' }
                ].map((option) => (
                  <label key={option.mode} className={`cb-option ${form.fallback.mode === option.mode ? 'on' : ''} ${option.locked ? 'locked' : ''}`}>
                    <input type="radio" name="fallback" checked={form.fallback.mode === option.mode} disabled={option.locked}
                      onChange={() => updateIn('fallback', { mode: option.mode })} />
                    <div style={{ flex: 1 }}>
                      <strong>{option.title}{option.locked && <> <Lock size={12} /> Growth & Scale</>}</strong>
                      <small>{option.text}</small>
                      {option.mode === 'fixed' && form.fallback.mode === 'fixed' && (
                        <textarea className="cb-input" rows="2" maxLength={1024} value={form.fallback.fixedMessage} aria-label="Fixed message"
                          onChange={(e) => updateIn('fallback', { fixedMessage: e.target.value })} />
                      )}
                    </div>
                  </label>
                ))}
              </div>
              {aiAllowed && form.fallback.mode === 'ai' && (
                <div className="cb-toggle-row" style={{ marginTop: 10 }}>
                  <div><strong>If the AI is not sure, hand the chat over to your team</strong><small>Instead of guessing, the chat goes to Live Chat.</small></div>
                  <Switch checked={form.handover.onUnsure} label="Hand over when AI is not sure" onChange={(v) => updateIn('handover', { onUnsure: v })} />
                </div>
              )}
            </section>
          </div>

          <div className="cb-side">
            {ruleDraft ? (
              <section className="cb-card">
                <div className="cb-card-head">
                  <div><h2>{selected === 'new' ? 'New keyword rule' : 'Edit keyword rule'}</h2></div>
                  <span className={`cb-pill cb-pill-dot ${ruleDraft.enabled ? 'cb-pill-on' : ''}`}>{ruleDraft.enabled ? 'On' : 'Off'}</span>
                </div>
                <div className="cb-field">When customer types
                  <TagInput values={ruleDraft.keywords} label="Keywords" placeholder="Type a word, press Enter" onChange={(keywords) => setRuleDraft({ ...ruleDraft, keywords })} />
                  <small>Add all the ways customers may say it, in any language.</small>
                </div>
                <p className="cb-label">Match</p>
                <div className="cb-segment" role="radiogroup" aria-label="Match" style={{ marginBottom: 16 }}>
                  <button type="button" role="radio" aria-checked={ruleDraft.match === 'contains'} className={ruleDraft.match === 'contains' ? 'on' : ''} onClick={() => setRuleDraft({ ...ruleDraft, match: 'contains' })}>Message contains the word</button>
                  <button type="button" role="radio" aria-checked={ruleDraft.match === 'exact'} className={ruleDraft.match === 'exact' ? 'on' : ''} onClick={() => setRuleDraft({ ...ruleDraft, match: 'exact' })}>Exact message only</button>
                </div>
                <p className="cb-label">Reply with</p>
                <div className="cb-reply-types" role="radiogroup" aria-label="Reply with">
                  {REPLY_TYPES.map((type) => {
                    const Icon = TYPE_ICON[type.key];
                    const locked = type.key === 'ai' && !aiAllowed;
                    return (
                      <button key={type.key} type="button" role="radio" aria-checked={ruleDraft.replyType === type.key} className={ruleDraft.replyType === type.key ? 'on' : ''} disabled={locked}
                        title={locked ? 'AI answers are on the Growth and Premium plans' : type.hint} onClick={() => setRuleDraft({ ...ruleDraft, replyType: type.key })}>
                        {locked ? <Lock size={14} /> : <Icon size={15} />}{type.label}
                      </button>
                    );
                  })}
                </div>
                <small className="cb-hint" style={{ display: 'block', marginBottom: 14 }}>{REPLY_TYPES.find((t) => t.key === ruleDraft.replyType)?.hint}</small>

                {['text', 'buttons'].includes(ruleDraft.replyType) && (
                  <label className="cb-field">Message
                    <textarea rows="4" maxLength={1024} value={ruleDraft.message} onChange={(e) => setRuleDraft({ ...ruleDraft, message: e.target.value })} placeholder="You can return or exchange within 7 days of delivery." />
                    <span className="cb-inserts">Insert:
                      {['name', 'order_no', 'store_name'].map((p) => (
                        <button key={p} type="button" onClick={() => setRuleDraft({ ...ruleDraft, message: `${ruleDraft.message}{{${p}}}` })}>{`{{${p}}}`}</button>
                      ))}
                    </span>
                  </label>
                )}
                {ruleDraft.replyType === 'buttons' && (
                  <div className="cb-field">Buttons <small>Up to 3, 20 characters each. A tap sends the button text, so add it as a keyword on another rule.</small>
                    {[0, 1, 2].map((i) => (
                      <input key={i} className="cb-input" maxLength={20} value={ruleDraft.buttons[i] || ''} placeholder={`Button ${i + 1}`} aria-label={`Button ${i + 1}`}
                        onChange={(e) => { const buttons = [...ruleDraft.buttons]; buttons[i] = e.target.value; setRuleDraft({ ...ruleDraft, buttons }); }} />
                    ))}
                  </div>
                )}
                {ruleDraft.replyType === 'template' && (
                  <label className="cb-field">Approved template
                    <select value={ruleDraft.templateName ? `${ruleDraft.templateName}|${ruleDraft.templateLanguage}` : ''}
                      onChange={(e) => { const [templateName = '', templateLanguage = 'en_US'] = e.target.value.split('|'); setRuleDraft({ ...ruleDraft, templateName, templateLanguage }); }}>
                      <option value="">Choose a template</option>
                      {templates.map((t) => <option key={t._id} value={`${t.name}|${t.language}`}>{t.name} · {t.language}</option>)}
                    </select>
                    <small>{templates.length ? 'Only approved templates without variables or a media header can be used here.' : <>No usable templates. <Link to="/dashboard/templates">Create one</Link> without variables.</>}</small>
                  </label>
                )}
                {ruleError && <div className="cb-error" role="alert" style={{ marginBottom: 12 }}><span>{ruleError}</span></div>}
                <div className="cb-toggle-row">
                  <div><strong>Rule is on</strong><small>Switched-off rules are skipped.</small></div>
                  <Switch checked={ruleDraft.enabled} label="Rule on" onChange={(enabled) => setRuleDraft({ ...ruleDraft, enabled })} />
                </div>
                <div className="cb-editor-actions">
                  <button type="button" className="cb-button cb-danger cb-small" onClick={deleteRule}><Trash2 size={14} /> {selected === 'new' ? 'Discard' : 'Delete'}</button>
                  <div>
                    <button type="button" className="cb-button" onClick={closeRule}>Cancel</button>
                    <button type="button" className="cb-button cb-primary" disabled={busy === 'save'} onClick={saveRule}>Save rule</button>
                  </div>
                </div>
              </section>
            ) : (
              <section className="cb-card">
                <h2>Pick a rule to edit</h2>
                <p className="cb-sub" style={{ marginTop: 6 }}>Click a rule on the left, or add a new one. Exact matches win first, then the longest matching words.</p>
              </section>
            )}
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="cb-grid">
          <div>
            <section className="cb-card">
              <div className="cb-card-head"><div><h2>Hand over to your team</h2><p>When should the bot stop and let a person reply?</p></div></div>
              <div className="cb-toggle-row">
                <div><strong>Customer asks for a person</strong><small>Words like “agent”, “human”, “call me”</small></div>
                <Switch checked={form.handover.onRequest} label="Hand over when customer asks" onChange={(v) => updateIn('handover', { onRequest: v })} />
              </div>
              <div className="cb-toggle-row">
                <div><strong>AI is not sure about the answer</strong><small>{aiAllowed ? 'Instead of guessing, the chat goes to your team' : 'Available with AI answers on Growth and Scale'}</small></div>
                <Switch checked={aiAllowed && form.handover.onUnsure} disabled={!aiAllowed} label="Hand over when AI is not sure" onChange={(v) => updateIn('handover', { onUnsure: v })} />
              </div>
              <div className="cb-toggle-row">
                <div>
                  <strong>
                    <select className="cb-input" style={{ width: 'auto', minHeight: 30, padding: '3px 8px', marginRight: 6 }} aria-label="Messages in a row" value={form.handover.afterMisses || 3}
                      disabled={!form.handover.afterMisses} onChange={(e) => updateIn('handover', { afterMisses: Number(e.target.value) })}>
                      {[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    messages in a row with no match
                  </strong>
                  <small>Customer seems stuck</small>
                </div>
                <Switch checked={Boolean(form.handover.afterMisses)} label="Hand over when customer is stuck" onChange={(v) => updateIn('handover', { afterMisses: v ? 3 : 0 })} />
              </div>
              <label className="cb-field" style={{ marginTop: 10 }}>Handover message
                <textarea rows="2" maxLength={1024} value={form.handover.message} onChange={(e) => updateIn('handover', { message: e.target.value })} />
              </label>
              <div className="cb-note" style={{ marginBottom: 0 }}><strong>In Live Chat</strong><br />Handed-over chats show up for your team. The bot stays quiet in that chat until it is resolved.</div>
            </section>

            <section className="cb-card">
              <div className="cb-card-head">
                <div><h2>Working hours</h2><p>The bot always replies. Outside these hours the handover message says your team is offline.</p></div>
                <Switch checked={form.workingHours.enabled} label="Use working hours" onChange={(v) => updateIn('workingHours', { enabled: v })} />
              </div>
              {form.workingHours.enabled && (
                <>
                  <div className="cb-chips">
                    {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                      const on = form.workingHours.days.includes(day);
                      return <button key={day} type="button" className={`cb-chip ${on ? 'on' : ''}`} aria-pressed={on}
                        onClick={() => updateIn('workingHours', { days: on ? form.workingHours.days.filter((d) => d !== day) : [...form.workingHours.days, day] })}>{DAYS[day]}</button>;
                    })}
                  </div>
                  <div className="cb-hours">
                    <input className="cb-input" type="time" aria-label="Opens at" value={form.workingHours.start} onChange={(e) => updateIn('workingHours', { start: e.target.value })} />
                    <span className="cb-hint">to</span>
                    <input className="cb-input" type="time" aria-label="Closes at" value={form.workingHours.end} onChange={(e) => updateIn('workingHours', { end: e.target.value })} />
                  </div>
                  <label className="cb-field">Message outside working hours
                    <textarea rows="2" maxLength={1024} value={form.workingHours.outsideMessage} onChange={(e) => updateIn('workingHours', { outsideMessage: e.target.value })} />
                  </label>
                </>
              )}
            </section>

            <section className="cb-card">
              <div className="cb-card-head"><div><h2>Ready to go live</h2><p>Check once and turn it on.</p></div></div>
              <div className="cb-checklist">
                <span className={number ? '' : 'missing'}>{number ? <Check size={13} /> : <X size={13} />} WhatsApp number {number?.displayPhoneNumber || 'not chosen'}</span>
                <span className={enabledRules ? '' : 'missing'}>{enabledRules ? <Check size={13} /> : <X size={13} />} {form.rules.length} keyword rules ({enabledRules} on)</span>
                <span className={knowledgeParts.length || !aiAllowed ? '' : 'missing'}><Check size={13} /> Knowledge: {aiAllowed ? (knowledgeParts.join(', ') || 'none yet') : 'keyword replies only'}</span>
                <span className={form.handover.onRequest ? '' : 'missing'}><Check size={13} /> Handover to Live Chat {form.handover.onRequest ? 'set' : 'off'}</span>
              </div>
              {setup.botRepliesOn === false && <div className="cb-lock">Bot replies are switched off for your account. Turn on AI auto-reply on the <Link to="/dashboard/knowledge-base">Knowledge Base</Link> page, or the chatbot will not reply.</div>}
              <div className="cb-golive">
                <div>
                  <strong>{status === 'live' ? 'Chatbot is live' : 'Chatbot is off'}</strong>
                  <small>{status === 'live' ? 'It replies to new WhatsApp messages on this number.' : 'Turning it on starts replying to all new WhatsApp messages on this number.'}</small>
                </div>
                {status === 'live'
                  ? <button type="button" className="cb-button" disabled={Boolean(busy)} onClick={() => goLive('paused')}>Pause</button>
                  : <button type="button" className="cb-button cb-primary" disabled={Boolean(busy)} onClick={() => goLive('live')}><Rocket size={15} /> Go live</button>}
              </div>
            </section>
          </div>

          <div className="cb-side">
            <section className="cb-card">
              <div className="cb-card-head">
                <div><h2>Test your chatbot</h2><p>Type like a customer. Nothing is sent to real customers.</p></div>
                <button type="button" className="cb-button cb-small" onClick={() => { setChat([]); setMisses(0); }}><RotateCcw size={13} /> Reset</button>
              </div>
              {!id ? <div className="cb-note">Save the draft to start testing.</div> : (
                <>
                  <WhatsAppPreview
                    title={storeName}
                    subtitle="Test mode · only you see this"
                    messages={chat}
                    typing={typing}
                    input={{ value: chatInput, onChange: setChatInput, onSend: sendTest, disabled: typing, placeholder: 'Type a message to test…' }}
                  />
                  <label className="cb-field" style={{ marginTop: 12, marginBottom: 0 }}>Test phone for order status (optional)
                    <input type="tel" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="919800000000" />
                  </label>
                  <div className="cb-legend">Labels show why the bot replied:
                    <span className="cb-pill cb-pill-dot cb-pill-keyword">Keyword</span>
                    <span className="cb-pill cb-pill-dot cb-pill-order">Order</span>
                    <span className="cb-pill cb-pill-dot cb-pill-ai">AI</span>
                    <span className="cb-pill cb-pill-dot cb-pill-handover">Handover</span>
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
      )}

      <div className="cb-footer">
        <div>
          {step > 1 ? <button type="button" className="cb-button" onClick={() => setStep(step - 1)}><ArrowLeft size={15} /> Back</button>
            : <Link className="cb-button" to={id && status !== 'draft' ? chatbotPath(id) : '/dashboard'}><ArrowLeft size={15} /> {id && status !== 'draft' ? 'Overview' : 'Cancel'}</Link>}
          <span className="cb-footer-step">Step {step} of 3</span>
        </div>
        <div>
          <button type="button" className="cb-button" disabled={busy === 'save'} onClick={() => save()}>{busy === 'save' ? 'Saving…' : 'Save draft'}</button>
          {step < 3
            ? <button type="button" className="cb-button cb-primary" disabled={Boolean(busy)} onClick={() => save(form, { quiet: true, nextStep: step + 1 })}>Next: {STEPS[step].label} <ArrowRight size={15} /></button>
            : status === 'live'
              ? <button type="button" className="cb-button cb-primary" disabled={Boolean(busy)} onClick={async () => { const ok = await save(form, { quiet: true }); if (ok) navigate(chatbotPath(id)); }}>Save & close</button>
              : <button type="button" className="cb-button cb-primary" disabled={Boolean(busy)} onClick={() => goLive('live')}><Rocket size={15} /> Go live</button>}
        </div>
      </div>
    </>
  );
}
