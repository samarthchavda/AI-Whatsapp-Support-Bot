import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import StoreTabRedirect from './StoreTabRedirect';
import api from '../../../services/api';

jest.mock('../../../services/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

function ShowLocation() {
  const location = useLocation();
  return <div>at {location.pathname}{location.search}</div>;
}

const renderAt = (tab) => render(
  <MemoryRouter initialEntries={['/dashboard/old']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes>
      <Route path="/dashboard/old" element={<StoreTabRedirect tab={tab} />} />
      <Route path="/dashboard/:platform" element={<ShowLocation />} />
    </Routes>
  </MemoryRouter>
);

test('old orders link opens the Shopify store page by default', async () => {
  api.get.mockResolvedValue({ data: { data: [] } });
  renderAt('orders');
  expect(await screen.findByText('at /dashboard/shopify?tab=orders')).toBeInTheDocument();
});

test('opens the WooCommerce page when WooCommerce is the only store', async () => {
  api.get.mockResolvedValue({ data: { data: [{ platform: 'woocommerce' }] } });
  renderAt('carts');
  expect(await screen.findByText('at /dashboard/woocommerce?tab=carts')).toBeInTheDocument();
});

test('falls back to Shopify if the store list cannot load', async () => {
  api.get.mockRejectedValue(new Error('offline'));
  renderAt('products');
  expect(await screen.findByText('at /dashboard/shopify?tab=products')).toBeInTheDocument();
});
