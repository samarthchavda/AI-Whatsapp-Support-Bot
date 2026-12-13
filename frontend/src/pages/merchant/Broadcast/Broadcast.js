import React, { useState, useEffect, useCallback, useRef } from 'react';
import api from '../../../services/api';
import { Link } from 'react-router-dom';
import { getAbandonedCarts, getOrders } from '../../../services/api';
import { useOptionalEffectiveAccess } from '../../../context/EffectiveAccessContext';
import { useRequiredPlanName } from '../../../utils/planRequirements';
import { FaBroadcastTower, FaPaperPlane, FaTrash, FaClock, FaRedo, FaEye, FaExclamationTriangle } from 'react-icons/fa';

const getTemplateHeaderFormat = (tpl) => {
  if (!tpl || !Array.isArray(tpl.components)) return null;
  const headerComp = tpl.components.find(c => c.type === 'HEADER');
  if (!headerComp) return null;
  const fmt = String(headerComp.format || '').toUpperCase();
  if (fmt === 'IMAGE' || fmt === 'VIDEO' || fmt === 'DOCUMENT') return fmt;
  if (headerComp.text === '[IMAGE]') return 'IMAGE';
  if (headerComp.text === '[VIDEO]') return 'VIDEO';
  if (headerComp.text === '[DOCUMENT]') return 'DOCUMENT';
  return null;
};

const getTemplateVariableNumbers = (tpl) => {
  if (!tpl || !Array.isArray(tpl.components)) return [];
  const bodyComp = tpl.components.find(c => c.type === 'BODY');
  if (!bodyComp || !bodyComp.text) return [];
  const matches = bodyComp.text.match(/\{\{(\d+)\}\}/g) || [];
  const uniqueNums = Array.from(
    new Set(matches.map(m => parseInt(m.replace(/[{}]/g, ''), 10)).filter(n => Number.isFinite(n) && n > 0))
  );
  uniqueNums.sort((a, b) => a - b);
  return uniqueNums;
};

const getTemplateSampleValues = (tpl) => {
  const bodyComp = tpl?.components?.find(c => c.type === 'BODY');
  const raw = bodyComp?.example?.body_text;
  if (Array.isArray(raw) && Array.isArray(raw[0])) {
    return raw[0].map(v => (v != null ? String(v) : ''));
  }
  return [];
};

function Broadcast() {
  const access = useOptionalEffectiveAccess();
  const [broadcasts, setBroadcasts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [recipientSource, setRecipientSource] = useState('csv');
  const [importPreview, setImportPreview] = useState(null);  // { count, loading, error }
  const [reusedBroadcast, setReusedBroadcast] = useState(null); // { id, title, totalRecipients }
  const [detailModalBroadcast, setDetailModalBroadcast] = useState(null); // full broadcast details
  const [loadingDetailModal, setLoadingDetailModal] = useState(false);
  const [headerImageUrl, setHeaderImageUrl] = useState('');
  const [previewImageFileUrl, setPreviewImageFileUrl] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [templateParams, setTemplateParams] = useState([]);
  const [syncingTemplates, setSyncingTemplates] = useState(false);
  const [whatsappConnectionStatus, setWhatsappConnectionStatus] = useState('checking');
  const connectionCheckIdRef = useRef(0);
  const connectedRef = useRef(false);
  const autoSyncAttemptedRef = useRef(false);
  const refreshConnectionRef = useRef(null);
  const [previewAccess, setPreviewAccess] = useState(() => {
    try { return JSON.parse(localStorage.getItem('admin') || '{}'); } catch { return {}; }
  });
  const isPreview = previewAccess?.selfSignupTrial === true &&
    (previewAccess.subscriptionStatus !== 'active' || (previewAccess.subscriptionEndDate && new Date(previewAccess.subscriptionEndDate) <= new Date()));
  const canSchedule = !isPreview && access?.features?.scheduledBroadcasts === true;
  const schedulePlan = useRequiredPlanName('scheduledBroadcasts', 'a plan with scheduled broadcasts', showCreateForm && !canSchedule);
  const testsLeft = Math.max(0, 2 - (previewAccess?.trialBroadcastsUsed || 0));

  const refreshPreviewAccess = async () => {
    try {
      const response = await api.get('/auth/profile');
      const adminObj = response.data?.data?.admin || {};
      setPreviewAccess(adminObj);
      return adminObj;
    } catch (error) {
      console.error('Could not refresh preview usage:', error);
      return null;
    }
  };

  const plan = (JSON.parse(localStorage.getItem('admin') || '{}')?.subscriptionPlan || 'starter').toLowerCase();
  // CRM Automation is intentionally CSV-only for now. CRM data imports and
  // recipient-list reuse remain available only to the store-commerce plans.
  const isCrmAutomationPlan = plan === 'crm_automation' || plan === 'crm-automation';

  // Fetch live preview count when source changes
  const fetchImportPreview = useCallback(async (source) => {
    if (source === 'csv' || source === 'reuse') {
      setImportPreview(null);
      return;
    }
    setImportPreview({ loading: true, count: null, error: null });
    try {
      if (source === 'crm') {
        const res = await getOrders({ limit: 10000 });
        const orders = res.data?.orders || res.data?.data || [];
        const uniquePhones = new Set();
        orders.forEach(o => {
          const p = (o.customerPhone || '').toString().trim().replace(/\s+/g, '');
          if (p && p.length > 5 && !p.includes('undefined') && !p.includes('null')) uniquePhones.add(p);
        });
        setImportPreview({ loading: false, count: uniquePhones.size, error: null, source: 'Orders' });
      } else if (source === 'abandoned_carts') {
        const res = await getAbandonedCarts({ limit: 10000 });
        const carts = res.data?.carts || [];
        const uniquePhones = new Set();
        carts.forEach(c => {
          const p = (c.customerPhone || '').toString().trim().replace(/\s+/g, '');
          if (p && p.length > 5 && !p.includes('undefined') && !p.includes('null')) uniquePhones.add(p);
        });
        setImportPreview({ loading: false, count: uniquePhones.size, error: null, source: 'Abandoned Carts' });
      }
    } catch (err) {
      setImportPreview({ loading: false, count: null, error: 'Failed to load preview' });
    }
  }, []);

  const [approvedTemplates, setApprovedTemplates] = useState([]);

  useEffect(() => {
    fetchBroadcasts();
    refreshConnectionRef.current(true);
    const onFocus = () => refreshConnectionRef.current(true);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshConnectionRef.current(true);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const interval = window.setInterval(() => refreshConnectionRef.current(false), 30000);
    return () => {
      connectionCheckIdRef.current += 1;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(interval);
    };
  }, []);

  const clearTemplates = () => {
    connectedRef.current = false;
    autoSyncAttemptedRef.current = false;
    setApprovedTemplates([]);
    setSelectedTemplate(null);
    setTemplateParams([]);
    setHeaderImageUrl('');
    setPreviewImageFileUrl('');
    setShowCreateForm(false);
  };

  const refreshWhatsAppConnection = async (showChecking) => {
    const checkId = ++connectionCheckIdRef.current;
    if (showChecking) {
      setWhatsappConnectionStatus('checking');
      connectedRef.current = false;
    }
    let adminObj;
    let connections;
    try {
      const [profile, connectionResponse] = await Promise.all([
        refreshPreviewAccess(),
        api.get('/whatsapp/connections')
      ]);
      adminObj = profile;
      connections = connectionResponse.data?.data || [];
    } catch (error) {
      if (checkId !== connectionCheckIdRef.current) return;
      clearTemplates();
      setWhatsappConnectionStatus('error');
      return;
    }
    if (checkId !== connectionCheckIdRef.current) return;
    if (!adminObj) {
      clearTemplates();
      setWhatsappConnectionStatus('error');
      return;
    }
    if (!adminObj.whatsappConnected || !connections.length) {
      clearTemplates();
      setWhatsappConnectionStatus('disconnected');
      return;
    }
    connectedRef.current = true;
    if (checkId === connectionCheckIdRef.current && connectedRef.current) {
      setWhatsappConnectionStatus('connected');
    }
  };
  refreshConnectionRef.current = refreshWhatsAppConnection;

  const fetchApprovedTemplates = useCallback(async (checkId = connectionCheckIdRef.current, allowAutoSync = true) => {
    if (!connectedRef.current) return;
    try {
      const res = await api.get('/whatsapp/templates');
      if (checkId !== connectionCheckIdRef.current || !connectedRef.current) return;
      if (res.data.success) {
        let approved = (res.data.data || []).filter(t => t.status === 'APPROVED');
        if (allowAutoSync && !approved.length && !autoSyncAttemptedRef.current) {
          autoSyncAttemptedRef.current = true;
          try {
            await api.post('/whatsapp/templates/sync');
            if (checkId !== connectionCheckIdRef.current || !connectedRef.current) return;
            const synced = await api.get('/whatsapp/templates');
            approved = (synced.data?.data || []).filter(t => t.status === 'APPROVED');
          } catch (syncError) {
            console.warn('Could not automatically sync broadcast templates:', syncError);
          }
        }
        if (checkId === connectionCheckIdRef.current && connectedRef.current) {
          setApprovedTemplates(approved);
          setSelectedTemplate((current) => current && !approved.some(t => t._id === current._id) ? null : current);
        }
      }
    } catch (err) {
      if (checkId === connectionCheckIdRef.current) {
        setApprovedTemplates([]);
        setSelectedTemplate(null);
      }
    }
  }, []);

  // History renders first. Meta templates are needed only while composing a campaign.
  useEffect(() => {
    if (showCreateForm && whatsappConnectionStatus === 'connected') fetchApprovedTemplates();
  }, [showCreateForm, whatsappConnectionStatus, fetchApprovedTemplates]);

  const handleSyncTemplates = async () => {
    if (!connectedRef.current) return;
    const checkId = connectionCheckIdRef.current;
    try {
      setSyncingTemplates(true);
      const res = await api.post('/whatsapp/templates/sync');
      if (checkId !== connectionCheckIdRef.current || !connectedRef.current) return;
      if (res.data.success) {
        await fetchApprovedTemplates(checkId, false);
        alert('Templates successfully synced from Meta API! ✅');
      }
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to sync templates from Meta.');
    } finally {
      setSyncingTemplates(false);
    }
  };

  const fetchBroadcasts = async () => {
    try {
      setLoading(true);
      const response = await api.get('/broadcasts');
      setBroadcasts(response.data.data);
    } catch (error) {
      console.error('Error fetching broadcasts:', error);
      alert('Failed to load broadcasts');
    } finally {
      setLoading(false);
    }
  };

  const handleSourceChange = (e) => {
    const val = e.target.value;
    if (val !== 'reuse') {
      setReusedBroadcast(null);
    }
    setRecipientSource(val);
    fetchImportPreview(val);
  };

  const handleReuseBroadcast = (broadcast) => {
    if (isPreview) return;
    if (isCrmAutomationPlan) {
      alert('CRM Automation broadcasts currently accept recipients through a CSV upload only.');
      return;
    }
    setReusedBroadcast({
      id: broadcast._id,
      title: broadcast.title,
      totalRecipients: broadcast.totalRecipients
    });
    setRecipientSource('reuse');
    setShowCreateForm(true);
    setDetailModalBroadcast(null);
  };

  const handleViewDetails = async (id) => {
    setLoadingDetailModal(true);
    try {
      const res = await api.get(`/broadcasts/${id}`);
      if (res.data.success) {
        setDetailModalBroadcast(res.data.data);
      }
    } catch (err) {
      alert('Failed to load campaign details.');
    } finally {
      setLoadingDetailModal(false);
    }
  };

  const handleCreateBroadcast = async (e) => {
    e.preventDefault();
    if (!connectedRef.current) {
      alert('Connect WhatsApp before creating a broadcast.');
      return;
    }
    if (isPreview && !selectedTemplate) {
      alert('Select a Meta-approved template before sending a test broadcast.');
      return;
    }

    const requiredHeaderFormat = getTemplateHeaderFormat(selectedTemplate);
    const headerFile = e.target.headerImage?.files?.[0];
    if (requiredHeaderFormat && !headerImageUrl.trim() && !headerFile) {
      alert(`This template requires a ${requiredHeaderFormat} header. Please paste an HTTPS URL or upload a file.`);
      return;
    }

    if (selectedTemplate) {
      const varNums = getTemplateVariableNumbers(selectedTemplate);
      const missingVars = varNums.filter((num, idx) => num > 1 && !String(templateParams[idx] ?? '').trim());
      if (missingVars.length > 0) {
        alert(`Please fill required template variable(s): ${missingVars.map(n => `{{${n}}}`).join(', ')}`);
        return;
      }
    }

    const formData = new FormData(e.target);

    if (selectedTemplate) {
      formData.set('templateParamsJson', JSON.stringify(templateParams));
    }

    if (reusedBroadcast) {
      formData.set('recipientSource', 'reuse');
      formData.set('reuseFromId', reusedBroadcast.id);
    }

    const scheduledFor = e.target.scheduledFor?.value;
    if (scheduledFor) {
      formData.set('scheduledFor', new Date(scheduledFor).toISOString());
    }

    try {
      setUploadProgress('Creating broadcast...');
      
      const response = await api.post('/broadcasts', formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });

      if (response.data.success) {
        setShowCreateForm(false);
        setUploadProgress(null);
        setRecipientSource('csv');
        setReusedBroadcast(null);
        setSelectedTemplate(null);
        setTemplateParams([]);
        setHeaderImageUrl('');
        setPreviewImageFileUrl('');
        fetchBroadcasts();
        refreshPreviewAccess();
        e.target.reset();

        const sentCount = Number(response.data.sentCount || 0);
        const failedCount = Number(response.data.failedCount || 0);
        const failureReason = response.data.firstFailureReason;
        const createdId = response.data.broadcast?._id;

        if (response.data.broadcast?.status === 'failed' || (failedCount > 0 && sentCount === 0)) {
          alert(`Broadcast delivery failed (${failedCount} failed). Reason: ${failureReason || 'See recipient logs for details.'}`);
          if (createdId) {
            handleViewDetails(createdId);
          }
        } else if (failedCount > 0 && sentCount > 0) {
          alert(`Broadcast sent with partial delivery: ${sentCount} sent, ${failedCount} failed.${failureReason ? `\nFirst error: ${failureReason}` : ''}`);
        } else if (sentCount > 0) {
          alert(`Broadcast sent successfully to ${sentCount} recipient(s)!`);
        } else {
          alert('Broadcast created successfully!');
        }
      }
    } catch (error) {
      setUploadProgress(null);
      refreshPreviewAccess();
      alert(error.response?.data?.error || 'Failed to create broadcast');
    }
  };

  const handleSendNow = async (id) => {
    if (!window.confirm('Send this broadcast immediately?')) return;
    
    try {
      await api.post(`/broadcasts/${id}/send`, {});
      alert('Broadcast queued for sending!');
      fetchBroadcasts();
      refreshPreviewAccess();
    } catch (error) {
      alert(error.response?.data?.error || 'Failed to send broadcast');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this broadcast?')) return;
    
    try {
      await api.delete(`/broadcasts/${id}`);
      alert('Broadcast deleted successfully');
      fetchBroadcasts();
    } catch (error) {
      alert('Failed to delete broadcast');
    }
  };

  const downloadSampleCSV = () => {
    const csvContent = `phoneNumber,name
+1234567890,John Doe
+1234567891,Jane Smith
+1234567892,Bob Johnson`;

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample_recipients.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  const getStatusBadge = (status, sentCount = 0, failedCount = 0) => {
    const isPartial = status === 'completed' && Number(failedCount) > 0 && Number(sentCount) > 0;
    const isAllFailed = status === 'completed' && Number(failedCount) > 0 && Number(sentCount) === 0;
    const effectiveStatus = isAllFailed ? 'failed' : isPartial ? 'partial' : status;

    const statusConfig = {
      draft: { color: 'var(--text-muted)', background: 'var(--bg-hover)', label: 'Draft' },
      scheduled: { color: 'var(--warning)', background: '#fcefd9', label: 'Scheduled' },
      sending: { color: 'var(--brand)', background: 'var(--brand-light)', label: 'Sending' },
      completed: { color: 'var(--success)', background: 'var(--brand-light)', label: 'Completed' },
      partial: { color: 'var(--warning)', background: '#fcefd9', label: 'Partial' },
      failed: { color: 'var(--danger)', background: '#fbe4e1', label: 'Failed' }
    };

    const config = statusConfig[effectiveStatus] || statusConfig.draft;
    
    return (
      <span className="badge" style={{ background: config.background, color: config.color }}>
        {config.label}
      </span>
    );
  };

  return (
    <div className="container merchant-data-page broadcast-page">
      <div className="page-header">
        <div className="page-header-info">
          <h1 className="page-title">Marketing Broadcasts</h1>
          <p className="page-subtitle">Create, schedule, and monitor WhatsApp marketing campaigns.</p>
        </div>
        <div className="page-header-actions">
          <a 
            href="/docs/broadcast_guide.pdf" 
            target="_blank" 
            rel="noopener noreferrer"
            className="btn btn-secondary"
            style={{ textDecoration: 'none' }}
          >
            📖 View Guide
          </a>
          <button 
            className="btn btn-primary" 
            disabled={whatsappConnectionStatus !== 'connected' || (isPreview && testsLeft === 0)}
            onClick={() => {
              if (showCreateForm) {
                setShowCreateForm(false);
                setReusedBroadcast(null);
                setRecipientSource('csv');
              } else {
                setShowCreateForm(true);
              }
            }}
          >
            <FaBroadcastTower /> {showCreateForm ? 'Cancel' : 'New Broadcast'}
          </button>
        </div>
      </div>

      {isPreview && <div className="broadcast-preview-note" role="status">
        <strong>{testsLeft} of 2 test broadcasts left</strong>
        <span>Connect WhatsApp, select a Meta-approved template and upload a CSV with up to 5 contacts. Test sends count toward this one-time allowance. Meta message charges are separate.</span>
        {testsLeft === 0 && <Link to="/dashboard/billing">Choose a plan to send more</Link>}
      </div>}

      {whatsappConnectionStatus === 'disconnected' && <div className="broadcast-preview-note" role="status">
        <strong>Connect WhatsApp to use broadcast templates</strong>
        <span>Your campaign history is available below. Connect a number to create or send a broadcast.</span>
        <Link to="/dashboard/whatsapp-connect">Connect WhatsApp</Link>
      </div>}
      {whatsappConnectionStatus === 'error' && <div className="broadcast-preview-note" role="status">
        <strong>Could not check WhatsApp connection</strong>
        <button type="button" className="btn btn-secondary" onClick={() => refreshWhatsAppConnection(true)}>Retry</button>
      </div>}

      {/* Create Broadcast Form */}
      {showCreateForm && whatsappConnectionStatus === 'connected' && (
        <div className="table-container" style={{ marginBottom: '28px', background: 'var(--brand-light)', overflowX: 'hidden' }}>
          <div className="table-header" style={{ background: 'linear-gradient(135deg, var(--brand-light), var(--bg-card))' }}>
            <h2>📤 Create New Broadcast</h2>
          </div>
          <form onSubmit={handleCreateBroadcast} style={{ padding: '28px' }} encType="multipart/form-data">
            {reusedBroadcast ? (
              <div style={{
                background: 'var(--brand-light)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                borderRadius: '12px',
                padding: '16px 20px',
                marginBottom: '24px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}>
                <div>
                  <h4 style={{ margin: '0 0 4px', color: 'var(--brand)', fontSize: '15px' }}>
                    ♻️ Reusing CSV Recipient List
                  </h4>
                  <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '13px' }}>
                    Campaign: <strong>"{reusedBroadcast.title}"</strong> ({reusedBroadcast.totalRecipients} recipients loaded)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReusedBroadcast(null);
                    setRecipientSource('csv');
                  }}
                  className="btn btn-secondary"
                  style={{ fontSize: '12px', padding: '6px 12px', color: '#ef4444' }}
                >
                  Clear Reuse
                </button>
              </div>
            ) : (
              <div style={{ 
                background: 'var(--brand-light)',
                border: '1px solid var(--border-default)',
                borderRadius: '12px',
                padding: '16px',
                marginBottom: '24px'
              }}>
                <h3 style={{ color: 'var(--brand)', fontSize: '14px', fontWeight: '600', marginBottom: '12px' }}>
                  📋 CSV Format Requirements:
                </h3>
                <ul style={{ color: 'var(--text-secondary)', fontSize: '13px', lineHeight: '1.8', paddingLeft: '20px', margin: 0 }}>
                  <li><strong>Required columns:</strong> phoneNumber (with country code, e.g., +1234567890)</li>
                  <li><strong>Optional columns:</strong> name (for personalization)</li>
                  <li><strong>Example:</strong> phoneNumber,name</li>
                  <li><strong>Max file size:</strong> 5MB</li>
                  {isCrmAutomationPlan ? (
                    <li><strong>CRM export:</strong> Export the recipients you want to message from your CRM/Odoo, then upload that CSV here.</li>
                  ) : (
                    <li><strong>Shopify Basic Plan Guide:</strong> Learn how to export customers from Shopify and format the CSV by downloading the <a href="/docs/broadcast_guide.pdf" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--brand)', textDecoration: 'underline', fontWeight: 'bold' }}>Shopify Basic Plan PDF Guide</a>.</li>
                  )}
                </ul>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '20px', marginBottom: '20px' }}>
              <div className="filter-group" style={{ gridColumn: 'span 2' }}>
                <label>Broadcast Title *</label>
                <input
                  type="text"
                  name="title"
                  required
                  defaultValue={reusedBroadcast ? `Re: ${reusedBroadcast.title}` : ''}
                  placeholder="e.g., Summer Sale Announcement"
                />
              </div>

              <div className="filter-group" style={{ gridColumn: 'span 2' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                  <label style={{ margin: 0 }}>Select Meta Approved Template (Required for 24h+ Broadcasts)</label>
                  <button
                    type="button"
                    onClick={handleSyncTemplates}
                    disabled={syncingTemplates || whatsappConnectionStatus !== 'connected'}
                    style={{
                      background: 'var(--brand-light)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--brand)',
                      borderRadius: '8px',
                      padding: '4px 12px',
                      fontSize: '12px',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <FaRedo className={syncingTemplates ? 'fa-spin' : ''} style={{ fontSize: '10px' }} />
                    {syncingTemplates ? 'Syncing...' : 'Sync from Meta'}
                  </button>
                </div>

                <input type="hidden" name="templateLanguage" value={selectedTemplate?.language || 'en_US'} />
                <input type="hidden" name="templateId" value={selectedTemplate?._id || ''} />
                <input type="hidden" name="templateName" value={selectedTemplate?.name || ''} />

                <select
                  aria-label="WhatsApp Template"
                  value={selectedTemplate ? (selectedTemplate._id || `${selectedTemplate.name}::${selectedTemplate.language || 'en_US'}`) : ''}
                  onChange={(e) => {
                    const selectedKey = e.target.value;
                    if (!selectedKey) {
                      setSelectedTemplate(null);
                      setTemplateParams([]);
                      return;
                    }
                    const tpl = approvedTemplates.find(t =>
                      (t._id || `${t.name}::${t.language || 'en_US'}`) === selectedKey ||
                      t.name === selectedKey
                    );
                    setSelectedTemplate(tpl || null);
                    const varNums = getTemplateVariableNumbers(tpl);
                    const samples = getTemplateSampleValues(tpl);
                    const initialParams = varNums.map((num, idx) => (
                      num === 1 ? '{{name}}' : (samples[idx] || '')
                    ));
                    setTemplateParams(initialParams);

                    if (tpl && tpl.components) {
                      const bodyComp = tpl.components.find(c => c.type === 'BODY');
                      if (bodyComp && bodyComp.text) {
                        const formattedText = bodyComp.text.replace(/\{\{1\}\}/g, '{{name}}');
                        const messageTextarea = document.querySelector('textarea[name="message"]');
                        if (messageTextarea) {
                          messageTextarea.value = formattedText;
                        }
                      }
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '12px 14px',
                    border: '1px solid var(--border-default)',
                    borderRadius: '12px',
                    fontSize: '14px',
                    background: 'var(--bg-input)',
                    color: 'var(--text-primary)'
                  }}
                >
                  <option value="">-- Choose Approved Meta Template --</option>
                  {approvedTemplates.map(tpl => {
                    const hdrFmt = getTemplateHeaderFormat(tpl);
                    const tplKey = tpl._id || `${tpl.name}::${tpl.language || 'en_US'}`;
                    return (
                      <option key={tplKey} value={tplKey}>
                        {hdrFmt ? '📸 ' : ''}{tpl.name} ({tpl.language || 'en_US'} · {tpl.category}) {hdrFmt ? `[${hdrFmt} Header]` : ''}
                      </option>
                    );
                  })}
                </select>

                {selectedTemplate ? (
                  <div style={{ marginTop: '8px', padding: '8px 12px', background: 'var(--brand-light)', border: '1px solid rgba(16, 185, 129, 0.25)', borderRadius: '8px', fontSize: '12px', color: 'var(--brand)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>✅ Active Template: <strong>{selectedTemplate.name}</strong> ({selectedTemplate.language || 'en_US'})</span>
                    <span>Category: {selectedTemplate.category}</span>
                  </div>
                ) : approvedTemplates.length === 0 ? (
                  <small style={{ color: 'var(--warning)', fontSize: '12px', marginTop: '6px', display: 'block' }}>
                    ⚠️ No local templates found. Click <strong>"Sync from Meta"</strong> above to pull your approved WhatsApp templates.
                  </small>
                ) : (
                  <small style={{ color: 'var(--text-secondary)', fontSize: '12px', marginTop: '4px', display: 'block' }}>
                    Selecting an approved template lets Meta deliver messages outside the 24-hour service window. Delivery still depends on Meta and the recipient number.
                  </small>
                )}
              </div>

              {/* Template Body Variables (Shown when selected template defines {{1}}, {{2}}, ... placeholders) */}
              {selectedTemplate && getTemplateVariableNumbers(selectedTemplate).length > 0 && (() => {
                const varNums = getTemplateVariableNumbers(selectedTemplate);
                const samples = getTemplateSampleValues(selectedTemplate);
                return (
                  <div className="filter-group" style={{ gridColumn: 'span 2', background: 'var(--bg-hover)', padding: '16px', borderRadius: '14px', border: '1px solid var(--border-default)' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)', fontWeight: '700', fontSize: '14px', marginBottom: '6px' }}>
                      🧩 Template Variables ({varNums.length})
                    </label>
                    <small style={{ color: 'var(--text-secondary)', fontSize: '12px', display: 'block', marginBottom: '12px' }}>
                      Meta requires a value for every placeholder in the template. Keep <code>{'{{name}}'}</code> in Variable 1 to personalize with each recipient&apos;s name.
                    </small>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                      {varNums.map((num, idx) => (
                        <div key={num}>
                          <span style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px', fontWeight: '600' }}>
                            Variable {`{{${num}}}`} {num > 1 ? '*' : '(Personalization)'}
                          </span>
                          <input
                            type="text"
                            aria-label={`Template variable ${num}`}
                            required={num > 1}
                            value={templateParams[idx] ?? ''}
                            onChange={(e) => {
                              const next = [...templateParams];
                              next[idx] = e.target.value;
                              setTemplateParams(next);
                            }}
                            placeholder={num === 1 ? '{{name}}' : (samples[idx] ? `e.g., ${samples[idx]}` : `Value for {{${num}}}`)}
                            style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-default)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: '13px' }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Header Media (Dynamically shown ONLY when a Media Header Template is selected or media attached) */}
              {(getTemplateHeaderFormat(selectedTemplate) || headerImageUrl || previewImageFileUrl) && (() => {
                const hdrFmt = getTemplateHeaderFormat(selectedTemplate) || 'IMAGE';
                const acceptAttr = hdrFmt === 'VIDEO'
                  ? 'video/mp4,video/3gpp'
                  : hdrFmt === 'DOCUMENT'
                    ? 'application/pdf'
                    : 'image/jpeg,image/png,image/webp';
                return (
                <div className="filter-group" style={{ gridColumn: 'span 2', background: 'var(--brand-light)', padding: '18px', borderRadius: '14px', border: '1px solid var(--border-default)' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--brand)', fontWeight: '700', fontSize: '14px', marginBottom: '8px' }}>
                    📸 Media Header ({hdrFmt} Required for Selected Template)
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px', marginTop: '8px' }}>
                    <div>
                      <span style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px', fontWeight: '600' }}>Option A: Paste {hdrFmt === 'IMAGE' ? 'Image' : hdrFmt === 'VIDEO' ? 'Video' : 'Document'} URL (HTTPS)</span>
                      <input
                        type="url"
                        name="headerImageUrl"
                        value={headerImageUrl}
                        onChange={(e) => setHeaderImageUrl(e.target.value)}
                        placeholder={hdrFmt === 'IMAGE' ? 'e.g., https://kwickbot.in/assets/banner.jpg' : 'e.g., https://kwickbot.in/assets/media'}
                        style={{ width: '100%', padding: '11px', borderRadius: '10px', border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: '13px' }}
                      />
                    </div>
                    <div>
                      <span style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px', fontWeight: '600' }}>
                        Option B: Upload {hdrFmt === 'IMAGE' ? 'Image (JPG/PNG/WEBP)' : hdrFmt === 'VIDEO' ? 'Video (or use Option A URL)' : 'PDF (or use Option A URL)'}
                      </span>
                      <input
                        type="file"
                        name="headerImage"
                        accept={acceptAttr}
                        onChange={(e) => {
                          if (e.target.files && e.target.files[0]) {
                            setPreviewImageFileUrl(URL.createObjectURL(e.target.files[0]));
                          }
                        }}
                        style={{ width: '100%', padding: '9px', borderRadius: '10px', border: '1px dashed var(--border-default)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: '13px', cursor: 'pointer' }}
                      />
                    </div>
                  </div>

                  {hdrFmt === 'IMAGE' && (headerImageUrl || previewImageFileUrl) && (
                    <div style={{ marginTop: '14px', display: 'flex', alignItems: 'center', gap: '14px', background: 'var(--brand-light)', padding: '10px 14px', borderRadius: '10px' }}>
                      <span style={{ fontSize: '12px', color: 'var(--brand)', fontWeight: '700' }}>Live Image Header Preview:</span>
                      <img 
                        src={previewImageFileUrl || headerImageUrl} 
                        alt="Header Preview" 
                        style={{ maxHeight: '90px', maxWidth: '200px', borderRadius: '8px', border: '1px solid var(--border)', objectFit: 'cover' }}
                        onError={(e) => { e.target.style.display = 'none'; }}
                      />
                    </div>
                  )}
                </div>
                );
              })()}

              <div className="filter-group" style={{ gridColumn: 'span 2' }}>
                <label>Message *</label>
                <textarea
                  name="message"
                  required
                  placeholder="Your marketing message here... Use {{name}} for personalization"
                  rows="5"
                  style={{
                    width: '100%',
                    padding: '14px',
                    border: '1px solid rgba(63, 63, 70, 0.5)',
                    borderRadius: '12px',
                    fontSize: '14px',
                    background: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    fontFamily: 'Inter, sans-serif',
                    resize: 'vertical'
                  }}
                />
                <small style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '6px', display: 'block' }}>
                  Tip: Use {'{'}{'{'} name {'}'}{'}'}  to personalize messages with recipient names
                </small>
              </div>

              <div className="filter-group">
                <label>Recipient Source *</label>
                {isCrmAutomationPlan || isPreview ? (
                  <>
                    <input type="hidden" name="recipientSource" value="csv" />
                    <div style={{
                      width: '100%', padding: '14px', border: '1px solid black',
                      borderRadius: '12px', fontSize: '14px', background: 'var(--brand-light)', color: 'var(--text-primary)'
                    }}>
                      📁 Upload CSV File <span style={{ color: '#040404', fontSize: '12px' }}>— {isPreview ? 'up to 5 contacts for each test' : 'CRM Automation recipient source'}</span>
                    </div>
                  </>
                ) : (
                  <select
                    name="recipientSource"
                    value={recipientSource}
                    onChange={handleSourceChange}
                    style={{
                      width: '100%',
                      padding: '14px',
                      border: '1px solid rgba(63, 63, 70, 0.5)',
                      borderRadius: '12px',
                      fontSize: '14px',
                      background: 'var(--bg-input)',
                      color: 'var(--text-primary)'
                    }}
                  >
                    <option value="csv">📁 Upload CSV File</option>
                    {reusedBroadcast && (
                      <option value="reuse">♻️ Reusing: {reusedBroadcast.title}</option>
                    )}
                    <option value="crm" disabled={plan === 'starter'}>
                      📦 Import from Orders {plan === 'starter' ? '🔒 (Upgrade Plan)' : ''}
                    </option>
                    <option value="abandoned_carts" disabled={plan === 'starter'}>
                      🛒 Import from Abandoned Carts {plan === 'starter' ? '🔒 (Upgrade Plan)' : ''}
                    </option>
                  </select>
                )}
              </div>

              <div className="filter-group">
                <label htmlFor="broadcast-scheduled-for">Schedule for (optional)</label>
                <input
                  id="broadcast-scheduled-for"
                  type="datetime-local"
                  name="scheduledFor"
                  disabled={!canSchedule}
                  aria-describedby="broadcast-schedule-help"
                  style={{
                    width: '100%',
                    padding: '14px',
                    border: '1px solid rgba(63, 63, 70, 0.5)',
                    borderRadius: '12px',
                    fontSize: '14px',
                    background: 'var(--bg-input)',
                    color: 'var(--text-primary)'
                  }}
                />
                <small id="broadcast-schedule-help" style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '6px', display: 'block' }}>
                  {canSchedule ? 'Leave empty to send immediately' : `Available on ${schedulePlan}. Your current plan sends broadcasts immediately.`}
                </small>
              </div>

              {recipientSource === 'csv' ? (
                <div className="filter-group" style={{ gridColumn: 'span 2' }}>
                  <label>Upload Recipients CSV *</label>
                  <input 
                    type="file" 
                    name="csvFile" 
                    accept=".csv"
                    required={!reusedBroadcast}
                    style={{
                      width: '100%',
                      padding: '14px',
                      border: '2px dashed var(--border-default)',
                      borderRadius: '12px',
                      fontSize: '14px',
                      background: 'var(--bg-input)',
                      color: 'var(--text-primary)',
                      cursor: 'pointer'
                    }}
                  />
                </div>
              ) : recipientSource === 'reuse' ? (
                <div className="filter-group" style={{ gridColumn: 'span 2' }}>
                  <label>Imported Recipient List</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: '10px' }}>
                    <span style={{ fontSize: '20px', fontWeight: '800', color: 'var(--success)' }}>{reusedBroadcast?.totalRecipients?.toLocaleString()}</span>
                    <span style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>recipients auto-populated from <strong style={{ color: 'var(--text-primary)' }}>{reusedBroadcast?.title}</strong> ✅</span>
                  </div>
                </div>
              ) : recipientSource === 'crm' ? (
                <div className="filter-group" style={{ gridColumn: 'span 2' }}>
                  <label>Import Preview</label>
                  {importPreview?.loading ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 16px', background: 'var(--bg-elevated)', border: '1px solid var(--border-default)', borderRadius: '10px', color: 'var(--text-muted)', fontSize: '14px' }}>
                      <div className="spinner" style={{ width: '14px', height: '14px', margin: 0 }} /> Fetching contacts...
                    </div>
                  ) : importPreview?.error ? (
                    <div style={{ padding: '12px 16px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: '10px', color: '#ef4444', fontSize: '14px' }}>
                      ⚠️ {importPreview.error}
                    </div>
                  ) : importPreview ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: '10px' }}>
                      <span style={{ fontSize: '20px', fontWeight: '800', color: 'var(--success)' }}>{importPreview.count.toLocaleString()}</span>
                      <span style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>unique contacts from <strong style={{ color: 'var(--text-primary)' }}>{importPreview.source}</strong> — duplicates removed ✅</span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="filter-group" style={{ gridColumn: 'span 2' }}>
                  <label>Import Preview</label>
                  {importPreview?.loading ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 16px', background: 'var(--bg-elevated)', border: '1px solid var(--border-default)', borderRadius: '10px', color: 'var(--text-muted)', fontSize: '14px' }}>
                      <div className="spinner" style={{ width: '14px', height: '14px', margin: 0 }} /> Fetching contacts...
                    </div>
                  ) : importPreview?.error ? (
                    <div style={{ padding: '12px 16px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: '10px', color: '#ef4444', fontSize: '14px' }}>
                      ⚠️ {importPreview.error}
                    </div>
                  ) : importPreview ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: '10px' }}>
                      <span style={{ fontSize: '20px', fontWeight: '800', color: '#f59e0b' }}>{importPreview.count.toLocaleString()}</span>
                      <span style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>unique contacts from <strong style={{ color: 'var(--text-primary)' }}>{importPreview.source}</strong> — duplicates removed ✅</span>
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {uploadProgress && (
              <div style={{
                background: 'var(--brand-light)',
                border: '1px solid var(--border-default)',
                padding: '12px 16px',
                borderRadius: '10px',
                color: 'var(--brand)',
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
                disabled={uploadProgress !== null || (isPreview && !selectedTemplate)}
                style={{ flex: 1 }}
              >
                {uploadProgress ? 'Sending...' : isPreview ? 'Send test broadcast' : 'Create Broadcast'}
              </button>
              <button 
                type="button" 
                className="btn-secondary" 
                onClick={downloadSampleCSV}
              >
                📥 Sample CSV
              </button>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => {
                  setShowCreateForm(false);
                  setReusedBroadcast(null);
                  setRecipientSource('csv');
                  setSelectedTemplate(null);
                  setTemplateParams([]);
                  setHeaderImageUrl('');
                  setPreviewImageFileUrl('');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Broadcasts List */}
      <div className="table-container" style={{ overflowX: 'hidden' }}>
        <div className="table-header">
          <h2>All Broadcasts ({broadcasts.length})</h2>
        </div>
        
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            <div className="spinner" style={{ margin: '0 auto 16px' }}></div>
            Loading broadcasts...
          </div>
        ) : broadcasts.length === 0 ? (
          <div style={{ padding: '60px 20px', textAlign: 'center', color: 'var(--text-secondary)' }}>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>📢</div>
            <h3 style={{ fontSize: '18px', fontWeight: '700', color: 'var(--text-primary)', marginBottom: '8px' }}>No Broadcasts</h3>
            <p style={{ fontSize: '14px', marginBottom: '20px' }}>Create your first WhatsApp campaign to engage your customers.</p>
            <button 
              className="btn btn-primary"
              disabled={whatsappConnectionStatus !== 'connected' || (isPreview && testsLeft === 0)}
              onClick={() => setShowCreateForm(true)}
            >
              Create Broadcast
            </button>
          </div>
        ) : (
          <table style={{ width: '100%', minWidth: 'auto', tableLayout: 'fixed', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ width: '22%', padding: '12px 10px' }}>Campaign</th>
                <th style={{ width: '22%', padding: '12px 10px' }}>Message Preview</th>
                <th style={{ width: '8%', padding: '12px 10px' }}>Audience</th>
                <th style={{ width: '10%', padding: '12px 10px' }}>Status</th>
                <th style={{ width: '14%', padding: '12px 10px' }}>Delivery</th>
                <th style={{ width: '12%', padding: '12px 10px' }}>Created</th>
                <th style={{ width: '12%', padding: '12px 10px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {broadcasts.map((broadcast) => (
                <tr key={broadcast._id}>
                  <td style={{ padding: '12px 10px', wordBreak: 'break-word' }}>
                    <strong>{broadcast.title}</strong>
                    {broadcast.csvFileName && (
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {broadcast.csvFileName}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '12px 10px' }}>
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
                      {broadcast.message}
                    </div>
                  </td>
                  <td style={{ padding: '12px 10px' }}>{broadcast.totalRecipients}</td>
                  <td style={{ padding: '12px 10px' }}>{getStatusBadge(broadcast.status, broadcast.sentCount, broadcast.failedCount)}</td>
                  <td style={{ padding: '12px 10px' }}>
                    <div style={{ fontSize: '12px' }}>
                      <div style={{ color: 'var(--success)', fontWeight: '600' }}>Sent: {broadcast.sentCount || 0}</div>
                      <div style={{ color: broadcast.failedCount > 0 ? 'var(--danger)' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '2px', fontWeight: '600' }}>
                        Failed: {broadcast.failedCount || 0}
                        <button
                          onClick={() => handleViewDetails(broadcast._id)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: broadcast.failedCount > 0 ? 'var(--danger)' : 'var(--text-secondary)',
                            cursor: 'pointer',
                            padding: 0,
                            textDecoration: 'underline',
                            fontSize: '11px',
                            fontWeight: '600',
                            marginLeft: '2px'
                          }}
                        >
                          (details)
                        </button>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '12px 10px', fontSize: '12px' }}>{new Date(broadcast.createdAt).toLocaleDateString()}</td>
                  <td style={{ padding: '12px 10px' }}>
                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                      <button
                        onClick={() => handleViewDetails(broadcast._id)}
                        className="btn btn-secondary"
                        style={{ fontSize: '11px', padding: '5px 8px', display: 'flex', alignItems: 'center', gap: '3px' }}
                        title="View Delivery Log & Status"
                      >
                        <FaEye /> Log
                      </button>

                      {!isCrmAutomationPlan && !isPreview && whatsappConnectionStatus === 'connected' && (
                        <button
                          onClick={() => handleReuseBroadcast(broadcast)}
                          className="btn btn-secondary"
                          style={{ fontSize: '11px', padding: '5px 8px', display: 'flex', alignItems: 'center', gap: '3px' }}
                          title="Reuse Recipient List / Resend"
                        >
                          <FaRedo /> Reuse
                        </button>
                      )}

                      {(broadcast.status === 'draft' || broadcast.status === 'scheduled') && (
                        <button
                          disabled={whatsappConnectionStatus !== 'connected' || (isPreview && testsLeft === 0)}
                          onClick={() => handleSendNow(broadcast._id)}
                          className="btn btn-primary"
                          style={{ fontSize: '11px', padding: '5px 8px' }}
                          title="Send Now"
                        >
                          <FaPaperPlane />
                        </button>
                      )}
                      {!isPreview && (broadcast.status === 'draft' || broadcast.status === 'failed') && (
                        <button
                          onClick={() => handleDelete(broadcast._id)}
                          className="btn btn-danger"
                          style={{ fontSize: '11px', padding: '5px 8px' }}
                        >
                          <FaTrash />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Recipient Details & Failure Log Modal */}
      {detailModalBroadcast && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(245, 248, 239, 0.76)',
          backdropFilter: 'blur(14px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 2000,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border)',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '750px',
            maxHeight: '85vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 24px 56px rgba(42, 61, 24, 0.16)',
            position: 'relative',
            overflow: 'hidden'
          }}>
            {/* Modal Header */}
            <div style={{
              padding: '18px 24px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--bg-input)',
              flexShrink: 0
            }}>
              <div>
                <h3 style={{ margin: 0, color: 'var(--text-primary)', fontSize: '17px', fontWeight: '700' }}>
                  📊 {detailModalBroadcast.title}
                </h3>
                <small style={{ color: 'var(--text-secondary)' }}>
                  Created on {new Date(detailModalBroadcast.createdAt).toLocaleString()}
                </small>
              </div>
              <button 
                onClick={() => setDetailModalBroadcast(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  fontSize: '20px',
                  cursor: 'pointer',
                  padding: '4px 8px'
                }}
              >
                ✕
              </button>
            </div>

            {/* Scrollable Modal Content */}
            <div style={{ padding: '24px', overflowY: 'auto', flex: 1 }}>
              {/* Campaign Overview Stats */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '14px',
                marginBottom: '20px'
              }}>
                <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', padding: '16px', borderRadius: '12px', textAlign: 'center' }}>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: '600', marginBottom: '6px' }}>TOTAL RECIPIENTS</div>
                  <div style={{ fontSize: '24px', fontWeight: '800', color: 'var(--text-primary)' }}>{detailModalBroadcast.totalRecipients}</div>
                </div>
                <div style={{ background: 'var(--brand-light)', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '16px', borderRadius: '12px', textAlign: 'center' }}>
                  <div style={{ fontSize: '12px', color: 'var(--brand)', fontWeight: '600', marginBottom: '6px' }}>SUCCESSFUL / SENT</div>
                  <div style={{ fontSize: '24px', fontWeight: '800', color: 'var(--success)' }}>{detailModalBroadcast.sentCount || 0}</div>
                </div>
                <div style={{ background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.3)', padding: '16px', borderRadius: '12px', textAlign: 'center' }}>
                  <div style={{ fontSize: '12px', color: 'var(--danger)', fontWeight: '600', marginBottom: '6px' }}>FAILED / REQUIRED TEMPLATE</div>
                  <div style={{ fontSize: '24px', fontWeight: '800', color: '#ef4444' }}>{detailModalBroadcast.failedCount || 0}</div>
                </div>
              </div>

              {/* Message Content */}
              <div style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                padding: '16px',
                borderRadius: '12px',
                marginBottom: '20px',
                fontSize: '13.5px',
                color: 'var(--text-primary)',
                borderLeft: '4px solid var(--brand)'
              }}>
                {detailModalBroadcast.headerImageUrl && (
                  <div style={{ marginBottom: '12px' }}>
                    <strong style={{ color: 'var(--brand)', display: 'block', marginBottom: '6px' }}>Header Image:</strong>
                    <img
                      src={detailModalBroadcast.headerImageUrl}
                      alt="Header"
                      style={{ maxHeight: '160px', maxWidth: '100%', borderRadius: '10px', border: '1px solid var(--border)', objectFit: 'cover' }}
                      onError={(e) => { e.target.style.display = 'none'; }}
                    />
                  </div>
                )}
                <strong style={{ color: 'var(--brand)' }}>Message Text:</strong>
                <p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap', lineHeight: '1.5' }}>{detailModalBroadcast.message}</p>
              </div>

              {/* Recipient Breakdown Table */}
              <h4 style={{ color: 'var(--text-primary)', margin: '0 0 12px 0', fontSize: '15px', fontWeight: '700' }}>
                Recipient Delivery Status & Failure Log ({detailModalBroadcast.recipients?.length || 0})
              </h4>
              <div style={{ border: '1px solid var(--border)', borderRadius: '10px', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: 'auto' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-input)', color: 'var(--text-secondary)', textAlign: 'left' }}>
                      <th style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>Phone / Name</th>
                      <th style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>Status</th>
                      <th style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>Delivery Details / Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detailModalBroadcast.recipients || []).map((r, idx) => (
                      <tr key={idx} style={{ borderBottom: idx === (detailModalBroadcast.recipients.length - 1) ? 'none' : '1px solid var(--border)', background: 'var(--bg-card)' }}>
                        <td style={{ padding: '12px 14px', color: 'var(--text-primary)' }}>
                          <div><strong>{r.phone}</strong></div>
                          {r.name && <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{r.name}</div>}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: '700',
                            background: r.status === 'sent' ? 'rgba(16, 185, 129, 0.2)' : r.status === 'failed' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(113, 113, 122, 0.2)',
                            color: r.status === 'sent' ? 'var(--success)' : r.status === 'failed' ? '#ef4444' : 'var(--text-muted)'
                          }}>
                            {r.status?.toUpperCase()}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px', color: r.status === 'failed' ? 'var(--danger)' : 'var(--text-secondary)', fontSize: '12.5px' }}>
                          {r.status === 'failed' ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <FaExclamationTriangle style={{ color: '#ef4444', flexShrink: 0 }} />
                              <span>{r.error || 'Outside 24-hour customer window. Approved Meta template required.'}</span>
                            </div>
                          ) : r.status === 'sent' ? (
                            <span style={{ color: 'var(--success)' }}>Delivered / Sent to WhatsApp</span>
                          ) : (
                            'Pending queue processing'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Modal Footer */}
            <div style={{
              padding: '16px 24px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--bg-input)',
              flexShrink: 0
            }}>
              {!isCrmAutomationPlan && (
                <button
                  onClick={() => handleReuseBroadcast(detailModalBroadcast)}
                  className="btn btn-primary"
                  style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <FaRedo /> Reuse CSV / Resend to List
                </button>
              )}
              <button
                onClick={() => setDetailModalBroadcast(null)}
                className="btn btn-secondary"
                style={{ fontSize: '13px' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Broadcast;
