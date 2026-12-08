const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const logger = require('../logger');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const Customer = require('../models/Customer');

const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting'
};

/**
 * Establish connection to MongoDB via Mongoose.
 */
async function connectMongo(uri) {
  const targetUri = (uri || process.env.MONGODB_URI || '').trim();
  if (!targetUri) {
    throw new Error('MONGODB_URI не задан');
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  await mongoose.connect(targetUri, {
    serverSelectionTimeoutMS: 5000
  });

  logger.info('MongoDB connected successfully', {
    dbName: mongoose.connection.name,
    host: mongoose.connection.host
  });
  return mongoose.connection;
}

/**
 * Find a Product by MongoDB ObjectId or legacyId within a user scope.
 */
async function findProductByAnyId(id, userId, session = null) {
  const queryOptions = session ? { session } : {};
  if (mongoose.Types.ObjectId.isValid(id)) {
    const byId = await Product.findById(id, null, queryOptions);
    if (byId) return byId;
  }
  const filter = userId ? { legacyId: id, userId } : { legacyId: id };
  return Product.findOne(filter, null, queryOptions);
}

/**
 * Persist MONGODB_URI into the project .env file.
 */
function updateEnvMongoUri(uri) {
  const envPath = path.join(__dirname, '..', '.env');
  let content = '';
  if (fs.existsSync(envPath)) {
    content = fs.readFileSync(envPath, 'utf8');
  }

  const lines = content ? content.split(/\r?\n/) : [];
  let replaced = false;
  const updatedLines = lines.map(line => {
    if (line.startsWith('MONGODB_URI=')) {
      replaced = true;
      return `MONGODB_URI=${uri}`;
    }
    return line;
  });

  if (!replaced) {
    updatedLines.push(`MONGODB_URI=${uri}`);
  }

  fs.writeFileSync(envPath, updatedLines.filter((l, idx, arr) => idx < arr.length - 1 || l !== '').join('\n') + '\n', 'utf8');
  process.env.MONGODB_URI = uri;
}

const mongoController = {
  /**
   * GET /api/mongo/status
   */
  getStatus(req, res) {
    const state = mongoose.connection.readyState;
    return res.json({
      success: true,
      connected: state === 1,
      readyState: state,
      stateLabel: READY_STATE_LABELS[state] || 'unknown',
      dbName: mongoose.connection.name || null,
      uriConfigured: Boolean(process.env.MONGODB_URI)
    });
  },

  /**
   * POST /api/mongo/config
   */
  async saveConfig(req, res) {
    const { uri } = req.body || {};
    if (!uri || typeof uri !== 'string' || !/^mongodb(\+srv)?:\/\//i.test(uri.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Некорректная строка подключения MongoDB (ожидается mongodb:// или mongodb+srv://)'
      });
    }

    const cleanUri = uri.trim();
    try {
      updateEnvMongoUri(cleanUri);
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
      await connectMongo(cleanUri);
      return res.json({
        success: true,
        connected: true,
        message: 'Подключение к MongoDB успешно установлено и сохранено в .env',
        dbName: mongoose.connection.name
      });
    } catch (error) {
      logger.warn('MongoDB config saved, but connection failed', { error: error.message });
      return res.status(200).json({
        success: true,
        connected: false,
        message: `Строка подключения сохранена в .env, но сервер СУБД недоступен: ${error.message}`
      });
    }
  },

  /**
   * GET /api/mongo/products
   */
  async getProducts(req, res) {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ success: false, message: 'MongoDB не подключена' });
    }
    try {
      const userId = req.query.userId || 'default_user';
      const includeDeleted = req.query.includeDeleted === 'true';
      const filter = includeDeleted
        ? { userId }
        : { userId, isDeleted: { $ne: true } };

      const products = await Product.find(filter).sort({ sortOrder: 1, size: 1 });
      return res.json({ success: true, data: products });
    } catch (error) {
      logger.error('Mongo getProducts error', { error: error.message });
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  /**
   * POST /api/mongo/products
   */
  async upsertProduct(req, res) {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ success: false, message: 'MongoDB не подключена' });
    }
    try {
      const {
        id,
        name,
        size,
        category,
        notes,
        stock,
        purchase_price,
        selling_price,
        sortOrder,
        userId = 'default_user'
      } = req.body || {};

      const displayName = (name || size || '').trim();
      if (!displayName) {
        return res.status(400).json({ success: false, message: 'Не указано наименование или размер товара' });
      }

      const numStock = Number(stock ?? 0);
      const numPurchase = Number(purchase_price ?? 0);
      const numSelling = Number(selling_price ?? 0);
      if (numStock < 0 || numPurchase < 0 || numSelling < 0) {
        return res.status(400).json({ success: false, message: 'Остаток и цены не могут быть отрицательными' });
      }

      let product = id ? await findProductByAnyId(id, userId) : null;
      if (product) {
        product.name = displayName;
        product.size = (size || displayName).trim();
        if (category) product.category = category;
        if (notes !== undefined) product.notes = notes;
        if (stock !== undefined) product.stock = numStock;
        if (purchase_price !== undefined) product.purchase_price = numPurchase;
        if (selling_price !== undefined) product.selling_price = numSelling;
        if (sortOrder !== undefined) product.sortOrder = Number(sortOrder);
        await product.save();
      } else {
        product = await Product.create({
          userId,
          legacyId: id || `prod_${Date.now()}`,
          name: displayName,
          size: (size || displayName).trim(),
          category: category || 'classic-diapers',
          notes: notes || '',
          stock: numStock,
          purchase_price: numPurchase,
          selling_price: numSelling,
          sortOrder: Number(sortOrder ?? 999)
        });
      }

      return res.status(201).json({ success: true, data: product });
    } catch (error) {
      logger.error('Mongo upsertProduct error', { error: error.message });
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  /**
   * DELETE /api/mongo/products/:id
   * Soft Delete: marks isDeleted = true and sets deletedAt without touching Sales history.
   */
  async softDeleteProduct(req, res) {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ success: false, message: 'MongoDB не подключена' });
    }
    try {
      const productId = req.params.id;
      const userId = req.query.userId || req.body?.userId || null;
      const product = await findProductByAnyId(productId, userId);

      if (!product) {
        return res.status(404).json({ success: false, message: 'Товар не найден' });
      }

      product.isDeleted = true;
      product.deletedAt = new Date();
      await product.save();

      logger.info('Product soft-deleted successfully (isDeleted=true)', {
        productId: product._id,
        name: product.name || product.size
      });

      return res.json({
        success: true,
        message: 'Товар перенесен в архив (Soft Delete) без повреждения истории продаж',
        productId: product._id,
        deletedAt: product.deletedAt
      });
    } catch (error) {
      logger.error('Mongo softDeleteProduct error', { error: error.message });
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  /**
   * POST /api/mongo/sales (also invoked via POST /api/sales when provider is MongoDB)
   * Executes an atomic ACID transaction with automatic rollback on failure.
   */
  async recordSale(req, res) {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ success: false, message: 'MongoDB не подключена' });
    }

    const {
      productId,
      quantity,
      price,
      paymentMethod,
      customerName = '',
      userId = 'default_user'
    } = req.body || {};

    const qty = Number(quantity);
    if (!productId || isNaN(qty) || qty <= 0 || !Number.isInteger(qty)) {
      return res.status(400).json({ success: false, message: 'Некорректные параметры продажи' });
    }

    const customPrice = price !== undefined && price !== null ? Number(price) : null;
    if (customPrice !== null && (isNaN(customPrice) || customPrice < 0)) {
      return res.status(400).json({ success: false, message: 'Кастомная цена не может быть отрицательной' });
    }

    const pMethod = paymentMethod || 'card';
    if (!['cash', 'card', 'debt'].includes(pMethod)) {
      return res.status(400).json({ success: false, message: 'Указан неподдерживаемый метод оплаты' });
    }

    if (pMethod === 'debt' && (!customerName || !customerName.trim())) {
      return res.status(400).json({ success: false, message: 'Для оформления продажи в долг необходимо указать имя клиента' });
    }

    let session = null;
    let supportsTransactions = false;
    try {
      session = await mongoose.startSession();
      session.startTransaction();
      supportsTransactions = true;
    } catch (sessionErr) {
      supportsTransactions = false;
      if (session) {
        try { session.endSession(); } catch (e) {}
        session = null;
      }
    }

    try {
      const product = await findProductByAnyId(productId, userId, supportsTransactions ? session : null);
      if (!product) {
        throw new Error('Товар не найден на складе');
      }
      if (product.isDeleted) {
        throw new Error('Товар находится в архиве (Soft Delete) и недоступен для продажи');
      }

      const originalStock = Number(product.stock) || 0;
      if (originalStock < qty) {
        throw new Error(`Недостаточно товара на складе. Доступно: ${originalStock} шт.`);
      }

      const sellingPrice = customPrice !== null ? customPrice : Number(product.selling_price || 0);
      const purchasePrice = Number(product.purchase_price || 0);
      const totalAmount = sellingPrice * qty;
      const totalCost = purchasePrice * qty;
      const profit = totalAmount - totalCost;

      product.stock = originalStock - qty;
      await product.save(supportsTransactions && session ? { session } : undefined);

      if (pMethod === 'debt') {
        const trimmedName = customerName.trim();
        const existingCustomer = await Customer.findOne(
          { userId, name: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
          null,
          supportsTransactions && session ? { session } : {}
        );
        if (existingCustomer) {
          existingCustomer.debtAmount = Math.max(0, Number(existingCustomer.debtAmount || 0) + totalAmount);
          await existingCustomer.save(supportsTransactions && session ? { session } : undefined);
        } else {
          await Customer.create(
            [{ userId, name: trimmedName, debtAmount: totalAmount }],
            supportsTransactions && session ? { session } : undefined
          );
        }
      }

      const [sale] = await Sale.create(
        [
          {
            userId,
            productId: product._id,
            legacyProductId: product.legacyId || '',
            productName: product.name || product.size,
            quantity: qty,
            sellingPrice,
            purchasePrice,
            totalAmount,
            totalCost,
            profit,
            paymentMethod: pMethod,
            customerName: pMethod === 'debt' ? customerName.trim() : '',
            timestamp: new Date()
          }
        ],
        supportsTransactions && session ? { session } : undefined
      );

      if (supportsTransactions && session) {
        await session.commitTransaction();
      }

      logger.info('Mongo sale transaction completed', {
        saleId: sale._id,
        productId: product._id,
        qty,
        totalAmount,
        profit
      });

      return res.status(201).json({ success: true, data: sale });
    } catch (error) {
      if (supportsTransactions && session) {
        try {
          await session.abortTransaction();
        } catch (abortErr) {
          logger.error('Failed to abort Mongo transaction', { error: abortErr.message });
        }
      }
      logger.error('Mongo sale transaction failed', { error: error.message });
      return res.status(500).json({ success: false, message: error.message });
    } finally {
      if (session) {
        try { session.endSession(); } catch (e) {}
      }
    }
  },

  /**
   * GET /api/mongo/sales
   */
  async getSales(req, res) {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ success: false, message: 'MongoDB не подключена' });
    }
    try {
      const userId = req.query.userId || 'default_user';
      const sales = await Sale.find({ userId }).sort({ timestamp: -1 });

      const summary = sales.reduce(
        (acc, s) => {
          acc.totalRevenue += Number(s.totalAmount || 0);
          acc.totalCost += Number(s.totalCost || 0);
          acc.totalProfit += Number(s.profit || 0);
          if (s.paymentMethod === 'cash') acc.cashTotal += Number(s.totalAmount || 0);
          if (s.paymentMethod === 'card') acc.cardTotal += Number(s.totalAmount || 0);
          if (s.paymentMethod === 'debt') acc.debtTotal += Number(s.totalAmount || 0);
          acc.salesCount += 1;
          return acc;
        },
        {
          totalRevenue: 0,
          totalCost: 0,
          totalProfit: 0,
          cashTotal: 0,
          cardTotal: 0,
          debtTotal: 0,
          salesCount: 0
        }
      );

      return res.json({ success: true, data: sales, summary });
    } catch (error) {
      logger.error('Mongo getSales error', { error: error.message });
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  /**
   * POST /api/mongo/sync
   */
  async syncFromLocal(req, res) {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ success: false, message: 'MongoDB не подключена' });
    }
    try {
      const { products = [], transactions = [], customers = [], userId = 'default_user' } = req.body || {};
      const productMap = new Map();
      let syncedProducts = 0;
      let syncedSales = 0;
      let syncedCustomers = 0;

      for (const p of products) {
        let doc = await Product.findOne({ userId, legacyId: p.id });
        if (!doc) {
          doc = await Product.create({
            userId,
            legacyId: p.id,
            name: p.size || p.name || 'Товар',
            size: p.size || p.name || '',
            category: p.category || 'classic-diapers',
            notes: p.notes || '',
            stock: Math.max(0, Number(p.stock || 0)),
            purchase_price: Math.max(0, Number(p.purchase_price || 0)),
            selling_price: Math.max(0, Number(p.selling_price || 0)),
            sortOrder: Number(p.sortOrder ?? 999),
            isDeleted: Boolean(p.isDeleted),
            deletedAt: p.deletedAt ? new Date(p.deletedAt) : null
          });
          syncedProducts += 1;
        }
        productMap.set(p.id, doc);
      }

      for (const c of customers) {
        const exists = await Customer.findOne({ userId, name: c.name });
        if (!exists) {
          await Customer.create({
            userId,
            legacyId: c.id || '',
            name: c.name,
            phone: c.phone || '',
            debtAmount: Math.max(0, Number(c.debt_amount || 0))
          });
          syncedCustomers += 1;
        }
      }

      for (const t of transactions) {
        if (t.type !== 'sale' || !t.product_id) continue;
        const prodDoc = productMap.get(t.product_id);
        if (!prodDoc) continue;
        const qty = Math.max(1, Number(t.quantity || 1));
        const totalAmount = Number(t.amount || 0);
        const sellingPrice = t.selling_price !== undefined ? Number(t.selling_price) : totalAmount / qty;
        const purchasePrice = t.purchase_price !== undefined ? Number(t.purchase_price) : Number(prodDoc.purchase_price || 0);
        const totalCost = purchasePrice * qty;
        const profit = totalAmount - totalCost;

        await Sale.create({
          userId,
          productId: prodDoc._id,
          legacyProductId: t.product_id,
          productName: prodDoc.name || prodDoc.size,
          quantity: qty,
          sellingPrice,
          purchasePrice,
          totalAmount,
          totalCost,
          profit,
          paymentMethod: ['cash', 'card', 'debt'].includes(t.payment_method) ? t.payment_method : 'card',
          customerName: t.customer_name || '',
          timestamp: t.timestamp ? new Date(t.timestamp) : new Date()
        });
        syncedSales += 1;
      }

      logger.info('Local data synced to MongoDB', { syncedProducts, syncedCustomers, syncedSales });
      return res.json({
        success: true,
        message: `Синхронизация завершена: товаров ${syncedProducts}, клиентов ${syncedCustomers}, продаж ${syncedSales}`,
        counts: { syncedProducts, syncedCustomers, syncedSales }
      });
    } catch (error) {
      logger.error('Mongo syncFromLocal error', { error: error.message });
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = { connectMongo, mongoController };
