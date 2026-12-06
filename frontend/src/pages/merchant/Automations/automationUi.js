export const automationPath = (id = '') => `/dashboard/automations${id ? `/${id}` : ''}`;

export function errorText(error, fallback = 'Something went wrong. Please try again.') {
  return error?.response?.data?.error || error?.message || fallback;
}

export function templateBody(template) {
  return template?.components?.find(component => String(component.type).toUpperCase() === 'BODY')?.text || '';
}

export function templateVariables(template) {
  const values = [...templateBody(template).matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map(match => Number(match[1]));
  return [...new Set(values)].sort((a, b) => a - b);
}

export function quickReplies(template) {
  const buttons = template?.components?.find(component => String(component.type).toUpperCase() === 'BUTTONS')?.buttons || [];
  return buttons.filter(button => String(button.type).toUpperCase() === 'QUICK_REPLY');
}

export function newAutomation() {
  return {
    name: '', description: '', trigger: { event: 'order_created', platform: 'any' }, conditions: [],
    steps: [{ delayMinutes: 0, templateName: '', templateLanguage: 'en_US', variables: [], buttonActions: [], headerMediaUrl: '' }],
    rules: { stopOnOrder: false, quietHours: { enabled: false, start: '21:00', end: '09:00', timezone: 'Asia/Kolkata' }, frequencyCapDays: 0, minCartValue: 0 },
    phonePriority: ['shipping', 'billing', 'customer']
  };
}

export function normalizeAutomation(data) {
  const blank = newAutomation();
  return {
    ...blank, ...data,
    trigger: { ...blank.trigger, ...data.trigger },
    conditions: data.conditions || [],
    steps: data.steps || [],
    rules: { ...blank.rules, ...data.rules, quietHours: { ...blank.rules.quietHours, ...data.rules?.quietHours } }
  };
}

export function formatWait(minutes = 0) {
  if (!minutes) return 'Immediately';
  if (minutes % 1440 === 0) return `${minutes / 1440} day${minutes === 1440 ? '' : 's'} later`;
  if (minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? '' : 's'} later`;
  return `${minutes} minutes later`;
}

// Keeps a step's {{n}} slots when the trigger changes; a source that does not
// exist for the new trigger (e.g. checkout link on an order) is replaced.
export function remapVariables(variables = [], catalog, subject) {
  const allowed = (catalog?.variableSources || []).filter(source => source.subjects.includes(subject));
  const fallbackKey = allowed[0]?.key || 'static_text';
  return variables.map(variable => (allowed.some(source => source.key === variable.source)
    ? variable
    : { ...variable, source: fallbackKey }));
}
