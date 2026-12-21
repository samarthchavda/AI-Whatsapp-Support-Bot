const Admin = require('../../models/Admin');
const Conversation = require('../../models/Conversation');
const Order = require('../../models/Order');
const Broadcast = require('../../models/Broadcast');
const Lead = require('../../models/Lead');
const Announcement = require('../../models/Announcement');
const emailService = require('../../services/emailService');
const { getFrontendUrl } = require('../../services/urlHelper');
const PageVisit = require('../../models/PageVisit');
const Integration = require('../../models/Integration');
const AuditLog = require('../../models/AuditLog');
const WebhookLog = require('../../models/WebhookLog');
const os = require('os');
const whatsappCloudAPI = require('../../services/whatsappCloudAPI');
const crypto = require('crypto');
const { normalizePlanName } = require('../../config/planConstants');
const { resolvePlanAssignment } = require('../../services/planAssignmentService');
const { accountSnapshot, recordAccountChange, getAccountHistory, billingFlags } = require('../../services/accountChangeService');

const { sendTrialFollowUp } = require('../../services/trialFollowUpService');
const { logAction } = require('../../services/auditLogService');

// Middleware to check super admin role
exports.requireSuperAdmin = (req, res, next) => {
  if (req.admin.role !== 'super_admin') {
    return res.status(403).json({
      success: false,
      error: 'Access denied. Super admin privileges required.'
    });
  }
  next();
};

// Get all users (business owners & admins)
exports.getAllUsers = async (req, res) => {
  try {
    const users = await Admin.find({})
      .select('-password')
      .sort({ createdAt: -1 });

    // Calculate actual revenue per merchant from completed Invoice payments
    const Invoice = require('../../models/Invoice');
    const adminIds = users.map(u => u._id);
    const invoices = await Invoice.find({
      customerId: { $in: adminIds },
      $or: [{ paymentStatus: 'completed' }, { status: 'paid' }]
    }).select('customerId totalAmount');

    // Build a revenue map: adminId -> total paid
    const revenueMap = {};
    invoices.forEach(inv => {
      const key = inv.customerId?.toString();
      if (key) revenueMap[key] = (revenueMap[key] || 0) + (inv.totalAmount || 0);
    });

    const PricingPlan = require('../../models/PricingPlan');
    const plans = await PricingPlan.find({}).select('name monthlyPrice yearlyPrice usageLimits.maxAiRepliesPerMonth').lean();
    const stores = await Integration.find({ adminId: { $in: adminIds }, isActive: true }).select('adminId platform').lean();
    const storesByAdmin = {};
    stores.forEach(s => { (storesByAdmin[s.adminId] = storesByAdmin[s.adminId] || new Set()).add(s.platform); });

    // One WhatsApp number live on two accounts means incoming messages reach neither
    const numberOwners = {};
    users.forEach(u => {
      if (!u.whatsappConnected) return;
      const live = new Set((u.whatsappConnections || []).filter(c => c.isActive !== false).map(c => c.phoneNumberId));
      if (u.whatsappPhoneNumberId) live.add(u.whatsappPhoneNumberId);
      live.forEach(id => { (numberOwners[id] = numberOwners[id] || new Set()).add(u._id.toString()); });
    });
    const sharedNumberAccounts = new Set(Object.values(numberOwners).filter(o => o.size > 1).flatMap(o => [...o]));
    const planByName = Object.fromEntries(plans.map(p => [p.name, p]));

    // Attach actualRevenue and billing flags to each user
    const usersWithRevenue = users.map(u => {
      const paid = revenueMap[u._id.toString()] || 0;
      return {
        ...u.toObject(),
        actualRevenue: paid,
        connectedStores: [...(storesByAdmin[u._id] || [])],
        sharedWhatsappNumber: sharedNumberAccounts.has(u._id.toString()),
        aiReplyLimit: planByName[u.subscriptionPlan]?.usageLimits?.maxAiRepliesPerMonth ?? null,
        billingFlags: billingFlags(u, { paid, plan: planByName[u.subscriptionPlan] || null })
      };
    });

    res.json({
      success: true,
      data: usersWithRevenue
    });
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch users'
    });
  }
};

// Plan, price and status changes for one merchant, newest first
exports.getUserChangeHistory = async (req, res) => {
  try {
    const { id } = req.params;
    if (!/^[0-9a-fA-F]{24}$/.test(String(id))) {
      return res.status(400).json({ success: false, error: 'Invalid merchant id' });
    }
    res.json({ success: true, data: await getAccountHistory(id) });
  } catch (error) {
    console.error('Error fetching account change history:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch change history' });
  }
};

// Create new user
exports.createUser = async (req, res) => {
  try {
    const { name, email, password, role, businessPhone, country, webBotEnabled, shopifyEnabled, woocommerceEnabled } = req.body;

    if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({
        success: false,
        error: 'Name, email, and password are required.'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Password must be at least 6 characters.'
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Check if user already exists
    const existingUser = await Admin.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        error: 'User with this email already exists'
      });
    }

    const validatedRole = ['admin', 'super_admin'].includes(role) ? role : 'admin';
    const resolvedAssignment = validatedRole === 'admin'
      ? await resolvePlanAssignment(req.body)
      : {};
    const planAssignment = { ...resolvedAssignment };
    delete planAssignment.plan;

    const { resolveCountryForMerchant, getCountryInfo } = require('../../utils/countryCatalog');
    const resolvedCountry = resolveCountryForMerchant({ country, businessPhone });

    // Create new user
    const newUser = new Admin({
      name: name.trim(),
      email: normalizedEmail,
      password, // Will be hashed by pre-save hook
      role: validatedRole,
      businessPhone: businessPhone ? String(businessPhone).trim() : undefined,
      country: resolvedCountry,
      timezone: getCountryInfo(resolvedCountry).defaultTimezone || 'UTC',
      ...planAssignment,
      geminiTokensUsed: 0,
      webBotEnabled: webBotEnabled === true || webBotEnabled === 'true',
      shopifyEnabled: shopifyEnabled !== false && shopifyEnabled !== 'false',
      woocommerceEnabled: woocommerceEnabled !== false && woocommerceEnabled !== 'false',
      isActive: validatedRole === 'super_admin' ? true : planAssignment.isActive
    });

    await newUser.save();

    // Return user without password
    const userResponse = newUser.toObject();
    delete userResponse.password;

    res.status(201).json({
      success: true,
      message: 'User created successfully',
      data: userResponse
    });
  } catch (error) {
    console.error('Error creating user:', error);
    res.status(error.statusCode || 500).json({
      success: false,
      error: error.message || 'Failed to create user'
    });
  }
};

// Get user details by ID
exports.getUserDetails = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await Admin.findById(id).select('-password');
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    // Get user statistics
    const totalConversations = await Conversation.countDocuments({ admin: id });
    const totalOrders = await Order.countDocuments({ admin: id });
    const totalBroadcasts = await Broadcast.countDocuments({ admin: id });

    // Calculate token usage percentage
    const tokenUsagePercentage = user.geminiTokensLimit > 0
      ? ((user.geminiTokensUsed / user.geminiTokensLimit) * 100).toFixed(1)
      : 0;

    // Calculate days until subscription ends
    let daysUntilExpiry = null;
    if (user.subscriptionEndDate) {
      const now = new Date();
      const endDate = new Date(user.subscriptionEndDate);
      daysUntilExpiry = Math.ceil((endDate - now) / (1000 * 60 * 60 * 24));
    }

    // Same billing flags as the merchants list
    const Invoice = require('../../models/Invoice');
    const PricingPlan = require('../../models/PricingPlan');
    const [paidInvoices, plan] = await Promise.all([
      Invoice.find({ customerId: id, $or: [{ paymentStatus: 'completed' }, { status: 'paid' }] }).select('totalAmount').lean(),
      PricingPlan.findOne({ name: user.subscriptionPlan }).select('monthlyPrice yearlyPrice').lean()
    ]);
    const paid = paidInvoices.reduce((sum, inv) => sum + (inv.totalAmount || 0), 0);

    const { resolveCountryForMerchant } = require('../../utils/countryCatalog');
    const userPayload = user.toObject();
    userPayload.country = resolveCountryForMerchant({ country: user.country, businessPhone: user.businessPhone });

    userPayload.billingFlags = billingFlags(user, { paid, plan });

    res.json({
      success: true,
      data: {
        user: userPayload,
        stats: {
          totalConversations,
          totalOrders,
          totalBroadcasts,
          tokenUsagePercentage,
          daysUntilExpiry
        }
      }
    });
  } catch (error) {
    console.error('Error fetching user details:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch user details'
    });
  }
};

// Update user subscription
exports.updateUserSubscription = async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      subscriptionPlan, 
      subscriptionStatus, 
      monthlyPrice, 
      customDiscount,
      geminiTokensLimit,
      country
    } = req.body;

    const user = await Admin.findById(id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    const before = accountSnapshot(user);

    // Update subscription & regional fields
    if (subscriptionPlan) {
      user.subscriptionPlan = normalizePlanName(subscriptionPlan);
      // Link the plan record too, as a Razorpay payment does, so the account gets
      // that plan's limits and pages and not the ones of the plan it had before.
      const PricingPlan = require('../../models/PricingPlan');
      const planRecord = await PricingPlan.findOne({
        $or: [{ name: user.subscriptionPlan }, { slug: user.subscriptionPlan }],
        isActive: { $ne: false }
      });
      if (planRecord) {
        user.pricingPlanId = planRecord._id;
        if (Array.isArray(planRecord.allowedPages) && planRecord.allowedPages.length > 0) {
          user.allowedPages = planRecord.allowedPages;
        }
      } else {
        user.pricingPlanId = undefined;
      }
    }
    if (subscriptionStatus) user.subscriptionStatus = subscriptionStatus;
    if (monthlyPrice !== undefined) user.monthlyPrice = monthlyPrice;
    if (customDiscount !== undefined) user.customDiscount = customDiscount;
    if (geminiTokensLimit !== undefined) user.geminiTokensLimit = geminiTokensLimit;
    if (country !== undefined) {
      const { normalizeCountryCode } = require('../../utils/countryCatalog');
      const normalizedCountry = normalizeCountryCode(country);
      if (!normalizedCountry) {
        return res.status(400).json({ success: false, error: 'Invalid 2-letter country code.' });
      }
      user.country = normalizedCountry;
    }

    // Set subscription dates
    if (subscriptionStatus === 'active' && !user.subscriptionStartDate) {
      user.subscriptionStartDate = new Date();
    }

    // Set end date (30 days from now for monthly plans)
    if (subscriptionStatus === 'active') {
      const endDate = new Date();
      endDate.setDate(endDate.getDate() + 30);
      user.subscriptionEndDate = endDate;
    }

    await user.save();
    await recordAccountChange({ req, user, before, action: 'account_plan_changed' });

    // Emit real-time Socket.IO notification for instant frontend plan sync
    const io = req.io || req.app?.get('io') || global.io;
    if (io) {
      io.to(`merchant:${user._id.toString()}`).to('super_admin_room').emit('user_subscription_updated', {
        userId: user._id.toString(),
        subscriptionPlan: user.subscriptionPlan,
        subscriptionStatus: user.subscriptionStatus,
        monthlyPrice: user.monthlyPrice,
        geminiTokensLimit: user.geminiTokensLimit,
        country: user.country
      });
    }

    // Send email notification to user
    try {
      if (subscriptionStatus === 'active') {
        const emailHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body { font-family: 'Inter', Arial, sans-serif; background: #f3f4f6; margin: 0; padding: 0; }
            .container { max-width: 600px; margin: 40px auto; background: white; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.1); }
            .header { background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); padding: 40px; text-align: center; }
            .header h1 { color: white; margin: 0; font-size: 28px; font-weight: 700; }
            .content { padding: 40px; }
            .content h2 { color: #1f2937; font-size: 24px; margin-bottom: 16px; }
            .content p { color: #6b7280; line-height: 1.6; margin-bottom: 16px; }
            .details { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 12px; padding: 20px; margin: 24px 0; }
            .details-item { margin-bottom: 10px; font-size: 15px; }
            .details-label { font-weight: 600; color: #4b5563; }
            .details-value { color: #1f2937; }
            .footer { background: #f9fafb; padding: 24px; text-align: center; color: #9ca3af; font-size: 14px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>Subscription Activated</h1>
            </div>
            <div class="content">
              <h2>Hi ${user.name || 'Merchant'},</h2>
              <p>Your Kwickbot AI subscription has been successfully updated by the system administrator.</p>
              <p>Your account is now fully active with premium access to the configured plan features.</p>
              
              <div class="details">
                <h3 style="margin-top: 0; color: #1f2937; font-size: 16px;">Subscription Summary:</h3>
                <div class="details-item">
                  <span class="details-label">Plan Name:</span>
                  <span class="details-value">${user.subscriptionPlan ? user.subscriptionPlan.toUpperCase() : 'N/A'} Plan</span>
                </div>
                <div class="details-item">
                  <span class="details-label">Status:</span>
                  <span class="details-value" style="color: #10b981; font-weight: 600;">Active</span>
                </div>
                <div class="details-item">
                  <span class="details-label">Monthly Price:</span>
                  <span class="details-value">₹${user.monthlyPrice || 0} INR</span>
                </div>
                <div class="details-item">
                  <span class="details-label">Gemini Tokens Limit:</span>
                  <span class="details-value">${(user.geminiTokensLimit || 0).toLocaleString()} / month</span>
                </div>
              </div>
              
              <p style="text-align: center; margin: 30px 0;">
                <a href="${getFrontendUrl(req)}/dashboard" style="background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block;">Go to Dashboard</a>
              </p>
              
              <p>If you have any questions or need billing support, feel free to reply directly to this email.</p>
              <p>Best regards,<br><strong>Kwickbot Team</strong></p>
            </div>
            <div class="footer">
              <p>© ${new Date().getFullYear()} Kwickbot. All rights reserved.</p>
            </div>
          </div>
        </body>
        </html>
        `;

        const emailText = `Hi ${user.name || 'Merchant'},\n\nYour Kwickbot AI subscription has been successfully updated by the system administrator.\n\nSubscription Summary:\n- Plan Name: ${user.subscriptionPlan ? user.subscriptionPlan.toUpperCase() : 'N/A'} Plan\n- Status: Active\n- Monthly Price: ₹${user.monthlyPrice || 0} INR\n- Gemini Tokens Limit: ${(user.geminiTokensLimit || 0).toLocaleString()} / month\n\nLogin to your dashboard here: ${getFrontendUrl(req)}/dashboard\n\nBest regards,\nKwickbot Team`;

        await emailService.sendEmail({
          to: user.email,
          subject: 'Your Kwickbot AI Subscription is Active!',
          html: emailHtml,
          text: emailText
        });
        console.log(`✅ Subscription activation email sent to ${user.email}`);
      }
    } catch (emailErr) {
      console.error('❌ Error sending subscription update email:', emailErr.message);
    }

    res.json({
      success: true,
      message: 'User subscription updated successfully',
      data: user
    });
  } catch (error) {
    console.error('Error updating user subscription:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update user subscription'
    });
  }
};

// Reset user token usage
exports.resetUserTokens = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await Admin.findById(id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    user.geminiTokensUsed = 0;
    user.lastTokenReset = new Date();
    await user.save();

    res.json({
      success: true,
      message: 'User token usage reset successfully',
      data: user
    });
  } catch (error) {
    console.error('Error resetting user tokens:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to reset user tokens'
    });
  }
};

// Toggle user active status
exports.toggleUserStatus = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await Admin.findById(id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    const before = accountSnapshot(user);

    user.isActive = !user.isActive;
    if (!user.isActive) {
      user.refreshTokens = [];
    }
    await user.save();
    await recordAccountChange({ req, user, before, action: 'account_status_changed' });

    res.json({
      success: true,
      message: `User ${user.isActive ? 'activated' : 'deactivated'} successfully`,
      data: user
    });
  } catch (error) {
    console.error('Error toggling user status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to toggle user status'
    });
  }
};

// Toggle user WhatsApp Web Bot scanner access
exports.sendTrialFollowUp = async (req, res) => {
  try {
    const { user, sentAt } = await sendTrialFollowUp(req.params.id, { req });
    await logAction({
      action: 'account_trial_followup_sent',
      actor: req.admin,
      target: String(user._id),
      details: { merchant: user.businessName || user.email, changes: [] },
      req
    });
    res.json({ success: true, data: { trialFollowUpSentAt: sentAt } });
  } catch (error) {
    if (!error.status) console.error('Error sending trial follow-up:', error);
    res.status(error.status || 500).json({ success: false, error: error.status ? error.message : 'Failed to send the follow-up' });
  }
};

exports.toggleTestAccount = async (req, res) => {
  try {
    const user = await Admin.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    const before = accountSnapshot(user);
    user.isTestAccount = !user.isTestAccount;
    await user.save();
    await recordAccountChange({ req, user, before, action: 'account_test_flag_changed' });
    res.json({ success: true, data: { isTestAccount: user.isTestAccount } });
  } catch (error) {
    console.error('Error changing test account flag:', error);
    res.status(500).json({ success: false, error: 'Failed to change the test account flag' });
  }
};

exports.toggleUserWebBot = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await Admin.findById(id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    user.webBotEnabled = !user.webBotEnabled;
    await user.save();

    res.json({
      success: true,
      message: `WhatsApp Web Bot scanner ${user.webBotEnabled ? 'enabled' : 'disabled'} successfully`,
      data: user
    });
  } catch (error) {
    console.error('Error toggling user web bot status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to toggle web bot status'
    });
  }
};

// Toggle user Shopify access
exports.toggleUserShopify = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await Admin.findById(id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    user.shopifyEnabled = user.shopifyEnabled === false ? true : false;
    await user.save();

    res.json({
      success: true,
      message: `Shopify integration access ${user.shopifyEnabled ? 'enabled' : 'disabled'} successfully`,
      data: user
    });
  } catch (error) {
    console.error('Error toggling user Shopify status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to toggle Shopify status'
    });
  }
};

// Toggle user WooCommerce access
exports.toggleUserWooCommerce = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await Admin.findById(id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    user.woocommerceEnabled = user.woocommerceEnabled === false ? true : false;
    await user.save();

    res.json({
      success: true,
      message: `WooCommerce integration access ${user.woocommerceEnabled ? 'enabled' : 'disabled'} successfully`,
      data: user
    });
  } catch (error) {
    console.error('Error toggling user WooCommerce status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to toggle WooCommerce status'
    });
  }
};

// Get global analytics
exports.getGlobalAnalytics = async (req, res) => {
  try {
    // Get all non-super-admin users
    const allUsers = await Admin.find({ role: { $ne: 'super_admin' }, isTestAccount: { $ne: true } });

    // Calculate total revenue from actual completed subscription payments/invoices
    const Invoice = require('../../models/Invoice');
    const adminIds = allUsers.map(user => user._id);
    const paidInvoices = await Invoice.find({
      customerId: { $in: adminIds },
      $or: [
        { paymentStatus: 'completed' },
        { status: 'paid' }
      ]
    });

    const totalRevenue = paidInvoices.reduce((sum, invoice) => {
      return sum + (invoice.totalAmount || 0);
    }, 0);

    // Count active bots (users with WhatsApp connected or active connection entries)
    const totalActiveBots = allUsers.filter(
      user => Boolean(user.whatsappConnected || (Array.isArray(user.whatsappConnections) && user.whatsappConnections.some(c => c.isActive !== false)))
    ).length;

    // Real messages from Conversation records (fallback-safe against counter resets)
    const convTotals = await Conversation.aggregate([
      { $match: { admin: { $in: adminIds } } },
      { $group: { _id: null, total: { $sum: { $size: { $ifNull: ['$messages', []] } } } } }
    ]);
    const counterMessagesSum = allUsers.reduce((sum, user) => sum + (user.totalMessagesProcessed || 0), 0);
    const actualConversationMessages = convTotals[0]?.total || 0;
    const totalMessagesProcessed = Math.max(counterMessagesSum, actualConversationMessages);

    // Count users by plan
    const usersByPlan = { free_trial: 0, growth: 0, premium: 0 };
    allUsers.forEach(u => {
      const plan = u.subscriptionPlan || 'none';
      usersByPlan[plan] = (usersByPlan[plan] || 0) + 1;
    });

    // Count users by status
    const usersByStatus = {
      active: allUsers.filter(u => u.subscriptionStatus === 'active').length,
      trial: allUsers.filter(u => u.subscriptionStatus === 'trial').length,
      inactive: allUsers.filter(u => u.subscriptionStatus === 'inactive').length,
      cancelled: allUsers.filter(u => u.subscriptionStatus === 'cancelled').length
    };

    // Total Gemini tokens used across all users
    const totalGeminiTokens = allUsers.reduce((sum, user) => {
      return sum + (user.geminiTokensUsed || 0);
    }, 0);

    // Blended rate: $0.15 per million tokens (Gemini 1.5 Flash input/output mix)
    const estimatedGeminiCost = totalGeminiTokens * 0.00000015;

    // Get current Gemini funds added setting from database
    const GlobalSettings = require('../../models/GlobalSettings');
    const budgetSetting = await GlobalSettings.findOne({ key: 'geminiApiFundsAdded' });
    const geminiApiFundsAdded = budgetSetting ? Number(budgetSetting.value) : 0;
    const remainingFunds = geminiApiFundsAdded - estimatedGeminiCost;

    // Get recent signups (last 7 days)
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const recentSignups = allUsers.filter(user => 
      new Date(user.createdAt) >= sevenDaysAgo
    ).length;

    res.json({
      success: true,
      data: {
        totalRevenue: totalRevenue.toFixed(2),
        totalActiveBots,
        totalMessagesProcessed,
        totalUsers: allUsers.length,
        totalGeminiTokens,
        estimatedGeminiCost: Number(estimatedGeminiCost.toFixed(4)),
        geminiApiFundsAdded: Number(geminiApiFundsAdded.toFixed(2)),
        remainingFunds: Number(remainingFunds.toFixed(4)),
        recentSignups,
        usersByPlan,
        usersByStatus
      }
    });
  } catch (error) {
    console.error('Error fetching global analytics:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch global analytics'
    });
  }
};

// Get website traffic analytics
exports.getTrafficAnalytics = async (req, res) => {
  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    // 1. Total Visits
    const totalVisits = await PageVisit.countDocuments({
      createdAt: { $gte: thirtyDaysAgo }
    });

    // 2. Daily visits (last 30 days)
    const dailyVisits = await PageVisit.aggregate([
      {
        $match: {
          createdAt: { $gte: thirtyDaysAgo }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { _id: 1 }
      }
    ]);

    // Fill in missing days
    const dailyVisitsData = [];
    for (let i = 29; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const dateStr = date.toISOString().split('T')[0];
      const found = dailyVisits.find(v => v._id === dateStr);
      dailyVisitsData.push({
        date: dateStr,
        day: date.toLocaleDateString('en-US', { day: 'numeric', month: 'short' }),
        count: found ? found.count : 0
      });
    }

    // 3. Top pages
    const topPages = await PageVisit.aggregate([
      {
        $match: {
          createdAt: { $gte: thirtyDaysAgo }
        }
      },
      {
        $group: {
          _id: '$pagePath',
          count: { $sum: 1 }
        }
      },
      {
        $sort: { count: -1 }
      },
      {
        $limit: 10
      }
    ]);

    // 4. Top Referrers
    const topReferrers = await PageVisit.aggregate([
      {
        $match: {
          createdAt: { $gte: thirtyDaysAgo },
          referrer: { $ne: null, $ne: '', $ne: 'Direct' }
        }
      },
      {
        $group: {
          _id: '$referrer',
          count: { $sum: 1 }
        }
      },
      {
        $sort: { count: -1 }
      },
      {
        $limit: 10
      }
    ]);

    // 5. Unique visitors (count unique IP addresses)
    const uniqueIPsResult = await PageVisit.aggregate([
      {
        $match: {
          createdAt: { $gte: thirtyDaysAgo }
        }
      },
      {
        $group: {
          _id: '$ipAddress'
        }
      },
      {
        $count: 'count'
      }
    ]);
    const uniqueVisitors = uniqueIPsResult.length > 0 ? uniqueIPsResult[0].count : 0;

    res.json({
      success: true,
      data: {
        totalVisits,
        uniqueVisitors,
        dailyVisits: dailyVisitsData,
        topPages: topPages.map(item => ({ page: item._id, count: item.count })),
        topReferrers: topReferrers.map(item => ({ referrer: item._id, count: item.count }))
      }
    });
  } catch (error) {
    console.error('Error fetching traffic analytics:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch traffic analytics'
    });
  }
};

// Create pricing plan (update user with custom plan)
exports.createCustomPlan = async (req, res) => {
  try {
    const { userId, planName, monthlyPrice, geminiTokensLimit, features } = req.body;

    const user = await Admin.findById(userId);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    const before = accountSnapshot(user);

    user.subscriptionPlan = 'custom';
    user.monthlyPrice = monthlyPrice;
    user.geminiTokensLimit = geminiTokensLimit;
    user.businessName = planName; // Store custom plan name in business name
    
    await user.save();
    await recordAccountChange({ req, user, before, action: 'account_plan_changed' });

    res.json({
      success: true,
      message: 'Custom plan created successfully',
      data: user
    });
  } catch (error) {
    console.error('Error creating custom plan:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create custom plan'
    });
  }
};

// Apply discount to user
exports.applyDiscount = async (req, res) => {
  try {
    const { id } = req.params;
    const { discount } = req.body;

    if (discount < 0 || discount > 100) {
      return res.status(400).json({
        success: false,
        error: 'Discount must be between 0 and 100'
      });
    }

    const user = await Admin.findById(id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    const before = accountSnapshot(user);

    user.customDiscount = discount;
    await user.save();
    await recordAccountChange({ req, user, before, action: 'account_discount_changed' });

    res.json({
      success: true,
      message: 'Discount applied successfully',
      data: user
    });
  } catch (error) {
    console.error('Error applying discount:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to apply discount'
    });
  }
};

// Delete user
exports.deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await Admin.findByIdAndDelete(id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    // Auto-reset associated DemoRequests back to pending
    try {
      const DemoRequest = require('../../models/DemoRequest');
      await DemoRequest.updateMany(
        { email: user.email.toLowerCase() },
        {
          $set: {
            status: 'pending',
            approved: false,
            adminCreated: false,
            createdAdminId: null
          },
          $unset: {
            approvedBy: 1,
            approvedAt: 1,
            generatedPassword: 1
          }
        }
      );
      console.log(`♻️ Reset demo requests for deleted user email: ${user.email}`);
    } catch (dbErr) {
      console.error('Error resetting demo request on user delete:', dbErr.message);
    }

    res.json({
      success: true,
      message: 'User deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete user'
    });
  }
};

// Get all pricing plans for Super Admin (returns all plans including drafts/unpublished)
exports.getAllPlans = async (req, res) => {
  try {
    const PricingPlan = require('../../models/PricingPlan');
    const PermissionProfile = require('../../models/PermissionProfile');
    const { validatePlanReadiness } = require('../../services/planValidationService');
    const { runMigration } = require('../../database/migrations/migratePlansToStandard');

    // Run quiet idempotent migration check to ensure all standard draft plans exist
    await runMigration({ quiet: true }).catch(err => console.error('Idempotent migration check error:', err.message));

    const [plans, existingProfiles] = await Promise.all([
      PricingPlan.find().sort({ displayOrder: 1, createdAt: 1 }),
      PermissionProfile.find({ isArchived: { $ne: true } })
    ]);

    // Calculate active subscriber counts per plan for UI display & subscriber-protected deletion
    const subscriberCounts = await Admin.aggregate([
      {
        $match: {
          role: { $ne: 'super_admin' },
          subscriptionStatus: 'active'
        }
      },
      {
        $group: {
          _id: { $ifNull: ['$pricingPlanId', '$subscriptionPlan'] },
          count: { $sum: 1 }
        }
      }
    ]);

    const subCountMap = {};
    subscriberCounts.forEach(sc => {
      if (sc._id) subCountMap[sc._id.toString()] = sc.count;
    });

    const enrichedPlans = plans.map(p => {
      const { withoutRetiredPlanSettings } = require('../../constants/retiredCrmConfig');
      const pObj = withoutRetiredPlanSettings(p.toObject());
      const byId = subCountMap[p._id.toString()] || 0;
      const byName = subCountMap[p.name] || 0;
      pObj.activeSubscribersCount = Math.max(byId, byName);
      pObj.validation = validatePlanReadiness(pObj, existingProfiles);
      return pObj;
    });

    res.json({
      success: true,
      data: enrichedPlans
    });
  } catch (error) {
    console.error('Error fetching super admin plans:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch pricing plans'
    });
  }
};

// Create or update pricing plan
exports.createOrUpdatePlan = async (req, res) => {
  try {
    const PricingPlan = require('../../models/PricingPlan');
    const auditLogService = require('../../services/auditLogService');
    const { id } = req.params;
    const { withoutRetiredPlanSettings } = require('../../constants/retiredCrmConfig');
    const planData = withoutRetiredPlanSettings(req.body);

    // Validation 1: Required fields
    if (!planData.name || !planData.displayName) {
      return res.status(400).json({ success: false, error: 'Plan name and display name are required' });
    }

    const slug = planData.slug || planData.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    planData.slug = slug;
    planData.name = planData.name.toLowerCase().trim();

    // Validation 2: Unique name and slug
    const existingName = await PricingPlan.findOne({
      _id: { $ne: id },
      $or: [{ name: planData.name }, { slug: planData.slug }]
    });

    if (existingName) {
      return res.status(400).json({ success: false, error: 'Plan name or slug already exists' });
    }

    // Validation 3: Non-negative prices
    if ((planData.monthlyPrice !== undefined && planData.monthlyPrice < 0) ||
        (planData.yearlyPrice !== undefined && planData.yearlyPrice !== null && planData.yearlyPrice < 0) ||
        (planData.setupFee !== undefined && planData.setupFee < 0) ||
        (planData.connectorMaintenanceFee !== undefined && planData.connectorMaintenanceFee < 0)) {
      return res.status(400).json({ success: false, error: 'Prices and fees cannot be negative' });
    }

    // Validation 4: Allowed billing cycles
    if (!planData.contactSales && (!planData.allowedBillingCycles || planData.allowedBillingCycles.length === 0)) {
      return res.status(400).json({ success: false, error: 'At least one billing cycle must be enabled unless Contact Sales is checked' });
    }

    // Validation 5: Numeric display order
    if (planData.displayOrder !== undefined && isNaN(Number(planData.displayOrder))) {
      return res.status(400).json({ success: false, error: 'Display order must be numeric' });
    }

    // Validation 6: Usage limits validation
    if (planData.usageLimits) {
      for (const [key, val] of Object.entries(planData.usageLimits)) {
        if (typeof val === 'number' && val !== -1 && val < 0) {
          return res.status(400).json({ success: false, error: `Usage limit for ${key} must be a valid non-negative integer or -1 for unlimited` });
        }
      }
    }

    let plan;
    if (id) {
      plan = await PricingPlan.findByIdAndUpdate(id, planData, { new: true, runValidators: true });
      require('../../services/planCache').refreshPlanCache();
      if (!plan) {
        return res.status(404).json({ success: false, error: 'Plan not found' });
      }
      await auditLogService.logAction(
        req.admin?.email || 'super_admin',
        'plan_update',
        { planId: plan._id, planName: plan.name, category: plan.category }
      );
    } else {
      plan = new PricingPlan(planData);
      await plan.save();
      require('../../services/planCache').refreshPlanCache();
      await auditLogService.logAction(
        req.admin?.email || 'super_admin',
        'plan_create',
        { planId: plan._id, planName: plan.name, category: plan.category }
      );
    }

    res.json({
      success: true,
      message: id ? 'Plan updated successfully' : 'Plan created successfully',
      data: plan
    });
  } catch (error) {
    console.error('Error saving plan:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to save plan'
    });
  }
};

// Duplicate an existing plan
exports.duplicatePlan = async (req, res) => {
  try {
    const PricingPlan = require('../../models/PricingPlan');
    const auditLogService = require('../../services/auditLogService');
    const { id } = req.params;

    const original = await PricingPlan.findById(id);
    if (!original) {
      return res.status(404).json({ success: false, error: 'Original plan not found' });
    }

    const { withoutRetiredPlanSettings } = require('../../constants/retiredCrmConfig');
    const dupObj = withoutRetiredPlanSettings(original.toObject());
    delete dupObj._id;
    delete dupObj.createdAt;
    delete dupObj.updatedAt;

    const suffix = Date.now().toString().slice(-4);
    dupObj.name = `${original.name}_copy_${suffix}`;
    dupObj.slug = `${original.slug}-copy-${suffix}`;
    dupObj.displayName = `${original.displayName} (Copy)`;
    dupObj.isPublished = false; // Always create copies as draft/unpublished
    dupObj.badge = 'DRAFT';

    const newPlan = new PricingPlan(dupObj);
    await newPlan.save();
    require('../../services/planCache').refreshPlanCache();

    await auditLogService.logAction(
      req.admin?.email || 'super_admin',
      'plan_duplicate',
      { originalId: original._id, newPlanId: newPlan._id, newName: newPlan.name }
    );

    res.json({
      success: true,
      message: 'Plan duplicated successfully as draft',
      data: newPlan
    });
  } catch (error) {
    console.error('Error duplicating plan:', error);
    res.status(500).json({ success: false, error: 'Failed to duplicate plan' });
  }
};

// Toggle plan publish/active status
exports.togglePublishPlan = async (req, res) => {
  try {
    const PricingPlan = require('../../models/PricingPlan');
    const auditLogService = require('../../services/auditLogService');
    const { id } = req.params;
    const { isPublished, isActive } = req.body;

    const plan = await PricingPlan.findById(id);
    if (!plan) {
      return res.status(404).json({ success: false, error: 'Plan not found' });
    }

    if (isPublished !== undefined) plan.isPublished = Boolean(isPublished);
    if (isActive !== undefined) plan.isActive = Boolean(isActive);

    await plan.save();
    require('../../services/planCache').refreshPlanCache();

    await auditLogService.logAction(
      req.admin?.email || 'super_admin',
      'plan_status_toggle',
      { planId: plan._id, isPublished: plan.isPublished, isActive: plan.isActive }
    );

    res.json({
      success: true,
      message: `Plan ${plan.isPublished ? 'published' : 'unpublished'} successfully`,
      data: plan
    });
  } catch (error) {
    console.error('Error toggling plan status:', error);
    res.status(500).json({ success: false, error: 'Failed to update plan status' });
  }
};

// Reorder pricing plans
exports.reorderPlans = async (req, res) => {
  try {
    const PricingPlan = require('../../models/PricingPlan');
    const { planOrders } = req.body; // Array of { id, displayOrder }

    if (!Array.isArray(planOrders)) {
      return res.status(400).json({ success: false, error: 'planOrders array is required' });
    }

    const bulkOps = planOrders.map(item => ({
      updateOne: {
        filter: { _id: item.id },
        update: { displayOrder: Number(item.displayOrder) || 0 }
      }
    }));

    await PricingPlan.bulkWrite(bulkOps);

    res.json({
      success: true,
      message: 'Plans reordered successfully'
    });
  } catch (error) {
    console.error('Error reordering plans:', error);
    res.status(500).json({ success: false, error: 'Failed to reorder plans' });
  }
};

// Delete pricing plan (with active subscriber protection)
exports.deletePlan = async (req, res) => {
  try {
    const PricingPlan = require('../../models/PricingPlan');
    const auditLogService = require('../../services/auditLogService');
    const { id } = req.params;

    const plan = await PricingPlan.findById(id);
    if (!plan) {
      return res.status(404).json({ success: false, error: 'Plan not found' });
    }

    // Protection check: Cannot hard delete plan with active subscribers
    const activeSubscribersCount = await Admin.countDocuments({
      $or: [
        { pricingPlanId: plan._id },
        { subscriptionPlan: plan.name }
      ],
      role: { $ne: 'super_admin' },
      subscriptionStatus: 'active'
    });

    if (activeSubscribersCount > 0) {
      return res.status(400).json({
        success: false,
        error: `Cannot delete plan "${plan.displayName}" because it has ${activeSubscribersCount} active customer subscription(s). You can archive or unpublish the plan instead to prevent new subscriptions.`
      });
    }

    await PricingPlan.findByIdAndDelete(id);
    require('../../services/planCache').refreshPlanCache();

    await auditLogService.logAction(
      req.admin?.email || 'super_admin',
      'plan_delete',
      { planId: id, planName: plan.name }
    );

    res.json({
      success: true,
      message: 'Plan deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting plan:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete plan'
    });
  }
};

// Global settings
const GlobalSettings = require('../../models/GlobalSettings');
const runtimeConfig = require('../../services/runtimeConfigService');

const BOOTSTRAP_ENV_KEYS = [
  'MONGODB_URI',
  'PORT',
  'NODE_ENV',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'CREDENTIALS_ENCRYPTION_KEY',
  'FILE_SIGNING_SECRET',
  'SWAGGER_USER',
  'SWAGGER_PASS_HASH',
  'SUPER_ADMIN_API_URL',
  'SUPER_ADMIN_API_KEY'
];

exports.getGlobalSettings = async (req, res) => {
  try {
    const includeIntegrations =
      req?.query?.includeIntegrations === '1' || req?.query?.includeIntegrations === 'true';

    const whitelistedKeys = [
      'whatsapp_access_token',
      'whatsapp_phone_number_id',
      'whatsapp_business_account_id',
      'whatsapp_webhook_verify_token',
      'razorpay_key_id',
      'razorpay_key_secret',
      'geminiApiFundsAdded',
      'webBotEnabled',
      'invoice_business_profile'
    ];

    // Explicit security whitelist query: retrieve only whitelisted configuration keys
    const settings = await GlobalSettings.find({ key: { $in: whitelistedKeys } });
    const settingsMap = {};
    
    // Initialize defaults
    settingsMap['webBotEnabled'] = false;
    settingsMap['geminiApiFundsAdded'] = 0;

    settings.forEach(s => {
      const sensitiveWords = ['password', 'secret', 'token', 'key', 'credential'];
      const isSensitive = sensitiveWords.some(word => s.key.toLowerCase().includes(word));
      
      if (isSensitive && s.value) {
        // Expose a masked placeholder indicator so the UI knows a credential is set
        settingsMap[s.key] = '******';
      } else {
        settingsMap[s.key] = s.value;
      }
    });

    if (includeIntegrations) {
      const snapshot = await runtimeConfig.getIntegrationsSnapshot();
      Object.assign(settingsMap, snapshot.values);
      settingsMap['integrationSources'] = snapshot.sources;
      settingsMap['envDefaults'] = snapshot.envDefaults;
      settingsMap['bootstrapEnvKeys'] = BOOTSTRAP_ENV_KEYS;
    }

    // Always return a complete invoice profile (defaults merged) and the state list
    const billing = require('../../services/billingService');
    settingsMap['invoice_business_profile'] = billing.sanitizeProfile(settingsMap['invoice_business_profile'] || {});
    settingsMap['invoice_states'] = billing.INDIAN_STATES;

    const superAdmin = await Admin.findOne({ role: 'super_admin' });
    if (superAdmin) {
      settingsMap['superAdminWhatsApp'] = {
        connected: superAdmin.whatsappConnected || false,
        phoneNumber: superAdmin.whatsappDisplayPhoneNumber || superAdmin.phone || superAdmin.businessPhone || null,
        wabaId: superAdmin.whatsappBusinessAccountId || null,
        phoneNumberId: superAdmin.whatsappPhoneNumberId || null,
        connectedAt: superAdmin.whatsappConnectedAt || null
      };
    }

    res.json({
      success: true,
      data: settingsMap
    });
  } catch (error) {
    console.error('Error fetching global settings:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch settings'
    });
  }
};

exports.updateGlobalSettings = async (req, res) => {
  try {
    const { testAction, testEmail, apiKey, model } = req.body || {};

    if (testAction === 'gemini') {
      const candidateKey =
        apiKey && apiKey !== '******' && String(apiKey).trim()
          ? String(apiKey).trim()
          : await runtimeConfig.get('gemini_api_key');
      const modelName =
        (model && String(model).trim()) ||
        (await runtimeConfig.get('gemini_model', 'gemini-3.5-flash-lite'));

      if (!candidateKey) {
        return res.status(400).json({
          success: false,
          error: 'Gemini API key is not configured in Super Admin settings or .env'
        });
      }

      const startedAt = Date.now();
      const { GoogleGenerativeAI } = require('@google/generative-ai');
      const client = new GoogleGenerativeAI(candidateKey);
      const genModel = client.getGenerativeModel({
        model: modelName,
        generationConfig: { maxOutputTokens: 16, temperature: 0 }
      });
      const result = await genModel.generateContent('Reply with OK');
      const text = result?.response?.text ? result.response.text().trim() : 'OK';
      return res.json({
        success: true,
        message: `Gemini connected (${modelName}) in ${Date.now() - startedAt}ms`,
        data: {
          model: modelName,
          latencyMs: Date.now() - startedAt,
          replyPreview: text.slice(0, 40)
        }
      });
    }

    if (testAction === 'smtp') {
      const fallbackRecipient =
        testEmail ||
        req.admin?.email ||
        (await runtimeConfig.get('admin_email')) ||
        (await runtimeConfig.get('smtp_user'));

      if (!fallbackRecipient) {
        return res.status(400).json({
          success: false,
          error: 'Please enter a recipient email address to send the test email'
        });
      }

      const { sendEmail } = require('../../services/emailService');
      const result = await sendEmail({
        to: String(fallbackRecipient).trim(),
        subject: 'Kwickbot System Settings — Email Delivery Test',
        text: `Your Kwickbot email integration is working properly. Tested at ${new Date().toISOString()}.`,
        html: `<div style="font-family:Inter,Arial,sans-serif;padding:24px;border:1px solid #e5e7eb;border-radius:12px;">
          <h2 style="margin:0 0 8px;color:#0f172a;">Kwickbot Email Delivery Test</h2>
          <p style="margin:0 0 12px;color:#475569;">Your Super Admin Email / SMTP integration is active and working properly.</p>
          <p style="margin:0;font-size:12px;color:#64748b;">Tested at: ${new Date().toISOString()}</p>
        </div>`
      });

      if (!result?.success) {
        return res.status(400).json({
          success: false,
          error: result?.message || 'Email credentials not configured (SMTP / Resend missing)'
        });
      }

      return res.json({
        success: true,
        message: `Test email sent via ${String(result.provider || 'smtp').toUpperCase()} to ${fallbackRecipient}`,
        data: result
      });
    }

    const { settings } = req.body;
    if (!settings || typeof settings !== 'object') {
      return res.status(400).json({
        success: false,
        error: 'Invalid settings object'
      });
    }

    const whitelistedKeys = runtimeConfig.ALL_INTEGRATION_KEYS;
    const whatsappWebBot = require('../../services/whatsappWebBot');

    // Invoice business profile: sanitise and validate before anything is saved
    if (settings.invoice_business_profile !== undefined) {
      const billing = require('../../services/billingService');
      const profile = billing.sanitizeProfile(settings.invoice_business_profile || {});
      const errors = billing.validateProfile(profile);
      if (errors.length) {
        return res.status(400).json({ success: false, error: errors.join('. ') });
      }
      settings.invoice_business_profile = profile;
    }

    const updatedKeys = [];
    const clearedKeys = [];

    for (const [key, value] of Object.entries(settings)) {
      // Security Whitelist restriction on input setting keys
      if (!whitelistedKeys.includes(key)) {
        continue;
      }

      if (value === '******') {
        // Skip updating masked values to avoid overwriting database secrets with placeholders
        continue;
      }

      if (value === '' || value === null || value === undefined) {
        await GlobalSettings.deleteOne({ key });
        clearedKeys.push(key);
      } else {
        const storedValue = runtimeConfig.encodeValueForStorage(key, value);
        await GlobalSettings.findOneAndUpdate(
          { key },
          { key, value: storedValue },
          { upsert: true, new: true }
        );
        updatedKeys.push(key);
      }

      // Handle dynamic activation/deactivation of WhatsApp Web Bot
      if (key === 'webBotEnabled') {
        if (value === true) {
          if (whatsappWebBot && !whatsappWebBot.isReady) {
            console.log('📱 Enabling WhatsApp Web Bot dynamically...');
            whatsappWebBot.initialize(global.io);
          }
        } else {
          if (whatsappWebBot && whatsappWebBot.client) {
            console.log('📱 Disabling WhatsApp Web Bot dynamically...');
            try {
              whatsappWebBot.isReady = false;
              whatsappWebBot.status = 'disconnected';
              await whatsappWebBot.client.destroy();
              whatsappWebBot.client = null;
            } catch (err) {
              console.error('Error destroying WhatsApp Web Bot client:', err.message);
            }
          }
        }
      }
    }

    runtimeConfig.invalidateCache();
    await runtimeConfig.refreshCache(true);

    if (req.admin && (updatedKeys.length > 0 || clearedKeys.length > 0)) {
      try {
        const { logAction } = require('../../services/auditLogService');
        await logAction({
          action: 'update_global_settings',
          actor: req.admin,
          details: { updatedKeys, clearedKeys },
          req
        });
      } catch (auditErr) {
        console.error('Audit log warning on updateGlobalSettings:', auditErr.message);
      }
    }

    res.json({
      success: true,
      message: 'Global settings updated successfully'
    });
  } catch (error) {
    console.error('Error updating global settings:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Failed to update settings'
    });
  }
};

// Impersonate merchant user
exports.impersonateUser = async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const actor = req.admin; // The super admin
    const { id } = req.params; // The target merchant ID

    const targetUser = await Admin.findById(id);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        error: 'Target merchant not found'
      });
    }

    if (targetUser.role === 'super_admin') {
      return res.status(403).json({
        success: false,
        error: 'Cannot impersonate another Super Admin'
      });
    }

    const { generateAccessToken } = require('../../middleware/auth');
    
    // Include isImpersonated flag in JWT payload using central helper
    const token = generateAccessToken(targetUser._id, {
      isImpersonated: true,
      impersonatorEmail: actor.email
    });

    // Log this action to audit logs
    const { logAction } = require('../../services/auditLogService');
    await logAction({
      action: 'user_impersonation',
      actor,
      target: targetUser.email,
      details: {
        targetName: targetUser.name,
        targetId: targetUser._id
      },
      req
    });

    res.json({
      success: true,
      message: `Impersonating user ${targetUser.email}`,
      data: {
        token,
        user: {
          _id: targetUser._id,
          name: targetUser.name,
          email: targetUser.email,
          role: targetUser.role
        }
      }
    });

  } catch (error) {
    console.error('Error in user impersonation:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to impersonate user'
    });
  }
};

// Export database backup as JSON
exports.exportDatabase = async (req, res) => {
  try {
    const actor = req.admin; // The super admin triggering this
    const AILog = require('../../models/AILog');
    const GlobalSettings = require('../../models/GlobalSettings');
    const AuditLog = require('../../models/AuditLog');

    // Fetch all collections
    const [admins, conversations, orders, broadcasts, ailogs, globalSettings, auditlogs] = await Promise.all([
      Admin.find({}),
      Conversation.find({}),
      Order.find({}),
      Broadcast.find({}),
      AILog.find({}),
      GlobalSettings.find({}),
      AuditLog.find({})
    ]);

    const backupData = {
      version: '1.0.0',
      exportedAt: new Date(),
      actorEmail: actor.email,
      collections: {
        // toObject keeps every field (passwords and encrypted secrets included)
        // so a restore brings accounts back exactly; toJSON would strip them.
        admins: admins.map((admin) => admin.toObject()),
        conversations,
        orders,
        broadcasts,
        ailogs,
        globalSettings,
        auditlogs
      }
    };

    // Log this action to audit logs
    const { logAction } = require('../../services/auditLogService');
    await logAction({
      action: 'db_backup_exported',
      actor,
      target: 'System Database',
      details: {
        recordCounts: {
          admins: admins.length,
          conversations: conversations.length,
          orders: orders.length,
          broadcasts: broadcasts.length,
          ailogs: ailogs.length,
          globalSettings: globalSettings.length,
          auditlogs: auditlogs.length
        }
      },
      req
    });

    // Send JSON file response
    const filename = `db_backup_${new Date().toISOString().slice(0,10)}_${Date.now()}.json`;
    res.setHeader('Content-disposition', `attachment; filename=${filename}`);
    res.setHeader('Content-type', 'application/json');
    res.write(JSON.stringify(backupData, null, 2));
    res.end();

  } catch (error) {
    console.error('Error exporting database:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to export database backup'
    });
  }
};

// Restore database backup from JSON
exports.importDatabase = async (req, res) => {
  try {
    const fs = require('fs');
    const actor = req.admin; // The super admin triggering this
    const AILog = require('../../models/AILog');
    const GlobalSettings = require('../../models/GlobalSettings');
    const AuditLog = require('../../models/AuditLog');

    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: 'No database backup file uploaded'
      });
    }

    const backupRaw = fs.readFileSync(req.file.path, 'utf8');
    const backupData = JSON.parse(backupRaw);

    if (!backupData.collections) {
      return res.status(400).json({
        success: false,
        error: 'Invalid database backup format'
      });
    }

    // Clean up uploaded temp file
    try {
      fs.unlinkSync(req.file.path);
    } catch (err) {
      console.warn('Failed to delete temp backup file:', err);
    }

    const { collections } = backupData;

    // Drop and seed collections sequentially
    // 1. Admins
    if (collections.admins && collections.admins.length > 0) {
      await Admin.deleteMany({});
      await Admin.insertMany(collections.admins);
    }

    // 2. Conversations
    if (collections.conversations && collections.conversations.length > 0) {
      await Conversation.deleteMany({});
      await Conversation.insertMany(collections.conversations);
    }

    // 3. Orders
    if (collections.orders && collections.orders.length > 0) {
      await Order.deleteMany({});
      await Order.insertMany(collections.orders);
    }

    // 4. Broadcasts
    if (collections.broadcasts && collections.broadcasts.length > 0) {
      await Broadcast.deleteMany({});
      await Broadcast.insertMany(collections.broadcasts);
    }

    // 5. AILogs
    if (collections.ailogs && collections.ailogs.length > 0) {
      await AILog.deleteMany({});
      await AILog.insertMany(collections.ailogs);
    }

    // 6. GlobalSettings
    if (collections.globalSettings && collections.globalSettings.length > 0) {
      await GlobalSettings.deleteMany({});
      await GlobalSettings.insertMany(collections.globalSettings);
    }

    // 7. AuditLogs
    if (collections.auditlogs && collections.auditlogs.length > 0) {
      await AuditLog.deleteMany({});
      await AuditLog.insertMany(collections.auditlogs);
    }

    // Log the restore event to audit logs (now inserted in database)
    const { logAction } = require('../../services/auditLogService');
    await logAction({
      action: 'db_backup_restored',
      actor,
      target: 'System Database',
      details: {
        exportedAt: backupData.exportedAt,
        exportedBy: backupData.actorEmail
      },
      req
    });

    res.json({
      success: true,
      message: 'Database backup restored successfully!'
    });

  } catch (error) {
    console.error('Error importing database:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to restore database backup: ' + error.message
    });
  }
};

// --- Coupon / Discount Code Management ---

const Coupon = require('../../models/Coupon');

// Get all coupons
exports.getAllCoupons = async (req, res) => {
  try {
    const coupons = await Coupon.find().sort({ createdAt: -1 });
    res.json({ success: true, data: coupons });
  } catch (error) {
    console.error('Error fetching coupons:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch coupons' });
  }
};

// Create a new coupon
exports.createCoupon = async (req, res) => {
  try {
    const { code, discountPercent, expiresAt } = req.body;
    if (!code || !discountPercent) {
      return res.status(400).json({ success: false, error: 'Code and discount percentage are required' });
    }

    const uppercaseCode = code.toUpperCase().trim();

    // Check if code already exists
    const existing = await Coupon.findOne({ code: uppercaseCode });
    if (existing) {
      return res.status(400).json({ success: false, error: 'A coupon with this code already exists' });
    }

    const newCoupon = new Coupon({
      code: uppercaseCode,
      discountPercent: Number(discountPercent),
      expiresAt: expiresAt ? new Date(expiresAt) : null
    });

    await newCoupon.save();

    res.status(201).json({
      success: true,
      message: 'Coupon created successfully',
      data: newCoupon
    });
  } catch (error) {
    console.error('Error creating coupon:', error);
    res.status(500).json({ success: false, error: 'Failed to create coupon' });
  }
};

// Toggle coupon status (active/inactive)
exports.toggleCouponStatus = async (req, res) => {
  try {
    const coupon = await Coupon.findById(req.params.id);
    if (!coupon) {
      return res.status(404).json({ success: false, error: 'Coupon not found' });
    }

    coupon.isActive = !coupon.isActive;
    await coupon.save();

    res.json({
      success: true,
      message: `Coupon is now ${coupon.isActive ? 'active' : 'inactive'}`,
      data: coupon
    });
  } catch (error) {
    console.error('Error toggling coupon status:', error);
    res.status(500).json({ success: false, error: 'Failed to update coupon status' });
  }
};

// Delete coupon
exports.deleteCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.findByIdAndDelete(req.params.id);
    if (!coupon) {
      return res.status(404).json({ success: false, error: 'Coupon not found' });
    }

    res.json({ success: true, message: 'Coupon deleted successfully' });
  } catch (error) {
    console.error('Error deleting coupon:', error);
    res.status(500).json({ success: false, error: 'Failed to delete coupon' });
  }
};

// ==========================================
// B2B CRM LEAD MANAGEMENT CONTROLLERS
// ==========================================

// Create new B2B Lead
exports.createLead = async (req, res) => {
  try {
    const { name, email, phone, businessName, websiteUrl, status, source, notes, remindAt } = req.body;

    if (!name || !businessName) {
      return res.status(400).json({ success: false, error: 'Contact Name and Business Name are required' });
    }

    const lead = new Lead({
      name,
      email,
      phone,
      businessName,
      websiteUrl,
      status: status || 'new',
      source: source || 'other',
      notes: notes || '',
      remindAt
    });

    await lead.save();

    res.status(201).json({
      success: true,
      message: 'Lead created successfully',
      data: lead
    });
  } catch (error) {
    console.error('Error creating CRM lead:', error);
    res.status(500).json({ success: false, error: 'Failed to create CRM lead', message: error.message });
  }
};

// Get all B2B Leads with filtering and pagination
exports.getAllLeads = async (req, res) => {
  try {
    const { search, status, source, page = 1, limit = 50 } = req.query;

    const query = {};

    if (status) {
      query.status = status;
    }

    if (source) {
      query.source = source;
    }

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { businessName: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { websiteUrl: { $regex: search, $options: 'i' } }
      ];
    }

    const leads = await Lead.find(query)
      .sort({ remindAt: 1, createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);

    const count = await Lead.countDocuments(query);

    res.json({
      success: true,
      data: leads,
      total: count,
      totalPages: Math.ceil(count / limit),
      currentPage: Number(page)
    });
  } catch (error) {
    console.error('Error fetching CRM leads:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch CRM leads' });
  }
};

// Get single lead details
exports.getLeadDetails = async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id);
    if (!lead) {
      return res.status(404).json({ success: false, error: 'Lead not found' });
    }

    res.json({ success: true, data: lead });
  } catch (error) {
    console.error('Error fetching CRM lead details:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch lead details' });
  }
};

// Update lead details
exports.updateLead = async (req, res) => {
  try {
    const { name, email, phone, businessName, websiteUrl, status, source, notes, remindAt } = req.body;

    const lead = await Lead.findById(req.params.id);
    if (!lead) {
      return res.status(404).json({ success: false, error: 'Lead not found' });
    }

    if (name) lead.name = name;
    if (email !== undefined) lead.email = email;
    if (phone !== undefined) lead.phone = phone;
    if (businessName) lead.businessName = businessName;
    if (websiteUrl !== undefined) lead.websiteUrl = websiteUrl;
    if (status) lead.status = status;
    if (source) lead.source = source;
    if (notes !== undefined) lead.notes = notes;
    if (remindAt !== undefined) lead.remindAt = remindAt;

    lead.updatedAt = Date.now();
    await lead.save();

    res.json({
      success: true,
      message: 'Lead updated successfully',
      data: lead
    });
  } catch (error) {
    console.error('Error updating CRM lead:', error);
    res.status(500).json({ success: false, error: 'Failed to update CRM lead' });
  }
};

// Delete B2B Lead
exports.deleteLead = async (req, res) => {
  try {
    const lead = await Lead.findByIdAndDelete(req.params.id);
    if (!lead) {
      return res.status(404).json({ success: false, error: 'Lead not found' });
    }

    res.json({ success: true, message: 'Lead deleted successfully' });
  } catch (error) {
    console.error('Error deleting CRM lead:', error);
    res.status(500).json({ success: false, error: 'Failed to delete CRM lead' });
  }
};

// Convert Lead to Registered Client/Merchant
exports.convertLeadToClient = async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id);

    if (!lead) {
      return res.status(404).json({ success: false, error: 'Lead not found' });
    }

    if (lead.status === 'converted') {
      return res.status(400).json({ success: false, error: 'This lead has already been converted to a client' });
    }

    if (!lead.email) {
      return res.status(400).json({ success: false, error: 'Lead must have an email address to create a client account' });
    }

    // Verify if an admin with this email already exists
    const existingAdmin = await Admin.findOne({ email: lead.email });
    if (existingAdmin) {
      return res.status(400).json({ success: false, error: 'An account with this email address already exists' });
    }

    const planAssignment = await resolvePlanAssignment({ ...req.body, subscriptionPlan: req.body?.subscriptionPlan || 'free_trial', subscriptionStatus: 'trial' });
    if (!planAssignment.plan) {
      return res.status(400).json({ success: false, error: 'Choose one of the current plans.' });
    }
    delete planAssignment.plan;

    // Generate random password
    const generatedPassword = crypto.randomBytes(8).toString('hex').slice(0, 12);

    // Create new admin account
    const newAdmin = new Admin({
      name: lead.name,
      email: lead.email,
      password: generatedPassword, // Pre-save hook hashes this
      phone: lead.phone || '',
      businessName: lead.businessName,
      role: 'admin',
      ...planAssignment
    });

    await newAdmin.save();

    // Send onboarding credentials email
    try {
      const emailHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body { font-family: 'Inter', Arial, sans-serif; background: #f3f4f6; margin: 0; padding: 0; }
            .container { max-width: 600px; margin: 40px auto; background: white; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.1); }
            .header { background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 40px; text-align: center; }
            .header h1 { color: white; margin: 0; font-size: 28px; font-weight: 700; }
            .content { padding: 40px; }
            .content h2 { color: #1f2937; font-size: 24px; margin-bottom: 16px; }
            .content p { color: #6b7280; line-height: 1.6; margin-bottom: 16px; }
            .credentials { background: #f9fafb; border: 2px solid #e5e7eb; border-radius: 12px; padding: 24px; margin: 24px 0; }
            .credentials h3 { color: #1f2937; font-size: 18px; margin-bottom: 16px; }
            .credential-item { margin-bottom: 12px; }
            .credential-label { color: #6b7280; font-size: 14px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; }
            .credential-value { color: #1f2937; font-size: 16px; font-weight: 700; margin-top: 4px; background: white; padding: 12px; border-radius: 8px; border: 1px solid #e5e7eb; }
            .button { display: inline-block; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: white; padding: 14px 32px; border-radius: 10px; text-decoration: none; font-weight: 600; margin: 24px 0; }
            .footer { background: #f9fafb; padding: 24px; text-align: center; color: #9ca3af; font-size: 14px; }
            .warning { background: #fef3c7; border-left: 4px solid #f59e0b; padding: 16px; margin: 24px 0; border-radius: 8px; }
            .warning p { color: #92400e; margin: 0; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>Welcome to Kwickbot!</h1>
            </div>
            <div class="content">
              <h2>Hi ${lead.name},</h2>
              <p>Your Kwickbot merchant account is ready! We've created your workspace, and you can now log in to connect your WhatsApp Business account and set up your AI support assistant.</p>
              
              <div class="credentials">
                <h3>🔐 Your Login Credentials</h3>
                <div class="credential-item">
                  <div class="credential-label">Email</div>
                  <div class="credential-value">${lead.email}</div>
                </div>
                <div class="credential-item">
                  <div class="credential-label">Password</div>
                  <div class="credential-value">${generatedPassword}</div>
                </div>
                <div class="credential-item">
                  <div class="credential-label">Subscription Plan</div>
                  <div class="credential-value">${subscriptionPlan}</div>
                </div>
              </div>

              <div class="warning">
                <p><strong>⚠️ Important:</strong> Please change your password after your first login for security purposes.</p>
              </div>

              <a href="${getFrontendUrl(req)}/login" class="button">Login to Dashboard</a>

              <p>Best regards,<br><strong>Kwickbot Team</strong></p>
            </div>
            <div class="footer">
              <p>© ${new Date().getFullYear()} Kwickbot. All rights reserved.</p>
            </div>
          </div>
        </body>
        </html>
      `;

      const emailText = `Hi ${lead.name},\n\nYour Kwickbot merchant account is ready!\n\nYour Login Credentials:\n- Email: ${lead.email}\n- Password: ${generatedPassword}\n- Subscription Plan: ${subscriptionPlan}\n\nImportant: Please change your password after your first login.\n\nLogin to Dashboard here: ${getFrontendUrl(req)}/login\n\nBest regards,\nKwickbot Team`;

      await emailService.sendEmail({
        to: lead.email,
        subject: 'Welcome to Kwickbot - Your Account is Ready',
        html: emailHtml,
        text: emailText
      });
      console.log(`✅ Welcome email sent to converted lead ${lead.email}`);
    } catch (emailErr) {
      console.error('❌ Error sending welcome email to converted lead:', emailErr.message);
    }

    // Send onboarding credentials WhatsApp message
    if (lead.phone) {
      try {
        const whatsappMessage = `🎉 *Congratulations!* Your Kwickbot merchant account is ready.

Here are your login credentials:
📧 *Email:* ${lead.email}
🔑 *Password:* ${generatedPassword}

Please log in to your dashboard here to connect your WhatsApp bot:
🔗 ${getFrontendUrl(req)}/login

_Note: For security, please change your password after your first login._`;

        const waResult = await whatsappCloudAPI.sendMessage(lead.phone, whatsappMessage);
        if (waResult.success) {
          console.log(`✅ Onboarding WhatsApp message sent to converted lead ${lead.phone}`);
        } else {
          console.error(`❌ Onboarding WhatsApp message failed:`, waResult.error);
        }
      } catch (waErr) {
        console.error('❌ Error sending onboarding WhatsApp message to converted lead:', waErr.message);
      }
    }

    // Update lead conversion state
    lead.status = 'converted';
    lead.convertedAdminId = newAdmin._id;
    lead.updatedAt = Date.now();
    await lead.save();

    res.json({
      success: true,
      message: 'Lead converted successfully and admin account created.',
      data: {
        admin: {
          id: newAdmin._id,
          name: newAdmin.name,
          email: newAdmin.email,
          subscriptionPlan: newAdmin.subscriptionPlan
        },
        credentials: {
          email: lead.email,
          password: generatedPassword
        }
      }
    });
  } catch (error) {
    console.error('Error converting CRM lead:', error);
    res.status(500).json({ success: false, error: 'Failed to convert lead to client', message: error.message });
  }
};

// Verify a single merchant's WhatsApp connection credentials
exports.verifyUserWhatsAppConnection = async (req, res) => {
  try {
    const { id } = req.params;
    const user = await Admin.findById(id);

    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    if (!user.whatsappAccessToken || !user.whatsappPhoneNumberId) {
      user.whatsappConnected = false;
      await user.save();
      return res.json({
        success: true,
        status: 'unconfigured',
        message: 'WhatsApp credentials are not configured for this user.'
      });
    }

    // Call verify credentials
    const verifyResult = await whatsappCloudAPI.verifyCredentials({
      accessToken: user.whatsappAccessToken,
      phoneNumberId: user.whatsappPhoneNumberId
    });

    if (verifyResult.success) {
      user.whatsappConnected = true;
      user.whatsappConnectedAt = user.whatsappConnectedAt || new Date();
      await user.save();

      // Auto-subscribe Kwickbot app to this merchant's WABA webhook events
      if (user.whatsappBusinessAccountId && user.whatsappAccessToken) {
        try {
          const axios = require('axios');
          const subRes = await axios.post(
            `https://graph.facebook.com/v18.0/${user.whatsappBusinessAccountId}/subscribed_apps`,
            {},
            { params: { access_token: user.whatsappAccessToken } }
          );
          if (subRes.data?.success) {
            console.log(`✅ [SuperAdmin] Auto-subscribed Kwickbot app to WABA for ${user.email}`);
          }
        } catch (subErr) {
          console.warn(`⚠️ [SuperAdmin] WABA auto-subscribe failed for ${user.email}: ${subErr.response?.data?.error?.message || subErr.message}`);
        }
      }

      return res.json({
        success: true,
        status: 'connected',
        message: 'WhatsApp connection is healthy and verified!'
      });
    } else {
      user.whatsappConnected = false;
      await user.save();
      return res.json({
        success: true,
        status: 'disconnected',
        error: verifyResult.error,
        message: 'WhatsApp connection check failed. Token may be invalid or expired.'
      });
    }
  } catch (error) {
    console.error('Error verifying user WhatsApp connection:', error);
    res.status(500).json({ success: false, error: 'Failed to verify connection', message: error.message });
  }
};

// Alert merchant about offline connection via email
exports.alertUserConnectionOffline = async (req, res) => {
  try {
    const { id } = req.params;
    const user = await Admin.findById(id);

    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const { sendWhatsappOfflineAlert } = require('../../services/whatsappOfflineAlert');
    await sendWhatsappOfflineAlert(user, { req });

    res.json({
      success: true,
      message: `Alert notification dispatched successfully to ${user.email}.`
    });
  } catch (error) {
    console.error('Error sending user connection alert:', error);
    res.status(500).json({ success: false, error: 'Failed to send alert', message: error.message });
  }
};

// Retrieve connection health statuses for all merchants
exports.getConnectionHealthStatus = async (req, res) => {
  try {
    const merchants = await Admin.find({ role: 'admin' }).select('name email whatsappConnected whatsappConnectedAt whatsappPhoneNumberId whatsappBusinessAccountId whatsappAccessToken updatedAt');
    
    let totalConfigured = 0;
    let healthyCount = 0;
    let offlineCount = 0;
    let unconfiguredCount = 0;

    const merchantsWithHealth = merchants.map(m => {
      const isConfigured = !!(m.whatsappAccessToken && m.whatsappPhoneNumberId);
      let status = 'unconfigured';
      
      if (isConfigured) {
        totalConfigured++;
        if (m.whatsappConnected) {
          healthyCount++;
          status = 'connected';
        } else {
          offlineCount++;
          status = 'disconnected';
        }
      } else {
        unconfiguredCount++;
      }

      return {
        _id: m._id,
        name: m.name,
        email: m.email,
        whatsappConnected: m.whatsappConnected,
        whatsappConnectedAt: m.whatsappConnectedAt,
        whatsappPhoneNumberId: m.whatsappPhoneNumberId,
        whatsappBusinessAccountId: m.whatsappBusinessAccountId,
        status,
        updatedAt: m.updatedAt
      };
    });

    res.json({
      success: true,
      data: {
        summary: {
          totalConfigured,
          healthy: healthyCount,
          offline: offlineCount,
          unconfigured: unconfiguredCount,
          total: merchants.length
        },
        merchants: merchantsWithHealth
      }
    });
  } catch (error) {
    console.error('Error getting connection health stats:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch connection health' });
  }
};

// Get WhatsApp operations monitoring stats
exports.getWhatsAppMonitoringStatus = async (req, res) => {
  try {
    const merchants = await Admin.find({ role: 'admin' })
      .select('name email businessPhone whatsappConnected whatsappConnectedAt whatsappBusinessAccountId whatsappDisplayPhoneNumber totalMessagesProcessed updatedAt');

    const totalAccounts = merchants.length;
    const connectedAccounts = merchants.filter(m => m.whatsappConnected).length;
    const disconnectedAccounts = totalAccounts - connectedAccounts;
    const totalMessages = merchants.reduce((sum, m) => sum + (m.totalMessagesProcessed || 0), 0);

    res.json({
      success: true,
      data: {
        merchants: merchants.map(m => ({
          _id: m._id,
          name: m.name,
          email: m.email,
          businessPhone: m.businessPhone,
          whatsappDisplayPhoneNumber: m.whatsappDisplayPhoneNumber || m.businessPhone,
          whatsappConnected: m.whatsappConnected,
          whatsappConnectedAt: m.whatsappConnectedAt,
          whatsappBusinessAccountId: m.whatsappBusinessAccountId,
          totalMessagesProcessed: m.totalMessagesProcessed || 0,
          updatedAt: m.updatedAt
        })),
        summary: {
          totalAccounts,
          connectedAccounts,
          disconnectedAccounts,
          totalMessages
        }
      }
    });
  } catch (error) {
    console.error('Error fetching WhatsApp monitoring data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch WhatsApp monitoring data'
    });
  }
};

// Get Live Operations monitoring metrics (real Conversation + Escalation + AILog counts)
exports.getLiveOperationsStatus = async (req, res) => {
  try {
    const Escalation = require('../../models/Escalation');
    const AILog = require('../../models/AILog');

    // 1. Get all merchants
    const merchants = await Admin.find({ role: 'admin' }).select('name businessName email');

    // 2. Aggregate real Conversation, Escalation, and AILog stats in parallel
    const [conversationStats, escalationStats, aiLogStats] = await Promise.all([
      Conversation.aggregate([
        {
          $group: {
            _id: '$admin',
            totalConversations: { $sum: 1 },
            activeConversations: {
              $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] }
            },
            escalatedConversations: {
              $sum: {
                $cond: [
                  {
                    $or: [
                      { $eq: ['$status', 'escalated'] },
                      { $eq: ['$escalated', true] }
                    ]
                  },
                  1,
                  0
                ]
              }
            },
            totalMessages: { $sum: { $size: { $ifNull: ['$messages', []] } } },
            lastActivity: { $max: '$updatedAt' }
          }
        }
      ]),
      Escalation.aggregate([
        {
          $group: {
            _id: '$admin',
            totalEscalations: { $sum: 1 },
            openEscalations: {
              $sum: {
                $cond: [{ $in: ['$status', ['pending', 'in_progress']] }, 1, 0]
              }
            },
            lastEscalatedAt: { $max: '$createdAt' }
          }
        }
      ]),
      AILog.aggregate([
        {
          $group: {
            _id: '$admin',
            aiReplies: { $sum: 1 },
            lastAiAt: { $max: '$createdAt' }
          }
        }
      ])
    ]);

    const convMap = {};
    conversationStats.forEach(stat => {
      if (stat._id) convMap[stat._id.toString()] = stat;
    });

    const escMap = {};
    let globalOpenEscalations = 0;
    let globalTotalEscalations = 0;
    escalationStats.forEach(stat => {
      globalOpenEscalations += stat.openEscalations || 0;
      globalTotalEscalations += stat.totalEscalations || 0;
      if (stat._id) escMap[stat._id.toString()] = stat;
    });

    const aiMap = {};
    let globalAiReplies = 0;
    aiLogStats.forEach(stat => {
      globalAiReplies += stat.aiReplies || 0;
      if (stat._id) aiMap[stat._id.toString()] = stat;
    });

    // 3. Assemble merchant rows using ONLY genuine activity timestamps & counts
    const merchantRows = merchants.map(m => {
      const idStr = m._id.toString();
      const conv = convMap[idStr] || {
        totalConversations: 0,
        activeConversations: 0,
        escalatedConversations: 0,
        totalMessages: 0,
        lastActivity: null
      };
      const esc = escMap[idStr] || {
        totalEscalations: 0,
        openEscalations: 0,
        lastEscalatedAt: null
      };
      const ai = aiMap[idStr] || {
        aiReplies: 0,
        lastAiAt: null
      };

      const activityDates = [conv.lastActivity, esc.lastEscalatedAt, ai.lastAiAt]
        .filter(Boolean)
        .map(d => new Date(d).getTime())
        .filter(t => Number.isFinite(t));
      const lastActivity = activityDates.length > 0 ? new Date(Math.max(...activityDates)) : null;

      return {
        _id: m._id,
        name: m.businessName || m.name,
        email: m.email,
        conversationsCount: conv.totalConversations || 0,
        activeConversationsCount: conv.activeConversations || 0,
        escalatedConversationsCount: esc.openEscalations || conv.escalatedConversations || 0,
        totalEscalationsCount: esc.totalEscalations || 0,
        messagesCount: conv.totalMessages || 0,
        aiRepliesCount: ai.aiReplies || 0,
        lastActivity
      };
    });

    // 4. Summarize global stats
    const totalConversations = merchantRows.reduce((sum, m) => sum + m.conversationsCount, 0);
    const totalConvMessages = merchantRows.reduce((sum, m) => sum + m.messagesCount, 0);
    const activeConversations = merchantRows.reduce((sum, m) => sum + m.activeConversationsCount, 0);

    res.json({
      success: true,
      data: {
        merchants: merchantRows,
        summary: {
          totalConversations,
          totalMessages: totalConvMessages,
          totalAiReplies: globalAiReplies,
          activeConversations,
          escalatedConversations: globalOpenEscalations,
          totalEscalations: globalTotalEscalations
        }
      }
    });
  } catch (error) {
    console.error('Error fetching Live Operations data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch live operations data'
    });
  }
};

// Get Integration Health monitoring metrics (WhatsApp + Shopify + WooCommerce + real Conversation counts)
exports.getIntegrationHealthStatus = async (req, res) => {
  try {
    // 1. Get all merchants with WhatsApp & e-commerce fields
    const merchants = await Admin.find({ role: 'admin' }).select(
      'name businessName email whatsappConnected whatsappConnectedAt whatsappBusinessAccountId whatsappDisplayPhoneNumber whatsappConnections shopifyEnabled woocommerceEnabled updatedAt'
    );
    const merchantIds = merchants.map(m => m._id);

    // 2. Get all store integrations & real conversation counts in parallel
    const [integrations, convStats] = await Promise.all([
      Integration.find({}).select('adminId platform isActive lastSyncedAt storeUrl'),
      Conversation.aggregate([
        { $match: { admin: { $in: merchantIds } } },
        {
          $group: {
            _id: '$admin',
            totalMessages: { $sum: { $size: { $ifNull: ['$messages', []] } } },
            totalConversations: { $sum: 1 },
            lastMessageAt: { $max: '$updatedAt' }
          }
        }
      ])
    ]);

    const convMap = {};
    convStats.forEach(c => {
      if (c && c._id) convMap[c._id.toString()] = c;
    });

    // Group integrations by merchant adminId
    const integrationsMap = {};
    integrations.forEach(integration => {
      const adminIdStr = integration.adminId.toString();
      if (!integrationsMap[adminIdStr]) {
        integrationsMap[adminIdStr] = [];
      }
      integrationsMap[adminIdStr].push(integration);
    });

    // 3. Assemble merchant rows with verified DB data only
    const merchantRows = merchants.map(m => {
      const idStr = m._id.toString();
      const merchantIntegrations = integrationsMap[idStr] || [];
      const conv = convMap[idStr] || { totalMessages: 0, totalConversations: 0, lastMessageAt: null };

      const activeConnections = Array.isArray(m.whatsappConnections)
        ? m.whatsappConnections.filter(c => c.isActive !== false)
        : [];
      const whatsappConnected = Boolean(m.whatsappConnected || activeConnections.length > 0);
      const primaryConnection = activeConnections[0] || null;
      const whatsappPhone = whatsappConnected
        ? (primaryConnection?.displayPhoneNumber || m.whatsappDisplayPhoneNumber || '')
        : '';
      const whatsappNumbersCount = activeConnections.length || (whatsappConnected ? 1 : 0);

      const shopifyInt = merchantIntegrations.find(i => i.platform === 'shopify');
      const wooInt = merchantIntegrations.find(i => i.platform === 'woocommerce');

      let shopifyStatus = 'Not Connected';
      if (shopifyInt) {
        shopifyStatus = shopifyInt.isActive ? 'Active' : 'Inactive';
      }

      let wooStatus = 'Not Connected';
      if (wooInt) {
        wooStatus = wooInt.isActive ? 'Active' : 'Inactive';
      }

      const syncTimes = [
        shopifyInt?.lastSyncedAt,
        wooInt?.lastSyncedAt,
        whatsappConnected ? m.whatsappConnectedAt : null,
        conv.lastMessageAt
      ].filter(Boolean);
      const lastSync = syncTimes.length > 0 ? new Date(Math.max(...syncTimes.map(t => new Date(t)))) : null;

      let overallStatus = 'No Integrations';
      const hasStoreIntegrations = Boolean(shopifyInt || wooInt);
      if (hasStoreIntegrations || whatsappConnected) {
        const hasInactiveStore = (shopifyInt && !shopifyInt.isActive) || (wooInt && !wooInt.isActive);
        overallStatus = hasInactiveStore ? 'Issues' : 'Healthy';
      }

      return {
        _id: m._id,
        name: m.businessName || m.name,
        email: m.email,
        whatsappConnected,
        whatsappPhone,
        whatsappNumbersCount,
        whatsappWabaId: whatsappConnected ? (primaryConnection?.wabaId || m.whatsappBusinessAccountId || '') : '',
        shopifyStatus,
        wooStatus,
        totalMessages: conv.totalMessages || 0,
        totalConversations: conv.totalConversations || 0,
        lastSync,
        status: overallStatus
      };
    });

    // 4. Summarize global stats
    const validIntegrations = integrations.filter(i => integrationsMap[i.adminId.toString()]);
    const totalShopify = validIntegrations.filter(i => i.platform === 'shopify').length;
    const totalWoo = validIntegrations.filter(i => i.platform === 'woocommerce').length;
    const activeIntegrations = validIntegrations.filter(i => i.isActive).length;
    const failedIntegrations = validIntegrations.length - activeIntegrations;
    const whatsappConnectedAccounts = merchantRows.filter(r => r.whatsappConnected).length;
    const totalMessagesAll = merchantRows.reduce((sum, r) => sum + (r.totalMessages || 0), 0);

    res.json({
      success: true,
      data: {
        merchants: merchantRows,
        summary: {
          totalShopify,
          totalWoo,
          activeIntegrations,
          failedIntegrations,
          whatsappConnectedAccounts,
          whatsappTotalAccounts: merchantRows.length,
          totalMessagesAll
        }
      }
    });
  } catch (error) {
    console.error('Error fetching Integration Health data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch integration health data'
    });
  }
};

// Get AI Usage platform-wide monitoring metrics
exports.getAIUsageStatus = async (req, res) => {
  try {
    const AILog = require('../../models/AILog');

    const [merchants, aiByMerchant, aiPlatformTotals, modelStats] = await Promise.all([
      Admin.find({ role: 'admin' })
        .select('name email businessName subscriptionPlan aiModel geminiTokensUsed geminiTokensLimit updatedAt')
        .sort({ createdAt: -1 })
        .lean(),
      AILog.aggregate([
        { $match: { admin: { $ne: null } } },
        {
          $group: {
            _id: '$admin',
            loggedCalls: { $sum: 1 },
            aiGeneratedCalls: {
              $sum: {
                $cond: [{ $eq: ['$structuredOutput.metadata.usedAI', true] }, 1, 0]
              }
            },
            failedCalls: {
              $sum: {
                $cond: [{ $eq: ['$error.occurred', true] }, 1, 0]
              }
            },
            loggedTokens: {
              $sum: {
                $ifNull: [
                  '$totalTokens',
                  { $add: [{ $ifNull: ['$promptTokens', 0] }, { $ifNull: ['$completionTokens', 0] }] }
                ]
              }
            },
            lastAiAt: { $max: '$createdAt' }
          }
        }
      ]),
      AILog.aggregate([
        {
          $group: {
            _id: null,
            totalLoggedCalls: { $sum: 1 },
            totalAiGeneratedCalls: {
              $sum: {
                $cond: [{ $eq: ['$structuredOutput.metadata.usedAI', true] }, 1, 0]
              }
            },
            totalFailedCalls: {
              $sum: {
                $cond: [{ $eq: ['$error.occurred', true] }, 1, 0]
              }
            },
            systemLoggedCalls: {
              $sum: {
                $cond: [{ $eq: ['$admin', null] }, 1, 0]
              }
            },
            totalLoggedTokens: {
              $sum: {
                $ifNull: [
                  '$totalTokens',
                  { $add: [{ $ifNull: ['$promptTokens', 0] }, { $ifNull: ['$completionTokens', 0] }] }
                ]
              }
            }
          }
        }
      ]),
      AILog.aggregate([
        {
          $group: {
            _id: { $ifNull: ['$aiModel', 'unknown'] },
            calls: { $sum: 1 },
            totalTokens: {
              $sum: {
                $ifNull: [
                  '$totalTokens',
                  { $add: [{ $ifNull: ['$promptTokens', 0] }, { $ifNull: ['$completionTokens', 0] }] }
                ]
              }
            }
          }
        },
        { $sort: { calls: -1 } },
        { $limit: 5 }
      ])
    ]);

    const aiByMerchantMap = new Map(aiByMerchant.map((row) => [String(row._id), row]));
    const platformStats = aiPlatformTotals[0] || {
      totalLoggedCalls: 0,
      totalAiGeneratedCalls: 0,
      totalFailedCalls: 0,
      systemLoggedCalls: 0,
      totalLoggedTokens: 0
    };

    const totalUsed = merchants.reduce((sum, m) => sum + (m.geminiTokensUsed || 0), 0);

    // Ignore unlimited limits (-1 or Infinity) when calculating total limit
    const totalLimit = merchants.reduce((sum, m) => {
      const limit = m.geminiTokensLimit ?? 50000;
      if (limit === -1 || limit === Infinity) return sum;
      return sum + limit;
    }, 0);

    // Calculate usage percentage + AILog metrics for each merchant
    const merchantRows = merchants.map((m) => {
      const used = m.geminiTokensUsed || 0;
      const limit = m.geminiTokensLimit ?? 50000;
      const aiStats = aiByMerchantMap.get(String(m._id)) || {
        loggedCalls: 0,
        aiGeneratedCalls: 0,
        failedCalls: 0,
        loggedTokens: 0,
        lastAiAt: null
      };

      let usagePct = 0;
      let isUnlimited = false;
      let remaining = 'Unlimited';

      if (limit === -1 || limit === Infinity) {
        isUnlimited = true;
      } else if (limit > 0) {
        usagePct = parseFloat(((used / limit) * 100).toFixed(1));
        remaining = Math.max(0, limit - used);
      }

      let status = 'Normal';
      if (isUnlimited) {
        status = 'Unlimited';
      } else if (usagePct >= 95) {
        status = 'Critical';
      } else if (usagePct >= 80) {
        status = 'Warning';
      }

      return {
        _id: m._id,
        name: m.name,
        email: m.email,
        businessName: m.businessName || '',
        subscriptionPlan: m.subscriptionPlan || 'starter',
        aiModel: m.aiModel || 'gemini-3.5-flash-lite',
        geminiTokensUsed: used,
        geminiTokensLimit: limit,
        remaining,
        usagePct,
        status,
        loggedTokens: aiStats.loggedTokens || 0,
        loggedCalls: aiStats.loggedCalls || 0,
        aiGeneratedCalls: aiStats.aiGeneratedCalls || 0,
        failedCalls: aiStats.failedCalls || 0,
        lastAiAt: aiStats.lastAiAt || null
      };
    });

    // Count near limit merchants (usage >= 80%)
    const nearLimitCount = merchantRows.filter((m) => m.status === 'Warning' || m.status === 'Critical').length;

    // Calculate average usage % for merchants with limits
    const limitedMerchants = merchantRows.filter((m) => m.geminiTokensLimit > 0);
    const avgUsagePct = limitedMerchants.length > 0
      ? parseFloat((limitedMerchants.reduce((sum, m) => sum + m.usagePct, 0) / limitedMerchants.length).toFixed(1))
      : 0;

    const responseData = {
      merchants: merchantRows,
      summary: {
        totalUsed,
        totalLimit,
        avgUsagePct,
        nearLimitCount,
        totalLoggedTokens: platformStats.totalLoggedTokens || 0,
        totalLoggedCalls: platformStats.totalLoggedCalls || 0,
        totalAiGeneratedCalls: platformStats.totalAiGeneratedCalls || 0,
        totalFailedCalls: platformStats.totalFailedCalls || 0,
        systemLoggedCalls: platformStats.systemLoggedCalls || 0,
        modelBreakdown: modelStats.map((row) => ({
          model: row._id,
          calls: row.calls || 0,
          totalTokens: row.totalTokens || 0
        }))
      }
    };

    if (req.query?.includeBudget === '1' || req.query?.includeBudget === 'true') {
      const { getSuperAdminAiBudget } = require('../../services/aiCostAnalyticsService');
      responseData.budget = await getSuperAdminAiBudget({ range: req.query?.range || 'this_month' });
    }

    res.json({
      success: true,
      data: responseData
    });
  } catch (error) {
    console.error('Error fetching AI Usage data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch AI usage data'
    });
  }
};

// Get Billing & Revenue platform-wide monitoring, invoice ledger & style profile
exports.getBillingRevenueStatus = async (req, res) => {
  try {
    const Invoice = require('../../models/Invoice');
    const billing = require('../../services/billingService');
    const { isFeatureEnabled } = require('../../services/featureFlagService');

    const [merchants, allInvoices, businessProfile, requireBillingDetailsOnPurchase] = await Promise.all([
      Admin.find({ role: 'admin' })
        .select('name email businessName subscriptionPlan subscriptionStatus monthlyPrice customDiscount trialStartedAt subscriptionEndDate createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      Invoice.find({})
        .sort({ issuedDate: -1, createdAt: -1 })
        .limit(300)
        .lean(),
      billing.getBusinessProfile(),
      isFeatureEnabled('requireBillingDetailsOnPurchase')
    ]);

    const isPaidInvoice = (inv) => inv.paymentStatus === 'completed' || inv.status === 'paid';
    const isPendingInvoice = (inv) => !isPaidInvoice(inv) && inv.status !== 'cancelled';

    const paidInvoices = allInvoices.filter(isPaidInvoice);
    const totalRevenue = billing.round2(paidInvoices.reduce((sum, inv) => sum + (inv.totalAmount || 0), 0));

    const pendingInvoices = allInvoices.filter(isPendingInvoice);
    const pendingAmount = billing.round2(
      pendingInvoices.reduce((sum, inv) => sum + Math.max(0, (inv.totalAmount || 0) - (inv.amountPaid || 0)), 0)
    );

    const paidByMerchant = new Map();
    const countByMerchant = new Map();
    const lastDateByMerchant = new Map();

    allInvoices.forEach((inv) => {
      const custId = inv.customerId ? String(inv.customerId) : null;
      if (!custId) return;
      countByMerchant.set(custId, (countByMerchant.get(custId) || 0) + 1);
      if (!lastDateByMerchant.has(custId)) {
        lastDateByMerchant.set(custId, inv.issuedDate || inv.createdAt);
      }
      if (isPaidInvoice(inv)) {
        paidByMerchant.set(custId, billing.round2((paidByMerchant.get(custId) || 0) + (inv.totalAmount || 0)));
      }
    });

    let estimatedMrr = 0;

    const merchantRows = merchants.map((m) => {
      const discount = m.customDiscount || 0;
      const basePrice = m.monthlyPrice || 0;
      const finalPrice = parseFloat((basePrice - (basePrice * discount / 100)).toFixed(2));

      if (m.subscriptionStatus === 'active') {
        estimatedMrr = billing.round2(estimatedMrr + finalPrice);
      }

      let expiryDate = null;
      if (m.subscriptionStatus === 'trial') {
        const start = m.trialStartedAt || m.createdAt;
        const end = new Date(start);
        end.setDate(end.getDate() + 14);
        expiryDate = end;
      } else if (m.subscriptionEndDate) {
        expiryDate = m.subscriptionEndDate;
      }

      let billingStatus = 'Inactive';
      if (m.subscriptionStatus === 'active') {
        billingStatus = 'Active';
      } else if (m.subscriptionStatus === 'trial') {
        billingStatus = 'Trial';
      } else if (m.subscriptionStatus === 'cancelled') {
        billingStatus = 'Cancelled';
      } else if (m.subscriptionStatus === 'inactive') {
        billingStatus = 'Expired';
      }

      const idStr = String(m._id);
      return {
        _id: m._id,
        name: m.name,
        businessName: m.businessName || '',
        email: m.email,
        plan: m.subscriptionPlan || 'free',
        subscriptionStatus: m.subscriptionStatus || 'inactive',
        monthlyAmount: finalPrice,
        expiryDate,
        billingStatus,
        totalPaid: paidByMerchant.get(idStr) || 0,
        invoiceCount: countByMerchant.get(idStr) || 0,
        lastInvoiceDate: lastDateByMerchant.get(idStr) || null
      };
    });

    const activeSubs = merchants.filter((m) => m.subscriptionStatus === 'active').length;
    const trialMerchants = merchants.filter((m) => m.subscriptionStatus === 'trial').length;
    const expiredInactive = merchants.filter((m) => m.subscriptionStatus === 'inactive' || m.subscriptionStatus === 'cancelled').length;

    res.json({
      success: true,
      data: {
        merchants: merchantRows,
        invoices: allInvoices,
        businessProfile,
        requireBillingDetailsOnPurchase,
        states: billing.INDIAN_STATES,
        summary: {
          totalRevenue,
          estimatedMrr,
          pendingAmount,
          pendingCount: pendingInvoices.length,
          paidInvoicesCount: paidInvoices.length,
          totalInvoicesCount: allInvoices.length,
          activeSubs,
          trialMerchants,
          expiredInactive
        }
      }
    });
  } catch (error) {
    console.error('Error fetching Billing & Revenue data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch billing & revenue data'
    });
  }
};

// Get Audit Logs platform security monitoring metrics
exports.getAuditLogs = async (req, res) => {
  try {
    const requestedPanel = String(req.query?.panel || 'all').toLowerCase();

    // 1. Fetch recent audit logs sorted newest first
    const logs = await AuditLog.find({})
      .populate({ path: 'actor', select: 'name email role' })
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    // 2. Fetch administrators to resolve legacy entries if actor ref was cleared
    const admins = await Admin.find({}).select('name email role').lean();
    const adminMap = {};
    admins.forEach((a) => {
      if (a.email) {
        adminMap[a.email.toLowerCase()] = {
          name: a.name,
          role: a.role
        };
      }
    });

    // 3. Process and sanitize details
    const sanitizedLogs = logs.map((log) => {
      const email = log.actorEmail ? log.actorEmail.toLowerCase() : '';
      const fallbackActor = adminMap[email] || { name: 'System / Guest', role: 'guest' };

      const actorName = log.actor?.name || fallbackActor.name;
      const actorRole = log.actorRole || log.actor?.role || fallbackActor.role;
      const resolvedPanel = log.panel && ['super_admin', 'admin', 'system'].includes(log.panel)
        ? log.panel
        : (actorRole === 'super_admin' ? 'super_admin' : actorRole === 'admin' ? 'admin' : 'system');

      const cleanDetails = {};
      if (log.details && typeof log.details === 'object') {
        const sensitiveKeys = ['password', 'token', 'secret', 'key', 'apiKey', 'webhookSecret', 'credentials', 'auth'];
        Object.keys(log.details).forEach((key) => {
          const isSensitive = sensitiveKeys.some((sk) => key.toLowerCase().includes(sk));
          cleanDetails[key] = isSensitive ? '[REDACTED]' : log.details[key];
        });
      }

      return {
        _id: log._id,
        action: log.action,
        panel: resolvedPanel,
        actorEmail: log.actorEmail,
        actorName,
        actorRole,
        target: log.target || 'N/A',
        ipAddress: log.ipAddress || 'Not available',
        userAgent: log.userAgent || 'Not available',
        details: cleanDetails,
        createdAt: log.createdAt
      };
    });

    // 4. Summarize global counts across panels
    const totalActivities = sanitizedLogs.length;
    const superAdminActions = sanitizedLogs.filter((log) => log.panel === 'super_admin').length;
    const adminPanelActions = sanitizedLogs.filter((log) => log.panel === 'admin').length;
    const systemActions = sanitizedLogs.filter((log) => log.panel === 'system').length;

    const oneDayAgo = new Date();
    oneDayAgo.setHours(oneDayAgo.getHours() - 24);
    const recentActivities = sanitizedLogs.filter((log) => new Date(log.createdAt) >= oneDayAgo).length;

    const visibleLogs = requestedPanel !== 'all' && ['super_admin', 'admin', 'system'].includes(requestedPanel)
      ? sanitizedLogs.filter((log) => log.panel === requestedPanel)
      : sanitizedLogs;

    res.json({
      success: true,
      data: {
        logs: visibleLogs,
        summary: {
          totalActivities,
          superAdminActions,
          adminPanelActions,
          systemActions,
          adminActions: superAdminActions,
          merchantActions: adminPanelActions,
          recentActivities
        }
      }
    });
  } catch (error) {
    console.error('Error fetching Audit Logs data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch audit logs data'
    });
  }
};

// Get System Health status, hardware utilization, service checks and recent error logs
exports.getSystemHealthStatus = async (req, res) => {
  try {
    const mongoose = require('mongoose');

    // 1. Hardware utilization metrics
    const processMemory = process.memoryUsage().heapUsed; // bytes
    const processMemoryMB = Math.round(processMemory / 1024 / 1024);

    const totalSystemMemory = os.totalmem();
    const freeSystemMemory = os.freemem();
    const usedSystemMemory = totalSystemMemory - freeSystemMemory;
    const systemMemoryUsagePct = parseFloat(((usedSystemMemory / totalSystemMemory) * 100).toFixed(1));

    // Formatted uptime
    const uptimeSeconds = process.uptime();
    const uptimeHours = Math.floor(uptimeSeconds / 3600);
    const uptimeMinutes = Math.floor((uptimeSeconds % 3600) / 60);
    const uptimeSecs = Math.floor(uptimeSeconds % 60);
    const formattedUptime = `${uptimeHours}h ${uptimeMinutes}m ${uptimeSecs}s`;

    // CPU load average (1 minute)
    const loadAvg = os.loadavg()[0];
    const cpuCoresCount = os.cpus().length;
    const cpuUsagePct = parseFloat(((loadAvg / cpuCoresCount) * 100).toFixed(1));

    // 2. Database & Service status checks
    await runtimeConfig.refreshCache(false);
    const snapshot = await runtimeConfig.getIntegrationsSnapshot();
    const sources = snapshot.sources || {};

    const dbState = mongoose.connection.readyState;
    const dbStatus = dbState === 1 ? 'Operational' : 'Down';

    // WhatsApp / Meta App & merchant connection counts (avoid false DEGRADED when new merchants haven't onboarded yet)
    const merchants = await Admin.find({ role: 'admin' }).select('whatsappConnected');
    const merchantsTotal = merchants.length;
    const merchantsConnected = merchants.filter(m => m.whatsappConnected === true).length;
    const metaAppConfigured = Boolean(runtimeConfig.getSync('meta_app_id') && runtimeConfig.getSync('meta_client_secret'));
    const whatsAppStatus = metaAppConfigured ? 'Operational' : 'Not Available';

    // Gemini, Email/SMTP, and Razorpay configuration status (DB override or .env fallback)
    const geminiConfigured = Boolean(runtimeConfig.getSync('gemini_api_key'));
    const geminiStatus = geminiConfigured ? 'Operational' : 'Not Available';

    const smtpConfigured = Boolean(
      runtimeConfig.getSync('resend_api_key') ||
      (runtimeConfig.getSync('smtp_user') && runtimeConfig.getSync('smtp_pass'))
    );
    const emailSource =
      sources.resend_api_key === 'db' || sources.smtp_pass === 'db'
        ? 'db'
        : sources.resend_api_key === 'env' || sources.smtp_pass === 'env'
        ? 'env'
        : 'unset';

    const razorpayConfigured = Boolean(
      runtimeConfig.getSync('razorpay_key_id') && runtimeConfig.getSync('razorpay_key_secret')
    );
    const razorpaySource =
      sources.razorpay_key_id === 'db' && sources.razorpay_key_secret === 'db'
        ? 'db'
        : sources.razorpay_key_id === 'env' || sources.razorpay_key_secret === 'env'
        ? 'env'
        : 'unset';

    // Shopify & WooCommerce checking based on active integrations
    const integrations = await Integration.find({}).select('platform isActive');
    const shopifyInts = integrations.filter(i => i.platform === 'shopify');
    const wooInts = integrations.filter(i => i.platform === 'woocommerce');

    const hasShopifyIssues = shopifyInts.some(i => !i.isActive);
    const shopifyStatus = shopifyInts.length === 0 ? 'Operational' : (hasShopifyIssues ? 'Degraded' : 'Operational');

    const hasWooIssues = wooInts.some(i => !i.isActive);
    const wooStatus = wooInts.length === 0 ? 'Operational' : (hasWooIssues ? 'Degraded' : 'Operational');

    // 3. Query Recent System Errors (failed webhook responses / WhatsApp delivery errors)
    const errorLogs = await WebhookLog.find({
      $or: [
        { status: 'failed' },
        { whatsappError: { $ne: null } }
      ]
    })
    .sort({ createdAt: -1 })
    .limit(10)
    .select('source eventType status errorMessage whatsappError externalOrderId createdAt');

    const recentErrors = errorLogs.map(log => ({
      _id: log._id,
      source: log.source,
      eventType: log.eventType,
      error: log.errorMessage || log.whatsappError || 'Unknown integration error',
      externalOrderId: log.externalOrderId || 'N/A',
      createdAt: log.createdAt
    }));

    const serviceDetails = [
      {
        key: 'mongodb',
        name: 'MongoDB Database',
        status: dbStatus === 'Operational' ? 'Connected' : 'Down',
        healthy: dbStatus === 'Operational',
        detail: dbStatus === 'Operational' ? 'Primary database reachable' : 'Database connection down',
        source: 'env'
      },
      {
        key: 'gemini',
        name: 'AI / Gemini',
        status: geminiConfigured ? 'Configured' : 'Not configured',
        healthy: geminiConfigured,
        detail: geminiConfigured ? `Model: ${runtimeConfig.getSync('gemini_model', 'gemini-3.5-flash-lite')}` : 'Missing Gemini API key',
        source: sources.gemini_api_key || 'unset',
        settingsTab: 'ai'
      },
      {
        key: 'email',
        name: 'Email / SMTP',
        status: smtpConfigured ? 'Configured' : 'Not configured',
        healthy: smtpConfigured,
        detail: smtpConfigured
          ? (runtimeConfig.getSync('resend_api_key') ? 'Resend API configured' : `${runtimeConfig.getSync('smtp_host', 'smtp')}:${runtimeConfig.getSync('smtp_port', '587')}`)
          : 'Missing SMTP or Resend credentials',
        source: emailSource,
        settingsTab: 'smtp'
      },
      {
        key: 'meta',
        name: 'Meta & WhatsApp',
        status: metaAppConfigured ? 'App Ready' : 'Not configured',
        healthy: metaAppConfigured,
        detail: `${merchantsConnected} of ${merchantsTotal} merchants connected`,
        source: sources.meta_client_secret || 'unset',
        settingsTab: 'meta'
      },
      {
        key: 'razorpay',
        name: 'Razorpay Gateway',
        status: razorpayConfigured ? 'Configured' : 'Not configured',
        healthy: razorpayConfigured,
        detail: razorpayConfigured ? 'Live checkout key pair active' : 'Missing Razorpay key ID or secret',
        source: razorpaySource,
        settingsTab: 'payments'
      }
    ];

    res.json({
      success: true,
      data: {
        system: {
          backendStatus: 'Operational',
          databaseStatus: dbStatus,
          serverStatus: 'Operational',
          memoryUsage: `${processMemoryMB} MB`,
          systemMemory: `${(usedSystemMemory / 1024 / 1024 / 1024).toFixed(2)} GB / ${(totalSystemMemory / 1024 / 1024 / 1024).toFixed(2)} GB (${systemMemoryUsagePct}%)`,
          cpuUsage: `${cpuUsagePct}%`,
          uptime: formattedUptime,
          pid: process.pid
        },
        services: {
          mongodb: dbStatus,
          whatsapp: whatsAppStatus,
          gemini: geminiStatus,
          email: smtpConfigured ? 'Operational' : 'Not Available',
          razorpay: razorpayConfigured ? 'Operational' : 'Not Available',
          shopify: shopifyStatus,
          woocommerce: wooStatus,
          merchantsConnected,
          merchantsTotal,
          shopifyCount: shopifyInts.length,
          wooCount: wooInts.length
        },
        serviceDetails,
        recentErrors
      }
    });
  } catch (error) {
    console.error('Error fetching System Health data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch system health data'
    });
  }
};

// Create a new system announcement
exports.createAnnouncement = async (req, res) => {
  try {
    const { title, content, type, expiresAt, isActive } = req.body;

    const announcement = new Announcement({
      title,
      content,
      type: type || 'info',
      isActive: isActive !== false,
      expiresAt: expiresAt || null,
      createdBy: req.admin._id
    });

    await announcement.save();

    res.status(201).json({
      success: true,
      message: 'Announcement created successfully',
      data: announcement
    });
  } catch (error) {
    console.error('Error creating announcement:', error);
    res.status(500).json({ success: false, error: 'Failed to create announcement', message: error.message });
  }
};

// Fetch all announcements (for Super Admin list view)
exports.getAllAnnouncements = async (req, res) => {
  try {
    const announcements = await Announcement.find()
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      data: announcements
    });
  } catch (error) {
    console.error('Error fetching announcements:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch announcements' });
  }
};

// Toggle announcement status
exports.toggleAnnouncementStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const announcement = await Announcement.findById(id);

    if (!announcement) {
      return res.status(404).json({ success: false, error: 'Announcement not found' });
    }

    announcement.isActive = !announcement.isActive;
    await announcement.save();

    res.json({
      success: true,
      message: `Announcement has been ${announcement.isActive ? 'activated' : 'deactivated'}`,
      data: announcement
    });
  } catch (error) {
    console.error('Error toggling announcement status:', error);
    res.status(500).json({ success: false, error: 'Failed to toggle status' });
  }
};

// Delete announcement
exports.deleteAnnouncement = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await Announcement.findByIdAndDelete(id);

    if (!result) {
      return res.status(404).json({ success: false, error: 'Announcement not found' });
    }

    res.json({
      success: true,
      message: 'Announcement deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting announcement:', error);
    res.status(500).json({ success: false, error: 'Failed to delete announcement' });
  }
};

// Get Feature Flags using GlobalSettings
exports.getFeatureFlags = async (req, res) => {
  try {
    const { FEATURE_FLAGS, PREDEFINED_FLAG_KEYS } = require('../../services/featureFlagService');

    // Explicit security whitelist: fetch only the predefined flags to protect other sensitive settings/secrets
    const settings = await GlobalSettings.find({ key: { $in: PREDEFINED_FLAG_KEYS } });
    const settingsMap = {};
    settings.forEach((s) => {
      settingsMap[s.key] = s;
    });

    const flagsList = FEATURE_FLAGS.map((df) => {
      const dbSetting = settingsMap[df.key];
      const isEnabled = dbSetting && typeof dbSetting.value === 'boolean'
        ? dbSetting.value === true
        : df.defaultEnabled;
      return {
        key: df.key,
        name: df.name,
        description: df.description,
        scope: df.scope,
        isEnabled,
        updatedAt: dbSetting ? dbSetting.updatedAt : null
      };
    });

    const totalFeatures = flagsList.length;
    const enabledCount = flagsList.filter((f) => f.isEnabled).length;
    const disabledCount = totalFeatures - enabledCount;

    res.json({
      success: true,
      data: {
        flags: flagsList,
        summary: {
          totalFeatures,
          enabledCount,
          disabledCount
        }
      }
    });
  } catch (error) {
    console.error('Error fetching feature flags:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch feature flags'
    });
  }
};

// Toggle a Feature Flag value in GlobalSettings
exports.toggleFeatureFlag = async (req, res) => {
  try {
    const { PREDEFINED_FLAG_KEYS, FEATURE_FLAG_MAP } = require('../../services/featureFlagService');
    const { key, isEnabled } = req.body;

    if (!key) {
      return res.status(400).json({ success: false, error: 'Feature key is required' });
    }

    // Security check: Only predefined whitelisted flags can be modified
    if (!PREDEFINED_FLAG_KEYS.includes(key)) {
      return res.status(400).json({
        success: false,
        error: 'Unauthorized key modification. Only predefined feature flags can be toggled.'
      });
    }

    const def = FEATURE_FLAG_MAP.get(key);
    const oldSetting = await GlobalSettings.findOne({ key });
    const oldValue = oldSetting && typeof oldSetting.value === 'boolean'
      ? oldSetting.value === true
      : Boolean(def?.defaultEnabled);
    const newValue = isEnabled === true;

    const updatedSetting = await GlobalSettings.findOneAndUpdate(
      { key },
      { value: newValue },
      { new: true, upsert: true }
    );

    // Save AuditLog log entry with actor details and state transitions
    try {
      const { logAction } = require('../../services/auditLogService');
      await logAction({
        action: 'feature_flag_toggled',
        actor: req.admin,
        target: key,
        details: {
          flag: key,
          oldValue,
          newValue
        },
        req
      });
    } catch (auditErr) {
      console.error('Failed to log feature flag toggle to AuditLog:', auditErr.message);
    }

    res.json({
      success: true,
      data: updatedSetting
    });
  } catch (error) {
    console.error('Error toggling feature flag:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to toggle feature flag'
    });
  }
};

// Get Self-Signup Trial & Preview Policy + live merchant counts
exports.getTrialPolicySettings = async (req, res) => {
  try {
    const { getTrialPolicy, DEFAULT_TRIAL_POLICY } = require('../../services/selfServePreview');
    const [policy, trialMerchantsCount, selfSignupCount, activePaidCount] = await Promise.all([
      getTrialPolicy(),
      Admin.countDocuments({ role: 'admin', subscriptionStatus: 'trial' }),
      Admin.countDocuments({ role: 'admin', selfSignupTrial: true }),
      Admin.countDocuments({ role: 'admin', subscriptionStatus: 'active' })
    ]);

    res.json({
      success: true,
      data: {
        policy,
        defaults: DEFAULT_TRIAL_POLICY,
        stats: {
          trialMerchantsCount,
          selfSignupCount,
          activePaidCount
        }
      }
    });
  } catch (error) {
    console.error('Error fetching trial policy:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch trial policy settings'
    });
  }
};

// Update Self-Signup Trial & Preview Policy
exports.updateTrialPolicySettings = async (req, res) => {
  try {
    const {
      TRIAL_POLICY_KEY,
      sanitizeTrialPolicy,
      invalidateTrialPolicyCache
    } = require('../../services/selfServePreview');

    const policy = sanitizeTrialPolicy(req.body?.policy || req.body || {});
    await GlobalSettings.findOneAndUpdate(
      { key: TRIAL_POLICY_KEY },
      { key: TRIAL_POLICY_KEY, value: policy },
      { new: true, upsert: true }
    );
    invalidateTrialPolicyCache();

    try {
      const { logAction } = require('../../services/auditLogService');
      await logAction({
        action: 'trial_policy_updated',
        actor: req.admin,
        target: TRIAL_POLICY_KEY,
        details: { policy },
        req
      });
    } catch (auditErr) {
      console.error('Failed to log trial policy update:', auditErr.message);
    }

    res.json({
      success: true,
      data: { policy },
      message: 'Trial & preview policy saved successfully.'
    });
  } catch (error) {
    console.error('Error updating trial policy:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to save trial policy settings'
    });
  }
};

// Update merchant allowed pages
exports.updateAllowedPages = async (req, res) => {
  try {
    const { id } = req.params;
    const { allowedPages } = req.body;

    const user = await Admin.findById(id);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    if (Array.isArray(allowedPages)) {
      user.allowedPages = allowedPages;
    } else {
      user.allowedPages = null;
    }

    await user.save();

    res.json({
      success: true,
      message: 'Page permissions updated successfully',
      data: {
        id: user._id,
        allowedPages: user.allowedPages
      }
    });
  } catch (error) {
    console.error('Error updating allowed pages:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update page permissions'
    });
  }
};

// Get detailed diagnostic effective access for a user
exports.getUserEffectiveAccess = async (req, res) => {
  try {
    const { id } = req.params;
    const user = await Admin.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const permissionService = require('../../services/permissionService');
    const PermissionProfile = require('../../models/PermissionProfile');
    const { PERMISSION_PROFILES } = require('../../constants/permissionProfiles');

    // 1. Calculate standard effective access payload
    const effectivePayload = await permissionService.getEffectiveAccessPayload(user);

    // 2. Plan & Base profile details
    const plan = await permissionService.getAdminPricingPlan(user);
    const profileKey = user.customPermissionProfile || plan?.permissionProfile || effectivePayload.data.subscription.planSlug || user.subscriptionPlan || 'default';
    let dbProfile = null;
    try {
      dbProfile = await PermissionProfile.findOne({ key: profileKey, isArchived: { $ne: true } });
    } catch (e) {}

    const staticProfile = PERMISSION_PROFILES[profileKey] || PERMISSION_PROFILES.default;
    const baseProfilePages = dbProfile?.pages || staticProfile?.pages || [];
    const baseProfilePermissions = dbProfile?.permissions || staticProfile?.permissions || [];

    // 3. Plan details
    const { withoutRetiredPages, withoutRetiredPermissions, withoutRetiredPlanSettings } = require('../../constants/retiredCrmConfig');

    // 4. Diagnostics Breakdown
    const diagnostics = {
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        subscriptionPlan: user.subscriptionPlan,
        subscriptionStatus: user.subscriptionStatus,
        monthlyPrice: user.monthlyPrice,
        customDiscount: user.customDiscount || 0,
        billingCycle: user.billingCycle || 'monthly',
        subscriptionStartDate: user.subscriptionStartDate,
        subscriptionEndDate: user.subscriptionEndDate
      },
      plan: plan ? {
        _id: plan._id,
        name: plan.name,
        displayName: plan.displayName,
        category: plan.category,
        permissionProfile: plan.permissionProfile,
        allowedPages: withoutRetiredPages(plan.allowedPages),
        features: withoutRetiredPlanSettings({ features: plan.features?.toObject?.() || plan.features || {} }).features,
        usageLimits: withoutRetiredPlanSettings({ usageLimits: plan.usageLimits?.toObject?.() || plan.usageLimits || {} }).usageLimits
      } : null,
      baseProfile: {
        key: profileKey,
        name: dbProfile?.name || profileKey,
        isCustomProfile: Boolean(user.customPermissionProfile),
        pages: withoutRetiredPages(baseProfilePages),
        permissions: withoutRetiredPermissions(baseProfilePermissions)
      },
      overrides: {
        allowedPages: withoutRetiredPages(user.allowedPages),
        allowedPermissions: withoutRetiredPermissions(user.allowedPermissions),
        deniedPages: withoutRetiredPages(user.deniedPages),
        deniedPermissions: withoutRetiredPermissions(user.deniedPermissions),
        customPermissionProfile: user.customPermissionProfile || null,
        hasOverrides: Boolean(
          (user.allowedPages && user.allowedPages.length > 0) ||
          (user.allowedPermissions && user.allowedPermissions.length > 0) ||
          (user.deniedPages && user.deniedPages.length > 0) ||
          (user.deniedPermissions && user.deniedPermissions.length > 0) ||
          user.customPermissionProfile
        )
      },
      effectiveAccess: effectivePayload.data,
      integrations: {
        whatsappConnected: Boolean(user.whatsappConnected)
      }
    };

    res.json({
      success: true,
      data: diagnostics
    });
  } catch (error) {
    console.error('Error fetching user effective access diagnostics:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch user effective access diagnostics'
    });
  }
};

// Update user effective access overrides and custom permissions
exports.updateUserEffectiveAccess = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      allowedPages,
      allowedPermissions,
      deniedPages,
      deniedPermissions,
      customPermissionProfile,
      resetToPlanDefaults,
      revokeActiveSessions
    } = req.body;

    const user = await Admin.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const auditLogService = require('../../services/auditLogService');
    const previousState = {
      allowedPages: user.allowedPages,
      allowedPermissions: user.allowedPermissions,
      deniedPages: user.deniedPages,
      deniedPermissions: user.deniedPermissions,
      customPermissionProfile: user.customPermissionProfile
    };

    if (resetToPlanDefaults) {
      user.allowedPages = undefined;
      user.allowedPermissions = undefined;
      user.deniedPages = undefined;
      user.deniedPermissions = undefined;
      user.customPermissionProfile = undefined;
    } else {
      if (allowedPages !== undefined) user.allowedPages = Array.isArray(allowedPages) ? allowedPages : undefined;
      if (allowedPermissions !== undefined) user.allowedPermissions = Array.isArray(allowedPermissions) ? allowedPermissions : undefined;
      if (deniedPages !== undefined) user.deniedPages = Array.isArray(deniedPages) ? deniedPages : undefined;
      if (deniedPermissions !== undefined) user.deniedPermissions = Array.isArray(deniedPermissions) ? deniedPermissions : undefined;
      if (customPermissionProfile !== undefined) user.customPermissionProfile = customPermissionProfile || undefined;
    }

    if (revokeActiveSessions) {
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }

    await user.save();

    await auditLogService.logAction({
      action: 'user_effective_access_updated',
      actor: req.admin || { email: 'super_admin' },
      target: user.email,
      details: {
        userId: user._id,
        email: user.email,
        resetToPlanDefaults: Boolean(resetToPlanDefaults),
        previousState,
        newState: {
          allowedPages: user.allowedPages,
          allowedPermissions: user.allowedPermissions,
          deniedPages: user.deniedPages,
          deniedPermissions: user.deniedPermissions,
          customPermissionProfile: user.customPermissionProfile
        }
      },
      req
    });

    // Real-time broadcast
    const io = req.io || req.app?.get('io') || global.io;
    if (io) {
      io.to(`merchant:${user._id.toString()}`).emit('effective_access_updated', {
        userId: user._id.toString(),
        resetToPlanDefaults: Boolean(resetToPlanDefaults)
      });
      if (revokeActiveSessions) {
        io.to(`merchant:${user._id.toString()}`).emit('session_revoked', {
          userId: user._id.toString(),
          reason: 'Access permissions were modified by administrator. Please log in again.'
        });
      }
    }

    const permissionService = require('../../services/permissionService');
    const effectivePayload = await permissionService.getEffectiveAccessPayload(user);

    res.json({
      success: true,
      message: resetToPlanDefaults ? 'Overrides reset to plan defaults successfully' : 'Effective access overrides updated successfully',
      data: effectivePayload.data
    });
  } catch (error) {
    console.error('Error updating user effective access:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update user effective access'
    });
  }
};

// Force revoke active sessions for a user
exports.revokeUserSessions = async (req, res) => {
  try {
    const { id } = req.params;
    const user = await Admin.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const auditLogService = require('../../services/auditLogService');
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await auditLogService.logAction({
      action: 'user_sessions_revoked',
      actor: req.admin || { email: 'super_admin' },
      target: user.email,
      details: { userId: user._id, email: user.email },
      req
    });

    const io = req.io || req.app?.get('io') || global.io;
    if (io) {
      io.to(`merchant:${user._id.toString()}`).emit('session_revoked', {
        userId: user._id.toString(),
        reason: 'Session revoked by administrator'
      });
    }

    res.json({
      success: true,
      message: `Active sessions for ${user.email} have been revoked.`
    });
  } catch (error) {
    console.error('Error revoking user sessions:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to revoke user sessions'
    });
  }
};
