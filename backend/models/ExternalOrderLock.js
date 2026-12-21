const mongoose = require('mongoose');

// One row per store order while it is being saved. _id is unique, so only one
// webhook or sync, on any server process, can hold an order at a time.
const externalOrderLockSchema = new mongoose.Schema({
  _id: String,
  token: { type: String, required: true },
  expiresAt: { type: Date, required: true }
}, { versionKey: false });

externalOrderLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('ExternalOrderLock', externalOrderLockSchema);
