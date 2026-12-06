jest.mock('../models/KnowledgeBaseChunk', () => ({ find: jest.fn() }));
jest.mock('./../services/runtimeConfigService', () => ({ get: jest.fn() }));

const kb = require('../services/knowledgeBaseService');

afterEach(() => jest.restoreAllMocks());

describe('isNotFoundAnswer', () => {
  test('real answers that mention "not available" or an agent stay found', () => {
    expect(kb.isNotFoundAnswer('Cash on delivery is not available for international orders.')).toBe(false);
    expect(kb.isNotFoundAnswer('For bulk orders a human agent will call you within 24 hours.')).toBe(false);
  });

  test('the grounded prompt\'s own not-found reply is detected, curly quotes too', () => {
    expect(kb.isNotFoundAnswer("I'm sorry, I couldn't find information about that in our store policies.")).toBe(true);
    expect(kb.isNotFoundAnswer('I’m sorry, I couldn’t find information about that.')).toBe(true);
    expect(kb.isNotFoundAnswer('')).toBe(false);
  });
});

describe('searchRelevantChunks (FAQ menu context)', () => {
  test('returns the matching document text, not a generated answer', async () => {
    jest.spyOn(kb, 'searchChunks').mockResolvedValue({ results: [{ text: 'Shipping takes 3-5 days.' }, { text: 'Free shipping over 999.' }] });
    const fallback = jest.spyOn(kb, 'queryLocalFallback');
    const text = await kb.searchRelevantChunks('m1', 'shipping policy', 3);
    expect(kb.searchChunks).toHaveBeenCalledWith('shipping policy', 'm1', 3);
    expect(text).toBe('Shipping takes 3-5 days.\n\n---\n\nFree shipping over 999.');
    expect(fallback).not.toHaveBeenCalled();
  });

  test('falls back to keyword search when no chunk passes the threshold', async () => {
    jest.spyOn(kb, 'searchChunks').mockResolvedValue({ results: [] });
    jest.spyOn(kb, 'queryLocalFallback').mockResolvedValue({ foundInKB: true, answer: 'Returns within 7 days.' });
    expect(await kb.searchRelevantChunks('m1', 'returns')).toBe('Returns within 7 days.');
  });

  test('returns empty text when nothing matches or the search fails', async () => {
    jest.spyOn(kb, 'searchChunks').mockRejectedValue(new Error('embedding down'));
    jest.spyOn(kb, 'queryLocalFallback').mockResolvedValue({ foundInKB: false, answer: 'sorry' });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await kb.searchRelevantChunks('m1', 'payments')).toBe('');
    expect(await kb.searchRelevantChunks(null, 'payments')).toBe('');
  });
});
