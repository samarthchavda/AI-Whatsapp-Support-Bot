const {
  buildSubjectData,
  evaluateConditions,
  resolveVariables,
  countBodyVariables,
  quietHoursEnd,
  pickPhone,
  sanitizeAutomationInput,
  validateForActivation
} = require('../services/automation/rules');
const { getCatalog, PRESETS, TRIGGER_MAP } = require('../services/automation/catalog');

const order = {
  customerName: 'Riya Shah',
  customerPhone: '+91 98765 43210',
  externalOrderNumber: '#1042',
  totalAmount: 1499,
  items: [{ productName: 'Cotton Kurta', quantity: 2 }, { productName: 'Dupatta', quantity: 1 }],
  status: 'processing',
  paymentStatus: 'pending',
  shippingAddress: { city: 'Ahmedabad', state: 'Gujarat', country: 'India' }
};

const approvedTemplate = (overrides = {}) => ({
  name: 'order_confirm',
  language: 'en_US',
  status: 'APPROVED',
  components: [
    { type: 'BODY', text: 'Hi {{1}}, order {{2}} is confirmed.' },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Confirm' }, { type: 'QUICK_REPLY', text: 'Cancel' }] }
  ],
  ...overrides
});

describe('automation catalog', () => {
  test('every preset uses a known trigger', () => {
    PRESETS.forEach((preset) => expect(TRIGGER_MAP.has(preset.trigger.event)).toBe(true));
    expect(getCatalog().presets).toHaveLength(PRESETS.length);
  });
});

describe('automation rules', () => {
  const data = buildSubjectData('order', order, { paymentMethod: 'Cash on Delivery (COD)' }, { businessName: 'Kurta House' });

  test('builds subject data from an order', () => {
    expect(data.customerFirstName).toBe('Riya');
    expect(data.itemCount).toBe(3);
    expect(data.storeName).toBe('Kurta House');
    expect(data.orderNumber).toBe('#1042');
  });

  test('conditions: all must pass', () => {
    expect(evaluateConditions([
      { field: 'order_total', operator: 'gte', value: 1000 },
      { field: 'payment_method', operator: 'contains', value: 'COD' },
      { field: 'shipping_state', operator: 'in', value: 'gujarat, maharashtra' }
    ], data).passed).toBe(true);

    const result = evaluateConditions([
      { field: 'order_total', operator: 'gt', value: 2000 },
      { field: 'product_name', operator: 'contains', value: 'kurta' }
    ], data);
    expect(result.passed).toBe(false);
    expect(result.failed).toHaveLength(1);
    expect(evaluateConditions([{ field: 'nope', operator: 'eq', value: 1 }], data).passed).toBe(false);
  });

  test('variables fill in slot order and use fallbacks', () => {
    const { parameters, missing } = resolveVariables([
      { slot: '2', source: 'order_number' },
      { slot: '1', source: 'customer_first_name' },
      { slot: '3', source: 'tracking_number', fallback: 'soon' }
    ], data);
    expect(parameters).toEqual(['Riya', '#1042', 'soon']);
    expect(missing).toEqual([]);
    expect(resolveVariables([{ slot: '1', source: 'tracking_url' }], data).missing).toEqual(['1']);
  });

  test('counts body variables', () => {
    expect(countBodyVariables(approvedTemplate())).toBe(2);
  });

  test('quiet hours across midnight push the send to the end time', () => {
    const quiet = { enabled: true, start: '21:00', end: '09:00', timezone: 'Asia/Kolkata' };
    // 23:30 IST = 18:00 UTC
    const late = new Date('2026-12-05T18:00:00Z');
    expect(quietHoursEnd(late, quiet).toISOString()).toBe('2026-12-06T03:30:00.000Z'); // 09:00 IST
    // 12:00 IST is outside quiet hours
    expect(quietHoursEnd(new Date('2026-12-05T06:30:00Z'), quiet)).toBeNull();
    expect(quietHoursEnd(late, { ...quiet, enabled: false })).toBeNull();
  });

  test('picks the first valid phone by priority', () => {
    expect(pickPhone(buildSubjectData('order', order, { shippingPhone: '123' }))).toBe('919876543210');
    expect(pickPhone(buildSubjectData('order', order, { shippingPhone: '+1 415 555 0100' }))).toBe('14155550100');
    expect(pickPhone(buildSubjectData('order', { customerPhone: '' }))).toBe('');
  });

  test('sanitize rejects unknown triggers, fields and actions', () => {
    const { errors } = sanitizeAutomationInput({
      name: 'X',
      trigger: { event: 'cart_abandoned' },
      conditions: [{ field: 'payment_method', operator: 'eq', value: 'cod' }],
      steps: [{ templateName: 't', variables: [{ slot: '1', source: 'tracking_url' }], buttonActions: [{ index: 0, action: 'refund' }] }]
    });
    expect(errors.join(' ')).toMatch(/does not apply/);
    expect(errors.join(' ')).toMatch(/not available for this trigger/);
    expect(errors.join(' ')).toMatch(/unknown button action/);
    expect(sanitizeAutomationInput({ trigger: { event: 'order_created' } }).errors).toContain('Name is required.');
  });

  test('sanitize keeps only known fields', () => {
    const { value, errors } = sanitizeAutomationInput({
      name: '  COD confirm ', status: 'active', adminId: 'x',
      trigger: { event: 'order_created' },
      steps: [{ delayMinutes: '15', templateName: 'order_confirm' }],
      rules: { quietHours: { enabled: true, start: '22:00', end: '08:00' }, frequencyCapDays: 3 }
    });
    expect(errors).toEqual([]);
    expect(value.name).toBe('COD confirm');
    expect(value.status).toBeUndefined();
    expect(value.adminId).toBeUndefined();
    expect(value.steps[0].delayMinutes).toBe(15);
    expect(value.rules.quietHours.timezone).toBe('Asia/Kolkata');
  });

  test('activation needs an approved template with every variable filled', () => {
    const automation = {
      trigger: { event: 'order_created' },
      steps: [{ templateName: 'order_confirm', templateLanguage: 'en_US', variables: [{ slot: '1', source: 'customer_first_name' }], buttonActions: [{ index: 2, action: 'mark_confirmed' }] }]
    };
    const templates = new Map([['order_confirm|en_US', approvedTemplate()]]);
    const check = validateForActivation(automation, templates);
    expect(check.valid).toBe(false);
    expect(check.errors).toEqual(expect.arrayContaining([
      'Message 1: fill variable {{2}}.',
      'Message 1: button 3 does not exist on this template.'
    ]));

    automation.steps[0].variables.push({ slot: '2', source: 'order_number' });
    automation.steps[0].buttonActions = [{ index: 0, action: 'mark_confirmed' }];
    expect(validateForActivation(automation, templates).valid).toBe(true);
    expect(validateForActivation(automation, templates, { whatsappConnected: false }).valid).toBe(false);
    expect(validateForActivation(automation, new Map([['order_confirm|en_US', approvedTemplate({ status: 'PENDING' })]])).valid).toBe(false);
    expect(validateForActivation({ ...automation, steps: [] }, templates).errors).toContain('Add at least one message.');
  });

  test('activation asks for a header link on media templates', () => {
    const template = approvedTemplate({ components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Hi' }] });
    const automation = { trigger: { event: 'order_created' }, steps: [{ templateName: 'order_confirm', templateLanguage: 'en_US' }] };
    expect(validateForActivation(automation, new Map([['order_confirm|en_US', template]])).errors)
      .toContain('Message 1: this template needs a image header link.');
  });
});
