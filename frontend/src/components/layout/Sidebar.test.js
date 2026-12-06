import React, { useState } from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Sidebar from './Sidebar';

const mockCanViewPage = jest.fn(() => true);
jest.mock('../../context/EffectiveAccessContext', () => ({
  useEffectiveAccess: () => ({ canViewPage: mockCanViewPage })
}));

beforeEach(() => mockCanViewPage.mockReturnValue(true));

function MerchantSidebarHarness({ initialPath = '/dashboard', plan = 'starter', subscriptionStatus = 'active' }) {
  const [open, setOpen] = useState(false);
  return (
    <MemoryRouter initialEntries={[initialPath]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Sidebar
        admin={{ role: 'merchant', name: 'Test Merchant', email: 'merchant@example.test', subscriptionPlan: plan, subscriptionStatus }}
        isOpen={open}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        onToggle={() => setOpen(value => !value)}
        onLogout={() => {}}
      />
    </MemoryRouter>
  );
}

const setMobile = (isMobile) => {
  window.matchMedia = jest.fn().mockImplementation((query) => ({
    matches: isMobile && query.includes('max-width'),
    media: query,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {}
  }));
};

afterEach(() => { delete window.matchMedia; });

test('merchant sidebar opens and closes by clicking the logo', () => {
  const { container } = render(<MerchantSidebarHarness />);
  const sidebar = container.querySelector('.sidebar');
  expect(sidebar).not.toHaveClass('sidebar-expanded');

  fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
  expect(sidebar).toHaveClass('sidebar-expanded');
  expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toHaveAttribute('aria-expanded', 'true');

  fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
  expect(sidebar).not.toHaveClass('sidebar-expanded');
});

test('merchant sidebar logo toggle works from the keyboard', () => {
  const { container } = render(<MerchantSidebarHarness />);
  const sidebar = container.querySelector('.sidebar');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Expand sidebar' }), { key: 'Enter' });
  expect(sidebar).toHaveClass('sidebar-expanded');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Collapse sidebar' }), { key: ' ' });
  expect(sidebar).not.toHaveClass('sidebar-expanded');
});

test('merchant sidebar no longer opens or closes on hover', () => {
  const { container } = render(<MerchantSidebarHarness />);
  const sidebar = container.querySelector('.sidebar');
  fireEvent.mouseEnter(sidebar);
  expect(sidebar).not.toHaveClass('sidebar-expanded');

  fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
  fireEvent.mouseLeave(container.querySelector('.sidebar-inner'));
  expect(sidebar).toHaveClass('sidebar-expanded');
});

test('desktop sidebar stays open after picking a page; mobile drawer closes', () => {
  setMobile(false);
  const desktop = render(<MerchantSidebarHarness />);
  fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
  fireEvent.click(screen.getByRole('link', { name: /^Chat$/i }));
  expect(desktop.container.querySelector('.sidebar')).toHaveClass('sidebar-expanded');
  desktop.unmount();

  setMobile(true);
  const mobile = render(<MerchantSidebarHarness />);
  fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
  fireEvent.click(screen.getByRole('link', { name: /^Chat$/i }));
  expect(mobile.container.querySelector('.sidebar')).not.toHaveClass('sidebar-expanded');
});

test('merchant pages follow the support, commerce, automation, and setup workflow', () => {
  const { container } = render(<MerchantSidebarHarness />);
  fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
  const nav = container.querySelector('#dashboard-sidebar-nav');
  const sections = [...nav.querySelectorAll('.nav-section-title')].map(title => title.textContent);
  expect(sections).toEqual(['Overview', 'Inbox', 'Commerce', 'Automations', 'Insights', 'Connections & Integrations', 'Account']);

  const destinations = [...nav.querySelectorAll('.nav-links a')].map(link => link.getAttribute('href'));
  expect(destinations).toEqual([
    '/dashboard', '/dashboard/live-chat',
    '/dashboard/leads',
    '/dashboard/automations', '/dashboard/chatbot', '/dashboard/knowledge-base', '/dashboard/templates', '/dashboard/broadcast',
    '/dashboard/analytics', '/dashboard/whatsapp-connect', '/dashboard/shopify',
    '/dashboard/woocommerce', '/dashboard/developer',
    '/dashboard/billing', '/dashboard/profile', '/dashboard/support'
  ]);
});

test('connection pages stay visible for merchants without other page entitlements', () => {
  mockCanViewPage.mockReturnValue(false);
  render(<MerchantSidebarHarness />);

  expect(screen.getByRole('link', { name: /WhatsApp Connection/i })).toHaveAttribute('href', '/dashboard/whatsapp-connect');
  expect(screen.getByRole('link', { name: /Shopify Store/i })).toHaveAttribute('href', '/dashboard/shopify');
  expect(screen.getByRole('link', { name: /WooCommerce Store/i })).toHaveAttribute('href', '/dashboard/woocommerce');
  expect(screen.getByRole('link', { name: /WhatsApp API Connection/i })).toHaveAttribute('href', '/dashboard/developer');
  expect(screen.queryByRole('link', { name: /API Keys/i })).not.toBeInTheDocument();
});

test('shared Knowledge Base page appears without advanced plan modules', () => {
  mockCanViewPage.mockImplementation((page) => ['knowledge-base', 'orders'].includes(page));
  render(<MerchantSidebarHarness />);

  expect(screen.getByRole('link', { name: /Knowledge Base/i })).toHaveAttribute('href', '/dashboard/knowledge-base');
  // Orders now live on the store pages, so the sidebar has no separate Orders link
  expect(screen.queryByRole('link', { name: /^Orders$/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Analytics/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Abandoned Carts/i })).not.toBeInTheDocument();
});

test('Contacts navigation is exclusive to an active Growth plan', () => {
  const starter = render(<MerchantSidebarHarness plan="starter" />);
  expect(screen.queryByRole('link', { name: 'Contacts' })).not.toBeInTheDocument();
  starter.unmount();
  const growth = render(<MerchantSidebarHarness plan="growth" />);
  expect(screen.getByRole('link', { name: 'Contacts' })).toHaveAttribute('href', '/dashboard/contacts');
  growth.unmount();
  render(<MerchantSidebarHarness plan="scale" />);
  expect(screen.queryByRole('link', { name: 'Contacts' })).not.toBeInTheDocument();
});

test('developer tools stay inside the WhatsApp API Connection hub', () => {
  render(<MerchantSidebarHarness initialPath="/dashboard/developer/api-keys" />);

  expect(screen.getByRole('link', { name: /WhatsApp API Connection/i })).toHaveClass('active');
  expect(screen.queryByRole('link', { name: /API Keys/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /API Documentation/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Failed Webhooks/i })).not.toBeInTheDocument();
});

test('orders, carts and products are not repeated in the sidebar', () => {
  const { container } = render(<MerchantSidebarHarness plan="scale" />);
  const hrefs = [...container.querySelectorAll('.nav-links a')].map(link => link.getAttribute('href'));
  expect(hrefs).not.toContain('/dashboard/orders');
  expect(hrefs).not.toContain('/dashboard/abandoned-carts');
  expect(hrefs).not.toContain('/dashboard/products');
  expect(new Set(hrefs).size).toBe(hrefs.length);
});
