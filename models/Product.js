const mongoose = require('mongoose');

/**
 * Mongoose schema for Baby Shark product catalog items.
 * Supports Soft Delete via `isDeleted` and `deletedAt` to preserve sales history integrity.
 */
const productSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true,
      default: 'default_user'
    },
    legacyId: { type: String, index: true },
    name: { type: String, required: true, trim: true },
    size: { type: String, trim: true, default: '' },
    category: {
      type: String,
      enum: [
        'classic-diapers',
        'classic-pants',
        'premium-diapers',
        'premium-pants',
        'chemistry',
        'baby-care',
        'other'
      ],
      default: 'classic-diapers'
    },
    notes: { type: String, trim: true, default: '' },
    stock: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'Количество на складе не может быть отрицательным']
    },
    purchase_price: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'Закупочная цена не может быть отрицательной']
    },
    selling_price: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'Цена продажи не может быть отрицательной']
    },
    sortOrder: { type: Number, default: 999 },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

productSchema.index({ userId: 1, isDeleted: 1 });

module.exports = mongoose.models.Product || mongoose.model('Product', productSchema);
