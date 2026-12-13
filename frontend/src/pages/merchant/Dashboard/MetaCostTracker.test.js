import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MetaCostTracker from './MetaCostTracker';
import { getWhatsAppCostAnalytics } from '../../../services/api';

jest.mock('../../../services/api', () => ({
  getWhatsAppCostAnalytics: jest.fn()
}));

const renderTracker = (admin = { country: 'US' }) =>
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <MetaCostTracker admin={admin} />
    </MemoryRouter>
  );

describe('MetaCostTracker country-wise pricing', () => {
  beforeEach(() => jest.clearAllMocks());

  test('shows unavailable billing data instead of asking an already connected merchant to reconnect', async () => {
    getWhatsAppCostAnalytics.mockResolvedValue({ data: { data: { source: 'unavailable' } } });
    renderTracker({ country: 'IN', whatsappConnected: true });
    expect(await screen.findByRole('heading', { name: 'Meta billing data unavailable' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Connect WhatsApp' })).not.toBeInTheDocument();
  });

  test('renders country-wise Meta messaging rates automatically for merchant country', async () => {
    getWhatsAppCostAnalytics.mockResolvedValue({
      data: {
        success: true,
        data: {
          period: 'this_month',
          source: 'not_connected',
          countryCode: 'US',
          countryRateCard: {
            countryCode: 'US',
            countryName: 'United States',
            flag: '🇺🇸',
            currency: 'USD',
            rates: { marketing: 0.025, utility: 0.004, authentication: 0.004, service: 0 },
            serviceWindowNote: 'Customer Service replies within 24 hours are free.'
          }
        }
      }
    });

    renderTracker({ country: 'US' });

    await waitFor(() => {
      expect(screen.getByText(/Meta WhatsApp Rates · 🇺🇸 United States \(USD\)/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/\$0\.025/)).toBeInTheDocument();
    expect(screen.getAllByText(/\$0\.004/).length).toBeGreaterThanOrEqual(1);
    expect(getWhatsAppCostAnalytics).toHaveBeenCalledWith('this_month', 'US');
  });

  test('updates country-wise rates when user selects another country in preview selector', async () => {
    getWhatsAppCostAnalytics
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            period: 'this_month',
            source: 'not_connected',
            countryCode: 'IN',
            countryRateCard: {
              countryCode: 'IN',
              countryName: 'India',
              flag: '🇮🇳',
              currency: 'INR',
              rates: { marketing: 0.7846, utility: 0.115, authentication: 0.115, service: 0 },
              serviceWindowNote: 'Customer Service replies within 24 hours are free.'
            }
          }
        }
      })
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            period: 'this_month',
            source: 'not_connected',
            countryCode: 'GB',
            countryRateCard: {
              countryCode: 'GB',
              countryName: 'United Kingdom',
              flag: '🇬🇧',
              currency: 'USD',
              rates: { marketing: 0.0529, utility: 0.022, authentication: 0.022, service: 0 },
              serviceWindowNote: 'Customer Service replies within 24 hours are free.'
            }
          }
        }
      });

    renderTracker({ country: 'IN' });

    await waitFor(() => {
      expect(screen.getByText(/India \(INR\)/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Preview Meta rates by country'), { target: { value: 'GB' } });

    await waitFor(() => {
      expect(screen.getByText(/United Kingdom \(USD\)/i)).toBeInTheDocument();
    });
    expect(getWhatsAppCostAnalytics).toHaveBeenLastCalledWith('this_month', 'GB');
  });
});
