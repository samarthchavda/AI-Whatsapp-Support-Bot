import React, { useEffect, useState } from 'react';
import { FaBars, FaSearch } from 'react-icons/fa';
import { useLocation, useNavigate } from 'react-router-dom';
import NotificationDropdown from '../NotificationDropdown/NotificationDropdown';
import api from '../../services/api';
import { useOptionalEffectiveAccess } from '../../context/EffectiveAccessContext';
import { hasContactSync } from '../../utils/planNames';

function DashboardSearch({ admin }) {
  const navigate = useNavigate();
  const location = useLocation();
  const access = useOptionalEffectiveAccess();
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState(-1);
  const [status, setStatus] = useState('');
  const search = value.trim();
  const canChat = access?.canViewPage('live-chat') ?? true;
  const canOrders = access?.canViewPage('orders') ?? true;
  const canContacts = hasContactSync(admin) && (access?.canViewPage('contacts') ?? true);

  useEffect(() => { setOpen(false); }, [location.key]);

  useEffect(() => {
    setResults([]);
    setSelected(-1);
    if (!open || search.length < 2) return;
    const controller = new AbortController();
    setStatus('Searching…');
    const timer = setTimeout(async () => {
      const config = { params: { search, limit: 4 }, signal: controller.signal };
      const requests = [];
      if (canChat) requests.push(api.get('/conversations', config).then(({ data }) => (data.conversations || []).map(item => ({
        key: `chat-${item._id}`, label: item.customerName || item.customerPhone, type: 'Conversation',
        to: `/dashboard/live-chat?conversation=${encodeURIComponent(item._id)}`
      }))));
      if (canOrders) requests.push(api.get('/orders', config).then(({ data }) => (data.orders || []).map(item => ({
        key: `order-${item._id}`, label: [item.orderId, item.customerName].filter(Boolean).join(' · '), type: 'Order',
        to: `/dashboard/${item.source === 'woocommerce' || item.platform === 'woocommerce' ? 'woocommerce' : 'shopify'}?tab=orders&search=${encodeURIComponent(item.orderId)}`
      }))));
      if (canContacts) requests.push(api.get('/contacts', config).then(({ data }) => (data.data || []).map(item => ({
        key: `contact-${item._id}`, label: item.customerName || item.customerPhone, type: 'Contact',
        to: `/dashboard/contacts?search=${encodeURIComponent(item.customerPhone || search)}`
      }))));

      const responses = await Promise.allSettled(requests);
      if (controller.signal.aborted) return;
      const matches = responses.flatMap((entry) => entry.status === 'fulfilled' ? entry.value : []);
      setResults(matches);
      setStatus(responses.some((entry) => entry.status === 'rejected')
        ? 'Some search results could not be loaded.'
        : matches.length ? '' : 'No matches found.');
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, search, canChat, canOrders, canContacts]);

  const choose = (result) => {
    if (!result) return;
    setOpen(false);
    setValue('');
    navigate(result.to);
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') { setOpen(false); return; }
    if (!open || !results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      setSelected((index) => index < 0 ? (direction === 1 ? 0 : results.length - 1) : (index + direction + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(results[selected < 0 ? 0 : selected]);
    }
  };

  const visible = open && search.length >= 2;
  return (
    <div className="search-bar" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <div className="search-wrapper">
        <FaSearch className="search-icon" aria-hidden="true" />
        <input
          type="search" className="search-input" value={value} maxLength={80} autoComplete="off"
          role="combobox" aria-label="Search conversations, orders, customers" aria-expanded={visible}
          aria-controls={visible ? 'dashboard-search-results' : undefined} aria-autocomplete="list"
          aria-activedescendant={visible && results[selected] ? `dashboard-search-${selected}` : undefined}
          placeholder="Search conversations, orders, customers..."
          onFocus={() => setOpen(true)} onChange={(event) => { setValue(event.target.value); setOpen(true); }}
          onKeyDown={handleKeyDown}
        />
        {visible && <div className="dashboard-search-popover">
          {status && <p role="status">{status}</p>}
          <ul id="dashboard-search-results" role="listbox" aria-label="Search results">
            {results.map((result, index) => <li key={result.key} role="option" id={`dashboard-search-${index}`}
              aria-selected={index === selected} onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(result)}><span>{result.label}</span><small>{result.type}</small></li>)}
          </ul>
        </div>}
      </div>
    </div>
  );
}

export default function TopBar({ admin, onUpdateAdmin, isImpersonated, onToggleSidebar, theme, onToggleTheme }) {
  const greeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };



  return (
    <div className="top-bar" style={isImpersonated ? { top: '42px' } : {}}>

      <div className="top-bar-left">
        <button className="mobile-menu-toggle" onClick={onToggleSidebar} aria-label="Toggle Menu">
          <FaBars />
        </button>
        <div className="top-bar-greeting">
          <span className="greeting-text">{greeting()}, {admin?.name?.split(' ')[0] || 'there'}</span>
          <span className="greeting-sub">Here&apos;s your support overview</span>
        </div>
      </div>

      {admin?.role !== 'super_admin' && <DashboardSearch admin={admin} />}

      <div className="top-bar-actions">
        <NotificationDropdown admin={admin} />
      </div>
    </div>
  );
}

// Protected Route Component
