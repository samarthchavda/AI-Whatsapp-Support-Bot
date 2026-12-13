import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import api, { getPricingPlans } from '../../../services/api';
import Broadcast from './Broadcast';

jest.mock('../../../services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn()
  },
  getAbandonedCarts: jest.fn(),
  getOrders: jest.fn(),
  getPricingPlans: jest.fn().mockResolvedValue({ data: { data: [] } })
}));

const multiVarImageTemplate = {
  _id: 'tpl-bridal-1',
  name: 'jewellery_bridal_offer',
  language: 'en',
  category: 'MARKETING',
  status: 'APPROVED',
  components: [
    { type: 'HEADER', format: 'IMAGE' },
    {
      type: 'BODY',
      text: 'Hi {{1}}, enjoy {{2}} on {{3}}. Visit again {{1}}!',
      example: { body_text: [['Asha', '20% OFF', 'Bridal Sets']] }
    }
  ]
};

describe('Broadcast template variables, media header validation, and status badges', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getPricingPlans.mockResolvedValue({ data: { data: [] } });
    window.alert = jest.fn();

    api.get.mockImplementation((url) => {
      if (url === '/broadcasts') {
        return Promise.resolve({
          data: {
            success: true,
            data: [
              {
                _id: 'b-failed',
                title: 'Zero Sent Blast',
                message: 'Hello',
                status: 'completed',
                totalRecipients: 2,
                sentCount: 0,
                failedCount: 2,
                createdAt: '2026-12-03T10:00:00Z'
              },
              {
                _id: 'b-partial',
                title: 'Partial Blast',
                message: 'Hello',
                status: 'completed',
                totalRecipients: 2,
                sentCount: 1,
                failedCount: 1,
                createdAt: '2026-12-03T10:05:00Z'
              }
            ]
          }
        });
      }
      if (url === '/auth/profile') {
        return Promise.resolve({
          data: { success: true, data: { admin: { whatsappConnected: true } } }
        });
      }
      if (url === '/whatsapp/connections') {
        return Promise.resolve({
          data: { success: true, data: [{ _id: 'conn-1', phoneNumberId: 'ph-1', isActive: true }] }
        });
      }
      if (url === '/whatsapp/templates') {
        return Promise.resolve({
          data: { success: true, data: [multiVarImageTemplate] }
        });
      }
      return Promise.resolve({ data: {} });
    });

    api.post.mockResolvedValue({
      data: {
        success: true,
        sentCount: 1,
        failedCount: 0,
        broadcast: { _id: 'b-new', status: 'completed', sentCount: 1, failedCount: 0 }
      }
    });
  });

  test('renders Failed and Partial status badges accurately when completed broadcasts had failures', async () => {
    render(
      <MemoryRouter>
        <Broadcast />
      </MemoryRouter>
    );

    expect(await screen.findByText('Zero Sent Blast')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('Partial')).toBeInTheDocument();
  });

  test('prompts for unique template variables, enforces media header, and submits templateParamsJson', async () => {
    const { container } = render(
      <MemoryRouter>
        <Broadcast />
      </MemoryRouter>
    );

    const createBtn = await screen.findByRole('button', { name: /New Broadcast/i });
    await waitFor(() => expect(createBtn).not.toBeDisabled());
    fireEvent.click(createBtn);

    const select = await screen.findByLabelText('WhatsApp Template');
    await screen.findByRole('option', { name: /jewellery_bridal_offer/ });
    fireEvent.change(select, { target: { value: 'tpl-bridal-1' } });

    const var1 = await screen.findByLabelText('Template variable 1');
    const var2 = screen.getByLabelText('Template variable 2');
    const var3 = screen.getByLabelText('Template variable 3');

    expect(var1.value).toBe('{{name}}');
    expect(var2.value).toBe('20% OFF');
    expect(var3.value).toBe('Bridal Sets');
    expect(screen.queryByLabelText('Template variable 4')).not.toBeInTheDocument();

    // Update variable 2 to custom discount
    fireEvent.change(var2, { target: { value: '25% OFF' } });

    // Fill title and attach dummy CSV
    const titleInput = container.querySelector('input[name="title"]');
    fireEvent.change(titleInput, { target: { value: 'Festive Bridal Offer' } });

    const csvInput = container.querySelector('input[name="csvFile"]');
    const csvFile = new File(['phone,name\n919876543210,Samarth'], 'contacts.csv', { type: 'text/csv' });
    fireEvent.change(csvInput, { target: { files: [csvFile] } });

    // Submit without media header -> blocked client-side with alert
    const form = container.querySelector('form');
    fireEvent.submit(form);

    expect(api.post).not.toHaveBeenCalled();
    expect(window.alert).toHaveBeenCalledWith(expect.stringMatching(/IMAGE header/i));

    // Provide HTTPS header image URL and submit
    const urlInput = container.querySelector('input[name="headerImageUrl"]');
    fireEvent.change(urlInput, { target: { value: 'https://kwickbot.in/assets/bridal.jpg' } });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledTimes(1);
    });

    const [endpoint, postedFormData] = api.post.mock.calls[0];
    expect(endpoint).toBe('/broadcasts');
    expect(postedFormData.get('templateName')).toBe('jewellery_bridal_offer');
    expect(postedFormData.get('templateLanguage')).toBe('en');
    expect(postedFormData.get('templateId')).toBe('tpl-bridal-1');
    expect(postedFormData.get('headerImageUrl')).toBe('https://kwickbot.in/assets/bridal.jpg');
    expect(JSON.parse(postedFormData.get('templateParamsJson'))).toEqual([
      '{{name}}',
      '25% OFF',
      'Bridal Sets'
    ]);
  });
});
