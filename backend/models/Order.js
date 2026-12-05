const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  orderId: {
    type: String,
    required: true,
    index: true
  },
  customerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Customer',
    required: true
  },
  customerPhone: {
    type: String,
    required: true
  },
  customerEmail: {
    type: String,
    lowercase: true,
    trim: true
  },
  customerName: {
    type: String,
    required: true
  },
  items: [{
    productId: String,
    productName: String,
    quantity: Number,
    price: Number
  }],
  totalAmount: {
    type: Number,
    required: true
  },
  status: {
    type: String,
    enum: ['pending', 'processing', 'shipped', 'delivered', 'cancelled', 'return_processing', 'returned'],
    default: 'pending'
  },
  shippingAddress: {
    street: String,
    city: String,
    state: String,
    zipCode: String,
    country: String
  },
  trackingNumber: {
    type: String,
    default: null
  },
  paymentStatus: {
    type: String,
    enum: ['pending', 'completed', 'failed', 'refunded'],
    default: 'pending'
  },
  orderDate: {
    type: Date,
    default: Date.now
  },
  estimatedDelivery: {
    type: Date
  },
  deliveredDate: {
    type: Date
  },
  returnRequestedDate: {
    type: Date
  },
  returnedDate: {
    type: Date
  },
  notes: String,
  // Set when the customer taps Confirm / Cancel on a WhatsApp automation message
  customerConfirmation: {
    status: { type: String, enum: [null, 'confirmed', 'cancel_requested'], default: null },
    at: { type: Date, default: null },
    source: { type: String, default: null }
  },
  csvFile: {
    filename: String,
    path: String,
    uploadedAt: Date
  },
  externalOrderId: {
    type: String,
    index: true
  },
  externalOrderNumber: {
    type: String
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin'
  },
  createdByName: String,
  admin: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    required: true,
    index: true
  }
}, { 
  timestamps: true 
});

// Index for faster queries
orderSchema.index({ customerPhone: 1, orderDate: -1 });
orderSchema.index({ admin: 1, orderDate: -1 });
orderSchema.index({ admin: 1, orderId: 1 }, { unique: true });

module.exports = mongoose.model('Order', orderSchema);
