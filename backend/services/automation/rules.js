/**
 * Pure automation logic (no database, no network): turning an order or cart
 * into data, checking conditions, filling template variables, quiet hours,
 * picking the phone number and validating what a merchant saves.
 */
const {
  TRIGGER_MAP,
  CONDITION_FIELD_MAP,
  VARIABLE_SOURCE_MAP,
  BUTTON_ACTION_KEYS,
  OPERATORS,
  MAX_STEPS,
  DELAY_LIMIT_MINUTES
} = require('./catalog');

const clean = (value) => (value === undefined || value === null ? '' : String(value).trim());

function formatAmount(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function itemsText(items) {
  if (!Array.isArray(items) || !items.length) return '';
  const names = items
    .map((item) => {
      const name = clean(item.productName || item.name || item.title);
      if (!name) return '';
      const qty = Number(item.quantity) || 1;
      return `${name} x${qty}`;
    })
    .filter(Boolean);
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 3).join(', ')} +${names.length - 3} more`;
}

/**
 * Normalises an Order or AbandonedCart (plus event context such as payment
 * method or tracking URL) into one flat object the rules work on.
 */
function buildSubjectData(subjectType, doc = {}, context = {}, admin = {}) {
  const source = doc || {};
  const ctx = context || {};
  const items = Array.isArray(source.items) ? source.items : [];
  const customerName = clean(source.customerName || ctx.customerName);
  const address = source.shippingAddress || {};

  return {
    subjectType,
    customerName,
    customerFirstName: customerName.split(/\s+/)[0] || '',
    phones: {
      shipping: clean(ctx.shippingPhone),
      billing: clean(ctx.billingPhone),
      customer: clean(source.customerPhone || ctx.customerPhone)
    },
    storeName: clean(ctx.storeName || admin.businessName || admin.name),
    currency: clean(ctx.currency || admin.currency),
    orderNumber: clean(source.externalOrderNumber || source.orderId || ctx.orderNumber),
    total: Number(source.totalAmount) || 0,
    items,
    itemCount: items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0),
    productNames: items.map((item) => clean(item.productName || item.name || item.title).toLowerCase()).filter(Boolean),
    status: clean(source.status),
    paymentStatus: clean(source.paymentStatus || ctx.paymentStatus),
    paymentMethod: clean(ctx.paymentMethod),
    trackingNumber: clean(source.trackingNumber || ctx.trackingNumber),
    trackingUrl: clean(ctx.trackingUrl),
    carrier: clean(source.carrier || ctx.carrier),
    shippingCity: clean(address.city || ctx.shippingCity),
    shippingState: clean(address.state || ctx.shippingState),
    shippingCountry: clean(address.country || ctx.shippingCountry),
    checkoutUrl: clean(source.checkoutUrl || ctx.checkoutUrl)
  };
}

function fieldValue(field, data) {
  switch (field) {
    case 'order_total': return data.total;
    case 'item_count': return data.itemCount;
    case 'product_name': return data.productNames.join(' | ');
    case 'payment_status': return data.paymentStatus.toLowerCase();
    case 'payment_method': return data.paymentMethod.toLowerCase();
    case 'shipping_city': return data.shippingCity.toLowerCase();
    case 'shipping_state': return data.shippingState.toLowerCase();
    case 'shipping_country': return data.shippingCountry.toLowerCase();
    default: return undefined;
  }
}

function compare(operator, actual, expected, type) {
  if (type === 'number') {
    const a = Number(actual);
    const b = Number(expected);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    switch (operator) {
      case 'eq': return a === b;
      case 'neq': return a !== b;
      case 'gt': return a > b;
      case 'gte': return a >= b;
      case 'lt': return a < b;
      case 'lte': return a <= b;
      default: return false;
    }
  }
  const a = clean(actual).toLowerCase();
  const list = (Array.isArray(expected) ? expected : String(expected ?? '').split(','))
    .map((v) => clean(v).toLowerCase())
    .filter(Boolean);
  const b = clean(Array.isArray(expected) ? expected[0] : expected).toLowerCase();
  switch (operator) {
    case 'eq': return a === b;
    case 'neq': return a !== b;
    case 'contains': return Boolean(b) && a.includes(b);
    case 'not_contains': return !b || !a.includes(b);
    case 'in': return list.includes(a);
    case 'not_in': return !list.includes(a);
    default: return false;
  }
}

/** All conditions must pass (AND). Returns the ones that failed. */
function evaluateConditions(conditions, data) {
  const failed = [];
  for (const condition of conditions || []) {
    const def = CONDITION_FIELD_MAP.get(condition.field);
    if (!def) {
      failed.push({ ...condition, reason: 'unknown_field' });
      continue;
    }
    if (!compare(condition.operator, fieldValue(condition.field, data), condition.value, def.type)) {
      failed.push(condition);
    }
  }
  return { passed: failed.length === 0, failed };
}

function variableValue(source, data) {
  switch (source) {
    case 'customer_name': return data.customerName;
    case 'customer_first_name': return data.customerFirstName;
    case 'store_name': return data.storeName;
    case 'order_number': return data.orderNumber;
    case 'order_total': return data.total ? formatAmount(data.total) : '';
    case 'order_items': return itemsText(data.items);
    case 'order_status': return data.status;
    case 'payment_method': return data.paymentMethod;
    case 'tracking_number': return data.trackingNumber;
    case 'tracking_url': return data.trackingUrl;
    case 'carrier': return data.carrier;
    case 'shipping_city': return data.shippingCity;
    case 'checkout_url': return data.checkoutUrl;
    default: return '';
  }
}

/**
 * Fills {{1}}, {{2}} ... in slot order. Meta rejects empty parameters, so a
 * slot with no value and no fallback is reported as missing.
 */
function resolveVariables(variables, data) {
  const sorted = [...(variables || [])].sort((a, b) => Number(a.slot) - Number(b.slot));
  const parameters = [];
  const missing = [];
  for (const variable of sorted) {
    const value = clean(variableValue(variable.source, data)) || clean(variable.fallback);
    if (!value) missing.push(String(variable.slot));
    parameters.push(value);
  }
  return { parameters, missing };
}

/** Counts {{n}} placeholders in a template's body. */
function countBodyVariables(template) {
  const body = (template?.components || []).find((c) => String(c.type).toUpperCase() === 'BODY');
  const matches = String(body?.text || '').match(/\{\{\s*(\d+)\s*\}\}/g) || [];
  return new Set(matches.map((m) => m.replace(/\D/g, ''))).size;
}

function templateHeaderFormat(template) {
  const header = (template?.components || []).find((c) => String(c.type).toUpperCase() === 'HEADER');
  return header ? String(header.format || 'TEXT').toUpperCase() : null;
}

function quickReplyCount(template) {
  const buttons = (template?.components || []).find((c) => String(c.type).toUpperCase() === 'BUTTONS');
  return (buttons?.buttons || []).filter((b) => String(b?.type).toUpperCase() === 'QUICK_REPLY').length;
}

function toMinutes(hhmm) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clean(hhmm));
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

function localMinutes(date, timezone) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(date);
    const h = Number(parts.find((p) => p.type === 'hour')?.value);
    const m = Number(parts.find((p) => p.type === 'minute')?.value);
    return h * 60 + m;
  } catch (err) {
    return date.getUTCHours() * 60 + date.getUTCMinutes();
  }
}

/**
 * If `date` falls inside quiet hours, returns the time they end; otherwise
 * returns null (send now). Handles windows that cross midnight (21:00-09:00).
 */
function quietHoursEnd(date, quietHours) {
  if (!quietHours?.enabled) return null;
  const start = toMinutes(quietHours.start);
  const end = toMinutes(quietHours.end);
  if (start === null || end === null || start === end) return null;
  const now = localMinutes(date, quietHours.timezone);
  const inside = start < end ? now >= start && now < end : now >= start || now < end;
  if (!inside) return null;
  const wait = (end - now + 1440) % 1440;
  const result = new Date(date.getTime() + wait * 60000);
  result.setSeconds(0, 0);
  return result;
}

function normalisePhone(value) {
  // Placeholders like "shopify-order-123..." or an email used as phone are not numbers.
  if (/[a-z@]/i.test(clean(value))) return '';
  const digits = clean(value).replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 ? digits : '';
}

/** Last 10 digits: matches the same customer across "+91 ...", "91..." and "1..." prefixes. */
function phoneKey(value) {
  if (/[a-z@]/i.test(clean(value))) return '';
  const d = clean(value).replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : '';
}

function pickPhone(data, priority = ['shipping', 'billing', 'customer']) {
  for (const key of priority) {
    const phone = normalisePhone(data.phones?.[key]);
    if (phone) return phone;
  }
  return '';
}

function toNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

/**
 * Checks and cleans what a merchant sends when creating or editing an
 * automation. Only known fields are kept. Returns { value, errors }.
 */
function sanitizeAutomationInput(input = {}, { partial = false } = {}) {
  const errors = [];
  const value = {};

  if (input.name !== undefined || !partial) {
    const name = clean(input.name);
    if (!name) errors.push('Name is required.');
    else if (name.length > 120) errors.push('Name must be 120 characters or less.');
    value.name = name;
  }
  if (input.description !== undefined) value.description = clean(input.description).slice(0, 300);

  let subject = null;
  if (input.trigger !== undefined || !partial) {
    const event = clean(input.trigger?.event);
    const trigger = TRIGGER_MAP.get(event);
    if (!trigger) errors.push('Choose a valid trigger.');
    else subject = trigger.subject;
    const platform = clean(input.trigger?.platform) || 'any';
    if (!['any', 'shopify', 'woocommerce'].includes(platform)) errors.push('Platform must be any, shopify or woocommerce.');
    value.trigger = { event, platform };
  }

  if (input.conditions !== undefined) {
    if (!Array.isArray(input.conditions)) errors.push('Conditions must be a list.');
    else {
      value.conditions = input.conditions.slice(0, 10).map((c, i) => {
        const def = CONDITION_FIELD_MAP.get(clean(c?.field));
        const operator = clean(c?.operator);
        if (!def) errors.push(`Condition ${i + 1}: unknown field.`);
        else if (!OPERATORS[def.type].includes(operator)) errors.push(`Condition ${i + 1}: operator not allowed for ${def.label}.`);
        else if (subject && !def.subjects.includes(subject)) errors.push(`Condition ${i + 1}: ${def.label} does not apply to this trigger.`);
        return { field: clean(c?.field), operator, value: c?.value ?? '' };
      });
    }
  }

  if (input.steps !== undefined) {
    if (!Array.isArray(input.steps)) errors.push('Steps must be a list.');
    else {
      if (input.steps.length > MAX_STEPS) errors.push(`An automation can have at most ${MAX_STEPS} messages.`);
      value.steps = input.steps.slice(0, MAX_STEPS).map((s, i) => {
        const delay = Math.round(toNumber(s?.delayMinutes, 0));
        if (delay < 0 || delay > DELAY_LIMIT_MINUTES) errors.push(`Message ${i + 1}: wait must be between 0 and 30 days.`);
        const variables = (Array.isArray(s?.variables) ? s.variables : []).slice(0, 20).map((v) => {
          const source = clean(v?.source);
          if (!VARIABLE_SOURCE_MAP.has(source)) errors.push(`Message ${i + 1}: unknown variable source "${source}".`);
          else if (subject && !VARIABLE_SOURCE_MAP.get(source).subjects.includes(subject)) {
            errors.push(`Message ${i + 1}: ${VARIABLE_SOURCE_MAP.get(source).label} is not available for this trigger.`);
          }
          return { slot: clean(v?.slot), source, fallback: clean(v?.fallback).slice(0, 200) };
        });
        const buttonActions = (Array.isArray(s?.buttonActions) ? s.buttonActions : []).slice(0, 10).map((b) => {
          const action = clean(b?.action) || 'none';
          if (!BUTTON_ACTION_KEYS.has(action)) errors.push(`Message ${i + 1}: unknown button action "${action}".`);
          return { index: Math.max(0, Math.round(toNumber(b?.index, 0))), action };
        });
        const step = {
          delayMinutes: Math.min(Math.max(delay, 0), DELAY_LIMIT_MINUTES),
          templateId: s?.templateId || null,
          templateName: clean(s?.templateName),
          templateLanguage: clean(s?.templateLanguage) || 'en_US',
          templateCategory: clean(s?.templateCategory),
          headerMediaUrl: clean(s?.headerMediaUrl),
          variables,
          buttonActions
        };
        if (s?._id) step._id = s._id;
        return step;
      });
    }
  }

  if (input.rules !== undefined) {
    const r = input.rules || {};
    const q = r.quietHours || {};
    const rules = {
      stopOnOrder: r.stopOnOrder !== undefined ? Boolean(r.stopOnOrder) : true,
      quietHours: {
        enabled: Boolean(q.enabled),
        start: clean(q.start) || '21:00',
        end: clean(q.end) || '09:00',
        timezone: clean(q.timezone) || 'Asia/Kolkata'
      },
      frequencyCapDays: Math.round(toNumber(r.frequencyCapDays, 0)),
      minCartValue: toNumber(r.minCartValue, 0)
    };
    if (rules.quietHours.enabled && (toMinutes(rules.quietHours.start) === null || toMinutes(rules.quietHours.end) === null)) {
      errors.push('Quiet hours must use HH:mm times.');
    }
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: rules.quietHours.timezone });
    } catch (err) {
      errors.push('Quiet hours timezone is not valid.');
    }
    if (rules.frequencyCapDays < 0 || rules.frequencyCapDays > 365) errors.push('Frequency cap must be 0 to 365 days.');
    if (rules.minCartValue < 0) errors.push('Minimum value cannot be negative.');
    value.rules = rules;
  }

  if (input.phonePriority !== undefined) {
    const allowed = ['shipping', 'billing', 'customer'];
    const list = (Array.isArray(input.phonePriority) ? input.phonePriority : []).map(clean).filter((p) => allowed.includes(p));
    value.phonePriority = list.length ? [...new Set(list)] : allowed;
  }

  return { value, errors };
}

/**
 * Checks an automation is ready to go live. `templates` maps
 * "name|language" to the merchant's Template documents.
 */
function validateForActivation(automation, templates = new Map(), { whatsappConnected = true } = {}) {
  const errors = [];
  if (!whatsappConnected) errors.push('Connect WhatsApp before turning on automations.');
  const trigger = TRIGGER_MAP.get(automation?.trigger?.event);
  if (!trigger) errors.push('Choose a valid trigger.');
  const steps = automation?.steps || [];
  if (!steps.length) errors.push('Add at least one message.');

  steps.forEach((step, i) => {
    const label = `Message ${i + 1}`;
    if (!step.templateName) {
      errors.push(`${label}: choose a template.`);
      return;
    }
    const template = templates.get(`${step.templateName}|${step.templateLanguage}`);
    if (!template) {
      errors.push(`${label}: template "${step.templateName}" (${step.templateLanguage}) was not found.`);
      return;
    }
    if (template.status !== 'APPROVED') errors.push(`${label}: template "${step.templateName}" is not approved by Meta yet.`);

    const needed = countBodyVariables(template);
    const slots = new Set((step.variables || []).map((v) => String(v.slot)));
    for (let n = 1; n <= needed; n += 1) {
      if (!slots.has(String(n))) errors.push(`${label}: fill variable {{${n}}}.`);
    }
    const header = templateHeaderFormat(template);
    if (header && header !== 'TEXT' && !step.headerMediaUrl) {
      errors.push(`${label}: this template needs a ${header.toLowerCase()} header link.`);
    }
    const replies = quickReplyCount(template);
    (step.buttonActions || []).forEach((b) => {
      if (b.action !== 'none' && b.index >= replies) errors.push(`${label}: button ${b.index + 1} does not exist on this template.`);
    });
  });

  return { valid: errors.length === 0, errors };
}

module.exports = {
  buildSubjectData,
  evaluateConditions,
  resolveVariables,
  countBodyVariables,
  templateHeaderFormat,
  quickReplyCount,
  quietHoursEnd,
  normalisePhone,
  pickPhone,
  phoneKey,
  sanitizeAutomationInput,
  validateForActivation,
  itemsText,
  formatAmount
};
