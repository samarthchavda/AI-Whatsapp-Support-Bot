import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { BookOpen, Bot, Check, Plus } from 'lucide-react';
import api from '../../../services/api';
import WhatsAppPreview from './WhatsAppPreview';
import { chatbotPath, errorText, freeNumbers, timeAgo } from './chatbotUi';

export const GUIDE_URL = '/guide/Kwickbot_AI_Chatbot_Guide.pdf';
const TONE_LABEL = { friendly: 'Friendly', professional: 'Professional', short: 'Short & simple' };

const SAMPLE = [
  { from: 'me', text: 'Hi', time: '10:41 AM' },
  { from: 'bot', text: 'Hi Priya, welcome! How can we help you today?', time: '10:41 AM', buttons: ['Track my order', 'Ask a question', 'Talk to our team'] },
  { from: 'me', text: 'Track my order', time: '10:42 AM' },
  { from: 'bot', label: 'ORDER STATUS', text: 'Your order #1044 is shipped.\nTracking: 1234 5678 9012', time: '10:42 AM' }
];

const HOW = [
  { step: 1, time: '~10 min', title: 'Basics & knowledge', text: 'Choose your WhatsApp number, add business details, your website and FAQ files.' },
  { step: 2, time: '~10 min', title: 'Keyword replies', text: 'Set what the bot replies when customers type words like “hi”, “order status” or “return”.' },
  { step: 3, time: '~5 min', title: 'Test & go live', text: 'Chat with the bot in a test preview, set handover to your team and working hours, then turn it on.' }
];

const openPath = (bot) => (bot.status === 'draft' ? chatbotPath(bot._id, '/edit') : chatbotPath(bot._id));

/** One chatbot per WhatsApp number: lists them and lets the merchant add one for a free number. */
function ChatbotList({ chatbots, connections }) {
  const free = freeNumbers(connections, chatbots);
  const numberLabel = (id) => connections.find((c) => c.phoneNumberId === id)?.displayPhoneNumber || id;
  return (
    <>
      <header className="cb-heading">
        <div>
          <span className="cb-eyebrow"><Bot size={13} aria-hidden="true" /> AI chatbot</span>
          <h1 className="page-title">Your chatbots</h1>
          <p>Each WhatsApp number can have its own chatbot with its own replies.</p>
        </div>
        <div className="cb-actions">
          <a className="cb-button" href={GUIDE_URL} target="_blank" rel="noreferrer"><BookOpen size={16} /> How to use</a>
          {free.length
            ? <Link className="cb-button cb-primary" to={chatbotPath('new')}><Plus size={16} /> Create chatbot</Link>
            : <button type="button" className="cb-button cb-primary" disabled title="Every connected number already has a chatbot"><Plus size={16} /> Create chatbot</button>}
        </div>
      </header>
      <div className="cb-bot-list">
        {chatbots.map((bot) => {
          const live = bot.status === 'live';
          const label = live ? 'Live' : bot.status === 'draft' ? 'Draft' : 'Paused';
          return (
            <Link className="cb-card cb-bot-card cb-bot-row" key={bot._id} to={openPath(bot)}>
              <span className="cb-icon"><Bot size={22} aria-hidden="true" /></span>
              <div>
                <h2>{bot.name} <span className={`cb-pill cb-pill-dot ${live ? 'cb-pill-on' : 'cb-pill-off'}`}>{label}</span></h2>
                <p>{numberLabel(bot.phoneNumberId)} · {(bot.languages || []).join(', ')} · {TONE_LABEL[bot.tone] || 'Friendly'}</p>
                <small>{(bot.rules || []).length} keyword rules · updated {timeAgo(bot.updatedAt)}</small>
              </div>
              <span className="cb-button cb-small">{bot.status === 'draft' ? 'Continue setup' : 'Open'}</span>
            </Link>
          );
        })}
      </div>
      {free.length ? (
        <div className="cb-empty">{free.length} connected number{free.length === 1 ? '' : 's'} without a chatbot: {free.map((c) => c.displayPhoneNumber).join(', ')}.</div>
      ) : (
        <div className="cb-empty">Every connected number has a chatbot. <Link to="/dashboard/whatsapp-connect">Connect another number</Link> to add one more.</div>
      )}
    </>
  );
}

/** Shows "Get started" when there is no chatbot yet, the chatbot when there is one, or the list. */
export default function ChatbotHome({ admin }) {
  const [state, setState] = useState({ loading: true, chatbots: [], connections: [], setup: null, aiAllowed: true, error: '' });

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.get('/chatbot'),
      api.get('/whatsapp/connections').catch(() => ({ data: { data: [] } }))
    ])
      .then(([res, conns]) => {
        if (cancelled) return;
        setState({
          loading: false,
          chatbots: res.data.data || [],
          connections: conns.data.data || [],
          setup: res.data.setup,
          aiAllowed: res.data.catalog?.aiAllowed !== false,
          error: ''
        });
      })
      .catch((err) => { if (!cancelled) setState((s) => ({ ...s, loading: false, error: errorText(err, 'Could not load your chatbot.') })); });
    return () => { cancelled = true; };
  }, []);

  if (state.loading) return <div className="cb-loading"><div className="spinner" /></div>;
  const { chatbots, connections } = state;
  // A single number with its chatbot: open it straight away, as before.
  if (chatbots.length === 1 && connections.length <= 1) return <Navigate to={openPath(chatbots[0])} replace />;
  if (chatbots.length) return <ChatbotList chatbots={chatbots} connections={connections} />;

  const setup = state.setup || {};
  const storeName = admin?.businessName || 'Your store';
  return (
    <>
      <header className="cb-heading">
        <div>
          <span className="cb-eyebrow"><Bot size={13} aria-hidden="true" /> AI chatbot</span>
          <h1 className="page-title">AI Chatbot</h1>
          <p>Create a chatbot that replies to your customers on WhatsApp, 24×7.</p>
        </div>
        <div className="cb-actions">
          <a className="cb-button" href={GUIDE_URL} target="_blank" rel="noreferrer"><BookOpen size={16} /> How to use</a>
          <Link className="cb-button cb-primary" to={chatbotPath('new')}><Plus size={16} /> Create chatbot</Link>
        </div>
      </header>
      {state.error && <div className="cb-error" role="alert"><span>{state.error}</span></div>}

      <section className="cb-card cb-hero">
        <div>
          <span className="cb-icon"><Bot size={22} aria-hidden="true" /></span>
          <h2>Your own WhatsApp chatbot, ready in 3 steps</h2>
          <p>The chatbot works on your connected WhatsApp number. It answers using your keywords{state.aiAllowed ? ', your business details and your store orders' : ' and your store orders'}, and hands the chat to your team when needed.</p>
          <ul className="cb-checks">
            <li><Check size={17} /> Replies instantly to “hi”, “order status”, “return” and more</li>
            <li><Check size={17} /> {state.aiAllowed ? 'Answers questions in English, Hindi, Gujarati and more' : 'Sends your own replies, buttons and templates'}</li>
            <li><Check size={17} /> Hands over to your team in Live Chat when needed</li>
          </ul>
          {!state.aiAllowed && (
            <div className="cb-lock">Your plan includes keyword replies. AI answers from your business knowledge are on the Growth and Premium plans. <Link to="/dashboard/billing">See plans</Link></div>
          )}
          <Link className="cb-button cb-primary" to={chatbotPath('new')}><Plus size={16} /> Create chatbot</Link>
        </div>
        <WhatsAppPreview title={storeName} messages={SAMPLE} dayLabel="Today" />
      </section>

      <h2 className="cb-section-title">How to set it up</h2>
      <div className="cb-how">
        {HOW.map((item) => (
          <div className="cb-card" key={item.step}>
            <div className="cb-how-top"><span className="cb-step-num">{item.step}</span><span className="cb-pill">{item.time}</span></div>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
          </div>
        ))}
      </div>

      <section className="cb-card" style={{ marginTop: 16 }}>
        <h2 style={{ marginBottom: 14 }}>Before you start</h2>
        <div className="cb-ready">
          <div>
            <div><strong>WhatsApp number connected</strong><small>The bot replies on this number</small></div>
            {setup.whatsappConnected
              ? <span className="cb-pill cb-pill-dot cb-pill-on">Connected</span>
              : <Link className="cb-link" to="/dashboard/whatsapp-connect">Connect</Link>}
          </div>
          <div>
            <div><strong>Store (optional)</strong><small>Needed for order status replies</small></div>
            {setup.storeConnected
              ? <span className="cb-pill cb-pill-dot cb-pill-on">Connected</span>
              : <Link className="cb-link" to="/dashboard/shopify">Connect</Link>}
          </div>
          <div>
            <div><strong>Message templates</strong><small>For template replies</small></div>
            <span className={`cb-pill cb-pill-dot ${setup.approvedTemplates ? 'cb-pill-on' : ''}`}>{setup.approvedTemplates || 0} approved</span>
          </div>
        </div>
      </section>
    </>
  );
}
