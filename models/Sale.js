const mongoose = require('mongoose');

/**
 * Mongoose schema for sales transactions.
 * Stores point-in-time pricing, cost, and net profit so historical analytics remain accurate
 * even after catalog price updates or product soft-deletion.
 */
const saleSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true,
      default: 'default_user'
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true
    },
    legacyProductId: { type: String, default: '' },
    productName: { type: String, required: true, trim: true },
    quantity: {
      type: Number,
      required: true,
      min: [1, 'Количество должно быть не менее 1']
    },
    sellingPrice: {
      type: Number,
      required: true,
      min: [0, 'Цена продажи не может быть отрицательной']
    },
    purchasePrice: {
      type: Number,
      required: true,
      min: [0, 'Закупочная цена не может быть отрицательной']
    },
    totalAmount: {
      type: Number,
      required: true,
      min: [0, 'Сумма продажи не может быть отрицательной']
    },
    totalCost: {
      type: Number,
      required: true,
      min: [0, 'Себестоимость не может быть отрицательной']
    },
    profit: {
      type: Number,
      required: true
    },
    paymentMethod: {
      type: String,
      enum: ['cash', 'card', 'debt'],
      required: true
    },
    customerName: {
      type: String,
      trim: true,
      default: ''
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true
    }
  },
  { timestamps: true }
);

saleSchema.index({ userId: 1, timestamp: -1 });

module.exports = mongoose.models.Sale || mongoose.model('Sale', saleSchema);
