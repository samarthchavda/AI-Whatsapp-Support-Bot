const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const Admin = require('../models/Admin');

const ACCESS_TOKEN_EXPIRES_IN = '15m';
const REFRESH_TOKEN_EXPIRES_IN = '30d';

const getAccessTokenSecret = () => {
  if (!process.env.JWT_ACCESS_SECRET) {
    throw new Error('JWT_ACCESS_SECRET environment variable is missing');
  }
  return process.env.JWT_ACCESS_SECRET;
};

const getRefreshTokenSecret = () => {
  if (!process.env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_REFRESH_SECRET environment variable is missing');
  }
  return process.env.JWT_REFRESH_SECRET;
};

const generateAccessToken = (adminId, extraPayload = {}) => jwt.sign(
  { id: adminId, ...extraPayload, tokenType: 'access' },
  getAccessTokenSecret(),
  { expiresIn: ACCESS_TOKEN_EXPIRES_IN }
);

const generateRefreshToken = (adminId, extraPayload = {}) => jwt.sign(
  { id: adminId, ...extraPayload, tokenType: 'refresh' },
  getRefreshTokenSecret(),
  { expiresIn: REFRESH_TOKEN_EXPIRES_IN }
);

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const verifyRefreshToken = (token) => {
  const decoded = jwt.verify(token, getRefreshTokenSecret());
  if (decoded.tokenType !== 'refresh') {
    throw new jwt.JsonWebTokenError('Invalid token type for refresh token');
  }
  return decoded;
};

const extractBearerToken = (authorizationHeader) => {
  if (!authorizationHeader) {
    return null;
  }

  const [scheme, token] = authorizationHeader.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return null;
  }

  return token;
};

const IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000; // 2 hours idle timeout for admin dashboard

// Verify JWT token middleware
const verifyToken = async (req, res, next) => {
  try {
    const token = extractBearerToken(req.headers.authorization);

    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'No access token provided',
        message: 'Authentication required'
      });
    }

    const decoded = jwt.verify(token, getAccessTokenSecret());

    if (decoded.tokenType !== 'access') {
      return res.status(401).json({
        success: false,
        error: 'Invalid token type',
        message: 'Access token required'
      });
    }

    const admin = await Admin.findById(decoded.id).select('-password');

    if (!admin) {
      return res.status(401).json({
        success: false,
        error: 'Invalid token',
        message: 'Admin not found'
      });
    }

    if (!admin.isActive) {
      return res.status(403).json({
        success: false,
        error: 'Account disabled',
        message: 'Your account has been disabled'
      });
    }

    // Session validation (Idle timeout, Absolute session lifetime, Session Revocation)
    if (decoded.sessionId && Array.isArray(admin.refreshTokens)) {
      const sessionIndex = admin.refreshTokens.findIndex(s => s.sessionId === decoded.sessionId);
      if (sessionIndex === -1) {
        return res.status(401).json({
          success: false,
          error: 'Token expired',
          message: 'Session revoked or invalidated. Please login again'
        });
      }

      const session = admin.refreshTokens[sessionIndex];
      const now = Date.now();

      // Absolute lifetime check
      if (session.expiresAt && new Date(session.expiresAt).getTime() <= now) {
        admin.refreshTokens.splice(sessionIndex, 1);
        await admin.save().catch(() => {});
        return res.status(401).json({
          success: false,
          error: 'Token expired',
          message: 'Maximum session lifetime reached. Please login again'
        });
      }

      // Idle timeout check
      if (session.lastActivity && (now - new Date(session.lastActivity).getTime() > IDLE_TIMEOUT_MS)) {
        admin.refreshTokens.splice(sessionIndex, 1);
        await admin.save().catch(() => {});
        return res.status(401).json({
          success: false,
          error: 'Token expired',
          message: 'Session expired due to inactivity. Please login again'
        });
      }

      // Update last activity time (throttled to avoid excessive DB writes)
      if (!session.lastActivity || (now - new Date(session.lastActivity).getTime() > 60000)) {
        session.lastActivity = new Date();
        admin.save().catch(() => {});
      }
    }

    // Attach admin to request
    req.admin = admin;
    const { isSelfServePreview, previewWriteAllowed, getTrialPolicy } = require('../services/selfServePreview');
    if (isSelfServePreview(admin)) {
      const policy = await getTrialPolicy();
      if (!previewWriteAllowed(req.method, (req.originalUrl || req.path || '').split('?')[0], policy)) {
        return res.status(403).json({
          success: false,
          code: 'PREVIEW_READ_ONLY',
          error: 'This page is view-only during your free preview. Activate a plan in Billing to use this feature.'
        });
      }
    }
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        error: 'Invalid token',
        message: 'Token is invalid'
      });
    }

    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        error: 'Token expired',
        message: 'Your session has expired. Please login again'
      });
    }

    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
};

// Middleware to enforce subscription feature entitlement
const requireFeature = (featureName) => {
  return (req, res, next) => {
    if (!req.admin) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    // Super Admin accounts bypass all subscription feature restrictions
    if (req.admin.role === 'super_admin') {
      return next();
    }
    if (req.method === 'GET' && require('../services/selfServePreview').isSelfServePreview(req.admin)) return next();

    // Broadcasting is unlocked platform-wide for all admin accounts
    if (featureName === 'broadcastingAccess') {
      return next();
    }

    const subscriptionService = require('../services/subscriptionService');
    const statusCheck = subscriptionService.validateSubscriptionStatus(req.admin);
    if (!statusCheck.valid) {
      return res.status(403).json({
        success: false,
        error: statusCheck.reason
      });
    }

    const isAllowed = subscriptionService.isFeatureAllowed(req.admin.subscriptionPlan, featureName);
    if (!isAllowed) {
      const planName = subscriptionService.normalizePlanName(req.admin.subscriptionPlan);
      const displayPlan = planName.charAt(0).toUpperCase() + planName.slice(1);
      
      // Name the cheapest public plan that has the feature (Growth, then Premium).
      let requiredPlan = 'a higher';
      if (subscriptionService.isFeatureAllowed('growth', featureName)) requiredPlan = 'Growth';
      else if (subscriptionService.isFeatureAllowed('premium', featureName)) requiredPlan = 'Premium';

      return res.status(403).json({
        success: false,
        error: `The requested feature (${featureName}) is not included in your ${displayPlan} plan. Please upgrade to the ${requiredPlan} plan to unlock access.`
      });
    }

    next();
  };
};

// Optional auth - doesn't fail if no token
const optionalAuth = async (req, res, next) => {
  try {
    const token = extractBearerToken(req.headers.authorization);

    if (token) {
      const decoded = jwt.verify(token, getAccessTokenSecret());
      if (decoded.tokenType === 'access') {
        const admin = await Admin.findById(decoded.id).select('-password');
        
        if (admin && admin.isActive) {
          req.admin = admin;
        }
      }
    }
  } catch (error) {
    // Silently fail for optional auth
  }
  
  next();
};

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  hashToken,
  verifyRefreshToken,
  verifyToken,
  requireFeature,
  optionalAuth
};
