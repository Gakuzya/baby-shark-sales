const mongoose = require('mongoose');

/**
 * Mongoose schema for customers and debt balances.
 */
const customerSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true,
      default: 'default_user'
    },
    legacyId: { type: String, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, trim: true, default: '' },
    debtAmount: {
      type: Number,
      default: 0,
      min: [0, 'Сумма долга не может быть отрицательной']
    }
  },
  { timestamps: true }
);

customerSchema.index({ userId: 1, name: 1 });

module.exports = mongoose.models.Customer || mongoose.model('Customer', customerSchema);
