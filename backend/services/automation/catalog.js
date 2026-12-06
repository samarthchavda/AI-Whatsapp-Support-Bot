/**
 * Everything a merchant can pick in the automation builder: triggers,
 * conditions, template variables, button actions and ready-made presets.
 * The frontend reads this through GET /api/automations/catalog, and the
 * backend validates saved automations against it.
 */

const TRIGGERS = [
  { key: 'order_created', label: 'Order placed', subject: 'order', description: 'A new order is created in your store.' },
  { key: 'order_paid', label: 'Order paid', subject: 'order', description: 'Payment for an order is completed.' },
  { key: 'order_fulfilled', label: 'Order shipped', subject: 'order', description: 'An order is fulfilled or gets a tracking number.' },
  { key: 'order_delivered', label: 'Order delivered', subject: 'order', description: 'An order is marked as delivered.' },
  { key: 'order_cancelled', label: 'Order cancelled', subject: 'order', description: 'An order is cancelled.' },
  { key: 'cart_abandoned', label: 'Cart abandoned', subject: 'cart', description: 'A shopper leaves checkout without paying.' }
];

const OPERATORS = {
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte'],
  string: ['eq', 'neq', 'contains', 'not_contains'],
  enum: ['eq', 'neq', 'in', 'not_in']
};

const OPERATOR_LABELS = {
  eq: 'is', neq: 'is not', gt: 'is more than', gte: 'is at least', lt: 'is less than', lte: 'is at most',
  contains: 'contains', not_contains: 'does not contain', in: 'is one of', not_in: 'is not one of'
};

// subjects: which trigger subjects ('order' / 'cart') the field works with
const CONDITION_FIELDS = [
  { key: 'order_total', label: 'Order total', type: 'number', subjects: ['order', 'cart'] },
  { key: 'item_count', label: 'Number of items', type: 'number', subjects: ['order', 'cart'] },
  { key: 'product_name', label: 'Product name', type: 'string', subjects: ['order', 'cart'] },
  { key: 'payment_status', label: 'Payment status', type: 'enum', subjects: ['order'], options: ['pending', 'completed', 'failed', 'refunded'] },
  { key: 'payment_method', label: 'Payment method', type: 'string', subjects: ['order'] },
  { key: 'shipping_city', label: 'Shipping city', type: 'string', subjects: ['order'] },
  { key: 'shipping_state', label: 'Shipping state', type: 'string', subjects: ['order'] },
  { key: 'shipping_country', label: 'Shipping country', type: 'string', subjects: ['order'] }
];

const VARIABLE_SOURCES = [
  { key: 'customer_name', label: 'Customer full name', subjects: ['order', 'cart'], sample: 'Riya Shah' },
  { key: 'customer_first_name', label: 'Customer first name', subjects: ['order', 'cart'], sample: 'Riya' },
  { key: 'store_name', label: 'Store name', subjects: ['order', 'cart'], sample: 'Your Store' },
  { key: 'order_number', label: 'Order number', subjects: ['order'], sample: '#1042' },
  { key: 'order_total', label: 'Order total', subjects: ['order', 'cart'], sample: '1,499' },
  { key: 'order_items', label: 'Items list', subjects: ['order', 'cart'], sample: 'Cotton Kurta x1' },
  { key: 'order_status', label: 'Order status', subjects: ['order'], sample: 'shipped' },
  { key: 'payment_method', label: 'Payment method', subjects: ['order'], sample: 'COD' },
  { key: 'carrier', label: 'Courier name', subjects: ['order'], sample: 'Delhivery' },
  { key: 'tracking_number', label: 'Tracking number', subjects: ['order'], sample: 'AWB123456' },
  { key: 'tracking_url', label: 'Tracking link', subjects: ['order'], sample: 'https://track.example.com/AWB123456' },
  { key: 'shipping_city', label: 'Shipping city', subjects: ['order'], sample: 'Ahmedabad' },
  { key: 'checkout_url', label: 'Checkout link', subjects: ['cart'], sample: 'https://store.example.com/checkout' },
  { key: 'static_text', label: 'Fixed text (use fallback)', subjects: ['order', 'cart'], sample: '' }
];

// Quick reply button actions. Store write-back actions (cancel/confirm in Shopify)
// come later; these only touch Kwickbot data.
const BUTTON_ACTIONS = [
  { key: 'none', label: 'Do nothing' },
  { key: 'open_live_chat', label: 'Hand over to live chat' },
  { key: 'mark_confirmed', label: 'Mark order confirmed' },
  { key: 'mark_cancel_requested', label: 'Mark cancel requested' }
];

const DELAY_LIMIT_MINUTES = 60 * 24 * 30;
const MAX_STEPS = 5;

const PRESETS = [
  {
    key: 'cod_confirmation',
    name: 'COD order confirmation',
    description: 'Ask cash-on-delivery buyers to confirm their order on WhatsApp.',
    trigger: { event: 'order_created', platform: 'any' },
    conditions: [{ field: 'payment_method', operator: 'contains', value: 'cod' }],
    steps: [{ delayMinutes: 0, mappedEvent: 'order_confirmation', buttonActions: [{ index: 0, action: 'mark_confirmed' }, { index: 1, action: 'mark_cancel_requested' }] }],
    rules: { stopOnOrder: false }
  },
  {
    key: 'order_confirmation',
    name: 'Order confirmation',
    description: 'Thank the customer and share order details right after purchase.',
    trigger: { event: 'order_created', platform: 'any' },
    conditions: [],
    steps: [{ delayMinutes: 0, mappedEvent: 'order_confirmation' }],
    rules: { stopOnOrder: false }
  },
  {
    key: 'shipping_update',
    name: 'Shipping update',
    description: 'Send the tracking number when the order ships.',
    trigger: { event: 'order_fulfilled', platform: 'any' },
    conditions: [],
    steps: [{ delayMinutes: 0, mappedEvent: 'order_shipped' }],
    rules: { stopOnOrder: false }
  },
  {
    key: 'delivery_feedback',
    name: 'Delivered + feedback',
    description: 'Check in a day after delivery and ask for feedback.',
    trigger: { event: 'order_delivered', platform: 'any' },
    conditions: [],
    steps: [{ delayMinutes: 60 * 24, mappedEvent: 'order_delivered', buttonActions: [{ index: 0, action: 'open_live_chat' }] }],
    rules: { stopOnOrder: false }
  },
  {
    key: 'order_cancelled',
    name: 'Cancellation notice',
    description: 'Let the customer know their order was cancelled.',
    trigger: { event: 'order_cancelled', platform: 'any' },
    conditions: [],
    steps: [{ delayMinutes: 0, mappedEvent: 'order_cancelled' }],
    rules: { stopOnOrder: false }
  },
  {
    key: 'cart_recovery',
    name: 'Abandoned cart recovery',
    description: 'Remind shoppers about their cart after 1 hour, then again after 24 hours.',
    trigger: { event: 'cart_abandoned', platform: 'any' },
    conditions: [],
    steps: [
      { delayMinutes: 60, mappedEvent: 'abandoned_cart' },
      { delayMinutes: 60 * 23, mappedEvent: 'abandoned_cart' }
    ],
    rules: { stopOnOrder: true, frequencyCapDays: 7, quietHours: { enabled: true, start: '21:00', end: '09:00' } }
  }
];

const TRIGGER_MAP = new Map(TRIGGERS.map((t) => [t.key, t]));
const CONDITION_FIELD_MAP = new Map(CONDITION_FIELDS.map((f) => [f.key, f]));
const VARIABLE_SOURCE_MAP = new Map(VARIABLE_SOURCES.map((v) => [v.key, v]));
const BUTTON_ACTION_KEYS = new Set(BUTTON_ACTIONS.map((b) => b.key));
const PRESET_MAP = new Map(PRESETS.map((p) => [p.key, p]));

function getCatalog() {
  return {
    triggers: TRIGGERS,
    operators: OPERATORS,
    operatorLabels: OPERATOR_LABELS,
    conditionFields: CONDITION_FIELDS,
    variableSources: VARIABLE_SOURCES,
    buttonActions: BUTTON_ACTIONS,
    presets: PRESETS.map(({ key, name, description, trigger, steps }) => ({
      key, name, description, trigger, stepCount: steps.length
    })),
    limits: { maxSteps: MAX_STEPS, maxDelayMinutes: DELAY_LIMIT_MINUTES }
  };
}

module.exports = {
  TRIGGERS,
  OPERATORS,
  OPERATOR_LABELS,
  CONDITION_FIELDS,
  VARIABLE_SOURCES,
  BUTTON_ACTIONS,
  PRESETS,
  TRIGGER_MAP,
  CONDITION_FIELD_MAP,
  VARIABLE_SOURCE_MAP,
  BUTTON_ACTION_KEYS,
  PRESET_MAP,
  MAX_STEPS,
  DELAY_LIMIT_MINUTES,
  getCatalog
};
