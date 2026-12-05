import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import StorePage from './StorePage';

let mockIntegrations = [];
jest.mock('../Integrations/Integrations', () => function MockIntegrations({ platform, onIntegrationsChange }) {
  const { useEffect: useMockEffect } = require('react');
  useMockEffect(() => { onIntegrationsChange?.(mockIntegrations); }, [onIntegrationsChange]);
  return <div>connection card for {platform}</div>;
});
jest.mock('../Orders/Orders', () => () => <div>orders list</div>);
jest.mock('../AbandonedCarts/AbandonedCarts', () => () => <div>carts list</div>);
jest.mock('../Products/Products', () => () => <div>products list</div>);

const mockCanViewPage = jest.fn(() => true);
jest.mock('../../../context/EffectiveAccessContext', () => ({
  useEffectiveAccess: () => ({ loading: false, canViewPage: mockCanViewPage, hasPermission: () => true, hasFeature: () => true })
}));
jest.mock('../../AccessRestricted/AccessRestricted', () => ({ title }) => <div>locked: {title}</div>);

const renderPage = (platform = 'shopify', path = '/dashboard/shopify') => render(
  <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <StorePage platform={platform} admin={{ role: 'merchant' }} />
  </MemoryRouter>
);

beforeEach(() => {
  mockIntegrations = [];
  mockCanViewPage.mockReturnValue(true);
});

test('shows the connection tab first with only this platform', () => {
  renderPage('woocommerce', '/dashboard/woocommerce');
  expect(screen.getByRole('heading', { name: 'WooCommerce Store' })).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Store connection' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('connection card for woocommerce')).toBeInTheDocument();
});

test('orders still open without a store, with a note to connect', () => {
  renderPage();
  fireEvent.click(screen.getByRole('tab', { name: 'Orders' }));
  expect(screen.getByText('orders list')).toBeInTheDocument();
  expect(screen.getByText(/You can still add orders by hand or upload a CSV/)).toBeInTheDocument();
});

test('asks to connect first for carts and products when the store is not connected', () => {
  renderPage();
  fireEvent.click(screen.getByRole('tab', { name: 'Abandoned carts' }));
  expect(screen.getByText('Connect your Shopify store first')).toBeInTheDocument();
  expect(screen.queryByText('carts list')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Products' }));
  expect(screen.queryByText('products list')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Connect Shopify' }));
  expect(screen.getByRole('tab', { name: 'Store connection' })).toHaveAttribute('aria-selected', 'true');
});

test('shows orders, carts and products inside the page once connected', () => {
  mockIntegrations = [{ platform: 'shopify', storeUrl: 'https://demo.myshopify.com', metadata: { storeName: 'Demo Store' } }];
  renderPage();
  expect(screen.getByText('Demo Store')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Orders' }));
  expect(screen.getByText('orders list')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Abandoned carts' }));
  expect(screen.getByText('carts list')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Products' }));
  expect(screen.getByText('products list')).toBeInTheDocument();
});

test('a tab keeps the same plan lock as its own page', () => {
  mockIntegrations = [{ platform: 'shopify', storeUrl: 'https://demo.myshopify.com' }];
  mockCanViewPage.mockImplementation((page) => page !== 'abandoned_carts');
  renderPage('shopify', '/dashboard/shopify?tab=carts');
  expect(screen.getByText('locked: Abandoned Carts')).toBeInTheDocument();
  expect(screen.queryByText('carts list')).not.toBeInTheDocument();
});

