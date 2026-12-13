import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getAbandonedCarts, getAbandonedCartStats, sendAbandonedCartReminder, getWhatsAppStatus } from '../../../services/api';
import { fetchStoreConnections } from '../../../services/storeConnections';
import { FaShoppingCart, FaCheckCircle, FaPaperPlane, FaClock, FaSearch, FaExternalLinkAlt } from 'react-icons/fa';
import './AbandonedCarts.css';

const currencySymbols = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  INR: '₹',
  CAD: '$',
  AUD: '$',
  JPY: '¥',
  AED: 'د.إ'
};

const getCurrencySymbol = (currencyCode) => {
  return currencySymbols[currencyCode] || '$';
};

const formatCurrency = (amount, currencyCode) => {
  const code = currencyCode || 'USD';
  try {
    return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: code
    }).format(amount);
  } catch (e) {
    const symbol = getCurrencySymbol(code);
    return `${symbol}${Number(amount).toFixed(2)}`;
  }
};

function AbandonedCarts({ admin }) {
  const plan = (admin?.subscriptionPlan || JSON.parse(localStorage.getItem('admin') || '{}')?.subscriptionPlan || 'starter').toLowerCase();

  const [carts, setCarts] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reminderError, setReminderError] = useState(null);
  const [sendingReminderId, setSendingReminderId] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('checking');
  const [connectionError, setConnectionError] = useState('');
  const [hasWooCommerce, setHasWooCommerce] = useState(false);
  const [whatsAppConnected, setWhatsAppConnected] = useState(null);

  const [filters, setFilters] = useState({
    status: '',
    search: ''
  });
  const [searchInput, setSearchInput] = useState('');
  
  // Pagination State
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const storeCurrency = admin?.storeCurrency || 'USD';

  useEffect(() => {
    if (connectionStatus !== 'ready') return;
    let active = true;
    getWhatsAppStatus().then(({ data }) => {
      if (active) setWhatsAppConnected(Boolean(data.connections?.some(connection => connection.isActive !== false) || data.isConnected));
    }).catch(() => { if (active) setWhatsAppConnected(false); });
    return () => { active = false; };
  }, [connectionStatus]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters(prev => ({ ...prev, search: searchInput }));
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (plan === 'starter') return;
    let active = true;
    const checkConnection = async () => {
      setConnectionStatus('checking');
      setConnectionError('');
      try {
        const connections = await fetchStoreConnections();
        if (!active) return;
        setHasWooCommerce(Boolean(connections.woocommerce));
        setConnectionStatus(connections.shopify ? 'ready' : 'disconnected');
        if (!connections.shopify) {
          setCarts([]);
          setStats(null);
        }
      } catch (err) {
        if (!active) return;
        setConnectionStatus('error');
        setConnectionError(err.response?.data?.error || err.message || 'Store connection could not be checked.');
        setCarts([]);
        setStats(null);
      }
    };
    checkConnection();
    return () => { active = false; };
  }, [plan]);

  useEffect(() => {
    if (plan === 'starter' || connectionStatus !== 'ready') return;
    setPage(1);
    fetchCarts(1);
    fetchStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.status, filters.search, connectionStatus, plan]);

  const retryConnection = async () => {
    setConnectionStatus('checking');
    setConnectionError('');
    try {
      const connections = await fetchStoreConnections();
      setHasWooCommerce(Boolean(connections.woocommerce));
      setConnectionStatus(connections.shopify ? 'ready' : 'disconnected');
    } catch (err) {
      setConnectionStatus('error');
      setConnectionError(err.response?.data?.error || err.message || 'Store connection could not be checked.');
    }
  };

  const fetchCarts = async (currentPage = page) => {
    try {
      setLoading(true);
      const params = { page: currentPage, limit: 10 };
      if (filters.status) params.status = filters.status;
      if (filters.search) params.search = filters.search;

      const response = await getAbandonedCarts(params);
      if (response.data && response.data.success) {
        setCarts(response.data.carts);
        setTotalPages(response.data.totalPages || 1);
        setTotalCount(response.data.total || response.data.carts.length);
      }
      setError(null);
    } catch (err) {
      if (err.response?.data?.code === 'STORE_CONNECTION_REQUIRED') {
        setConnectionStatus('disconnected');
        setCarts([]);
        setStats(null);
        return;
      }
      setError('Failed to load abandoned carts');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const fetchStats = async () => {
    try {
      const response = await getAbandonedCartStats();
      if (response.data && response.data.success) {
        setStats(response.data.stats);
      }
    } catch (err) {
      if (err.response?.data?.code === 'STORE_CONNECTION_REQUIRED') {
        setConnectionStatus('disconnected');
        setCarts([]);
        setStats(null);
        return;
      }
      console.error('Failed to load stats:', err);
    }
  };

  const handleSendReminder = async (id) => {
    if (!whatsAppConnected) return;
    const cart = carts.find(item => item._id === id);
    if (!cart?.customerPhone || !cart?.checkoutUrl) {
      setReminderError('A customer phone number and checkout link are required before sending a recovery reminder.');
      return;
    }
    try {
      setReminderError(null);
      setSendingReminderId(id);
      const response = await sendAbandonedCartReminder(id);
      if (response.data && response.data.success) {
        alert('WhatsApp recovery reminder sent successfully!');
        fetchCarts();
        fetchStats();
      } else {
        setReminderError(response.data.error || 'Failed to send WhatsApp reminder');
      }
    } catch (err) {
      if (err.response?.data?.code === 'STORE_CONNECTION_REQUIRED') {
        setConnectionStatus('disconnected');
        setCarts([]);
        setStats(null);
      }
      setReminderError(err.response?.data?.error || 'Failed to send recovery message');
      console.error(err);
    } finally {
      setSendingReminderId(null);
    }
  };

  const handlePageChange = (newPage) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setPage(newPage);
      fetchCarts(newPage);
    }
  };

  const renderPageNumbers = () => {
    const pages = [];
    const start = Math.max(1, page - 2);
    const end = Math.min(totalPages, page + 2);

    if (start > 1) {
      pages.push(
        <button key={1} onClick={() => handlePageChange(1)} className={`btn-pagination ${page === 1 ? 'active' : ''}`}>
          1
        </button>
      );
      if (start > 2) {
        pages.push(<span key="dots-start" className="pagination-dots">...</span>);
      }
    }

    for (let i = start; i <= end; i++) {
      pages.push(
        <button 
          key={i} 
          onClick={() => handlePageChange(i)} 
          className={`btn-pagination ${page === i ? 'active' : ''}`}
        >
          {i}
        </button>
      );
    }

    if (end < totalPages) {
      if (end < totalPages - 1) {
        pages.push(<span key="dots-end" className="pagination-dots">...</span>);
      }
      pages.push(
        <button 
          key={totalPages} 
          onClick={() => handlePageChange(totalPages)} 
          className={`btn-pagination ${page === totalPages ? 'active' : ''}`}
        >
          {totalPages}
        </button>
      );
    }

    return pages;
  };

  const getStatusBadgeClass = (status) => {
    switch (status) {
      case 'recovered':
        return 'status-badge status-recovered';
      case 'reminder_sent':
        return 'status-badge status-reminded';
      default:
        return 'status-badge status-abandoned';
    }
  };

  const getStatusLabel = (status) => {
    switch (status) {
      case 'recovered':
        return 'Recovered';
      case 'reminder_sent':
        return 'Reminded';
      default:
        return 'Abandoned';
    }
  };

  if (plan === 'starter') {
    return (
      <div className="abandoned-carts-container" style={{ position: 'relative' }}>
        <div className="page-header">
          <div>
            <h1 className="page-title">Abandoned Cart Recovery</h1>
            <p className="page-subtitle">Review abandoned checkouts and send WhatsApp recovery reminders.</p>
          </div>
        </div>
        
        <div className="carts-access-card">
          <FaShoppingCart className="carts-access-icon" />
          <h2>
            Abandoned Cart Recovery is Locked
          </h2>
          <p>
            Upgrade to access abandoned checkout tracking and manual WhatsApp recovery reminders.
          </p>
          <Link to="/dashboard/billing" className="carts-access-action">
            Upgrade Subscription Plan
          </Link>
        </div>
      </div>
    );
  }

  if (connectionStatus !== 'ready') {
    return (
      <div className="abandoned-carts-container">
        <div className="page-header">
          <div>
            <h1 className="page-title">Abandoned Cart Recovery</h1>
            <p className="page-subtitle">Review abandoned checkouts and send WhatsApp recovery reminders.</p>
          </div>
        </div>
        <div className="carts-access-card" role={connectionStatus === 'error' ? 'alert' : 'status'}>
          <FaShoppingCart className="carts-access-icon" />
          <h2>{connectionStatus === 'checking' ? 'Checking store connection…' : connectionStatus === 'error' ? 'Could not check store connection' : 'Connect Shopify to view abandoned carts'}</h2>
          <p>{connectionStatus === 'error' ? connectionError : connectionStatus === 'checking' ? 'Checking your active Shopify store.' : hasWooCommerce ? 'Your WooCommerce store is connected, but abandoned checkout recovery currently uses Shopify events.' : 'Connect an active Shopify store first. Abandoned checkout records and recovery metrics will appear here after setup.'}</p>
          {connectionStatus === 'error' ? <button type="button" onClick={retryConnection} className="carts-access-action">Retry</button> : connectionStatus === 'disconnected' ? <Link to="/dashboard/shopify" className="carts-access-action">Connect Shopify Store</Link> : null}
        </div>
      </div>
    );
  }

  return (
    <div className="abandoned-carts-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">Abandoned Cart Recovery</h1>
          <p className="page-subtitle">Review abandoned checkouts and send WhatsApp recovery reminders.</p>
        </div>
      </div>

      {/* Analytics KPI Dashboard */}
      {stats && (
        <div className="carts-stats-grid">
          <div className="carts-stat-card glassmorphism-card">
            <div className="carts-stat-icon-wrapper recovery-rate">
              <FaCheckCircle className="carts-stat-icon" />
            </div>
            <div className="carts-stat-details">
              <span className="carts-stat-value">{stats.recoveryRate}%</span>
              <span className="carts-stat-label">Recovery Rate</span>
              <div className="carts-stat-progress-bar-container">
                <div 
                  className="carts-stat-progress-bar-fill" 
                  style={{ width: `${Math.min(stats.recoveryRate, 100)}%` }}
                ></div>
              </div>
            </div>
          </div>

          <div className="carts-stat-card glassmorphism-card">
            <div className="carts-stat-icon-wrapper recovered-rev">
              <FaShoppingCart className="carts-stat-icon" />
            </div>
            <div className="carts-stat-details">
              <span className="carts-stat-value">{formatCurrency(stats.recoveredRevenue, storeCurrency)}</span>
              <span className="carts-stat-label">Recovered Revenue</span>
              <span className="carts-stat-meta">{stats.recoveredCarts} carts recovered</span>
            </div>
          </div>

          <div className="carts-stat-card glassmorphism-card">
            <div className="carts-stat-icon-wrapper abandoned-rev">
              <FaClock className="carts-stat-icon" />
            </div>
            <div className="carts-stat-details">
              <span className="carts-stat-value">{formatCurrency(stats.abandonedRevenue, storeCurrency)}</span>
              <span className="carts-stat-label">Lost/Abandoned Revenue</span>
              <span className="carts-stat-meta">{stats.abandonedCarts} carts unpaid</span>
            </div>
          </div>

          <div className="carts-stat-card glassmorphism-card">
            <div className="carts-stat-icon-wrapper total-carts">
              <FaPaperPlane className="carts-stat-icon" />
            </div>
            <div className="carts-stat-details">
              <span className="carts-stat-value">{stats.totalCarts}</span>
              <span className="carts-stat-label">Total Carts Tracked</span>
              <span className="carts-stat-meta">{stats.reminderSentCarts} reminders dispatched</span>
            </div>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="filters-section glassmorphism-card">
        <div className="carts-search-box">
          <FaSearch className="carts-search-icon" />
          <input
            type="text"
            placeholder="Search by customer name, phone, email..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>

        <div className="filter-group">
          <select
            value={filters.status}
            onChange={(e) => setFilters(prev => ({ ...prev, status: e.target.value }))}
            className="filter-select"
          >
            <option value="">All Statuses</option>
            <option value="abandoned">Abandoned (Unreminded)</option>
            <option value="reminder_sent">Reminded</option>
            <option value="recovered">Recovered</option>
          </select>
        </div>
      </div>

      {/* Carts Table */}
      {reminderError && <p role="alert" className="error-state">{reminderError}</p>}
      {connectionStatus === 'ready' && whatsAppConnected === false && (
        <p className="store-page-note"><Link to="/dashboard/whatsapp-connect">Check your WhatsApp connection</Link> to send recovery reminders.</p>
      )}
      <div className="table-wrapper glassmorphism-card">
        {loading ? (
          <div className="loading-state">
            <div className="spinner"></div>
            <p>Loading checkout records...</p>
          </div>
        ) : error ? (
          <div className="error-state">
            <p>{error}</p>
            <button onClick={fetchCarts} className="btn-retry">Retry</button>
          </div>
        ) : carts.length === 0 ? (
          <div className="empty-state">
            <FaShoppingCart className="empty-icon" />
            <h3>No Abandoned Carts Found</h3>
            <p>Once customer checkout abandonment events are parsed from Shopify, they will appear here.</p>
          </div>
        ) : (
          <table className="carts-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Cart Details</th>
                <th>Cart Value</th>
                <th>Status</th>
                <th>Date</th>
                <th className="actions-header">Actions</th>
              </tr>
            </thead>
            <tbody>
              {carts.map((cart) => (
                <tr key={cart._id} className="table-row">
                  <td>
                    <div className="customer-info">
                      <div className="customer-avatar">
                        {cart.customerName?.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="customer-name">{cart.customerName}</div>
                        <div className="customer-contact">
                          <span>{cart.customerPhone}</span>
                          {cart.customerEmail && <span className="contact-dot">•</span>}
                          {cart.customerEmail && <span>{cart.customerEmail}</span>}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="cart-items-preview">
                      {cart.items.map((item, idx) => (
                        <div key={idx} className="preview-item">
                          {item.productName} <span className="item-qty">x{item.quantity}</span>
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className="cart-value">
                    {formatCurrency(cart.totalAmount, storeCurrency)}
                  </td>
                  <td>
                    <span className={getStatusBadgeClass(cart.status)}>
                      {getStatusLabel(cart.status)}
                    </span>
                  </td>
                  <td className="cart-date">
                    {new Date(cart.abandonedAt).toLocaleString()}
                  </td>
                  <td>
                    <div className="actions-cell">
                      {cart.checkoutUrl && (
                        <a 
                          href={cart.checkoutUrl} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          className="btn-action btn-view-link"
                          title="Open Shopify Checkout Link"
                        >
                          <FaExternalLinkAlt /> View Checkout
                        </a>
                      )}
                      
                      {cart.status !== 'recovered' && (
                        <button
                          onClick={() => handleSendReminder(cart._id)}
                          disabled={!whatsAppConnected || sendingReminderId === cart._id || !cart.customerPhone || !cart.checkoutUrl}
                          title={whatsAppConnected === null ? 'Checking WhatsApp connection' : !whatsAppConnected ? 'Connect WhatsApp to send reminders' : !cart.customerPhone || !cart.checkoutUrl ? 'Customer phone and checkout link are required' : 'Send recovery reminder'}
                          className="btn-action btn-send-reminder"
                        >
                          {sendingReminderId === cart._id ? 'Sending...' : 'Send Reminder'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        
        {/* Pagination Controls */}
        {!loading && !error && totalPages > 1 && (
          <div className="pagination-bar">
            <div className="pagination-info">
              Showing Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalCount} total carts)
            </div>
            <div className="pagination-buttons">
              <button 
                onClick={() => handlePageChange(page - 1)} 
                disabled={page === 1}
                className="btn-pagination"
              >
                Prev
              </button>
              {renderPageNumbers()}
              <button 
                onClick={() => handlePageChange(page + 1)} 
                disabled={page === totalPages}
                className="btn-pagination"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default AbandonedCarts;
