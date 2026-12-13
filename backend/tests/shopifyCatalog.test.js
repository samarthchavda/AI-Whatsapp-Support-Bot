jest.mock('axios');

const axios = require('axios');
const { fetchShopifyCatalog } = require('../services/shopifyCatalog');
const { getShopifyAccessToken, prepareShopifyCredentials } = require('../services/shopifyAdminAccess');

const storeUrl = 'https://admin.shopify.com/store/fixture-shop';
const page = (id, hasNextPage = false) => ({ data: { data: {
  shop: { currencyCode: 'INR' },
  products: { nodes: [{ legacyResourceId: id, title: 'Fixture tea', variants: { nodes: [{
    price: '299.00', inventoryQuantity: 4, inventoryItem: { tracked: true }
  }] } }], pageInfo: { hasNextPage, endCursor: hasNextPage ? 'cursor-1' : null } }
} } });

beforeEach(() => jest.resetAllMocks());

test('sync reads every catalog page and preserves the existing product ID and stock mapping', async () => {
  axios.post.mockResolvedValueOnce(page('100', true)).mockResolvedValueOnce(page('101'));
  const catalog = await fetchShopifyCatalog({ storeUrl, apiKey: 'test-token' });
  expect(catalog.shopDomain).toBe('fixture-shop.myshopify.com');
  expect(catalog.currencySymbol).toBe('₹');
  expect(catalog.products.map(({ id }) => id)).toEqual(['100', '101']);
  expect(catalog.products[0].variants[0]).toMatchObject({ price: '299.00', inventory_quantity: 4, inventory_management: true });
  expect(axios.post.mock.calls[1][1].variables.after).toBe('cursor-1');
});

test('an expired legacy token is actionable and a partial page does not count as a completed sync', async () => {
  axios.post.mockResolvedValueOnce(page('100', true)).mockRejectedValueOnce({ response: { status: 401 } });
  await expect(fetchShopifyCatalog({ storeUrl, apiKey: 'expired-token' })).rejects.toMatchObject({
    status: 422, message: expect.stringContaining('Update your credentials')
  });
});

test('client credentials are encrypted and exchange a new token after expiration', async () => {
  const realTime = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(realTime);
  try {
    axios.post.mockResolvedValueOnce({ data: { access_token: 'short-lived', expires_in: 3600 } })
      .mockResolvedValueOnce({ data: { access_token: 'renewed', expires_in: 3600 } });
    const config = await prepareShopifyCredentials(storeUrl, { shopifyClientId: 'fixture-client', shopifyClientSecret: 'fixture-secret' });
    expect(config.shopifyClientCredentials).not.toContain('fixture-secret');
    expect(await getShopifyAccessToken({ storeUrl, ...config })).toBe('short-lived');
    expect(axios.post).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(realTime + 3600000);
    expect(await getShopifyAccessToken({ storeUrl, ...config })).toBe('renewed');
    expect(axios.post).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});
