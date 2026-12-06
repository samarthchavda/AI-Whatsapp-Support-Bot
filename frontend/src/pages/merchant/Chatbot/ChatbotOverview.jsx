import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bot, Plus, X } from 'lucide-react';
import api from '../../../services/api';
import { addKeyword, chatbotPath, errorText, initials, replyTypeLabel, timeAgo } from './chatbotUi';

const TONE_LABEL = { friendly: 'Friendly tone', professional: 'Professional tone', short: 'Short & simple tone' };
const TYPE_PILL = { order_status: 'cb-pill-order', ai: 'cb-pill-ai', handover: 'cb-pill-handover', template: 'cb-pill-neutral', text: 'cb-pill-keyword', buttons: 'cb-pill-keyword' };

function AnswerForm({ question, onSave, onCancel, busy }) {
  const [answer, setAnswer] = useState('');
  const [keywords, setKeywords] = useState(question.suggestedKeywords || []);
  const [draft, setDraft] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(answer, keywords); }}>
      <label className="cb-field">Reply the bot should send
        <textarea rows="3" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Write the answer once. The bot will use it next time." required />
      </label>
      <div className="cb-field">When customer types
        <div className="cb-tag-input">
          {keywords.map((k) => <span className="cb-keyword" key={k}>{k}<button type="button" aria-label={`Remove ${k}`} onClick={() => setKeywords(keywords.filter((x) => x !== k))}><X size={12} /></button></span>)}
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a word, press Enter"
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); setKeywords(addKeyword(keywords, draft)); setDraft(''); } }} />
        </div>
      </div>
      <div className="cb-actions">
        <button type="submit" className="cb-button cb-primary cb-small" disabled={busy || !answer.trim() || !keywords.length}>Save answer</button>
        <button type="button" className="cb-button cb-small" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export default function ChatbotOverview({ id }) {
  const [data, setData] = useState(null);
  const [setup, setSetup] = useState(null);
  const [connections, setConnections] = useState([]);
  const [botCount, setBotCount] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [answering, setAnswering] = useState(null);

  const load = useCallback(async () => {
    try {
      const [overview, list, conns] = await Promise.all([
        api.get(`/chatbot/${id}/overview`),
        api.get('/chatbot'),
        api.get('/whatsapp/connections').catch(() => ({ data: { data: [] } }))
      ]);
      setData(overview.data.data);
      setSetup(list.data.setup);
      setBotCount((list.data.data || []).length);
      setConnections(conns.data.data || []);
      setError('');
    } catch (err) {
      setError(errorText(err, 'Could not load the chatbot.'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const toggleBot = async () => {
    const next = data.chatbot.status === 'live' ? 'paused' : 'live';
    setBusy('status');
    setNotice('');
    try {
      const res = await api.post(`/chatbot/${id}/status`, { status: next });
      setNotice(res.data.warning || (next === 'live' ? 'Chatbot is live and replying on WhatsApp.' : 'Chatbot paused. Your regular AI replies take over on this number.'));
      await load();
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(''); }
  };

  const saveAnswer = async (question, answer, keywords) => {
    setBusy(question.id);
    try {
      await api.post(`/chatbot/${id}/questions/${question.id}/answer`, { answer, keywords });
      setAnswering(null);
      setNotice('Answer saved as a keyword reply. The bot will use it next time.');
      await load();
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(''); }
  };

  const dismiss = async (question) => {
    setBusy(question.id);
    try {
      await api.post(`/chatbot/${id}/questions/${question.id}/dismiss`);
      await load();
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(''); }
  };

  if (loading) return <div className="cb-loading"><div className="spinner" /></div>;
  if (!data) return <div className="cb-error" role="alert"><span>{error || 'Chatbot not found.'}</span> <Link to={chatbotPath()}>Back</Link></div>;

  const { chatbot, stats, rules, unanswered, recent } = data;
  const live = chatbot.status === 'live';
  const number = connections.find((c) => c.phoneNumberId === chatbot.phoneNumberId)?.displayPhoneNumber || chatbot.phoneNumberId;
  const maxUses = Math.max(1, ...rules.map((r) => r.usedCount || 0));

  return (
    <>
      <header className="cb-heading">
        <div>
          <span className="cb-eyebrow"><Bot size={13} aria-hidden="true" /> AI chatbot</span>
          <h1 className="page-title">AI Chatbot</h1>
          <p>{live ? 'Your chatbot is live and replying to customers on WhatsApp.' : 'Your chatbot is paused. Turn it on to start replying.'}</p>
        </div>
        <div className="cb-actions">
          {(botCount > 1 || connections.length > 1) && <Link className="cb-button" to={chatbotPath()}>All chatbots</Link>}
          <Link className="cb-button" to={chatbotPath(id, '/edit?step=3')}>Test chatbot</Link>
          <Link className="cb-button cb-primary" to={chatbotPath(id, '/edit')}>Edit chatbot</Link>
        </div>
      </header>

      {error && <div className="cb-error" role="alert"><span>{error}</span><button type="button" onClick={() => setError('')}>Dismiss</button></div>}
      {notice && <div className="cb-notice" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice('')}>Dismiss</button></div>}
      {setup && setup.botRepliesOn === false && (
        <div className="cb-lock">Bot replies are switched off for your account, so the chatbot will not reply. Turn on AI auto-reply on the <Link to="/dashboard/knowledge-base">Knowledge Base</Link> page.</div>
      )}

      <section className="cb-card cb-bot-card">
        <span className="cb-icon"><Bot size={22} aria-hidden="true" /></span>
        <div>
          <h2>{chatbot.name} <span className={`cb-pill cb-pill-dot ${live ? 'cb-pill-on' : 'cb-pill-off'}`}>{live ? 'Live' : 'Paused'}</span></h2>
          <p>{number} · {(chatbot.languages || []).join(', ')} · {TONE_LABEL[chatbot.tone] || 'Friendly tone'}</p>
          <small>
            {chatbot.liveSince ? `Live since ${new Date(chatbot.liveSince).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · ` : ''}
            {rules.length} keyword rule{rules.length === 1 ? '' : 's'}
            {chatbot.sources?.websiteScannedAt ? ` · Website read ${timeAgo(chatbot.sources.websiteScannedAt)}` : ''}
          </small>
        </div>
        <div className="cb-bot-switch">
          Bot {live ? 'on' : 'off'}
          <button type="button" role="switch" aria-checked={live} aria-label={live ? 'Pause chatbot' : 'Turn chatbot on'} className="cb-switch" disabled={busy === 'status'} onClick={toggleBot} />
        </div>
      </section>

      <div className="cb-stats">
        <div><span>Chats handled</span><strong>{stats.chats}</strong><small>Last 7 days</small></div>
        <div><span>Answered by bot</span><strong>{stats.chats ? `${stats.answeredPercent}%` : '—'}</strong><small>{stats.answeredByBot} of {stats.chats} chats</small></div>
        <div><span>Handed to team</span><strong>{stats.handedOver}</strong><small>Moved to Live Chat</small></div>
        <div><span>Order status replies</span><strong>{stats.orderStatusReplies}</strong><small>From your store orders</small></div>
      </div>

      <div className="cb-overview-grid">
        <div>
          <section className="cb-card">
            <div className="cb-card-head">
              <div><h2>Keyword performance</h2><p>Which replies customers trigger most.</p></div>
              <Link className="cb-button cb-soft cb-small" to={chatbotPath(id, '/edit?step=2')}>Manage rules</Link>
            </div>
            {rules.length ? (
              <div className="cb-table-wrap">
                <table className="cb-table">
                  <thead><tr><th>Keyword rule</th><th>Reply</th><th>Times used</th><th>Last used</th></tr></thead>
                  <tbody>
                    {rules.map((rule) => (
                      <tr key={rule.id}>
                        <td><strong>{rule.keywords.slice(0, 3).join(', ')}</strong>{rule.keywords.length > 3 && <small>+{rule.keywords.length - 3} more</small>}</td>
                        <td><span className={`cb-pill cb-pill-dot ${rule.enabled ? TYPE_PILL[rule.replyType] : ''}`}>{rule.enabled ? replyTypeLabel(rule.replyType) : 'Off'}</span></td>
                        <td><div className="cb-usage"><span><i style={{ width: `${Math.round(((rule.usedCount || 0) / maxUses) * 100)}%` }} /></span>{rule.usedCount || 0}</div></td>
                        <td>{rule.lastUsedAt ? timeAgo(rule.lastUsedAt) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="cb-empty">No keyword replies yet. <Link to={chatbotPath(id, '/edit?step=2')}>Add one</Link></div>}
          </section>

          <section className="cb-card">
            <div className="cb-card-head"><div><h2>Questions the bot could not answer</h2><p>Add an answer once and the bot will use it next time.</p></div></div>
            {unanswered.length ? (
              <div className="cb-questions">
                {unanswered.map((q) => (
                  <div className="cb-question" key={q.id}>
                    <div className="cb-question-top">
                      <div><strong>“{q.question}”</strong><small>Asked {q.count} time{q.count === 1 ? '' : 's'} · {timeAgo(q.lastAskedAt)}</small></div>
                      {answering !== q.id && (
                        <div className="cb-actions">
                          <button type="button" className="cb-button cb-small" onClick={() => setAnswering(q.id)}><Plus size={14} /> Add answer</button>
                          <button type="button" className="cb-link" disabled={busy === q.id} onClick={() => dismiss(q)}>Dismiss</button>
                        </div>
                      )}
                    </div>
                    {answering === q.id && (
                      <AnswerForm question={q} busy={busy === q.id} onCancel={() => setAnswering(null)} onSave={(answer, keywords) => saveAnswer(q, answer, keywords)} />
                    )}
                  </div>
                ))}
              </div>
            ) : <div className="cb-empty">No unanswered questions. When the AI cannot answer something, it shows up here.</div>}
          </section>
        </div>

        <section className="cb-card">
          <div className="cb-card-head"><div><h2>Recent conversations</h2><p>Latest chats on this number.</p></div></div>
          {recent.length ? (
            <div className="cb-recent">
              {recent.map((chat) => (
                <div key={chat.id}>
                  <span className="cb-avatar">{initials(chat.customerName)}</span>
                  <div className="cb-recent-text"><strong>{chat.customerName}</strong><small>“{chat.lastMessage || '…'}”</small></div>
                  <div className="cb-recent-meta">
                    {chat.handedOver && <span className="cb-pill cb-pill-dot cb-pill-handover">Handover</span>}
                    {timeAgo(chat.updatedAt)}
                  </div>
                </div>
              ))}
            </div>
          ) : <div className="cb-empty">No chats on this number yet.</div>}
          <div style={{ marginTop: 12, textAlign: 'center' }}>
            <Link className="cb-link" to="/dashboard/live-chat">Open in Live Chat <ArrowRight size={14} style={{ verticalAlign: '-2px' }} /></Link>
          </div>
        </section>
      </div>
    </>
  );
}
