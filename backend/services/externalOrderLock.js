const crypto = require('crypto');
const mongoose = require('mongoose');
const ExternalOrderLock = require('../models/ExternalOrderLock');

const LOCK_MS = 30 * 1000;
const WAIT_MS = 10 * 1000;
const RETRY_MS = 100;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Shopify sends "created" and "paid" for one order almost together. Without a
 * lock both find no saved order and both insert one. The second caller waits
 * here, then finds the first one's order and updates it.
 */
async function withExternalOrderLock(adminId, externalOrderId, work) {
  if (mongoose.connection.readyState !== 1) return work();

  const _id = `${adminId}:${externalOrderId}`;
  const token = crypto.randomUUID();
  const deadline = Date.now() + WAIT_MS;

  for (;;) {
    const now = new Date();
    try {
      // Takes a free lock (insert) or one left behind by a crashed process
      await ExternalOrderLock.findOneAndUpdate(
        { _id, expiresAt: { $lte: now } },
        { $set: { token, expiresAt: new Date(now.getTime() + LOCK_MS) } },
        { upsert: true }
      );
      break;
    } catch (error) {
      if (error.code !== 11000) throw error;
      if (Date.now() >= deadline) {
        throw new Error(`Order ${externalOrderId} is still being saved by another request`);
      }
      await sleep(RETRY_MS);
    }
  }

  try {
    return await work();
  } finally {
    await ExternalOrderLock.deleteOne({ _id, token }).catch(() => {});
  }
}

module.exports = { withExternalOrderLock };
