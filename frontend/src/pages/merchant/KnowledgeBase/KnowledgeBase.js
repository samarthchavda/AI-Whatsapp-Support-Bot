import React, { useState, useEffect } from 'react';
import api from '../../../services/api';
import { FaUpload, FaTrash, FaEye, FaToggleOn, FaToggleOff, FaFileAlt, FaFilePdf, FaGlobe, FaRobot, FaLock, FaDownload } from 'react-icons/fa';
import { useOptionalEffectiveAccess } from '../../../context/EffectiveAccessContext';
import TrialFeatureLockBanner from '../../../components/common/TrialFeatureLockBanner';
import './KnowledgeBase.css';

function KnowledgeBase() {
  const { isKnowledgeBaseLocked } = useOptionalEffectiveAccess() || {};
  const [knowledgeBases, setKnowledgeBases] = useState([]);
  const [planUsage, setPlanUsage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [showTestQuery, setShowTestQuery] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [testQuestion, setTestQuestion] = useState('');
  const [testResult, setTestResult] = useState(null);
  const [testLoading, setTestLoading] = useState(false);
  const [notice, setNotice] = useState(null);
  const showError = (text) => setNotice({ type: 'error', text });
  const showSuccess = (text) => setNotice({ type: 'success', text });

  const [aiBotEnabled, setAiBotEnabled] = useState(() => {
    const adminObj = JSON.parse(localStorage.getItem('admin') || '{}');
    return adminObj.aiBotEnabled !== false;
  });
  const [togglingAi, setTogglingAi] = useState(false);

  useEffect(() => {
    fetchKnowledgeBases();
    fetchAdminProfile();
  }, []);

  const fetchAdminProfile = async () => {
    try {
      const res = await api.get('/auth/profile');
      if (res.data?.data?.admin) {
        setAiBotEnabled(res.data.data.admin.aiBotEnabled !== false);
        localStorage.setItem('admin', JSON.stringify(res.data.data.admin));
      }
    } catch (e) {}
  };

  const handleToggleAiBot = async () => {
    try {
      setTogglingAi(true);
      const nextState = !aiBotEnabled;
      const res = await api.put('/auth/profile', { aiBotEnabled: nextState });
      if (res.data.success) {
        setAiBotEnabled(nextState);
        const adminObj = JSON.parse(localStorage.getItem('admin') || '{}');
        adminObj.aiBotEnabled = nextState;
        localStorage.setItem('admin', JSON.stringify(adminObj));
        showSuccess(nextState ? 'AI auto-reply is on. Incoming WhatsApp messages will be answered from your Knowledge Base.' : 'AI auto-reply is paused. Incoming WhatsApp messages will wait in Live Chat for your team.');
      }
    } catch (err) {
      showError(err.response?.data?.error || 'Failed to update AI auto-reply status');
    } finally {
      setTogglingAi(false);
    }
  };

  const fetchKnowledgeBases = async () => {
    try {
      setLoading(true);
      const response = await api.get('/knowledge-base');
      setKnowledgeBases(response.data.data);
      if (response.data.planUsage) {
        setPlanUsage(response.data.planUsage);
      }
    } catch (error) {
      console.error('Error fetching knowledge bases:', error);
      showError('Failed to load knowledge base documents');
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();

    if (planUsage && planUsage.isLimitReached) {
      showError(`Your ${planUsage.planName} plan limit has been reached (${planUsage.activePdfCount} / ${planUsage.maxKbUploads} PDFs used). Please delete an existing document or upgrade your plan to upload more.`);
      return;
    }

    const formData = new FormData(e.target);

    try {
      setUploadProgress('Uploading and processing PDF...');
      
      const response = await api.post('/knowledge-base', formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });

      if (response.data.success) {
        setShowUploadForm(false);
        setUploadProgress(null);
        fetchKnowledgeBases();
        showSuccess('PDF uploaded and processed. The AI can now answer from it.');
        e.target.reset();
      }
    } catch (error) {
      setUploadProgress(null);
      showError(error.response?.data?.error || 'Failed to upload PDF file');
    }
  };

  const handleToggleActive = async (id, currentStatus) => {
    try {
      await api.put(
        `/knowledge-base/${id}`,
        { isActive: !currentStatus }
      );
      fetchKnowledgeBases();
    } catch (error) {
      showError('Failed to update document status');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this knowledge base document?')) {
      return;
    }
    
    try {
      await api.delete(`/knowledge-base/${id}`);
      fetchKnowledgeBases();
      showSuccess('Document deleted');
    } catch (error) {
      showError('Failed to delete document');
    }
  };

  const handleTestQuery = async (e) => {
    e.preventDefault();

    try {
      setTestLoading(true);
      setTestResult(null);

      const response = await api.post(
        '/knowledge-base/query',
        { question: testQuestion }
      );

      setTestResult(response.data.data);
    } catch (error) {
      showError('Failed to query knowledge base');
    } finally {
      setTestLoading(false);
    }
  };

  const formatFileSize = (bytes) => {
    if (!bytes) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  };

  const usageLimited = planUsage && planUsage.maxKbUploads !== -1 && planUsage.maxKbUploads > 0;
  const usagePercent = usageLimited
    ? Math.min(100, Math.round((planUsage.activePdfCount / planUsage.maxKbUploads) * 100))
    : 0;
  const uploadDisabled = isKnowledgeBaseLocked || planUsage?.isLimitReached;
  const uploadTitle = isKnowledgeBaseLocked
    ? 'Knowledge Base PDF uploads are locked in Free Trial'
    : (planUsage?.isLimitReached ? `Plan limit reached (${planUsage.activePdfCount} / ${planUsage.maxKbUploads} PDFs)` : 'Upload PDF');

  return (
    <div className="container merchant-data-page knowledge-page">
      <header className="kb-heading">
        <div>
          <span className="kb-eyebrow">AI support</span>
          <h1 className="page-title">Knowledge Base</h1>
          <p>Upload your store FAQs and policies. The WhatsApp AI answers customers from these documents.</p>
        </div>
        <div className="kb-actions">
          <button
            type="button"
            className="kb-button"
            onClick={() => setShowTestQuery((open) => !open)}
            aria-expanded={showTestQuery}
            aria-controls="knowledge-base-test"
            disabled={isKnowledgeBaseLocked}
            title={isKnowledgeBaseLocked ? 'Locked in Free Trial' : 'Test AI Knowledge'}
          >
            {isKnowledgeBaseLocked ? <FaLock aria-hidden="true" /> : <FaRobot aria-hidden="true" />}
            {showTestQuery ? 'Hide AI test' : 'Test AI answers'}
          </button>
          <button
            type="button"
            className="kb-button kb-primary"
            onClick={() => setShowUploadForm(!showUploadForm)}
            disabled={uploadDisabled}
            title={uploadTitle}
          >
            {isKnowledgeBaseLocked ? <FaLock aria-hidden="true" /> : <FaUpload aria-hidden="true" />}
            {isKnowledgeBaseLocked ? 'Locked in Free Trial' : 'Upload PDF'}
          </button>
        </div>
      </header>

      {isKnowledgeBaseLocked && (
        <TrialFeatureLockBanner
          title="AI Knowledge Base & Auto-Reply are Locked in Free Trial"
          description="You can inspect the Knowledge Base workspace and download our FAQ template during Free Trial. Activate a paid plan in Billing to upload PDFs and enable automated WhatsApp AI replies."
        />
      )}

      {notice && (
        <div className={`kb-notice ${notice.type === 'error' ? 'kb-notice-error' : ''}`} role={notice.type === 'error' ? 'alert' : 'status'}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message">Dismiss</button>
        </div>
      )}

      <div className="kb-overview">
        <section className="kb-card kb-bot" aria-label="AI auto-reply">
          <div>
            <h2 className="kb-bot-title">
              AI auto-reply
              <span className={`kb-pill ${aiBotEnabled ? 'kb-pill-on' : 'kb-pill-off'}`}>{aiBotEnabled ? 'On' : 'Paused'}</span>
            </h2>
            <p>
              {aiBotEnabled
                ? 'Incoming WhatsApp messages are answered automatically from your active documents.'
                : 'AI replies are paused. New WhatsApp messages wait in Live Chat for your team.'}
            </p>
          </div>
          <div className="kb-switch-wrap">
            <button
              type="button"
              role="switch"
              aria-checked={aiBotEnabled}
              aria-label={aiBotEnabled ? 'Pause AI auto-reply' : 'Turn on AI auto-reply'}
              className="kb-switch"
              onClick={handleToggleAiBot}
              disabled={togglingAi || isKnowledgeBaseLocked}
              title={isKnowledgeBaseLocked ? 'Locked in Free Trial' : undefined}
            />
            <span>{isKnowledgeBaseLocked ? 'Locked in Free Trial' : (togglingAi ? 'Updating...' : (aiBotEnabled ? 'Pause' : 'Turn on'))}</span>
          </div>
        </section>

        <section className={`kb-card kb-usage ${planUsage?.isLimitReached ? 'kb-limit' : ''}`} aria-label="Plan allowance">
          <span className="kb-card-label">{planUsage ? `${planUsage.planName} plan allowance` : 'Plan allowance'}</span>
          <strong>
            {!planUsage
              ? '—'
              : planUsage.maxKbUploads === -1
                ? 'Unlimited PDFs'
                : `${planUsage.activePdfCount} / ${planUsage.maxKbUploads} PDFs`}
          </strong>
          {usageLimited && <div className="kb-meter" aria-hidden="true"><span style={{ width: `${usagePercent}%` }} /></div>}
          {planUsage && (
            <small>
              {planUsage.isLimitReached
                ? 'Limit reached. Delete an active PDF or upgrade your plan to upload more.'
                : (planUsage.maxKbPdfPages > 0 ? `Up to ${planUsage.maxKbPdfPages} pages per PDF` : 'No page limit per PDF')}
            </small>
          )}
        </section>
      </div>

      <section className="kb-card kb-template">
        <div className="kb-template-info">
          <span className="kb-icon"><FaFileAlt aria-hidden="true" /></span>
          <div>
            <h3>Sample store FAQ template</h3>
            <p>See how to lay out return windows, shipping rates and support details. Fill in your store's details, then upload the finished PDF.</p>
          </div>
        </div>
        <a
          href="/docs/sample_store_faq_template.pdf"
          download="Sample_Store_FAQ_Template.pdf"
          className="kb-button"
        >
          <FaDownload aria-hidden="true" /> Download template
        </a>
      </section>

      {showTestQuery && (
        <section id="knowledge-base-test" className="kb-panel">
          <div className="kb-panel-head">
            <div>
              <h2>Test AI answers</h2>
              <p>Ask a question the way a customer would. Nothing is sent on WhatsApp.</p>
            </div>
          </div>
          <form onSubmit={handleTestQuery} className="kb-panel-body">
            <label className="kb-field">
              <span>Question</span>
              <textarea
                value={testQuestion}
                onChange={(e) => setTestQuestion(e.target.value)}
                placeholder="e.g., What is your return policy?"
                rows="3"
                required
              />
            </label>
            <button type="submit" className="kb-button kb-primary" disabled={testLoading}>
              {testLoading ? 'Asking...' : 'Ask AI'}
            </button>

            {testResult && (
              <div className={`kb-result ${testResult.foundInKB ? '' : 'kb-result-miss'}`}>
                <div className="kb-result-head">
                  <span className={`kb-pill ${testResult.foundInKB ? 'kb-pill-on' : 'kb-pill-off'}`}>
                    {testResult.foundInKB ? 'Answered from your documents' : 'Not found in your documents'}
                  </span>
                  <small>Confidence {(testResult.confidence * 100).toFixed(0)}%</small>
                </div>
                <p>{testResult.answer}</p>
              </div>
            )}
          </form>
        </section>
      )}

      {showUploadForm && !isKnowledgeBaseLocked && (
        <section className="kb-panel">
          <div className="kb-panel-head">
            <div>
              <h2>Upload a PDF</h2>
              <p>Text is read from the PDF and used to answer customer questions.</p>
            </div>
          </div>
          <form onSubmit={handleUpload} className="kb-panel-body" encType="multipart/form-data">
            <ul className="kb-hints">
              <li>PDF only: business FAQs and store policies{planUsage?.rawPlanName !== 'starter' ? ', product catalogs' : ''}</li>
              <li>Up to 10 MB per file{planUsage?.maxKbPdfPages > 0 ? `, ${planUsage.maxKbPdfPages} pages per PDF` : ''}</li>
              <li>Clear questions and answers give the best replies</li>
            </ul>

            <label className="kb-field">
              <span>Title</span>
              <input type="text" name="title" required placeholder="e.g., Return policy FAQs" />
            </label>

            <label className="kb-field">
              <span>Description <small>(optional)</small></span>
              <textarea name="description" placeholder="What this document covers" rows="2" />
            </label>

            <label className="kb-field">
              <span>PDF file</span>
              <input className="kb-file" type="file" name="file" accept=".pdf,application/pdf" required />
            </label>

            {uploadProgress && <div className="kb-progress" role="status">{uploadProgress}</div>}

            <div className="kb-form-actions">
              <button
                type="submit"
                className="kb-button kb-primary"
                disabled={uploadProgress !== null || planUsage?.isLimitReached}
              >
                {uploadProgress ? 'Processing...' : 'Upload and process'}
              </button>
              <button type="button" className="kb-button" onClick={() => setShowUploadForm(false)}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="kb-panel">
        <div className="kb-panel-head">
          <div>
            <h2>Documents <span style={{ color: '#667085', fontWeight: 600 }}>({knowledgeBases.length})</span></h2>
            <p>Only active documents are used for AI replies.</p>
          </div>
        </div>

        {loading ? (
          <div className="kb-empty">
            <div className="spinner" />
            Loading documents...
          </div>
        ) : knowledgeBases.length === 0 ? (
          <div className="kb-empty">
            <span className="kb-icon"><FaFilePdf aria-hidden="true" /></span>
            <h3>No documents yet</h3>
            <p>Upload your FAQs or store policies as a PDF so the AI can answer customers on WhatsApp.</p>
            <button
              type="button"
              className="kb-button kb-primary"
              onClick={() => setShowUploadForm(true)}
              disabled={uploadDisabled}
              title={uploadTitle}
            >
              {isKnowledgeBaseLocked ? <><FaLock aria-hidden="true" /> Locked in Free Trial</> : <><FaUpload aria-hidden="true" /> Upload PDF</>}
            </button>
          </div>
        ) : (
          <div className="kb-table-wrap">
            <table className="kb-table">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Type</th>
                  <th>Size</th>
                  <th>Text</th>
                  <th>Status</th>
                  <th>Added</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {knowledgeBases.map((kb) => (
                  <tr key={kb._id}>
                    <td>
                      <div className="kb-doc">
                        <span className="kb-icon">
                          {kb.fileType === 'pdf' ? <FaFilePdf aria-hidden="true" /> : kb.fileType === 'url' ? <FaGlobe aria-hidden="true" /> : <FaFileAlt aria-hidden="true" />}
                        </span>
                        <div>
                          <strong>{kb.title}</strong>
                          {kb.description && <small title={kb.description}>{kb.description}</small>}
                        </div>
                      </div>
                    </td>
                    <td><span className="kb-type">{(kb.fileType || '').toUpperCase()}</span></td>
                    <td>{formatFileSize(kb.fileSize)}</td>
                    <td>{(kb.textLength || 0).toLocaleString()} chars</td>
                    <td>
                      <span className={`kb-pill ${kb.status === 'failed' ? 'kb-pill-failed' : kb.isActive ? 'kb-pill-on' : ''}`}>
                        {kb.status === 'failed' ? 'Failed' : kb.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>{new Date(kb.createdAt).toLocaleDateString()}</td>
                    <td>
                      <div className="kb-row-actions">
                        {kb.fileName === 'sample_store_faq_template.pdf' && (
                          <a href="/docs/sample_store_faq_template.pdf" target="_blank" rel="noopener noreferrer" title="View PDF">
                            <FaEye aria-hidden="true" /> View
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleActive(kb._id, kb.isActive)}
                          title={kb.isActive ? 'Deactivate' : 'Activate'}
                        >
                          {kb.isActive ? <FaToggleOn aria-hidden="true" /> : <FaToggleOff aria-hidden="true" />}
                          {kb.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          className="kb-danger"
                          onClick={() => handleDelete(kb._id)}
                          title="Delete"
                          aria-label={`Delete ${kb.title}`}
                        >
                          <FaTrash aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default KnowledgeBase;
