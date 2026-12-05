import React, { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FaShopify, FaWordpress, FaPlug } from 'react-icons/fa';
import ProtectedFeatureRoute from '../../../components/ProtectedFeatureRoute/ProtectedFeatureRoute';
import Integrations from '../Integrations/Integrations';
import Orders from '../Orders/Orders';
import AbandonedCarts from '../AbandonedCarts/AbandonedCarts';
import Products from '../Products/Products';
import './StorePage.css';

const PLATFORMS = {
  shopify: { name: 'Shopify', icon: <FaShopify aria-hidden="true" /> },
  woocommerce: { name: 'WooCommerce', icon: <FaWordpress aria-hidden="true" /> }
};

// Each tab reuses the existing page and the same plan check as its own route.
const TABS = [
  { id: 'connection', label: 'Store connection' },
  // Orders also holds manual / CSV orders, so it opens without a connected store.
  { id: 'orders', label: 'Orders', worksWithoutStore: true, guard: { pageKey: 'orders', title: 'Orders', requiredFeature: 'Order Tracking' } },
  { id: 'carts', label: 'Abandoned carts', guard: { pageKey: 'abandoned_carts', title: 'Abandoned Carts', requiredFeature: 'Cart Recovery' } },
  { id: 'products', label: 'Products', guard: { pageKey: 'products', title: 'Products Catalog', requiredFeature: 'Catalog Management' } }
];

function StorePage({ platform, admin, onUpdateAdmin }) {
  const info = PLATFORMS[platform] || PLATFORMS.shopify;
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab = TABS.some(tab => tab.id === requestedTab) ? requestedTab : 'connection';
  const [integration, setIntegration] = useState(undefined); // undefined = still loading

  const handleIntegrationsChange = useCallback((list) => {
    setIntegration(list.find(item => item.platform === platform) || null);
  }, [platform]);

  const isConnected = Boolean(integration);
  const storeName = integration?.metadata?.storeName || integration?.storeUrl;

  const selectTab = (id) => {
    const next = new URLSearchParams(searchParams);
    if (id === 'connection') next.delete('tab'); else next.set('tab', id);
    setSearchParams(next);
  };

  const renderTab = (tab) => {
    let content;
    if (tab.id === 'orders') content = <Orders admin={admin} />;
    else if (tab.id === 'carts') content = <AbandonedCarts admin={admin} />;
    else content = <Products admin={admin} />;

    if (integration === null && tab.worksWithoutStore) {
      content = (
        <>
          <div className="store-page-note" role="status">
            <FaPlug aria-hidden="true" />
            <span>Connect {info.name} to sync orders automatically. You can still add orders by hand or upload a CSV.</span>
            <button type="button" onClick={() => selectTab('connection')}>Connect {info.name}</button>
          </div>
          {content}
        </>
      );
    } else if (integration === null) {
      content = (
        <div className="store-page-connect-first">
          <FaPlug aria-hidden="true" />
          <h3>Connect your {info.name} store first</h3>
          <p>{tab.label} from {info.name} show up here once your store is connected.</p>
          <button type="button" className="store-page-primary" onClick={() => selectTab('connection')}>
            Connect {info.name}
          </button>
        </div>
      );
    }
    return <ProtectedFeatureRoute {...tab.guard}>{content}</ProtectedFeatureRoute>;
  };

  return (
    <div className="container merchant-data-page store-page">
      <div className="store-page-header">
        <div className="store-page-eyebrow">{info.icon} {info.name} integration</div>
        <h1 className="page-title">{info.name} Store</h1>
        <p className="page-subtitle">
          {integration === undefined
            ? `Checking your ${info.name} connection…`
            : isConnected
              ? <>Connected to <strong>{storeName}</strong>. Orders and abandoned carts sync through webhooks.</>
              : `Connect your ${info.name} store to bring orders and abandoned carts into Kwickbot.`}
        </p>
      </div>

      <div className="store-page-tabs" role="tablist" aria-label={`${info.name} store`}>
        {TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`store-tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls={`store-panel-${tab.id}`}
            className={`store-page-tab${activeTab === tab.id ? ' active' : ''}`}
            onClick={() => selectTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* The connection tab stays mounted so the connection state is always known */}
      <div
        id="store-panel-connection"
        role="tabpanel"
        aria-labelledby="store-tab-connection"
        className="store-page-panel"
        hidden={activeTab !== 'connection'}
      >
        <Integrations
          admin={admin}
          onUpdateAdmin={onUpdateAdmin}
          platform={platform}
          embedded
          onIntegrationsChange={handleIntegrationsChange}
        />
      </div>

      {activeTab !== 'connection' && (
        <div
          id={`store-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`store-tab-${activeTab}`}
          className="store-page-panel store-page-embedded"
        >
          {renderTab(TABS.find(tab => tab.id === activeTab))}
        </div>
      )}
    </div>
  );
}

export default StorePage;
