import { addKeyword, chatbotPath, fillPreview, labelTone, ruleProblems, ruleSummary, timeAgo, toForm, usableTemplate, emptyRule } from './chatbotUi';

test('paths', () => {
  expect(chatbotPath()).toBe('/dashboard/chatbot');
  expect(chatbotPath('new')).toBe('/dashboard/chatbot/new');
  expect(chatbotPath('abc', '/edit')).toBe('/dashboard/chatbot/abc/edit');
});

test('toForm fills defaults and copies rules so edits do not touch the saved data', () => {
  const saved = { name: 'Bot', rules: [{ _id: 'r1', keywords: ['hi'], replyType: 'buttons', message: 'Hi', buttons: ['A'] }], handover: { afterMisses: 0 } };
  const form = toForm(saved);
  expect(form.languages).toEqual(['English']);
  expect(form.handover.afterMisses).toBe(0);
  expect(form.handover.onRequest).toBe(true);
  expect(form.rules[0]).toMatchObject({ _id: 'r1', match: 'contains', enabled: true });
  form.rules[0].keywords.push('hello');
  expect(saved.rules[0].keywords).toEqual(['hi']);
});

test('keywords are lower-case and unique', () => {
  expect(addKeyword(['hi'], '  Hello ')).toEqual(['hi', 'hello']);
  expect(addKeyword(['hi'], 'HI')).toEqual(['hi']);
  expect(addKeyword(['hi'], '   ')).toEqual(['hi']);
});

test('rule checks match the server', () => {
  expect(ruleProblems(emptyRule())).toEqual(['Add at least one word customers may type.', 'Write the reply message.']);
  expect(ruleProblems({ ...emptyRule(), keywords: ['x'], replyType: 'buttons', message: 'Hi', buttons: [' '] })).toEqual(['Add at least one button.']);
  expect(ruleProblems({ ...emptyRule(), keywords: ['x'], replyType: 'ai' }, false)).toEqual(['AI answers need the Growth or Premium plan.']);
  expect(ruleProblems({ ...emptyRule(), keywords: ['x'], replyType: 'order_status' })).toEqual([]);
});

test('previews and summaries', () => {
  expect(fillPreview('Hi {{name}} from {{store_name}}', { name: 'Priya', store_name: 'Riya' })).toBe('Hi Priya from Riya');
  expect(ruleSummary({ replyType: 'template', templateName: 'diwali' })).toBe('Sends approved template: diwali');
  expect(ruleSummary({ replyType: 'text', message: 'Return in 7 days' })).toBe('Return in 7 days');
  expect(labelTone('HANDOVER · AI NOT SURE')).toBe('handover');
  expect(labelTone('ORDER STATUS')).toBe('order');
  expect(labelTone('AI ANSWER')).toBe('ai');
  expect(labelTone('KEYWORD · hi')).toBe('keyword');
});

test('only templates without variables or media can be chatbot replies', () => {
  const body = (text) => ({ type: 'BODY', text });
  expect(usableTemplate({ status: 'APPROVED', components: [body('Diwali sale is live!')] })).toBe(true);
  expect(usableTemplate({ status: 'APPROVED', components: [body('Hi {{1}}')] })).toBe(false);
  expect(usableTemplate({ status: 'APPROVED', components: [{ type: 'HEADER', format: 'IMAGE' }, body('Sale')] })).toBe(false);
  expect(usableTemplate({ status: 'PENDING', components: [body('Sale')] })).toBe(false);
});

test('time ago', () => {
  const now = new Date('2026-12-06T12:00:00Z').getTime();
  expect(timeAgo(null)).toBe('—');
  expect(timeAgo('2026-12-06T11:58:00Z', now)).toBe('2 min ago');
  expect(timeAgo('2026-12-06T09:00:00Z', now)).toBe('3 h ago');
  expect(timeAgo('2026-12-05T12:00:00Z', now)).toBe('1 day ago');
});

test('one chatbot per number: free numbers skip the ones already used', () => {
  const { freeNumbers, usedNumbers } = require('./chatbotUi');
  const connections = [{ phoneNumberId: 'A' }, { phoneNumberId: 'B', isDefault: true }, { phoneNumberId: 'C' }];
  const bots = [{ _id: '1', phoneNumberId: 'A' }];
  expect(freeNumbers(connections, bots).map((c) => c.phoneNumberId)).toEqual(['B', 'C']);
  expect(freeNumbers(connections, [...bots, { _id: '2', phoneNumberId: 'B' }, { _id: '3', phoneNumberId: 'C' }])).toEqual([]);
  expect([...usedNumbers(bots, '1')]).toEqual([]);
  expect(usedNumbers(bots).has('A')).toBe(true);
});
