export function normalizeWidgetPhone(value) {
  const formatted = String(value || '').trim();
  if (!/^\+?[\d\s().-]+$/.test(formatted)) return '';
  const digits = formatted.replace(/\D/g, '');
  return /^[1-9]\d{6,14}$/.test(digits) ? digits : '';
}

export function getConnectedWidgetPhone(status) {
  const active = (status?.connections || []).filter((connection) => connection.isActive !== false);
  const ordered = [...active.filter((connection) => connection.isPrimary), ...active.filter((connection) => !connection.isPrimary)];
  for (const connection of ordered) {
    const phone = normalizeWidgetPhone(connection.displayPhoneNumber);
    if (phone && phone !== String(connection.phoneNumberId)) return phone;
  }
  return '';
}
