import { MemoryRouter } from 'react-router-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import LiveChat from './LiveChat';
import { getConversations, getConversationById, syncChatHistory, reactToConversationMessage } from '../../../services/api';

jest.mock('socket.io-client', () => () => ({
  on: jest.fn(),
  disconnect: jest.fn()
}));

jest.mock('../../../services/api', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
  getConversations: jest.fn(),
  getConversationById: jest.fn(),
  getConversationsByPhone: jest.fn(),
  sendConversationMessage: jest.fn(),
  updateConversation: jest.fn(),
  syncChatHistory: jest.fn(),
  reactToConversationMessage: jest.fn()
}));

beforeEach(() => {
  jest.clearAllMocks();
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
});

test('renders only conversations with chat history and ignores contact-only records', async () => {
  const realChat = {
    _id: 'chat-1',
    customerName: 'Asha Patel',
    customerPhone: '919876543210',
    status: 'active',
    updatedAt: '2026-11-28T15:00:00.000Z',
    messages: [{ _id: 'msg-1', role: 'user', content: 'Where is my order?', timestamp: '2026-11-28T15:00:00.000Z' }]
  };
  const syncedContactOnly = {
    _id: 'contact-only-1',
    customerName: 'Phonebook Contact',
    customerPhone: '919999999999',
    status: 'active',
    syncedFromWhatsAppApp: true,
    updatedAt: '2026-11-28T15:05:00.000Z',
    messages: []
  };

  getConversations.mockResolvedValue({ data: { conversations: [syncedContactOnly, realChat] } });
  getConversationById.mockResolvedValue({ data: realChat });

  render(<MemoryRouter><LiveChat /></MemoryRouter>);

  await waitFor(() => {
    expect(screen.getAllByText('Asha Patel').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Where is my order?').length).toBeGreaterThan(0);
  });
  expect(screen.queryByText('Phonebook Contact')).not.toBeInTheDocument();
  expect(screen.getByText('1 active · 0 escalated · 1 total')).toBeInTheDocument();
});

test('allows triggering WhatsApp Business App chat history sync from Live Chat', async () => {
  getConversations.mockResolvedValue({ data: { conversations: [] } });
  syncChatHistory.mockResolvedValue({ data: { success: true, message: 'Chat history sync started.' } });

  render(<MemoryRouter><LiveChat /></MemoryRouter>);

  const syncButton = await screen.findByRole('button', { name: /Sync Chat History/i });
  fireEvent.click(syncButton);

  await waitFor(() => expect(syncChatHistory).toHaveBeenCalledTimes(1));
  expect(await screen.findByText('Chat history sync started.')).toBeInTheDocument();
});

test('renders WhatsApp sent/delivered/seen blue ticks, hides [ERRORS], and supports reactions', async () => {
  const chat = {
    _id: 'chat-ticks',
    customerName: 'Sam',
    customerPhone: '919876543210',
    status: 'active',
    updatedAt: '2026-11-28T15:00:00.000Z',
    messages: [
      { _id: 'err-1', role: 'assistant', content: '[ERRORS]', timestamp: '2026-11-28T14:59:00.000Z', status: 'read' },
      { _id: 'm-sent', role: 'system', content: 'Sent msg', timestamp: '2026-11-28T15:00:00.000Z', status: 'sent', reactions: [] },
      { _id: 'm-del', role: 'system', content: 'Delivered msg', timestamp: '2026-11-28T15:01:00.000Z', status: 'delivered', reactions: [] },
      { _id: 'm-read', role: 'system', content: 'Seen msg', timestamp: '2026-11-28T15:02:00.000Z', status: 'read', reactions: [{ emoji: '❤️', role: 'user' }] }
    ]
  };
  getConversations.mockResolvedValue({ data: { conversations: [chat] } });
  getConversationById.mockResolvedValue({ data: chat });
  reactToConversationMessage.mockResolvedValue({
    data: {
      success: true,
      data: {
        ...chat,
        messages: chat.messages.map((m) => m._id === 'm-sent' ? { ...m, reactions: [{ emoji: '👍', role: 'system' }] } : m)
      }
    }
  });

  render(<MemoryRouter><LiveChat /></MemoryRouter>);

  await waitFor(() => expect(screen.getAllByText('Seen msg').length).toBeGreaterThan(0));
  expect(screen.queryByText('[ERRORS]')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Sent')).toHaveClass('msg-tick-sent');
  expect(screen.getByLabelText('Delivered')).toHaveClass('msg-tick-delivered');
  expect(screen.getByLabelText('Seen')).toHaveClass('msg-tick-read');
  expect(screen.getByText('❤️')).toBeInTheDocument();

  const reactTriggers = screen.getAllByRole('button', { name: 'React to message' });
  fireEvent.click(reactTriggers[0]);
  fireEvent.click(screen.getByRole('button', { name: '👍' }));

  await waitFor(() => expect(reactToConversationMessage).toHaveBeenCalledWith('chat-ticks', 'm-sent', '👍'));
  expect(await screen.findByText('👍')).toBeInTheDocument();
});
