/**
 * Bridge between store webhooks and the automation engine.
 *
 * The webhook code calls these after an order or cart is saved. They never
 * throw, and they do nothing (no extra queries) while the global
 * `automationEngineEnabled` switch is off, so the old flow is unchanged.
 *
 * Each emit returns the set of events an automation actually started for,
 * so the caller can skip the old fixed-template message for those events
 * and the customer never gets two messages for the same thing.
 */
const mongoose = require('mongoose');
const AutomationRun = require('../../models/AutomationRun');
const AutomationMessage = require('../../models/AutomationMessage');
const { isFeatureEnabled } = require('../featureFlagService');
const engine = require('./engine');
const { phoneKey } = require('./rules');

const RECOVERY_WINDOW_DAYS = 7;

// No database (unit tests with other models mocked): behave as if the engine is off.
const dbReady = () => mongoose.connection.readyState === 1 || Boolean(AutomationRun.findOne?.mock);
const engineOn = async () => dbReady() && isFeatureEnabled(engine.ENGINE_FLAG);

const toPlain = (doc) => (doc && typeof doc.toObject === 'function' ? doc.toObject() : doc || {});
const digits = (value) => String(value || '').replace(/\D/g, '');

/** Details the Order model does not keep (payment method, per-address phones, tracking link). */
function contextFromPayload(source, payload = {}, trackingInfo = {}) {
  const data = payload?.order || payload || {};
  const context = {};
  if (source === 'shopify') {
    const gateways = Array.isArray(data.payment_gateway_names) ? data.payment_gateway_names.filter(Boolean) : [];
    context.paymentMethod = gateways.join(', ') || data.gateway || '';
    context.shippingPhone = data.shipping_address?.phone || '';
    context.billingPhone = data.billing_address?.phone || '';
    context.currency = data.currency || data.presentment_currency || '';
  } else if (source === 'woocommerce') {
    context.paymentMethod = data.payment_method_title || data.payment_method || '';
    context.shippingPhone = data.shipping?.phone || '';
    context.billingPhone = data.billing?.phone || '';
    context.currency = data.currency || '';
  } else {
    context.paymentMethod = data.payment_method || data.paymentMethod || '';
  }
  const trackingUrl = trackingInfo.trackingUrl || data.tracking_url || data.trackingUrl;
  if (trackingUrl) context.trackingUrl = trackingUrl;
  const fulfillments = Array.isArray(data.fulfillments) ? data.fulfillments : [];
  const carrier = trackingInfo.carrier || fulfillments.map((f) => f?.tracking_company).filter(Boolean).pop() || data.tracking_company;
  if (carrier) context.carrier = carrier;
  Object.keys(context).forEach((key) => { if (!context[key]) delete context[key]; });
  return context;
}

/** Which automation triggers an order save represents. */
function orderEventsFor({ isUpdate, order, oldStatus = null, oldPaymentStatus = null }) {
  const events = [];
  const status = order?.status;
  const paid = order?.paymentStatus === 'completed';
  if (!isUpdate) {
    events.push('order_created');
    if (paid) events.push('order_paid');
    return events;
  }
  if (paid && oldPaymentStatus !== 'completed') events.push('order_paid');
  if (status !== oldStatus) {
    if (status === 'shipped') events.push('order_fulfilled');
    if (status === 'delivered') events.push('order_delivered');
    if (status === 'cancelled') events.push('order_cancelled');
  }
  return events;
}

/**
 * Credits the latest cart-recovery automation message sent to this
 * customer in the last 7 days with the new order.
 */
async function attributeRecovery(adminId, order) {
  const key = phoneKey(order.customerPhone);
  if (!key) return null;
  const since = new Date(Date.now() - RECOVERY_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const runs = await AutomationRun.find({
    adminId,
    phoneKey: key,
    triggerEvent: 'cart_abandoned',
    createdAt: { $gte: since }
  }).select('_id').lean();
  if (!runs.length) return null;
  return AutomationMessage.findOneAndUpdate(
    { runId: { $in: runs.map((r) => r._id) }, status: { $in: ['sent', 'delivered', 'read'] }, result: null, isTest: { $ne: true } },
    { $set: { result: 'recovered', resultOrderId: order._id, resultOrderNumber: order.externalOrderNumber || order.orderId, resultValue: Number(order.totalAmount) || 0 } },
    { sort: { createdAt: -1 }, new: true }
  );
}

/**
 * Called after an order webhook is saved. Returns a Set of the events an
 * automation started for (empty while the engine is off).
 */
async function emitOrderEvents({ adminId, source = 'custom', order, isUpdate = false, oldStatus = null, oldPaymentStatus = null, payload = null, trackingInfo = {}, events = null }) {
  // New orders count from when they were placed (so a sync of old orders sends nothing);
  // status changes count from now.
  const handled = new Set();
  try {
    if (!adminId || !order) return handled;
    if (!(await engineOn())) return handled;

    const plain = toPlain(order);
    const list = events || orderEventsFor({ isUpdate, order: plain, oldStatus, oldPaymentStatus });
    if (!list.length) return handled;

    if (!isUpdate) {
      // A new order ends waiting cart reminders and counts as a recovery.
      const phone = digits(plain.customerPhone);
      if (phone) await engine.stopRunsForCustomer(adminId, phone, 'customer_ordered');
      await attributeRecovery(adminId, plain).catch((err) => console.error('Automation recovery credit failed:', err.message));
    }

    const context = contextFromPayload(source, payload, trackingInfo);
    const occurredAt = !isUpdate && plain.orderDate ? new Date(plain.orderDate) : new Date();
    const platform = ['shopify', 'woocommerce'].includes(source) ? source : 'any';
    for (const event of list) {
      const result = await engine.handleEvent({
        adminId,
        event,
        subjectId: plain._id,
        externalId: plain.externalOrderId || plain.orderId,
        platform,
        context,
        occurredAt,
        doc: plain
      });
      // "already_started" also counts: the automation owns this event for this order.
      if (result.results?.some((r) => r.started || r.skipped === 'already_started')) handled.add(event);
    }
  } catch (error) {
    console.error('❌ Automation order events failed:', error.message);
  }
  return handled;
}

/** Called when a checkout is first saved as abandoned. */
async function emitCartAbandoned({ adminId, cart, source = 'shopify', payload = null }) {
  const handled = new Set();
  try {
    if (!adminId || !cart || cart.status !== 'abandoned') return handled;
    if (!(await engineOn())) return handled;
    const plain = toPlain(cart);
    const result = await engine.handleEvent({
      adminId,
      event: 'cart_abandoned',
      subjectId: plain._id,
      externalId: plain.cartId,
      platform: source,
      context: contextFromPayload(source, payload),
      doc: plain
    });
    if (result.results?.some((r) => r.started || r.skipped === 'already_started')) handled.add('cart_abandoned');
  } catch (error) {
    console.error('❌ Automation cart event failed:', error.message);
  }
  return handled;
}

/** True when an automation already owns this cart, so the old reminder must not send. */
async function cartHandledByAutomation(cart) {
  try {
    if (!cart?._id) return false;
    if (!(await engineOn())) return false;
    const run = await AutomationRun.findOne({
      'subject.type': 'cart',
      'subject.id': cart._id,
      triggerEvent: 'cart_abandoned',
      status: { $ne: 'skipped' }
    }).select('_id').lean();
    return Boolean(run);
  } catch (error) {
    console.error('❌ Automation cart check failed:', error.message);
    return false;
  }
}

module.exports = {
  contextFromPayload,
  orderEventsFor,
  attributeRecovery,
  emitOrderEvents,
  emitCartAbandoned,
  cartHandledByAutomation
};
