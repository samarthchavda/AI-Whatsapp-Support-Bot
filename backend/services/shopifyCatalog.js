const { getShopifyDomain, shopifyGraphql } = require('./shopifyAdminAccess');

const PRODUCTS_QUERY = `query KwickbotCatalog($after: String) {
  shop { currencyCode }
  products(first: 100, after: $after, query: "status:active") {
    nodes {
      legacyResourceId title descriptionHtml productType
      featuredMedia { ... on MediaImage { image { url } } }
      variants(first: 1) { nodes { price sku inventoryQuantity inventoryItem { tracked } } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

async function fetchShopifyCatalog(integration) {
  const shopDomain = getShopifyDomain(integration.storeUrl);
  const products = [];
  const currencies = { INR: '₹', EUR: '€', GBP: '£', CAD: 'CA$', USD: '$' };
  let currencySymbol;
  let after = null;
  const cursors = new Set();

  do {
    const { shop, products: page } = await shopifyGraphql(integration, PRODUCTS_QUERY, { after });
    if (!Array.isArray(page?.nodes) || !page.pageInfo || !shop?.currencyCode) {
      throw Object.assign(new Error('Shopify returned an incomplete catalog. Retry before replacing existing products.'), { status: 502 });
    }
    currencySymbol = currencies[shop.currencyCode] || `${shop.currencyCode} `;
    for (const node of page.nodes) {
      const variant = node.variants?.nodes?.[0];
      products.push({
        id: node.legacyResourceId,
        title: node.title,
        body_html: node.descriptionHtml,
        product_type: node.productType,
        image: { src: node.featuredMedia?.image?.url },
        variants: variant ? [{
          price: variant.price, sku: variant.sku,
          inventory_quantity: variant.inventoryQuantity, inventory_management: variant.inventoryItem?.tracked
        }] : []
      });
    }
    after = page.pageInfo.endCursor;
    if (!page.pageInfo.hasNextPage) break;
    if (!after || cursors.has(after) || cursors.size >= 100) {
      throw Object.assign(new Error('Shopify catalog pagination did not complete. No products were replaced.'), { status: 502 });
    }
    cursors.add(after);
  } while (after);

  return { shopDomain, currencySymbol, products };
}

module.exports = { fetchShopifyCatalog };
