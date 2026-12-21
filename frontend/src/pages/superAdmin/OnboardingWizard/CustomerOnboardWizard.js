import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../../services/api';
import {
  FaUserPlus,
  FaUser,
  FaEnvelope,
  FaLock,
  FaBuilding,
  FaPhone,
  FaShieldAlt,
  FaWhatsapp,
  FaCheckCircle,
  FaArrowLeft,
  FaArrowRight,
  FaSync,
  FaExclamationTriangle,
  FaTimes,
  FaSlidersH,
  FaTag,
  FaCheck,
  FaEye
} from 'react-icons/fa';
import './CustomerOnboardWizard.css';
import { COUNTRIES, detectCountryFromPhone } from '../../../utils/countryCatalog';

// The plans offered to new merchants
const CURRENT_PLANS = ['free_trial', 'growth', 'premium'];

const planFields = (plan, billingCycle) => ({
  pricingPlanId: plan._id,
  subscriptionPlan: plan.name,
  billingCycle,
  monthlyPrice: billingCycle === 'yearly' && plan.yearlyPrice ? Math.round((plan.yearlyPrice / 12) * 100) / 100 : plan.monthlyPrice,
  allowedPages: Array.isArray(plan.allowedPages) ? [...plan.allowedPages] : [],
  geminiTokensLimit: plan.usageLimits?.geminiTokensPerMonth ?? 50000
});

const STEPS = [
  { step: 1, title: 'Merchant Account', icon: FaUser },
  { step: 2, title: 'Plan & Billing', icon: FaTag },
  { step: 3, title: 'Access & Overrides', icon: FaShieldAlt },
  { step: 4, title: 'WhatsApp Setup', icon: FaWhatsapp },
  { step: 5, title: 'Review & Verify', icon: FaSlidersH },
  { step: 6, title: 'Activation Mode', icon: FaCheckCircle }
];

export default function CustomerOnboardWizard() {
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [plans, setPlans] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [canonicalMeta, setCanonicalMeta] = useState(null);

  // Form State
  const [formData, setFormData] = useState({
    // Step 1: Account
    name: '',
    email: '',
    password: '',
    businessName: '',
    phoneNumber: '',
    country: 'IN',

    // Step 2: Plan
    pricingPlanId: '',
    subscriptionPlan: '',
    billingCycle: 'monthly',
    monthlyPrice: 0,
    customDiscount: 0,
    geminiTokensLimit: 100000,

    // Step 3: Permissions & Overrides
    customPermissionProfile: '', // empty: pages follow the plan
    allowedPages: [],
    allowedPermissions: [],
    deniedPages: [],
    deniedPermissions: [],

    // Step 4: WhatsApp
    whatsappPhoneNumber: '',
    wabaId: '',
    phoneNumberId: '',

    // Step 6: Activation
    isDraft: false,
    subscriptionStatus: 'active',
    sendWelcomeEmail: true
  });

  // Success result state
  const [createdResult, setCreatedResult] = useState(null);

  // Load plans & profiles metadata
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [plansRes, profilesRes, metaRes] = await Promise.all([
        api.get('/super-admin/plans'),
        api.get('/super-admin/permission-profiles'),
        api.get('/super-admin/permission-profiles/metadata/canonical')
      ]);

      if (plansRes.data.success) {
        const current = (plansRes.data.data || []).filter(p => p.isActive !== false && CURRENT_PLANS.includes(p.name));
        setPlans(current);
        const firstPlan = current.find(p => p.name === 'growth') || current[0];
        if (firstPlan) setFormData(prev => (prev.pricingPlanId ? prev : { ...prev, ...planFields(firstPlan, prev.billingCycle) }));
      }
      if (profilesRes.data.success) {
        setProfiles(profilesRes.data.data);
      }
      if (metaRes.data.success) {
        setCanonicalMeta(metaRes.data.data);
      }
    } catch (err) {
      console.error('Error loading onboarding metadata:', err);
      setError(err.response?.data?.error || 'Failed to load plans and metadata');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // When plan changes, update prices and defaults
  const handlePlanChange = (planId, billingCycle = formData.billingCycle) => {
    const plan = plans.find(p => p._id === planId);
    if (!plan) return;
    setFormData(prev => ({ ...prev, ...planFields(plan, billingCycle) }));
  };

  // Step Navigation Validation
  const handleNextStep = () => {
    setError(null);
    if (currentStep === 1) {
      if (!formData.name.trim() || !formData.email.trim() || !formData.password.trim()) {
        setError('Please fill in merchant name, email, and password.');
        return;
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(formData.email.trim())) {
        setError('Please enter a valid email address.');
        return;
      }
    }
    if (currentStep === 2 && !formData.pricingPlanId) {
      setError('Choose a plan for this merchant.');
      return;
    }
    setCurrentStep(prev => Math.min(prev + 1, STEPS.length));
  };

  const handlePrevStep = () => {
    setError(null);
    setCurrentStep(prev => Math.max(prev - 1, 1));
  };

  // Final Submit
  const handleFinalSubmit = async () => {
    try {
      setSubmitting(true);
      setError(null);

      const payload = {
        ...formData,
        email: formData.email.toLowerCase().trim(),
        name: formData.name.trim()
      };

      const res = await api.post('/super-admin/customers/onboard', payload);
      if (res.data.success) {
        setCreatedResult(res.data.data);
      }
    } catch (err) {
      console.error('Error submitting customer onboard:', err);
      setError(err.response?.data?.error || 'Failed to complete customer onboarding');
    } finally {
      setSubmitting(false);
    }
  };

  // Calculate final discounted price
  const basePrice = Number(formData.monthlyPrice) || 0;
  const discount = Number(formData.customDiscount) || 0;
  const finalPrice = Math.max(0, basePrice - (basePrice * discount) / 100);

  if (createdResult) {
    return (
      <div className="onboard-container">
        <div className="onboard-success-card">
          <div className="onboard-success-icon"><FaCheckCircle /></div>
          <h2>Merchant Successfully Onboarded!</h2>
          <p className="onboard-success-subtitle">
            Account for <strong>{createdResult.merchant.name}</strong> ({createdResult.merchant.email}) has been provisioned.
          </p>

          <div className="onboard-summary-details">
            <div className="onboard-detail-row">
              <span>Plan Assigned:</span>
              <strong>{createdResult.merchant.subscriptionPlan}</strong>
            </div>
            <div className="onboard-detail-row">
              <span>Status:</span>
              <span className={`onboard-status-badge ${createdResult.merchant.subscriptionStatus}`}>
                {createdResult.merchant.subscriptionStatus.toUpperCase()}
              </span>
            </div>
            <div className="onboard-detail-row">
              <span>Monthly Billed:</span>
              <strong>₹{createdResult.merchant.monthlyPrice} / month</strong>
            </div>
            <div className="onboard-detail-row">
              <span>Effective Pages:</span>
              <strong>{createdResult.effectiveAccess?.effectivePages?.length || 0} pages enabled</strong>
            </div>
          </div>

          <div className="onboard-success-actions">
            <button
              className="onboard-btn onboard-btn-secondary"
              onClick={() => {
                setCreatedResult(null);
                setCurrentStep(1);
                setFormData({
                  ...formData,
                  name: '',
                  email: '',
                  password: '',
                  businessName: '',
                  phoneNumber: ''
                });
              }}
            >
              <FaUserPlus /> Onboard Another Customer
            </button>
            <button
              className="onboard-btn onboard-btn-primary"
              onClick={() => navigate(`/dashboard/super-admin/merchants/${createdResult.merchant._id}`)}
            >
              <FaEye /> View Merchant Profile & Access
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="onboard-container">
      {/* Header */}
      <div className="onboard-header">
        <div>
          <h1 className="onboard-title">
            <FaUserPlus className="onboard-header-icon" />
            Customer Onboarding Wizard
          </h1>
          <p className="onboard-subtitle">
            Provision merchant accounts, assign plans and permission profiles, configure WhatsApp access, and activate live access.
          </p>
        </div>
      </div>

      {/* Progress Bar / Stepper */}
      <div className="onboard-stepper">
        {STEPS.map((s) => {
          const isCurrent = s.step === currentStep;
          const isDone = s.step < currentStep;
          const StepIcon = s.icon;
          return (
            <div
              key={s.step}
              className={`onboard-step-item ${isCurrent ? 'active' : ''} ${isDone ? 'done' : ''}`}
              onClick={() => {
                if (s.step < currentStep) setCurrentStep(s.step);
              }}
            >
              <div className="onboard-step-circle">
                {isDone ? <FaCheck /> : <StepIcon />}
              </div>
              <span className="onboard-step-label">{s.title}</span>
            </div>
          );
        })}
      </div>

      {/* Error Alert */}
      {error && (
        <div className="onboard-alert onboard-alert-error">
          <FaExclamationTriangle />
          <span>{error}</span>
          <button className="onboard-alert-close" onClick={() => setError(null)}><FaTimes /></button>
        </div>
      )}

      {/* Wizard Step Card */}
      <div className="onboard-card">
        {loading ? (
          <div className="onboard-loading">
            <FaSync className="onboard-spin" />
            <p>Loading onboarding catalog...</p>
          </div>
        ) : (
          <div>
            {/* STEP 1: MERCHANT ACCOUNT */}
            {currentStep === 1 && (
              <div className="onboard-step-content">
                <h2 className="onboard-step-title">Step 1: Merchant Account & Credentials</h2>
                <p className="onboard-step-desc">Enter primary identity, business details, and administrator credentials.</p>

                <div className="onboard-form-grid">
                  <div className="onboard-form-group">
                    <label>Full Name *</label>
                    <div className="onboard-input-wrap">
                      <FaUser className="onboard-input-icon" />
                      <input
                        type="text"
                        required
                        name="merchant-full-name"
                        autoComplete="off"
                        placeholder="e.g., Rajesh Kumar"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="onboard-form-group">
                    <label>Email Address *</label>
                    <div className="onboard-input-wrap">
                      <FaEnvelope className="onboard-input-icon" />
                      <input
                        type="email"
                        required
                        name="merchant-email"
                        autoComplete="off"
                        placeholder="merchant@company.com"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="onboard-form-group">
                    <label>Initial Password *</label>
                    <div className="onboard-input-wrap">
                      <FaLock className="onboard-input-icon" />
                      <input
                        type="password"
                        required
                        name="merchant-initial-password"
                        autoComplete="new-password"
                        placeholder="Min 6 characters"
                        value={formData.password}
                        onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="onboard-form-group">
                    <label>Business / Company Name</label>
                    <div className="onboard-input-wrap">
                      <FaBuilding className="onboard-input-icon" />
                      <input
                        type="text"
                        name="merchant-business-name"
                        autoComplete="off"
                        placeholder="e.g., Nexus Retailers Pvt Ltd"
                        value={formData.businessName}
                        onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="onboard-form-group">
                    <label>WhatsApp / Phone Number</label>
                    <div className="onboard-input-wrap">
                      <FaPhone className="onboard-input-icon" />
                      <input
                        type="tel"
                        name="merchant-phone"
                        autoComplete="off"
                        placeholder="+91 98765 43210"
                        value={formData.phoneNumber}
                        onChange={(e) => {
                          const val = e.target.value;
                          const detected = detectCountryFromPhone(val);
                          setFormData((prev) => ({
                            ...prev,
                            phoneNumber: val,
                            ...(detected ? { country: detected.code } : {})
                          }));
                        }}
                      />
                    </div>
                  </div>

                  <div className="onboard-form-group">
                    <label>Business Country / Meta Region</label>
                    <select
                      value={formData.country || 'IN'}
                      onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                    >
                      {COUNTRIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.flag} {c.name} ({c.dialCode})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: PLAN & BILLING */}
            {currentStep === 2 && (
              <div className="onboard-step-content">
                <h2 className="onboard-step-title">Step 2: Pricing Plan & Commercials</h2>
                <p className="onboard-step-desc">Select a plan for this merchant:</p>

                <div className="onboard-plans-grid">
                  {plans.map(p => {
                    const isSelected = formData.pricingPlanId === p._id || formData.subscriptionPlan === p.name;
                    return (
                      <div
                        key={p._id}
                        className={`onboard-plan-card ${isSelected ? 'selected' : ''}`}
                        onClick={() => handlePlanChange(p._id)}
                      >
                        <div className="onboard-plan-header">
                          <h4 className="onboard-plan-name">{p.displayName}</h4>
                          {p.badge && <span className="onboard-plan-badge">{p.badge}</span>}
                        </div>
                        <div className="onboard-plan-price">
                          ₹{p.monthlyPrice} <span className="onboard-plan-period">/ month</span>
                        </div>
                        <p className="onboard-plan-desc">{p.shortDescription || 'Standard feature entitlement'}</p>
                        <div className="onboard-plan-profile-tag">
                          Profile: <code>{p.permissionProfile}</code>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <h3 className="onboard-subheading">Commercial Customizations</h3>
                <div className="onboard-form-grid">
                  <div className="onboard-form-group">
                    <label>Billing Cycle</label>
                    <select
                      value={formData.billingCycle}
                      onChange={(e) => handlePlanChange(formData.pricingPlanId, e.target.value)}
                    >
                      <option value="monthly">Monthly Recurring</option>
                      <option value="yearly">Yearly (Annual Contract)</option>
                    </select>
                  </div>

                  <div className="onboard-form-group">
                    <label>Base Monthly Price (₹)</label>
                    <input
                      type="number"
                      value={formData.monthlyPrice}
                      onChange={(e) => setFormData({ ...formData, monthlyPrice: Number(e.target.value) })}
                    />
                  </div>

                  <div className="onboard-form-group">
                    <label>Special Discount Percentage (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={formData.customDiscount}
                      onChange={(e) => setFormData({ ...formData, customDiscount: Number(e.target.value) })}
                    />
                  </div>

                  <div className="onboard-form-group">
                    <label>Final Monthly Invoice Amount</label>
                    <div className="onboard-calculated-price">
                      ₹{finalPrice} / month {discount > 0 && <span className="onboard-disc-note">({discount}% off ₹{basePrice})</span>}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: ACCESS & PERMISSION OVERRIDES */}
            {currentStep === 3 && (
              <div className="onboard-step-content">
                <h2 className="onboard-step-title">Step 3: Permission Profile & Customer Overrides</h2>
                <p className="onboard-step-desc">Configure the base profile and optional merchant-specific access overrides:</p>

                <div className="onboard-form-grid">
                  <div className="onboard-form-group full-width">
                    <label>Base Permission Profile</label>
                    <select
                      value={formData.customPermissionProfile}
                      onChange={(e) => setFormData({ ...formData, customPermissionProfile: e.target.value })}
                    >
                      <option value="">Use plan default</option>
                      {profiles.map(prof => (
                        <option key={prof._id} value={prof.key}>
                          {prof.name} ({prof.key}) - {prof.category}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="onboard-profile-summary-box">
                  <h4>Selected Profile: <code>{formData.customPermissionProfile || 'Plan default'}</code></h4>
                  <p>
                    This merchant will inherit defaults from this profile. You can also grant custom page access overrides or restrict specific modules below.
                  </p>
                </div>

                <h3 className="onboard-subheading">Module Access Check (Inherited + Overrides)</h3>
                <div className="onboard-pages-check-grid">
                  {canonicalMeta?.pageGroups && Object.entries(canonicalMeta.pageGroups).map(([grp, pgs]) => (
                    <div key={grp} className="onboard-page-grp">
                      <h5>{grp.replace('_', ' ').toUpperCase()}</h5>
                      {pgs.map(p => {
                        const isSelected = formData.allowedPages?.includes(p.key);
                        return (
                          <label key={p.key} className={`onboard-page-chk ${isSelected ? 'active' : ''}`}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {
                                const cur = formData.allowedPages || [];
                                const updated = cur.includes(p.key) ? cur.filter(k => k !== p.key) : [...cur, p.key];
                                setFormData({ ...formData, allowedPages: updated });
                              }}
                            />
                            <span>{p.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* STEP 4: WHATSAPP SETUP */}
            {currentStep === 4 && (
              <div className="onboard-step-content">
                <h2 className="onboard-step-title">Step 4: WhatsApp Cloud API Setup (Optional)</h2>
                <p className="onboard-step-desc">Configure the merchant's Meta Cloud API credentials or leave blank to connect later from the merchant dashboard:</p>

                <div className="onboard-form-grid" data-lpignore="true">
                  <div className="onboard-form-group">
                    <label>WhatsApp Business Phone Number</label>
                    <input
                      type="text"
                      name="onboard_wa_phone_number"
                      placeholder="+91 98765 43210"
                      value={formData.whatsappPhoneNumber}
                      onChange={(e) => setFormData({ ...formData, whatsappPhoneNumber: e.target.value })}
                      autoComplete="off"
                      data-lpignore="true"
                    />
                  </div>

                  <div className="onboard-form-group">
                    <label>WhatsApp Business Account ID (WABA ID)</label>
                    <input
                      type="text"
                      name="onboard_waba_account_id"
                      placeholder="e.g., 1084829104928"
                      value={formData.wabaId}
                      onChange={(e) => setFormData({ ...formData, wabaId: e.target.value })}
                      autoComplete="new-password"
                      data-lpignore="true"
                      data-form-type="other"
                    />
                  </div>

                  <div className="onboard-form-group">
                    <label>Phone Number ID</label>
                    <input
                      type="text"
                      name="onboard_wa_phone_number_id"
                      placeholder="e.g., 1039482019482"
                      value={formData.phoneNumberId}
                      onChange={(e) => setFormData({ ...formData, phoneNumberId: e.target.value })}
                      autoComplete="new-password"
                      data-lpignore="true"
                      data-form-type="other"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* STEP 5: REVIEW & VERIFY */}
            {currentStep === 5 && (
              <div className="onboard-step-content">
                <h2 className="onboard-step-title">Step 5: Verification & Summary Checklist</h2>
                <p className="onboard-step-desc">Review the configuration before activating the customer:</p>

                <div className="onboard-review-grid">
                  <div className="onboard-review-card">
                    <h4>Merchant Profile</h4>
                    <p><strong>Name:</strong> {formData.name}</p>
                    <p><strong>Email:</strong> {formData.email}</p>
                    <p><strong>Business:</strong> {formData.businessName || 'N/A'}</p>
                    <p><strong>Phone:</strong> {formData.phoneNumber || 'N/A'}</p>
                  </div>

                  <div className="onboard-review-card">
                    <h4>Plan & Commercials</h4>
                    <p><strong>Plan:</strong> {formData.subscriptionPlan}</p>
                    <p><strong>Billing:</strong> {formData.billingCycle}</p>
                    <p><strong>Price:</strong> ₹{finalPrice} / month</p>
                  </div>

                  <div className="onboard-review-card">
                    <h4>Permissions</h4>
                    <p><strong>Profile:</strong> {formData.customPermissionProfile || 'Plan default'}</p>
                    <p><strong>Pages Enabled:</strong> {formData.allowedPages?.length || 'Default'} modules</p>
                  </div>

                  <div className="onboard-review-card">
                    <h4>Integrations</h4>
                    <p><strong>WhatsApp:</strong> {formData.phoneNumberId ? 'Number details saved; the merchant connects it (access token) after logging in' : 'Not set; the merchant connects WhatsApp after logging in'}</p>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 6: ACTIVATION MODE */}
            {currentStep === 6 && (
              <div className="onboard-step-content">
                <h2 className="onboard-step-title">Step 6: Final Activation & Notifications</h2>
                <p className="onboard-step-desc">Choose how the merchant account should be published and activated:</p>

                <div className="onboard-activation-options">
                  <label className={`onboard-radio-card ${!formData.isDraft ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="activationMode"
                      checked={!formData.isDraft}
                      onChange={() => setFormData({ ...formData, isDraft: false, subscriptionStatus: 'active' })}
                    />
                    <div>
                      <strong>Activate Immediately (Live Account)</strong>
                      <p>Merchant can log in immediately and use allocated features and quotas.</p>
                    </div>
                  </label>

                  <label className={`onboard-radio-card ${formData.isDraft ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="activationMode"
                      checked={formData.isDraft}
                      onChange={() => setFormData({ ...formData, isDraft: true, subscriptionStatus: 'draft' })}
                    />
                    <div>
                      <strong>Save as Draft (Staging / Pending Review)</strong>
                      <p>Account remains inactive until manually approved and activated.</p>
                    </div>
                  </label>
                </div>

                <div className="onboard-email-toggle">
                  <label>
                    <input
                      type="checkbox"
                      checked={formData.sendWelcomeEmail}
                      onChange={(e) => setFormData({ ...formData, sendWelcomeEmail: e.target.checked })}
                    />
                    <span>Send Welcome & Login Access Email to <strong>{formData.email}</strong></span>
                  </label>
                </div>
              </div>
            )}

            {/* Footer Navigation Buttons */}
            <div className="onboard-footer">
              {currentStep > 1 && (
                <button
                  type="button"
                  className="onboard-btn onboard-btn-secondary"
                  onClick={handlePrevStep}
                  disabled={submitting}
                >
                  <FaArrowLeft /> Back
                </button>
              )}
              {currentStep < STEPS.length ? (
                <button
                  type="button"
                  className="onboard-btn onboard-btn-primary"
                  onClick={handleNextStep}
                >
                  Next Step <FaArrowRight />
                </button>
              ) : (
                <button
                  type="button"
                  className="onboard-btn onboard-btn-success"
                  onClick={handleFinalSubmit}
                  disabled={submitting}
                >
                  {submitting ? <FaSync className="onboard-spin" /> : <FaCheckCircle />}
                  <span>{formData.isDraft ? 'Save Customer Draft' : 'Provision & Activate Customer'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
