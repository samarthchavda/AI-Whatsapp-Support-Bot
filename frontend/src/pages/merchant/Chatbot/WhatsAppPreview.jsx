import React, { useEffect, useRef } from 'react';
import { Bot, Send } from 'lucide-react';
import { labelTone } from './chatbotUi';

/**
 * A WhatsApp-style phone used for previews and the test chat.
 * messages: [{ from: 'me' | 'bot', text, label?, buttons?, time?, handover? }]
 */
export default function WhatsAppPreview({ title, subtitle, messages = [], typing = false, input, dayLabel }) {
  const bodyRef = useRef(null);
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [messages.length, typing]);

  return (
    <div className="cb-phone">
      <div className="cb-phone-head">
        <span className="cb-icon"><Bot size={17} aria-hidden="true" /></span>
        <div><strong>{title || 'Your store'}</strong><small>{subtitle || 'Business account · online'}</small></div>
      </div>
      <div className="cb-phone-body" ref={bodyRef} aria-live="polite">
        {dayLabel && <span className="cb-day">{dayLabel}</span>}
        {messages.map((message, index) => (
          <React.Fragment key={index}>
            {message.handover && <span className="cb-handover-tag">Handed over to your team · Live Chat</span>}
            <div className={`cb-bubble ${message.from === 'me' ? 'me' : ''}`}>
              {message.label && <span className={`cb-bubble-label ${labelTone(message.label)}`}>{message.label}</span>}
              {message.text}
              {message.time && <small>{message.time}</small>}
            </div>
            {message.buttons?.length > 0 && (
              <div className="cb-bubble-buttons">{message.buttons.map((button) => <span key={button}>{button}</span>)}</div>
            )}
          </React.Fragment>
        ))}
        {typing && <span className="cb-typing">Bot is replying…</span>}
      </div>
      {input ? (
        <form className="cb-phone-input" onSubmit={(e) => { e.preventDefault(); input.onSend(); }}>
          <input
            value={input.value}
            onChange={(e) => input.onChange(e.target.value)}
            placeholder={input.placeholder || 'Type a message'}
            aria-label="Test message"
            disabled={input.disabled}
          />
          <button type="submit" aria-label="Send test message" disabled={input.disabled || !input.value.trim()}><Send size={16} /></button>
        </form>
      ) : (
        <div className="cb-phone-input" aria-hidden="true"><input placeholder="Type a message" disabled /><button type="button" disabled><Send size={16} /></button></div>
      )}
    </div>
  );
}
