import React, { useState, useEffect, useRef, useCallback } from 'react';
import { FaPaperPlane, FaRobot, FaUser, FaCircle, FaSearch, FaPhone, FaCommentDots, FaPaperclip, FaSmile, FaDownload, FaFileAlt, FaTimes, FaSync, FaImage, FaVideo, FaVolumeUp, FaExclamationCircle } from 'react-icons/fa';
import io from 'socket.io-client';
import { useLocation } from 'react-router-dom';
import api from '../../../services/api';
import { getConversations, getConversationById, getConversationsByPhone, sendConversationMessage, updateConversation, syncChatHistory, reactToConversationMessage } from '../../../services/api';
import './LiveChat.css';

const SOCKET_URL = process.env.REACT_APP_API_URL?.replace('/api', '') || (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' ? 'http://localhost:5001' : window.location.origin);

const AVATAR_COLORS = [
  'linear-gradient(135deg, #6366f1, #8b5cf6)',
  'linear-gradient(135deg, #396AFF, #1D4ED8)',
  'linear-gradient(135deg, #f59e0b, #d97706)',
  'linear-gradient(135deg, #ec4899, #be185d)',
  'linear-gradient(135deg, #3b82f6, #1d4ed8)'
];

const REACTION_OPTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

const EMOJI_GROUPS = [
  {
    label: 'Smileys',
    emojis: ['😊', '😁', '😂', '🥰', '😍', '🤩', '🥳', '😎', '🙂', '😉', '😌', '😔', '😢', '😮', '🤔', '😅']
  },
  {
    label: 'Hands & Reactions',
    emojis: ['👍', '👎', '🙏', '👏', '🤝', '👋', '✌️', '👌', '💪', '🙌', '☝️', '🫶', '❤️', '🧡', '💚', '💙']
  },
  {
    label: 'Business & Support',
    emojis: ['✅', '✨', '🎉', '🔥', '⭐', '💯', '📦', '🚚', '🛍️', '💳', '🧾', '📞', '💬', '⏰', '📍', '🎁']
  }
];

function MessageStatusTicks({ status = 'sent' }) {
  if (status === 'failed') {
    return (
      <span className="msg-tick msg-tick-failed" title="Failed to send" aria-label="Failed">
        <FaExclamationCircle aria-hidden="true" />
      </span>
    );
  }
  if (status === 'delivered' || status === 'read') {
    const isRead = status === 'read';
    return (
      <span
        className={`msg-tick ${isRead ? 'msg-tick-read' : 'msg-tick-delivered'}`}
        title={isRead ? 'Seen' : 'Delivered'}
        aria-label={isRead ? 'Seen' : 'Delivered'}
      >
        <svg viewBox="0 0 18 11" width="16" height="10" fill="none" aria-hidden="true">
          <path d="M1 5.6L4.3 9L11.2 1.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6.2 5.6L9.5 9L16.5 1.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  return (
    <span className="msg-tick msg-tick-sent" title="Sent" aria-label="Sent">
      <svg viewBox="0 0 14 11" width="13" height="10" fill="none" aria-hidden="true">
        <path d="M1.2 5.6L4.7 9L12.5 1.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

const isHiddenSystemPlaceholder = (msg) =>
  !msg?.media?.id && /^\[(ERRORS|UNSUPPORTED)\]$/i.test(String(msg?.content || '').trim());

const cleanMediaCaption = (msg) => {
  const raw = String(msg?.content || '').trim();
  if (!raw || !msg?.media) return raw;
  if (msg.media.type === 'document' && raw === msg.media.filename) return '';
  const cleaned = raw.replace(/^\[(image|video|audio|document|sticker)\]\s*/i, '').trim();
  if (/^Attachment received$/i.test(cleaned)) return '';
  return cleaned;
};

function MessageMedia({ conversationId, message }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState(false);
  const mediaType = message.media?.type || 'document';
  const filename = message.media?.filename;

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    api.get(`/conversations/${conversationId}/messages/${message._id}/media`, { responseType: 'blob' })
      .then((response) => { objectUrl = URL.createObjectURL(response.data); if (active) setUrl(objectUrl); else URL.revokeObjectURL(objectUrl); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [conversationId, message._id]);

  if (error) {
    const typeLabel = mediaType === 'image' ? 'Photo'
      : mediaType === 'sticker' ? 'Sticker'
      : mediaType === 'video' ? 'Video'
      : mediaType === 'audio' ? 'Audio'
      : (filename || 'Document');
    const Icon = mediaType === 'image' || mediaType === 'sticker' ? FaImage
      : mediaType === 'video' ? FaVideo
      : mediaType === 'audio' ? FaVolumeUp
      : FaFileAlt;
    return (
      <div className="chat-media-fallback">
        <Icon aria-hidden="true" />
        <div>
          <strong>{typeLabel}</strong>
          <span>Media unavailable or expired on WhatsApp</span>
        </div>
      </div>
    );
  }
  if (!url) return <span className="chat-media-loading">Loading attachment…</span>;
  if (mediaType === 'image' || mediaType === 'sticker') {
    return (
      <a className="chat-media-link" href={url} target="_blank" rel="noopener noreferrer" title="Open full image">
        <img className={`chat-media-image ${mediaType === 'sticker' ? 'chat-media-sticker' : ''}`} src={url} alt={filename || 'WhatsApp image'} />
      </a>
    );
  }
  if (mediaType === 'video') return <video className="chat-media-video" src={url} controls preload="metadata" />;
  if (mediaType === 'audio') {
    return (
      <div className="chat-media-audio-card">
        <FaVolumeUp aria-hidden="true" />
        <audio className="chat-media-audio" src={url} controls preload="metadata" />
      </div>
    );
  }
  return (
    <a className="chat-media-document-card" href={url} download={filename || 'attachment'}>
      <span className="doc-icon"><FaFileAlt aria-hidden="true" /></span>
      <span className="doc-name">{filename || 'Document'}</span>
      <span className="doc-dl"><FaDownload aria-hidden="true" /></span>
    </a>
  );
}

function LiveChat() {
  const location = useLocation();
  const linkedId = new URLSearchParams(location.search).get('conversation');
  const handledLink = useRef(null);
  const [conversations, setConversations] = useState([]);
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageInput, setMessageInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [togglingBot, setTogglingBot] = useState(false);
  const [attachment, setAttachment] = useState(null);
  const [showEmojis, setShowEmojis] = useState(false);
  const [activeReactionMessageId, setActiveReactionMessageId] = useState(null);
  const [sendError, setSendError] = useState('');
  const [syncingHistory, setSyncingHistory] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [syncError, setSyncError] = useState('');
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  const getInitials = (name) =>
    (name || '?').split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);

  const getAvatarColor = (name) =>
    AVATAR_COLORS[(name?.charCodeAt(0) || 0) % AVATAR_COLORS.length];

  const fetchConversations = useCallback(async () => {
    try {
      setLoading(true);
      const response = await getConversations({ limit: 100 });
      const list = (response.data.conversations || []).filter(
        (conv) => Array.isArray(conv.messages) && conv.messages.length > 0
      );
      const sorted = [...list].sort(
        (a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)
      );
      let linkedConversation;
      if (linkedId && handledLink.current !== location.key) {
        handledLink.current = location.key;
        linkedConversation = sorted.find((item) => item._id === linkedId);
        if (!linkedConversation) {
          const linked = await getConversationById(linkedId).catch(() => null);
          if (linked?.data?._id) {
            linkedConversation = linked.data;
            sorted.unshift(linkedConversation);
          }
        }
      }
      setConversations(sorted);
      setSelectedConversation((prev) => {
        if (linkedConversation) return linkedConversation;
        if (prev) {
          return sorted.find((c) => c._id === prev._id) || sorted[0] || null;
        }
        return sorted[0] || null;
      });
    } catch (error) {
      console.error('Error fetching conversations:', error);
    } finally {
      setLoading(false);
    }
  }, [linkedId, location.key]);

  const fetchMessages = useCallback(async (target) => {
    if (!target) return;
    try {
      const conversationId = typeof target === 'object' ? target._id : (typeof target === 'string' && target.length === 24 ? target : null);
      const phoneNum = typeof target === 'object' ? target.customerPhone : (typeof target === 'string' && target.length !== 24 ? target : null);

      if (typeof target === 'object' && Array.isArray(target.messages) && target.messages.length > 0) {
        setMessages(target.messages);
      }

      if (conversationId) {
        try {
          const response = await getConversationById(conversationId);
          const convData = response.data;
          if (convData && Array.isArray(convData.messages)) {
            setMessages(convData.messages);
            return;
          }
        } catch (idErr) {
          // Silently handle 404 if conversation not found by ID
        }
      }

      if (phoneNum) {
        try {
          const response = await getConversationsByPhone(encodeURIComponent(phoneNum));
          const fetchedConv = response.data?.conversation || response.data?.conversations?.[0];
          if (fetchedConv && Array.isArray(fetchedConv.messages)) {
            setMessages(fetchedConv.messages);
            return;
          }
        } catch (phoneErr) {
          // Silently handle 404 if conversation not found by phone
        }
      }
    } catch (error) {
      if (typeof target === 'object' && Array.isArray(target.messages)) {
        setMessages(target.messages);
      }
    }
  }, []);

  const handleSelectConversation = (conv) => {
    if (!conv) return;
    setSelectedConversation(conv);
    setMessageInput('');
    setAttachment(null);
    setSendError('');
    if (Array.isArray(conv.messages)) {
      setMessages(conv.messages);
    }
    fetchMessages(conv);
  };

  const handleSyncHistory = async () => {
    try {
      setSyncingHistory(true);
      setSyncNotice('');
      setSyncError('');
      const response = await syncChatHistory();
      setSyncNotice(response.data?.message || 'Chat history sync started. Past chats will appear shortly.');
      await fetchConversations();
    } catch (error) {
      setSyncError(error.response?.data?.error || 'Could not start chat history sync. Please try again.');
    } finally {
      setSyncingHistory(false);
    }
  };

  const toggleBotPause = async () => {
    if (!selectedConversation) return;
    
    try {
      setTogglingBot(true);
      const newPausedState = !selectedConversation.botPaused;
      const response = await updateConversation(selectedConversation._id, {
        botPaused: newPausedState
      });
      
      setSelectedConversation(response.data);
      await fetchConversations();
    } catch (error) {
      console.error('Error toggling bot state:', error);
      alert('Failed to toggle AI bot status');
    } finally {
      setTogglingBot(false);
    }
  };

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  useEffect(() => {
    const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
    const handleIncomingOrStatus = (data) => {
      fetchConversations();
      if (selectedConversation && (!data?.customerPhone || data.customerPhone === selectedConversation.customerPhone)) {
        fetchMessages(selectedConversation);
      }
    };
    socket.on('new_message', handleIncomingOrStatus);
    socket.on('message_status_updated', handleIncomingOrStatus);
    socket.on('conversation_updated', (updated) => {
      if (updated && updated._id) {
        setConversations((prev) => prev.map((c) => (c._id === updated._id ? updated : c)));
        if (selectedConversation && selectedConversation._id === updated._id && Array.isArray(updated.messages)) {
          setMessages(updated.messages);
        }
      }
    });
    return () => socket.disconnect();
  }, [fetchConversations, selectedConversation, fetchMessages]);

  useEffect(() => {
    if (selectedConversation) {
      fetchMessages(selectedConversation);
    }
  }, [selectedConversation, fetchMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = async (e) => {
    e.preventDefault();
    if ((!messageInput.trim() && !attachment) || !selectedConversation) return;

    try {
      setSending(true);
      setSendError('');
      if (attachment) {
        const data = new FormData();
        data.append('file', attachment);
        data.append('caption', messageInput.trim());
        await api.post(`/conversations/${selectedConversation._id}/send-media`, data);
        setAttachment(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else {
        await sendConversationMessage({ conversationId: selectedConversation._id, customerPhone: selectedConversation.customerPhone, message: messageInput.trim(), sender: 'admin' });
      }
      setMessageInput('');
      await fetchMessages(selectedConversation);
      await fetchConversations();
    } catch (error) {
      console.error('Error sending message:', error);
      setSendError(error.response?.data?.error || 'Message could not be sent. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const formatTime = (date) => {
    const d = new Date(date);
    const diff = Date.now() - d;
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };

  const handleReactToMessage = async (msg, emoji) => {
    if (!selectedConversation || !msg?._id) return;
    const existingAgentReaction = (msg.reactions || []).find((r) => r.role === 'system');
    const nextEmoji = existingAgentReaction?.emoji === emoji ? '' : emoji;
    setActiveReactionMessageId(null);
    setSendError('');
    try {
      const response = await reactToConversationMessage(selectedConversation._id, msg._id, nextEmoji);
      const updatedConv = response.data?.data;
      if (updatedConv && Array.isArray(updatedConv.messages)) {
        setMessages(updatedConv.messages);
        setConversations((prev) => prev.map((c) => (c._id === updatedConv._id ? updatedConv : c)));
      } else {
        await fetchMessages(selectedConversation);
      }
    } catch (error) {
      setSendError(error.response?.data?.error || 'Could not send reaction. Please try again.');
    }
  };

  const formatDateDivider = (date) => {
    const d = new Date(date);
    if (Number.isNaN(d.getTime())) return '';
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const formatMessageTime = (date) =>
    new Date(date).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

  const lastMessagePreview = (conv) => {
    const visible = (conv.messages || []).filter((m) => !isHiddenSystemPlaceholder(m));
    if (!visible.length) return 'No messages yet';
    const last = visible[visible.length - 1];
    const mediaLabels = { image: '📷 Photo', video: '🎥 Video', audio: '🎵 Audio', document: '📄 Document', sticker: '🩷 Sticker' };
    const text = cleanMediaCaption(last) || (last.media ? (mediaLabels[last.media.type] || '📎 Attachment') : '');
    return text.length > 48 ? `${text.substring(0, 48)}…` : text;
  };

  const filteredConversations = conversations.filter((conv) => {
    const matchesSearch =
      (conv.customerName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (conv.customerPhone || '').includes(searchQuery);
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' && conv.status === 'active') ||
      (statusFilter === 'escalated' && conv.escalated) ||
      (statusFilter === 'resolved' && conv.status === 'resolved');
    return matchesSearch && matchesStatus;
  });

  const activeCount = conversations.filter((c) => c.status === 'active').length;
  const escalatedCount = conversations.filter((c) => c.escalated).length;

  return (
    <div className="container live-chat-page">
      <div className="live-chat-page-header">
        <div>
          <h1 className="page-title">Live Chat</h1>
          <p className="page-subtitle">
            {activeCount} active · {escalatedCount} escalated · {conversations.length} total
          </p>
        </div>
        <div className="live-chat-header-actions">
          <button
            type="button"
            className="sync-history-btn"
            onClick={handleSyncHistory}
            disabled={syncingHistory}
            title="Request chat history from your connected WhatsApp Business App"
          >
            <FaSync className={syncingHistory ? 'spin-icon' : ''} aria-hidden="true" />
            <span>{syncingHistory ? 'Syncing chats…' : 'Sync Chat History'}</span>
          </button>
          <div className="retention-notice" title="Only Kwickbot records are removed. WhatsApp chat history is not changed.">
            <FaCircle /> Privacy mode · chats are deleted 24h after last activity
          </div>
        </div>
      </div>

      {syncNotice && <div className="live-chat-sync-banner success" role="status">{syncNotice}</div>}
      {syncError && <div className="live-chat-sync-banner error" role="alert">{syncError}</div>}

      <div className="live-chat-container">
        <div className="conversations-sidebar">
          <div className="sidebar-header">
            <h2><FaCommentDots /> Inbox</h2>
            <div className="active-count">
              <FaCircle className="pulse-dot" />
              {activeCount} Active
            </div>
          </div>

          <div className="chat-filter-tabs">
            {['all', 'active', 'escalated', 'resolved'].map((tab) => (
              <button
                key={tab}
                type="button"
                className={`chat-filter-tab ${statusFilter === tab ? 'active' : ''}`}
                onClick={() => setStatusFilter(tab)}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>

          <div className="search-box">
            <FaSearch className="chat-search-icon" />
            <input
              type="text"
              placeholder="Search by name or phone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="conversations-list">
            {loading ? (
              <div className="loading-state">
                <div className="spinner"></div>
                <p>Loading conversations...</p>
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="empty-state">
                <p>No conversations match your filters</p>
              </div>
            ) : (
              filteredConversations.map((conv) => (
                <div
                  key={conv._id}
                  className={`conversation-item ${selectedConversation?._id === conv._id ? 'active' : ''}`}
                  onClick={() => handleSelectConversation(conv)}
                >
                  <div
                    className="conversation-avatar"
                    style={{ background: getAvatarColor(conv.customerName) }}
                  >
                    {getInitials(conv.customerName)}
                  </div>
                  <div className="conversation-info">
                    <div className="conversation-header">
                      <span className="customer-name">{conv.customerName}</span>
                      <span className="conversation-time">
                        {formatTime(conv.updatedAt || conv.createdAt)}
                      </span>
                    </div>
                    <div className="conversation-preview">
                      <span className="last-message">{lastMessagePreview(conv)}</span>
                    </div>
                    <div className="conversation-meta">
                      <span className={`status-badge status-${conv.status}`}>{conv.status}</span>
                      {conv.escalated && (
                        <span className="status-badge status-escalated">escalated</span>
                      )}
                      {conv.botPaused && (
                        <span className="status-badge status-paused">AI Paused</span>
                      )}
                      {conv.messages?.length > 0 && (
                        <span className="message-count">{conv.messages.length} msgs</span>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="chat-window">
          {selectedConversation ? (
            <>
              <div className="chat-header">
                <div className="chat-header-left">
                  <div
                    className="customer-avatar-large"
                    style={{ background: getAvatarColor(selectedConversation.customerName) }}
                  >
                    {getInitials(selectedConversation.customerName)}
                  </div>
                  <div className="customer-details">
                    <h3>{selectedConversation.customerName}</h3>
                    <div className="customer-contact">
                      <span><FaPhone /> {selectedConversation.customerPhone}</span>
                    </div>
                  </div>
                </div>
                <div className="chat-header-right" style={{ display: 'flex', alignItems: 'center' }}>
                  <button
                    type="button"
                    className={`ai-toggle-btn ${selectedConversation.botPaused ? 'paused' : 'active'}`}
                    onClick={toggleBotPause}
                    disabled={togglingBot}
                    title={selectedConversation.botPaused ? "Click to resume AI Bot replies" : "Click to pause AI Bot replies"}
                  >
                    <FaRobot />
                    <span>{selectedConversation.botPaused ? 'AI Paused' : 'AI Active'}</span>
                  </button>
                  <span className={`status-indicator status-${selectedConversation.status}`}>
                    <FaCircle /> {selectedConversation.status}
                  </span>
                </div>
              </div>

              <div className="messages-area">
                {(() => {
                  const visibleMessages = messages.filter((msg) => !isHiddenSystemPlaceholder(msg));
                  if (visibleMessages.length === 0) {
                    return (
                      <div className="empty-messages">
                        <p>No messages yet. Send a reply to start.</p>
                      </div>
                    );
                  }
                  let lastDateLabel = '';
                  return visibleMessages.map((msg, index) => {
                    const isOutgoing = msg.role !== 'user';
                    const dateLabel = formatDateDivider(msg.timestamp);
                    const showDateDivider = dateLabel && dateLabel !== lastDateLabel;
                    if (dateLabel) lastDateLabel = dateLabel;
                    const displayText = msg.media?.id ? cleanMediaCaption(msg) : msg.content;
                    const groupedReactions = (msg.reactions || []).reduce((acc, item) => {
                      if (!item?.emoji) return acc;
                      const found = acc.find((entry) => entry.emoji === item.emoji);
                      if (found) {
                        found.count += 1;
                        if (item.role === 'system') found.fromAgent = true;
                      } else {
                        acc.push({ emoji: item.emoji, count: 1, fromAgent: item.role === 'system' });
                      }
                      return acc;
                    }, []);
                    const msgKey = msg._id || msg.messageId || index;

                    return (
                      <React.Fragment key={msgKey}>
                        {showDateDivider && (
                          <div className="chat-date-divider"><span>{dateLabel}</span></div>
                        )}
                        <div
                          className={`message-row ${isOutgoing ? 'outgoing' : 'incoming'} ${groupedReactions.length ? 'has-reactions' : ''}`}
                        >
                          <div
                            className={`message-bubble ${
                              msg.role === 'user'
                                ? 'customer-message'
                                : msg.role === 'assistant'
                                ? 'ai-message'
                                : 'admin-message'
                            }`}
                          >
                            <div className="message-header">
                              <span className="message-sender">
                                {msg.role === 'user' ? (
                                  <><FaUser aria-hidden="true" /> {selectedConversation.customerName}</>
                                ) : msg.role === 'assistant' ? (
                                  <><FaRobot aria-hidden="true" /> AI Assistant</>
                                ) : (
                                  <><FaUser aria-hidden="true" /> You (Agent)</>
                                )}
                              </span>
                              <button
                                type="button"
                                className="message-react-trigger"
                                onClick={() => setActiveReactionMessageId((cur) => (cur === msgKey ? null : msgKey))}
                                aria-label="React to message"
                                title="React to message"
                              >
                                <FaSmile aria-hidden="true" />
                              </button>
                            </div>

                            {activeReactionMessageId === msgKey && (
                              <div className="message-reaction-picker" role="toolbar" aria-label="Message reactions">
                                {REACTION_OPTIONS.map((emoji) => (
                                  <button key={emoji} type="button" onClick={() => handleReactToMessage(msg, emoji)}>
                                    {emoji}
                                  </button>
                                ))}
                              </div>
                            )}

                            {msg.media?.id && <MessageMedia conversationId={selectedConversation._id} message={msg} />}
                            {displayText && <div className="message-content">{displayText}</div>}
                            {msg.translation && (
                              <div className="message-translation">
                                <span className="translation-badge">
                                  {msg.role === 'user' || msg.role === 'assistant'
                                    ? `🌐 Translated from ${msg.detectedLanguage || 'foreign language'}:`
                                    : `🌐 Sent in ${msg.detectedLanguage || 'foreign language'}:`}
                                </span>
                                <div className="translation-text">{msg.translation}</div>
                              </div>
                            )}

                            <div className="message-footer">
                              <span className="message-time">{formatMessageTime(msg.timestamp)}</span>
                              {isOutgoing && <MessageStatusTicks status={msg.status || 'sent'} />}
                            </div>

                            {groupedReactions.length > 0 && (
                              <div className="message-reactions-bar">
                                {groupedReactions.map((reaction) => (
                                  <button
                                    key={reaction.emoji}
                                    type="button"
                                    className={`reaction-pill ${reaction.fromAgent ? 'mine' : ''}`}
                                    onClick={() => handleReactToMessage(msg, reaction.emoji)}
                                    title={reaction.fromAgent ? 'Click to toggle your reaction' : 'Click to react with same emoji'}
                                  >
                                    <span>{reaction.emoji}</span>
                                    {reaction.count > 1 && <small>{reaction.count}</small>}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  });
                })()}
                <div ref={messagesEndRef} />
              </div>

              <div className="message-input-area">
                {selectedConversation.suggestedReply && (
                  <div className="ai-suggested-draft-container">
                    <div className="ai-suggested-draft-header">
                      <div className="draft-title">
                        <FaRobot className="draft-icon-robot" />
                        <span>AI Suggested Draft</span>
                      </div>
                      <div className="draft-actions">
                        <button
                          type="button"
                          className="draft-action-btn apply"
                          onClick={() => setMessageInput(selectedConversation.suggestedReply)}
                        >
                          Use Draft
                        </button>
                        <button
                          type="button"
                          className="draft-action-btn dismiss"
                          onClick={async () => {
                            try {
                              const response = await updateConversation(selectedConversation._id, {
                                suggestedReply: null
                              });
                              setSelectedConversation(response.data);
                              await fetchConversations();
                            } catch (err) {
                              console.error('Failed to dismiss draft:', err);
                            }
                          }}
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                    <div className="ai-suggested-draft-content">
                      {selectedConversation.suggestedReply}
                    </div>
                  </div>
                )}

                {selectedConversation.botPaused ? (
                  <div className="input-notice paused">
                    <FaRobot /> AI Bot is paused. You have taken over this chat manually.
                  </div>
                ) : (
                  <div className="input-notice">
                    <FaRobot /> AI Bot is active. Replying here will automatically pause the AI Bot.
                  </div>
                )}
                {attachment && <div className="chat-attachment-preview"><FaPaperclip /> {attachment.name}<button type="button" onClick={() => setAttachment(null)} aria-label="Remove attachment"><FaTimes /></button></div>}
                {sendError && <p className="chat-send-error" role="alert">{sendError}</p>}
                {showEmojis && (
                  <div className="chat-emoji-picker" aria-label="Choose an emoji">
                    {EMOJI_GROUPS.map((group) => (
                      <div key={group.label} className="chat-emoji-group">
                        <span className="chat-emoji-group-label">{group.label}</span>
                        <div className="chat-emoji-grid">
                          {group.emojis.map((emoji) => (
                            <button key={emoji} type="button" onClick={() => setMessageInput((text) => text + emoji)}>
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <form onSubmit={sendMessage} className="message-input-form">
                  <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,audio/ogg,audio/mpeg,audio/mp4,audio/amr,audio/aac,application/pdf,.doc,.docx,.xls,.xlsx" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file?.size > 10 * 1024 * 1024) { setSendError('Attachment must be 10 MB or smaller.'); event.target.value = ''; return; } setSendError(''); setAttachment(file || null); }} />
                  <button type="button" className="chat-tool-button" onClick={() => fileInputRef.current?.click()} disabled={sending} aria-label="Attach media"><FaPaperclip /></button>
                  <button type="button" className="chat-tool-button" onClick={() => setShowEmojis((open) => !open)} disabled={sending} aria-label="Choose emoji"><FaSmile /></button>
                  <input
                    type="text"
                    placeholder="Type your message..."
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                    disabled={sending}
                  />
                  <button type="submit" disabled={sending || (!messageInput.trim() && !attachment)} aria-label="Send reply">
                    {sending ? <div className="spinner-small"></div> : <FaPaperPlane />}
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="no-conversation-selected">
              <div className="empty-state-large">
                <div className="empty-icon"><FaCommentDots /></div>
                <h3>Select a conversation</h3>
                <p>Choose a customer from the inbox to view messages and reply</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default LiveChat;
