import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getOrders, updateOrder } from '../../../services/api';
import { FaUpload, FaPlus, FaBox, FaTimes, FaBroadcastTower, FaLock } from 'react-icons/fa';
import { useOptionalEffectiveAccess } from '../../../context/EffectiveAccessContext';
import TrialFeatureLockBanner from '../../../components/common/TrialFeatureLockBanner';
import './Orders.css';

const API_BASE = process.env.REACT_APP_API_URL || (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' ? 'http://localhost:5001/api' : '/api');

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

function Orders({ admin }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedSearch = searchParams.get('search');
  const { isPreviewSandbox } = useOptionalEffectiveAccess() || {};
  const plan = (admin?.subscriptionPlan || JSON.parse(localStorage.getItem('admin') || '{}')?.subscriptionPlan || 'starter').toLowerCase();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showBulkUpload, setShowBulkUpload] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [filters, setFilters] = useState({
    status: ''
  });

  // Pagination State
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  useEffect(() => {
    setPage(1);
    fetchOrders(1);
  }, [filters.status, linkedSearch]);

  const fetchOrders = async (currentPage = page) => {
    try {
      setLoading(true);
      const params = { page: currentPage, limit: 10 };
      if (filters.status) params.status = filters.status;
      if (linkedSearch) params.search = linkedSearch;

      const response = await getOrders(params);
      setOrders(response.data.orders);
      setTotalPages(response.data.totalPages || 1);
      setTotalCount(response.data.total || response.data.orders.length);
      setError(null);
    } catch (err) {
      setError('Failed to load orders');
      console.error('Error fetching orders:', err);
    } finally {
      setLoading(false);
    }
  };

  const exportCSVForBroadcast = async () => {
    try {
      const params = { limit: 50000 };
      if (filters.status) params.status = filters.status;

      const response = await getOrders(params);
      const allOrders = response.data.orders;

      if (!allOrders || allOrders.length === 0) {
        alert('No order data available to export');
        return;
      }

      // Extract unique customer contacts
      const contactsMap = new Map();
      allOrders.forEach(order => {
        if (order.customerPhone) {
          // Use normalized phone as key
          const phone = order.customerPhone.toString().trim().replace(/\s+/g, '');
          const name = order.customerName || 'Customer';
          contactsMap.set(phone, name);
        }
      });

      if (contactsMap.size === 0) {
        alert('No customer phone numbers found in order data');
        return;
      }

      // Create CSV content
      let csvContent = 'phoneNumber,name\n';
      contactsMap.forEach((name, phone) => {
        // Escape quotes and commas in name
        const safeName = name.replace(/"/g, '""');
        csvContent += `${phone},"${safeName}"\n`;
      });

      // Trigger download
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', 'orders_customers_broadcast.csv');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      alert('Failed to export orders');
      console.error(err);
    }
  };

  const handleStatusUpdate = async (orderId, newStatus) => {
    try {
      await updateOrder(orderId, { status: newStatus });
      fetchOrders();
      alert('Order status updated successfully');
    } catch (err) {
      alert('Failed to update order status');
      console.error('Error updating order:', err);
    }
  };

  const handlePageChange = (newPage) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setPage(newPage);
      fetchOrders(newPage);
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

  const handleCreateOrder = async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    
    // Get token from localStorage
    const token = localStorage.getItem('token');
    
    try {
      const response = await fetch(`${API_BASE}/orders`, {
        method: 'POST',
        headers: {
          'Authorization': token ? `Bearer ${token}` : ''
        },
        body: formData
      });

      const data = await response.json();

      if (response.ok) {
        setShowCreateForm(false);
        fetchOrders();
        alert('Order created successfully');
        e.target.reset();
      } else {
        alert(data.error || 'Failed to create order');
      }
    } catch (err) {
      alert('Failed to create order');
      console.error('Error creating order:', err);
    }
  };

  const handleBulkUpload = async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const file = formData.get('bulkCsvFile');

    if (!file) {
      alert('Please select a CSV file');
      return;
    }

    // Get token from localStorage
    const token = localStorage.getItem('token');
    
    try {
      setUploadProgress('Uploading...');
      
      const response = await fetch(`${API_BASE}/orders/bulk-upload`, {
        method: 'POST',
        headers: {
          'Authorization': token ? `Bearer ${token}` : ''
        },
        body: formData
      });

      const data = await response.json();

      if (response.ok) {
        setShowBulkUpload(false);
        setUploadProgress(null);
        fetchOrders();
        alert(`Successfully imported ${data.data.successCount} orders!\n${data.data.failedCount > 0 ? `Failed: ${data.data.failedCount}` : ''}`);
        e.target.reset();
      } else {
        setUploadProgress(null);
        alert(data.error || 'Failed to upload CSV');
      }
    } catch (err) {
      setUploadProgress(null);
      alert('Failed to upload CSV file');
      console.error('Error uploading CSV:', err);
    }
  };

  const downloadSampleCSV = () => {
    const csvContent = `customerName,customerPhone,customerEmail,productName,quantity,totalAmount,status
John Doe,+1234567890,john@example.com,Premium Widget,2,199.99,pending
Jane Smith,+1234567891,jane@example.com,Deluxe Package,1,299.99,processing
Bob Johnson,+1234567892,bob@example.com,Standard Item,3,149.99,shipped`;

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample_orders.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  const orderStats = useMemo(() => ({
    total: orders.length,
    pending: orders.filter((o) => o.status === 'pending').length,
    processing: orders.filter((o) => o.status === 'processing').length,
    shipped: orders.filter((o) => o.status === 'shipped').length,
    delivered: orders.filter((o) => o.status === 'delivered').length
  }), [orders]);

  // No full page loading blocker so headers and stats render instantly

  return (
    <div className="container merchant-data-page orders-page">
      <div className="page-header orders-page-header">
        <div>
          <h1 className="page-title">Orders</h1>
          <p className="page-subtitle">Manage and track all customer orders in one place</p>
        </div>
        <div className="orders-header-actions">
          <button
            className="btn-secondary"
            onClick={exportCSVForBroadcast}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
          >
            <FaBroadcastTower /> Export for Broadcast
          </button>
          <button
            className="btn-secondary"
            onClick={() => setShowBulkUpload(!showBulkUpload)}
            disabled={isPreviewSandbox}
            title={isPreviewSandbox ? 'Bulk order upload is locked during Free Trial' : undefined}
            style={isPreviewSandbox ? { opacity: 0.65, cursor: 'not-allowed' } : undefined}
          >
            {isPreviewSandbox ? <><FaLock /> Bulk Upload</> : <><FaUpload /> Bulk Upload</>}
          </button>
          <button
            className="btn-primary"
            onClick={() => setShowCreateForm(!showCreateForm)}
            disabled={isPreviewSandbox}
            title={isPreviewSandbox ? 'Creating orders is locked during Free Trial' : undefined}
            style={isPreviewSandbox ? { opacity: 0.65, cursor: 'not-allowed' } : undefined}
          >
            {isPreviewSandbox ? <><FaLock /> Locked in Free Trial</> : (showCreateForm ? <><FaTimes /> Cancel</> : <><FaPlus /> Add Order</>)}
          </button>
        </div>
      </div>

      {isPreviewSandbox && (
        <TrialFeatureLockBanner
          title="Orders are View-Only in Free Trial"
          description="You can inspect the Orders dashboard during Free Trial. Activate a paid plan in Billing to add orders, upload CSV batches, or sync orders automatically from Shopify and WooCommerce."
        />
      )}

      <div className="orders-stats-row">
        <div className="orders-stat-pill">
          <span className="label">Total orders</span>
          <span className="value">{totalCount}</span>
        </div>
        <div className="orders-stat-pill pending">
          <span className="label">Pending</span>
          <span className="value">{orderStats.pending}</span>
        </div>
        <div className="orders-stat-pill processing">
          <span className="label">Processing</span>
          <span className="value">{orderStats.processing}</span>
        </div>
        <div className="orders-stat-pill shipped">
          <span className="label">Shipped</span>
          <span className="value">{orderStats.shipped}</span>
        </div>
        <div className="orders-stat-pill delivered">
          <span className="label">Delivered</span>
          <span className="value">{orderStats.delivered}</span>
        </div>
      </div>
      <p className="orders-page-scope">Status counts show this page ({orderStats.total} orders).</p>

      {/* Bulk Upload Modal */}
      {showBulkUpload && (
        <div className="table-container" style={{ marginBottom: '28px', background: 'var(--bg-card)' }}>
          <div className="table-header" style={{ background: 'var(--bg-hover)' }}>
            <h2>📤 Bulk Upload Orders from CSV</h2>
          </div>
          <form onSubmit={handleBulkUpload} style={{ padding: '28px' }} encType="multipart/form-data">
            <div style={{ marginBottom: '24px' }}>
              {plan === 'starter' && (
                <div style={{ 
                  background: 'rgba(245, 158, 11, 0.1)', 
                  border: '1px solid rgba(245, 158, 11, 0.3)',
                  borderRadius: '12px',
                  padding: '16px',
                  marginBottom: '20px'
                }}>
                  <h3 style={{ color: '#76500e', fontSize: '14px', fontWeight: '600', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    Shopify CSV import option
                  </h3>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '1.6', margin: 0 }}>
                    If automatic store sync is unavailable or you need to import historical orders, export a CSV from Shopify and upload it here. Check Store Integrations for the current connection and sync result.
                  </p>
                  <ol style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '1.7', paddingLeft: '20px', marginTop: '8px', marginBottom: 0 }}>
                    <li>Go to your <strong>Shopify Admin Panel</strong> ➔ <strong>Orders</strong>.</li>
                    <li>Click the <strong>Export</strong> button at the top and select <strong>CSV for Excel, Numbers, or other spreadsheet programs</strong>.</li>
                    <li>Choose either "Current page" or "All orders" and download the CSV.</li>
                    <li>Upload that exact downloaded CSV file below and click <strong>Upload & Import</strong>. Kwickbot will automatically parse the headers and consolidate items.</li>
                  </ol>
                </div>
              )}

              <div style={{ 
                background: '#f0f6e8',
                border: '1px solid #d4e1c1',
                borderRadius: '12px',
                padding: '16px',
                marginBottom: '20px'
              }}>
                <h3 style={{ color: '#345927', fontSize: '14px', fontWeight: '600', marginBottom: '12px' }}>
                  📋 CSV Format Requirements:
                </h3>
                <ul style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '1.8', paddingLeft: '20px', margin: 0 }}>
                  <li><strong>Shopify Export CSV:</strong> Directly upload the raw CSV file exported from your Shopify store! The uploader automatically consolidates multi-item orders, uses the Shopify order ID, and maps fulfillment statuses.</li>
                  <li><strong>Standard Columns (Custom CSV):</strong> Required fields are: <code>customerName</code>, <code>customerPhone</code>, <code>productName</code>, <code>quantity</code>, <code>totalAmount</code>. Optional fields: <code>customerEmail</code>, <code>status</code>.</li>
                  <li><strong>Status values:</strong> pending, processing, shipped, delivered, cancelled</li>
                  <li><strong>Phone format:</strong> Include country code (e.g., +919876543210 or +1234567890)</li>
                </ul>
              </div>

              <div className="filter-group">
                <label style={{ fontSize: '14px', fontWeight: '600', marginBottom: '12px', display: 'block' }}>
                  Select CSV File *
                </label>
                <input 
                  type="file" 
                  name="bulkCsvFile" 
                  accept=".csv"
                  required
                  style={{
                    width: '100%',
                    padding: '14px',
                    border: '2px dashed #b9d39e',
                    borderRadius: '12px',
                    fontSize: '14px',
                    background: '#f5f8ef',
                    color: '#1d2a13',
                    cursor: 'pointer'
                  }}
                />
                <small style={{ color: 'var(--text-secondary)', fontSize: '12px', marginTop: '8px', display: 'block' }}>
                  Upload a CSV file with multiple orders (max 10MB)
                </small>
              </div>
            </div>

            {uploadProgress && (
              <div style={{
                background: '#f0f6e8',
                border: '1px solid #d4e1c1',
                padding: '12px 16px',
                borderRadius: '10px',
                color: '#345927',
                fontSize: '14px',
                marginBottom: '16px',
                textAlign: 'center'
              }}>
                {uploadProgress}
              </div>
            )}

            <div style={{ display: 'flex', gap: '12px' }}>
              <button 
                type="submit" 
                className="btn-primary"
                disabled={uploadProgress !== null}
                style={{ flex: 1 }}
              >
                {uploadProgress ? 'Uploading...' : 'Upload & Import Orders'}
              </button>
              <button 
                type="button" 
                className="btn-secondary" 
                onClick={downloadSampleCSV}
                style={{ flex: 1 }}
              >
                📥 Download Sample CSV
              </button>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setShowBulkUpload(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Order Form */}
      {showCreateForm && (
        <div className="table-container" style={{ marginBottom: '28px' }}>
          <div className="table-header">
            <h2>Create New Order</h2>
          </div>
          <form onSubmit={handleCreateOrder} style={{ padding: '28px' }} encType="multipart/form-data">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '20px', marginBottom: '20px' }}>
              <div className="filter-group">
                <label>Customer Name *</label>
                <input type="text" name="customerName" required placeholder="John Doe" />
              </div>
              <div className="filter-group">
                <label>Customer Phone *</label>
                <input type="tel" name="customerPhone" required placeholder="+1234567890" />
              </div>
              <div className="filter-group">
                <label>Customer Email</label>
                <input type="email" name="customerEmail" placeholder="customer@example.com" />
              </div>
              <div className="filter-group">
                <label>Product Name *</label>
                <input type="text" name="productName" required placeholder="Product name" />
              </div>
              <div className="filter-group">
                <label>Quantity *</label>
                <input type="number" name="quantity" required min="1" defaultValue="1" />
              </div>
              <div className="filter-group">
                <label>Total Amount ({getCurrencySymbol(admin?.currency)}) *</label>
                <input type="number" name="totalAmount" required min="0" step="0.01" placeholder="99.99" />
              </div>
              <div className="filter-group" style={{ gridColumn: 'span 2' }}>
                <label>CSV File (Optional)</label>
                <input 
                  type="file" 
                  name="csvFile" 
                  accept=".csv"
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    border: '1px solid #d4e1c1',
                    borderRadius: '10px',
                    fontSize: '14px',
                    background: '#f5f8ef',
                    color: '#1d2a13',
                    cursor: 'pointer'
                  }}
                />
                <small style={{ color: 'var(--text-secondary)', fontSize: '12px', marginTop: '6px', display: 'block' }}>
                  Upload a CSV file with additional order data (max 5MB)
                </small>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button type="submit" className="btn-primary">
                Create Order
              </button>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setShowCreateForm(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Filters */}
      <div className="filters">
        <div className="filter-group">
          <label>Status</label>
          <select 
            value={filters.status} 
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
          >
            <option value="">All</option>
            <option value="pending">Pending</option>
            <option value="processing">Processing</option>
            <option value="shipped">Shipped</option>
            <option value="delivered">Delivered</option>
            <option value="return_processing">Return Processing</option>
            <option value="returned">Returned</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

      </div>

      {error && <div className="error">{error}</div>}

      <div className="orders-table-card">
        <div className="table-header">
          <h2><FaBox style={{ marginRight: '10px', color: 'var(--accent)' }} />All Orders ({orders.length})</h2>
          {linkedSearch && <button type="button" className="btn btn-secondary" onClick={() => {
            const next = new URLSearchParams(searchParams);
            next.delete('search');
            setSearchParams(next);
          }}>Clear order search</button>}
        </div>
        <div className="table-wrapper">
          {loading ? (
            <div className="orders-empty" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '60px 24px', gap: '16px' }}>
              <div className="spinner"></div>
              <span>Loading orders...</span>
            </div>
          ) : orders.length > 0 ? (
            <table className="premium-table">
              <thead>
                <tr>
                  <th>Order ID</th>
                  <th>Store Order No</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Email</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => {
                  const isShopifyBasicRedacted = order.customerPhone && order.customerPhone.startsWith('shopify-order-');
                  
                  return (
                    <tr key={order._id} className="table-row-premium">
                      <td><span className="order-id-cell">{order.orderId}</span></td>
                      <td className="text-muted" style={{ fontWeight: '500' }}>
                        {order.externalOrderNumber || (order.externalOrderId && !order.externalOrderId.startsWith('mock-') ? `#${order.externalOrderId}` : '—')}
                      </td>
                      <td>
                        <div className="customer-cell">
                          <div className="avatar" style={{ background: isShopifyBasicRedacted ? '#3d5a22' : undefined }}>
                            {isShopifyBasicRedacted ? '🔑' : (order.customerName?.charAt(0) || 'C')}
                          </div>
                          <span className="customer-name">
                            {order.customerName}
                            {isShopifyBasicRedacted && (
                              <span style={{ 
                                fontSize: '10px', 
                                color: '#76500e',
                                background: '#fff3d9',
                                padding: '2px 6px', 
                                borderRadius: '4px', 
                                marginLeft: '8px',
                                fontWeight: '600',
                                border: '1px solid #e8d5a9',
                                display: 'inline-block'
                              }}>
                                Basic Plan
                              </span>
                            )}
                          </span>
                        </div>
                      </td>
                      <td className="text-muted">
                        {isShopifyBasicRedacted ? (
                          <span 
                            title="Shopify Basic plan restricts API access to customer contact details." 
                            style={{ 
                              fontSize: '11px', 
                              color: '#48583a',
                              display: 'inline-flex', 
                              alignItems: 'center', 
                              gap: '4px',
                              background: '#f1f4ed',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              border: '1px solid #d4e1c1'
                            }}
                          >
                            🔒 Redacted
                          </span>
                        ) : (
                          order.customerPhone && !order.customerPhone.includes('@') ? order.customerPhone : '—'
                        )}
                      </td>
                      <td className="text-muted" style={{ maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {isShopifyBasicRedacted ? (
                          <span 
                            title="Shopify Basic plan restricts API access to customer contact details." 
                            style={{ 
                              fontSize: '11px', 
                              color: '#48583a',
                              display: 'inline-flex', 
                              alignItems: 'center', 
                              gap: '4px',
                              background: '#f1f4ed',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              border: '1px solid #d4e1c1'
                            }}
                          >
                            🔒 Redacted
                          </span>
                        ) : (
                          order.customerEmail || (order.customerPhone && order.customerPhone.includes('@') ? order.customerPhone : '—')
                        )}
                      </td>
                    <td><span className="order-amount">{formatCurrency(order.totalAmount, admin?.currency)}</span></td>
                    <td>
                      <span className={`badge-premium badge-${order.status}`}>
                        {order.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="text-muted">{new Date(order.orderDate).toLocaleDateString('en-IN')}</td>
                    <td>
                      <div className="order-actions">
                        {order.source === 'shopify' || Boolean(order.externalOrderNumber) || (Boolean(order.externalOrderId) && !order.externalOrderId.startsWith('mock-')) ? (
                          <span 
                            title="Status is automatically updated from your Shopify store."
                            style={{
                              fontSize: '11px',
                              color: '#2e6e38',
                              background: '#e8f3e7',
                              padding: '4px 10px',
                              borderRadius: '6px',
                              border: '1px solid #b9dbb9',
                              fontWeight: '500',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            ⚡ Auto-Synced (Shopify)
                          </span>
                        ) : (
                          <>
                            {order.status === 'pending' && (
                              <button className="btn-action process" onClick={() => handleStatusUpdate(order.orderId, 'processing')}>
                                Process
                              </button>
                            )}
                            {order.status === 'processing' && (
                              <button className="btn-action ship" onClick={() => handleStatusUpdate(order.orderId, 'shipped')}>
                                Ship
                              </button>
                            )}
                            {order.status === 'shipped' && (
                              <button className="btn-action deliver" onClick={() => handleStatusUpdate(order.orderId, 'delivered')}>
                                Deliver
                              </button>
                            )}
                            {order.status === 'return_processing' && (
                              <button className="btn-action return" onClick={() => handleStatusUpdate(order.orderId, 'returned')}>
                                Complete Return
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                 );
                })}
              </tbody>
            </table>
          ) : (
            <div className="orders-empty">
              <FaBox style={{ fontSize: '40px', color: '#3d5a22', opacity: 0.65 }} />
              <h3>No orders yet</h3>
              <p>Add an order manually or import from CSV to get started.</p>
            </div>
          )}
        </div>
        
        {/* Pagination Controls */}
        {!loading && !error && totalPages > 1 && (
          <div className="pagination-bar">
            <div className="pagination-info">
              Showing Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalCount} total orders)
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

export default Orders;
