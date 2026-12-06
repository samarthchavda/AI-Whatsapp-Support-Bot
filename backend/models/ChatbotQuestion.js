const mongoose = require('mongoose');

/** A customer question the chatbot could not answer, grouped by its wording. */
const chatbotQuestionSchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  chatbotId: { type: mongoose.Schema.Types.ObjectId, ref: 'Chatbot', required: true },
  key: { type: String, required: true },               // normalised question text
  question: { type: String, required: true, maxlength: 500 },
  count: { type: Number, default: 1 },
  lastAskedAt: { type: Date, default: Date.now },
  resolved: { type: Boolean, default: false }
}, { timestamps: true });

chatbotQuestionSchema.index({ chatbotId: 1, key: 1 }, { unique: true });
chatbotQuestionSchema.index({ chatbotId: 1, resolved: 1, count: -1 });

module.exports = mongoose.model('ChatbotQuestion', chatbotQuestionSchema);
