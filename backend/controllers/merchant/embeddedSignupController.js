const axios = require('axios');
const Admin = require('../../models/Admin');
const runtimeConfig = require('../../services/runtimeConfigService');

// Helper to mask secrets in logs
const maskSecret = (secret) => {
  if (!secret) return 'N/A';
  if (secret.length <= 8) return '••••••••';
  return `${secret.substring(0, 6)}...${secret.substring(secret.length - 4)}`;
};

exports.handleEmbeddedSignup = async (req, res) => {
  try {
    const { code, redirectUri } = req.body;

    if (!code) {
      return res.status(400).json({
        success: false,
        error: 'Authorization code is required'
      });
    }

    const [appId, appSecret] = await Promise.all([
      runtimeConfig.get('meta_app_id', '2242808243238982'),
      runtimeConfig.get('meta_client_secret')
    ]);

    if (!appSecret) {
      console.error('❌ Meta Client Secret is missing (check Super Admin Meta & Webhooks settings or META_CLIENT_SECRET in .env).');
      return res.status(500).json({
        success: false,
        error: 'Meta Client Secret is not configured in Super Admin settings or backend environment variables (.env)'
      });
    }

    console.log(`🔑 Exchanging auth code for access token for App ID: ${appId} (code: ${maskSecret(code)})`);

    // 1. Exchange authorization code for access token
    // The Meta JS SDK always uses the domain's root origin with a trailing slash (e.g. "https://kwickbot.in/") as the dialog redirect_uri.
    let finalRedirectUri = 'https://kwickbot.in/';
    try {
      // Prioritize referer header over origin to get the exact active page URL path
      const rawUri = redirectUri || req.headers.referer || req.headers.origin || 'https://kwickbot.in';
      const urlObj = new URL(rawUri);
      finalRedirectUri = `${urlObj.origin}/`;
    } catch (urlErr) {
      console.warn('⚠️ URL parsing failed for redirectUri, falling back to origin header:', urlErr.message);
      const origin = req.headers.origin || 'https://kwickbot.in';
      finalRedirectUri = origin.endsWith('/') ? origin : `${origin}/`;
    }

    console.log(`📡 Using initial exchange redirect_uri: ${finalRedirectUri}`);
    
    let tokenResponse;
    try {
      tokenResponse = await axios.get('https://graph.facebook.com/v25.0/oauth/access_token', {
        params: {
          client_id: appId,
          client_secret: appSecret,
          code: code,
          redirect_uri: finalRedirectUri
        }
      });
    } catch (err) {
      const isRedirectUriError = err.response?.data?.error?.error_subcode === 36008 || err.response?.data?.error?.code === 100 || err.response?.data?.error?.code === 191;
      if (isRedirectUriError) {
        // Swap domain format (add/remove www) and try alternate root URL
        let alternateUri;
        if (finalRedirectUri.includes('https://www.')) {
          alternateUri = finalRedirectUri.replace('https://www.', 'https://');
        } else {
          alternateUri = finalRedirectUri.replace('https://', 'https://www.');
        }
        
        console.log(`🔄 Meta redirect URI mismatch (36008). Retrying with alternate redirect_uri: ${alternateUri}`);
        try {
          tokenResponse = await axios.get('https://graph.facebook.com/v25.0/oauth/access_token', {
            params: {
              client_id: appId,
              client_secret: appSecret,
              code: code,
              redirect_uri: alternateUri
            }
          });
        } catch (altErr) {
          const isAltRedirectUriError = altErr.response?.data?.error?.error_subcode === 36008 || altErr.response?.data?.error?.code === 100 || altErr.response?.data?.error?.code === 191;
          if (isAltRedirectUriError) {
            // Try with an empty string redirect_uri (standard fallback for JS SDK)
            console.log(`🔄 Alternate root URL failed. Retrying with empty string redirect_uri...`);
            try {
              tokenResponse = await axios.get('https://graph.facebook.com/v25.0/oauth/access_token', {
                params: {
                  client_id: appId,
                  client_secret: appSecret,
                  code: code,
                  redirect_uri: ""
                }
              });
            } catch (emptyErr) {
              const isEmptyRedirectUriError = emptyErr.response?.data?.error?.error_subcode === 36008 || emptyErr.response?.data?.error?.code === 100 || emptyErr.response?.data?.error?.code === 191;
              if (isEmptyRedirectUriError) {
                // Try omitting redirect_uri completely
                console.log(`🔄 Empty string redirect_uri failed. Retrying with omitted redirect_uri parameter...`);
                try {
                  tokenResponse = await axios.get('https://graph.facebook.com/v25.0/oauth/access_token', {
                    params: {
                      client_id: appId,
                      client_secret: appSecret,
                      code: code
                    }
                  });
                } catch (omitErr) {
                  const isOmitRedirectUriError = omitErr.response?.data?.error?.error_subcode === 36008 || omitErr.response?.data?.error?.code === 100 || omitErr.response?.data?.error?.code === 191;
                  if (isOmitRedirectUriError) {
                    // Final fallback: try using the original full page URL path
                    const fullUriFallback = redirectUri || req.headers.referer || 'https://kwickbot.in/dashboard/whatsapp-connect';
                    console.log(`🔄 Omitted redirect_uri failed. Retrying with full page URL fallback redirect_uri: ${fullUriFallback}`);
                    tokenResponse = await axios.get('https://graph.facebook.com/v25.0/oauth/access_token', {
                      params: {
                        client_id: appId,
                        client_secret: appSecret,
                        code: code,
                        redirect_uri: fullUriFallback
                      }
                    });
                  } else {
                    throw omitErr;
                  }
                }
              } else {
                throw emptyErr;
              }
            }
          } else {
            throw altErr;
          }
        }
      } else {
        throw err;
      }
    }

    let accessToken = tokenResponse.data.access_token;
    if (!accessToken) {
      throw new Error('No access token returned from Meta');
    }

    // Exchange short-lived token for Long-Lived Meta Access Token (60-day / perpetual)
    try {
      console.log('🔄 Exchanging short-lived token for Long-Lived Meta Access Token...');
      const longLivedRes = await axios.get('https://graph.facebook.com/v25.0/oauth/access_token', {
        params: {
          grant_type: 'fb_exchange_token',
          client_id: appId,
          client_secret: appSecret,
          fb_exchange_token: accessToken
        }
      });
      if (longLivedRes.data && longLivedRes.data.access_token) {
        accessToken = longLivedRes.data.access_token;
        console.log(`✅ Long-Lived Access Token obtained: ${maskSecret(accessToken)}`);
      }
    } catch (longLivedErr) {
      console.warn('⚠️ Long-lived token exchange notice (using initial token):', longLivedErr.response?.data || longLivedErr.message);
    }

    console.log(`✅ Access Token active: ${maskSecret(accessToken)}. Fetching WABA details...`);

    // 2. Retrieve WhatsApp Business Account (WABA) details
    let targetWabaId = req.body.wabaId || null;
    let targetPhoneNumberId = req.body.phoneNumberId || null;
    let wabaName = 'WhatsApp Business Account';
    let businessId = null;

    // Strategy A: Inspect debug_token to extract target_ids from granular_scopes
    if (!targetWabaId) {
      try {
        console.log(`🤖 Inspecting access token via debug_token for WABA target IDs...`);
        const debugResponse = await axios.get('https://graph.facebook.com/v25.0/debug_token', {
          params: {
            input_token: accessToken,
            access_token: `${appId}|${appSecret}`
          }
        });

        const granularScopes = debugResponse.data?.data?.granular_scopes || [];
        for (const scopeObj of granularScopes) {
          if (scopeObj.scope === 'whatsapp_business_management' || scopeObj.scope === 'whatsapp_business_messaging') {
            if (scopeObj.target_ids && scopeObj.target_ids.length > 0) {
              targetWabaId = scopeObj.target_ids[0];
              console.log(`✅ Extracted WABA ID from debug_token granular_scopes: ${targetWabaId}`);
              break;
            }
          }
        }
      } catch (debugErr) {
        console.warn(`⚠️ debug_token inspection failed: ${debugErr.message}`);
      }
    }

    // Strategy B: Fallback to direct /me/whatsapp_business_accounts or /me/businesses if still not found
    if (!targetWabaId) {
      try {
        console.log(`🤖 Attempting to fetch WABAs directly via /me/whatsapp_business_accounts...`);
        const wabaResponse = await axios.get('https://graph.facebook.com/v25.0/me/whatsapp_business_accounts', {
          params: { access_token: accessToken }
        });
        const list = wabaResponse.data?.data || [];
        if (list.length > 0) {
          targetWabaId = list[0].id;
          wabaName = list[0].name || wabaName;
          businessId = list[0].owner_business_info?.id || null;
        }
      } catch (directErr) {
        console.warn(`⚠️ Direct WABA fetch failed: ${directErr.message}. Trying fallback /me/businesses...`);
        try {
          const businessesResponse = await axios.get('https://graph.facebook.com/v25.0/me/businesses', {
            params: { access_token: accessToken }
          });
          const businessList = businessesResponse.data?.data || [];
          for (const biz of businessList) {
            try {
              const bizWabaResponse = await axios.get(`https://graph.facebook.com/v25.0/${biz.id}/owned_whatsapp_business_accounts`, {
                params: { access_token: accessToken }
              });
              const bizWabas = bizWabaResponse.data?.data || [];
              if (bizWabas.length > 0) {
                targetWabaId = bizWabas[0].id;
                wabaName = bizWabas[0].name || wabaName;
                businessId = biz.id;
                break;
              }
            } catch (bErr) {
              // ignore
            }
          }
        } catch (fErr) {
          console.error(`❌ Fallback business fetch failed: ${fErr.message}`);
        }
      }
    }

    if (!targetWabaId) {
      return res.status(400).json({
        success: false,
        error: 'Could not determine WhatsApp Business Account ID from Meta. Please ensure you have selected a WABA during signup.'
      });
    }

    // Fetch WABA details directly using targetWabaId
    try {
      const wabaInfoResponse = await axios.get(`https://graph.facebook.com/v25.0/${targetWabaId}`, {
        params: { access_token: accessToken }
      });
      wabaName = wabaInfoResponse.data?.name || wabaName;
      businessId = wabaInfoResponse.data?.owner_business_info?.id || businessId;
    } catch (infoErr) {
      console.warn(`⚠️ Could not fetch WABA name details for ${targetWabaId}: ${infoErr.message}`);
    }

    console.log(`✅ Using WABA: ${wabaName} (${targetWabaId}). Fetching phone numbers...`);

    // 3. Retrieve Phone Numbers associated with the target WABA
    const phoneResponse = await axios.get(`https://graph.facebook.com/v25.0/${targetWabaId}/phone_numbers`, {
      params: { access_token: accessToken }
    });

    const phoneList = phoneResponse.data?.data || [];
    if (phoneList.length === 0) {
      return res.status(400).json({
        success: false,
        error: `Found WhatsApp Business Account (${targetWabaId}) but no registered phone numbers were returned by Meta.`
      });
    }

    const admin = await Admin.findById(req.admin._id);
    if (!admin) {
      return res.status(404).json({ success: false, error: 'Merchant admin user not found' });
    }

    const { getWhatsappConnectionLimit, getActiveWhatsappPhoneIds, selectWhatsappPhone } = require('../../services/whatsappConnectionLimit');
    const phoneInfo = selectWhatsappPhone(phoneList, targetPhoneNumberId, admin);
    if (!phoneInfo) {
      return res.status(400).json({
        success: false,
        error: 'The selected WhatsApp phone number was not found in the Meta Business account. Please choose that number again.'
      });
    }
    const phoneNumberId = phoneInfo.id;
    const displayPhoneNumber = phoneInfo.display_phone_number || '';
    const verifiedName = phoneInfo.verified_name || '';

    console.log(`✅ Found Phone Number: ${displayPhoneNumber} (ID: ${phoneNumberId})`);

    // 4. Save credentials securely to the Admin profile with plan connection limit check
    const isSuperAdmin = admin.role === 'super_admin';
    const maxConnections = getWhatsappConnectionLimit(admin);
    const activeConns = (admin.whatsappConnections || []).filter(c => c.isActive !== false);
    const activePhoneIds = getActiveWhatsappPhoneIds(admin);
    const existingConn = activePhoneIds.has(String(phoneNumberId));

    if (isSuperAdmin && !existingConn && (admin.whatsappConnected || activeConns.length >= 1)) {
      return res.status(400).json({
        success: false,
        error: 'Super Admin is allowed exactly ONE WhatsApp connection. Please disconnect your active WhatsApp connection before connecting a new phone number.'
      });
    }

    if (!isSuperAdmin && !existingConn && maxConnections !== -1 && activePhoneIds.size >= maxConnections) {
      const planName = require('../../services/subscriptionService').normalizePlanName(admin.subscriptionPlan);
      const displayPlan = planName.charAt(0).toUpperCase() + planName.slice(1);
      return res.status(403).json({
        success: false,
        error: `Your ${displayPlan} plan allows a maximum of ${maxConnections} active WhatsApp connection(s). Please upgrade your subscription to connect additional numbers.`
      });
    }

    // Preserve accounts created before the multi-number list was introduced.
    // The root fields are overwritten below with the newly selected primary number.
    admin.whatsappConnections = admin.whatsappConnections || [];
    const legacyPhoneId = admin.whatsappPhoneNumberId;
    if (admin.whatsappConnected && legacyPhoneId && !admin.whatsappConnections.some(c => String(c.phoneNumberId) === String(legacyPhoneId))) {
      admin.whatsappConnections.push({
        phoneNumberId: legacyPhoneId,
        accessToken: admin.whatsappAccessToken,
        businessAccountId: admin.whatsappBusinessAccountId,
        displayPhoneNumber: admin.whatsappDisplayPhoneNumber,
        businessName: admin.whatsappBusinessName,
        isActive: true,
        connectedAt: admin.whatsappConnectedAt || new Date()
      });
    }

    admin.whatsappAccessToken = accessToken;
    admin.whatsappPhoneNumberId = phoneNumberId;
    admin.whatsappBusinessAccountId = targetWabaId;
    admin.whatsappBusinessId = businessId;
    admin.whatsappAppId = appId;
    admin.whatsappDisplayPhoneNumber = displayPhoneNumber;
    admin.whatsappBusinessName = verifiedName || wabaName;
    admin.whatsappStatus = 'connected';
    admin.whatsappConnected = true;
    admin.whatsappConnectedAt = new Date();

    const existingIdx = admin.whatsappConnections.findIndex(c => c.phoneNumberId === phoneNumberId);
    if (existingIdx >= 0) {
      admin.whatsappConnections[existingIdx] = {
        phoneNumberId,
        accessToken,
        businessAccountId: targetWabaId,
        displayPhoneNumber,
        businessName: verifiedName || wabaName,
        isActive: true,
        connectedAt: new Date()
      };
    } else {
      admin.whatsappConnections.push({
        phoneNumberId,
        accessToken,
        businessAccountId: targetWabaId,
        displayPhoneNumber,
        businessName: verifiedName || wabaName,
        isActive: true,
        connectedAt: new Date()
      });
    }

    await admin.save();
    console.log(`🔒 Securely stored encrypted WhatsApp credentials for Admin ID: ${admin._id}`);

    if (isSuperAdmin) {
      try {
        const GlobalSettings = require('../../models/GlobalSettings');
        await GlobalSettings.findOneAndUpdate(
          { key: 'whatsapp_access_token' },
          { value: accessToken },
          { upsert: true, new: true }
        );
        await GlobalSettings.findOneAndUpdate(
          { key: 'whatsapp_phone_number_id' },
          { value: phoneNumberId },
          { upsert: true, new: true }
        );
        await GlobalSettings.findOneAndUpdate(
          { key: 'whatsapp_business_account_id' },
          { value: targetWabaId },
          { upsert: true, new: true }
        );
        console.log('✅ Synchronized GlobalSettings with Super Admin Meta credentials');
      } catch (gsErr) {
        console.error('Error syncing GlobalSettings for Super Admin:', gsErr.message);
      }
    }

    // 4.5 Check Coexistence status (is_on_biz_app)
    let isCoexistence = Boolean(req.body.isCoexistence);
    try {
      console.log(`🔍 Checking Coexistence status for Phone Number ID: ${phoneNumberId}...`);
      const statusRes = await axios.get(
        `https://graph.facebook.com/v25.0/${phoneNumberId}`,
        {
          params: { fields: 'is_on_biz_app,platform_type' },
          headers: { Authorization: `Bearer ${accessToken}` }
        }
      );
      if (statusRes.data?.is_on_biz_app === true) {
        isCoexistence = true;
        console.log(`📱 [Coexistence] Phone Number ID ${phoneNumberId} is active on WhatsApp Business App!`);
      }
    } catch (checkErr) {
      console.warn('⚠️ Error checking phone coexistence status (non-blocking):', checkErr.message);
    }

    // 5. Automatically register phone number with Meta Cloud API if needed (SKIP if Coexistence)
    if (isCoexistence) {
      console.log(`ℹ️ [Coexistence] Skipping phone number registration step as number is already registered on WhatsApp Business App.`);
    } else {
      try {
        console.log(`⚙️ Registering Phone Number ID ${phoneNumberId} with Meta Cloud Messaging Server...`);
        await axios.post(
          `https://graph.facebook.com/v25.0/${phoneNumberId}/register`,
          { messaging_product: 'whatsapp', pin: '123456' },
          { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' } }
        );
        console.log('✅ Meta Phone Number Registration completed!');
      } catch (regErr) {
        console.warn('⚠️ Meta Phone Number Registration notice (non-blocking):', regErr.response?.data || regErr.message);
      }
    }

    // 6. Automatically register/subscribe webhook apps to the WABA
    try {
      console.log(`🔗 Subscribing Kwickbot Webhook app to WABA ID: ${targetWabaId}`);
      await axios.post(
        `https://graph.facebook.com/v25.0/${targetWabaId}/subscribed_apps`,
        {},
        {
          params: {
            access_token: accessToken
          }
        }
      );
      console.log('✅ Webhook subscription registered successfully!');
    } catch (subErr) {
      console.error('⚠️ Webhook subscription warning (non-blocking):', subErr.response?.data || subErr.message);
    }

    // 7. Coexistence can sync the Business App address book for active Growth merchants.
    if (isCoexistence) {
      const { canUseGrowthContactSync } = require('../../services/growthContactSync');
      if (canUseGrowthContactSync(admin)) try {
        console.log(`🔄 Triggering Coexistence SMB App Data sync for Phone Number ID: ${phoneNumberId}...`);
        const contactSyncRes = await axios.post(
          `https://graph.facebook.com/v25.0/${phoneNumberId}/smb_app_data`,
          { messaging_product: 'whatsapp', sync_type: 'smb_app_state_sync' },
          { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' } }
        );
        console.log('✅ Coexistence contacts sync initiated, request_id:', contactSyncRes.data?.request_id);
      } catch (syncErr) {
        console.warn('⚠️ Coexistence contact sync notice (non-blocking):', syncErr.response?.data || syncErr.message);
      }
      try {
        const historySyncRes = await axios.post(
          `https://graph.facebook.com/v25.0/${phoneNumberId}/smb_app_data`,
          { messaging_product: 'whatsapp', sync_type: 'history' },
          { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' } }
        );
        console.log('✅ Coexistence history sync initiated, request_id:', historySyncRes.data?.request_id);
      } catch (syncErr) {
        console.warn('⚠️ Coexistence history sync notice (non-blocking):', syncErr.response?.data || syncErr.message);
      }
    }

    // Auto-provision standard e-commerce WhatsApp templates if merchant has an active store
    try {
      const { provisionEcommerceTemplates } = require('../../services/ecommerceTemplateService');
      provisionEcommerceTemplates(admin._id).catch(provErr => {
        console.warn('Background e-commerce template auto-provisioning notice:', provErr.message);
      });
    } catch (provErr) {
      console.warn('Failed to trigger e-commerce template auto-provisioning on embedded signup:', provErr.message);
    }

    res.json({
      success: true,
      message: isCoexistence
        ? 'WhatsApp Business App (Coexistence) connected successfully via Embedded Signup!'
        : 'WhatsApp Business API connected successfully via Embedded Signup!',
      data: {
        displayName: verifiedName || wabaName,
        phoneNumber: displayPhoneNumber,
        wabaId: targetWabaId,
        phoneNumberId,
        businessId,
        isCoexistence
      }
    });

  } catch (error) {
    console.error('❌ Error during Meta Embedded Signup exchange:', error.response?.data || error.message);
    res.status(500).json({
      success: false,
      error: error.response?.data?.error?.message || error.message || 'Failed to exchange credentials with Meta'
    });
  }
};
