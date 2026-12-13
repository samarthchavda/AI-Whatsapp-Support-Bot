const axios = require('axios');
const { decryptCredential, encryptCredential } = require('../utils/cryptoUtil');

const tokenCache = new Map();
const apiVersion = () => process.env.SHOPIFY_API_VERSION || '2026-10';

function shopifyError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function getShopifyDomain(storeUrl) {
  const value = String(storeUrl || '').trim();
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error();
    const adminStore = url.hostname === 'admin.shopify.com' && url.pathname.match(/^\/store\/([a-z\d][a-z\d-]*)(?:\/|$)/i);
    const domain = adminStore ? `${adminStore[1].toLowerCase()}.myshopify.com` : url.hostname;
    if (/^[a-z\d](?:[a-z\d-]*[a-z\d])?\.myshopify\.com$/.test(domain)) return domain;
  } catch (_) {
    // Only canonical Shopify domains receive store credentials.
  }
  throw shopifyError('Enter the HTTPS *.myshopify.com address for this Shopify store.');
}

async function exchangeClientCredentials(domain, { clientId, clientSecret }) {
  try {
    const { data } = await axios.post(`https://${domain}/admin/oauth/access_token`, new URLSearchParams({
      grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret
    }).toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, maxRedirects: 0, timeout: 12000 });
    if (!data?.access_token || !(Number(data.expires_in) > 0)) throw shopifyError('Shopify did not return a usable access token.', 502);
    return { value: data.access_token, expiresAt: Date.now() + Number(data.expires_in) * 1000 };
  } catch (error) {
    if (error.response?.status >= 400 && error.response.status < 500 && error.response.status !== 429) {
      throw shopifyError('Shopify rejected these app credentials. Verify the Client ID and secret and install the app in the same Shopify organization.', 422);
    }
    throw shopifyError('Shopify could not issue an access token. Try again shortly.', 502);
  }
}

async function getShopifyAccessToken(integration, domain = getShopifyDomain(integration.storeUrl)) {
  if (!integration.shopifyClientCredentials) {
    if (!integration.apiKey) throw shopifyError('Update your Shopify credentials in Store connection.');
    return integration.apiKey;
  }

  const cacheKey = `${domain}:${integration.shopifyClientCredentials}`;
  const cached = tokenCache.get(cacheKey);
  if (cached?.pending) return (await cached.pending).value;
  if (cached?.expiresAt > Date.now() + 60000) return cached.value;

  const pending = exchangeClientCredentials(domain, decryptCredential(integration.shopifyClientCredentials));
  if (tokenCache.size >= 200) tokenCache.delete(tokenCache.keys().next().value);
  tokenCache.set(cacheKey, { pending });
  try {
    const token = await pending;
    tokenCache.set(cacheKey, token);
    return token.value;
  } catch (error) {
    tokenCache.delete(cacheKey);
    throw error;
  }
}

async function shopifyGraphql(integration, query, variables = {}) {
  const domain = getShopifyDomain(integration.storeUrl);
  const token = await getShopifyAccessToken(integration, domain);
  let response;
  try {
    response = await axios.post(`https://${domain}/admin/api/${apiVersion()}/graphql.json`, { query, variables }, {
      headers: { 'X-Shopify-Access-Token': token }, maxRedirects: 0, timeout: 20000
    });
  } catch (error) {
    const status = error.response?.status;
    if (status === 401) throw shopifyError('Shopify access has expired or been revoked. Update your credentials in Store connection and retry.', 422);
    if (status === 403) throw shopifyError('Shopify denied catalog access. Give the installed app permission to read products, then retry.', 422);
    throw shopifyError(status === 429 ? 'Shopify is limiting requests. Wait briefly and retry.' : 'Shopify could not load the catalog. Try again shortly.', 502);
  }
  const { errors, data } = response.data || {};
  if (errors?.some((error) => error.extensions?.code === 'ACCESS_DENIED')) {
    throw shopifyError('Shopify denied catalog access. Give the installed app permission to read products, then retry.', 422);
  }
  if (errors?.length || !data) throw shopifyError('Shopify could not return a complete catalog. Try again shortly.', 502);
  return data;
}

async function prepareShopifyCredentials(storeUrl, { apiKey, shopifyClientId, shopifyClientSecret }) {
  const domain = getShopifyDomain(storeUrl);
  const clientId = String(shopifyClientId || '').trim();
  const clientSecret = String(shopifyClientSecret || '').trim();
  const token = String(apiKey || '').trim();
  if (clientId || clientSecret) {
    if (!clientId || !clientSecret) throw shopifyError('Enter both the Shopify Client ID and client secret.');
    const shopifyClientCredentials = encryptCredential({ clientId, clientSecret });
    await getShopifyAccessToken({ shopifyClientCredentials }, domain);
    return { apiKey: undefined, shopifyClientCredentials };
  }
  if (!token || token.startsWith('shpss_')) throw shopifyError('Enter a Shopify Admin API access token or use the app credentials option.');
  return { apiKey: token, shopifyClientCredentials: undefined };
}

module.exports = { apiVersion, getShopifyDomain, getShopifyAccessToken, shopifyGraphql, prepareShopifyCredentials };
