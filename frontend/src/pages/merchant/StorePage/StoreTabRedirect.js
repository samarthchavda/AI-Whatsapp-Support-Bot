import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import api from '../../../services/api';

// Old pages (/dashboard/orders, /abandoned-carts, /products) now live as tabs on the
// store page. Send the merchant to the WooCommerce page if that is the only store
// they connected, otherwise to the Shopify page.
function StoreTabRedirect({ tab }) {
  const [platform, setPlatform] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api.get('/integrations')
      .then((response) => {
        const list = Array.isArray(response.data?.data) ? response.data.data : [];
        const hasShopify = list.some(item => item.platform === 'shopify');
        const hasWoo = list.some(item => item.platform === 'woocommerce');
        if (!cancelled) setPlatform(hasWoo && !hasShopify ? 'woocommerce' : 'shopify');
      })
      .catch(() => { if (!cancelled) setPlatform('shopify'); });
    return () => { cancelled = true; };
  }, []);

  if (!platform) {
    return (
      <div style={{ minHeight: '40vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }} role="status">
        <div className="spinner" aria-label="Opening your store page" />
      </div>
    );
  }

  return <Navigate to={`/dashboard/${platform}?tab=${tab}`} replace />;
}

export default StoreTabRedirect;
