import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import api from '../../../services/api';
import Automations from './Automations';

jest.mock('../../../services/api', () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() }));

const catalog = {
  triggers: [{ key: 'order_created', label: 'Order placed', subject: 'order', description: 'New order' }],
  conditionFields: [{ key: 'order_total', label: 'Order total', subjects: ['order'], type: 'number' }],
  operators: { number: ['gte'] }, operatorLabels: { gte: 'is at least' },
  variableSources: [{ key: 'customer_first_name', label: 'First name', subjects: ['order'], sample: 'Riya' }],
  buttonActions: [{ key: 'none', label: 'Do nothing' }],
  presets: [{ key: 'order_confirmation', name: 'Order confirmation', description: 'Send order details', stepCount: 1 }],
  limits: { maxSteps: 5, maxDelayMinutes: 43200 }
};

const flow = {
  _id: '507f1f77bcf86cd799439011', name: 'Order confirmation', status: 'draft',
  trigger: { event: 'order_created', platform: 'any' }, conditions: [],
  steps: [{ delayMinutes: 0, templateName: '', templateLanguage: 'en_US', variables: [], buttonActions: [] }],
  rules: { stopOnOrder: false, quietHours: { enabled: false, start: '21:00', end: '09:00', timezone: 'Asia/Kolkata' }, frequencyCapDays: 0, minCartValue: 0 }
};

const response = data => ({ data: { success: true, data } });

beforeEach(() => {
  jest.clearAllMocks();
  api.get.mockImplementation(url => {
    if (url === '/automations/catalog') return Promise.resolve(response(catalog));
    if (url === '/automations/summary') return Promise.resolve(response({ automations: { total: 1, active: 0 }, messages: { totalSent: 0 }, deliveryRate: 0 }));
    if (url === '/automations') return Promise.resolve(response([flow]));
    if (url === '/whatsapp/connections') return Promise.resolve(response([]));
    if (url.startsWith('/automations/')) return Promise.resolve(response(flow));
    throw new Error(`Unexpected GET ${url}`);
  });
});

test('lists saved workflows and creates a draft from a preset through the API', async () => {
  api.post.mockResolvedValue(response(flow));
  render(<MemoryRouter initialEntries={['/dashboard/automations']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path="/dashboard/automations" element={<Automations view="list" />} /><Route path="/dashboard/automations/:id" element={<div>Editor opened</div>} /></Routes></MemoryRouter>);
  expect(await screen.findByRole('link', { name: 'Order confirmation' })).toHaveAttribute('href', `/dashboard/automations/${flow._id}`);
  fireEvent.click(screen.getByRole('button', { name: /Order confirmation Send order details/i }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/automations/from-preset', { presetKey: 'order_confirmation' }));
  expect(await screen.findByText('Editor opened')).toBeInTheDocument();
});

test('saves the builder draft before activation and sends the configured fields', async () => {
  api.patch.mockResolvedValue(response(flow));
  render(<MemoryRouter initialEntries={[`/dashboard/automations/${flow._id}`]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path="/dashboard/automations/:id" element={<Automations view="editor" />} /></Routes></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Set up your workflow' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Workflow name'), { target: { value: 'Order confirmation updated' } });
  fireEvent.click(screen.getByRole('button', { name: /Review/ }));
  expect(screen.getByRole('button', { name: /Turn on workflow/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith(`/automations/${flow._id}`, expect.objectContaining({ name: 'Order confirmation updated', trigger: flow.trigger, steps: flow.steps })));
  expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
});

test('loads templates for the WhatsApp number used by the sending worker', async () => {
  api.get.mockImplementation(url => {
    if (url === '/automations/catalog') return Promise.resolve(response(catalog));
    if (url === '/whatsapp/connections') return Promise.resolve(response([
      { phoneNumberId: 'phone-other', displayPhoneNumber: '+91 111', isDefault: false },
      { phoneNumberId: 'phone-default', displayPhoneNumber: '+91 222', isDefault: true }
    ]));
    if (url === '/whatsapp/templates') return Promise.resolve(response([]));
    if (url.startsWith('/automations/')) return Promise.resolve(response(flow));
    throw new Error(`Unexpected GET ${url}`);
  });
  render(<MemoryRouter initialEntries={[`/dashboard/automations/${flow._id}`]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path="/dashboard/automations/:id" element={<Automations view="editor" />} /></Routes></MemoryRouter>);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/whatsapp/templates', { params: { phoneNumberId: 'phone-default' } }));
});

test('shows a plan restriction when the backend denies automation access', async () => {
  api.get.mockRejectedValue({ response: { status: 403, data: { error: 'Growth plan required' } } });
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Automations view="list" /></MemoryRouter>);
  expect(await screen.findByText('Automations are not in your plan')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View plans' })).toHaveAttribute('href', '/dashboard/billing');
});

test('changing the trigger keeps template variable slots and swaps sources that no longer apply', () => {
  const { remapVariables } = require('./automationUi');
  const catalog = { variableSources: [
    { key: 'customer_first_name', subjects: ['order', 'cart'] },
    { key: 'checkout_url', subjects: ['cart'] },
    { key: 'order_number', subjects: ['order'] }
  ] };
  expect(remapVariables([
    { slot: '1', source: 'customer_first_name', fallback: 'there' },
    { slot: '2', source: 'checkout_url', fallback: '' }
  ], catalog, 'order')).toEqual([
    { slot: '1', source: 'customer_first_name', fallback: 'there' },
    { slot: '2', source: 'customer_first_name', fallback: '' }
  ]);
});
