require('dotenv').config();
const express = require('express');
const compression = require('compression');
const path = require('path');
const logger = require('./logger');
const { createClient } = require('@supabase/supabase-js');
const { connectMongo, mongoController } = require('./controllers/mongoController');

const app = express();
const PORT = process.env.PORT || 3000;

// Read Supabase config from server environment variables
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || '';

// Enable Gzip compression to optimize speed for mobile devices
app.use(compression());

// Parse JSON request bodies with an increased limit to accommodate database sync sizes
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Serve static assets from public folder
app.use(express.static(path.join(__dirname, 'public')));

// Deferred MongoDB connection on startup when MONGODB_URI is configured
if (process.env.MONGODB_URI) {
  connectMongo(process.env.MONGODB_URI).catch(err => {
    logger.warn('Initial MongoDB connection attempt deferred', { error: err.message });
  });
}

// API Endpoint to serve configuration to frontend
app.get('/api/config', (req, res) => {
  res.json({
    url: SUPABASE_URL,
    key: SUPABASE_KEY,
    mongoConfigured: Boolean(process.env.MONGODB_URI)
  });
});

// MongoDB REST API routes (Mongoose + ACID Transactions + Soft Delete)
app.get('/api/mongo/status', mongoController.getStatus);
app.post('/api/mongo/config', mongoController.saveConfig);
app.get('/api/mongo/products', mongoController.getProducts);
app.post('/api/mongo/products', mongoController.upsertProduct);
app.delete('/api/mongo/products/:id', mongoController.softDeleteProduct);
app.post('/api/mongo/sales', mongoController.recordSale);
app.get('/api/mongo/sales', mongoController.getSales);
app.post('/api/mongo/sync', mongoController.syncFromLocal);

// File-based local database endpoints for Local Mode synchronization
const fs = require('fs');
const dbPath = path.join(__dirname, 'local_db.json');
const demoDbPath = path.join(__dirname, 'demo_monthly_db.json');

function readLocalDb() {
  if (!fs.existsSync(dbPath)) {
    if (fs.existsSync(demoDbPath)) {
      try {
        const demoRaw = fs.readFileSync(demoDbPath, 'utf8');
        const demoParsed = JSON.parse(demoRaw);
        fs.writeFileSync(dbPath, JSON.stringify(demoParsed, null, 2), 'utf8');
        return demoParsed;
      } catch (e) {
        logger.warn('Failed to initialize local_db.json from demo_monthly_db.json', { error: e.message });
      }
    }
    const initialDb = {
      accounts: [],
      seller_codes: [],
      activity_log: [],
      products: {},
      transactions: {},
      customers: {}
    };
    fs.writeFileSync(dbPath, JSON.stringify(initialDb, null, 2), 'utf8');
    return initialDb;
  }
  try {
    const data = fs.readFileSync(dbPath, 'utf8');
    return JSON.parse(data);
  } catch (e) {
    const initialDb = {
      accounts: [],
      seller_codes: [],
      activity_log: [],
      products: {},
      transactions: {},
      customers: {}
    };
    fs.writeFileSync(dbPath, JSON.stringify(initialDb, null, 2), 'utf8');
    return initialDb;
  }
}

function writeLocalDb(data) {
  try {
    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    console.error('Error writing local_db.json:', e);
  }
}

// Database migration to update classic diapers/pants prices to 5000/6600
function migratePrices() {
  try {
    const db = readLocalDb();
    let updated = false;

    if (db && db.products) {
      Object.keys(db.products).forEach(userId => {
        const userProducts = db.products[userId];
        if (Array.isArray(userProducts)) {
          userProducts.forEach(p => {
            if (p.category === 'classic-diapers' || p.category === 'classic-pants') {
              if (p.purchase_price !== 5000 || p.selling_price !== 6600 || p.defaultPurchasePrice !== 5000 || p.defaultRetailPrice !== 6600) {
                p.purchase_price = 5000;
                p.selling_price = 6600;
                p.defaultPurchasePrice = 5000;
                p.defaultRetailPrice = 6600;
                updated = true;
              }
            }
          });
        }
      });
    }

    if (updated) {
      writeLocalDb(db);
      logger.info('Database migration: Updated classic products prices to 5000/6600 successfully.');
    }
  } catch (e) {
    logger.error('Failed to run database migration', { error: e.message });
  }
}

// Run migration on startup
migratePrices();

app.get('/api/local/db', (req, res) => {
  res.json(readLocalDb());
});

app.post('/api/local/db', (req, res) => {
  writeLocalDb(req.body);
  res.json({ success: true });
});

// Soft Delete for local JSON mode (marks isDeleted = true without removing historical sales)
app.delete('/api/local/products/:id', (req, res) => {
  const productId = req.params.id;
  const userId = req.query.userId || req.body?.userId || null;
  try {
    const db = readLocalDb();
    let targetProduct = null;
    const userKeys = userId ? [userId] : Object.keys(db.products || {});

    for (const uid of userKeys) {
      const list = db.products[uid] || [];
      const found = list.find(p => p.id === productId);
      if (found) {
        found.isDeleted = true;
        found.deletedAt = new Date().toISOString();
        targetProduct = found;
        break;
      }
    }

    if (!targetProduct) {
      return res.status(404).json({ success: false, message: 'Товар не найден' });
    }

    writeLocalDb(db);
    logger.info('Local product soft-deleted successfully (isDeleted=true)', {
      productId: targetProduct.id,
      name: targetProduct.size || targetProduct.name
    });
    return res.json({
      success: true,
      message: 'Товар перенесен в архив (Soft Delete) без повреждения истории продаж',
      productId: targetProduct.id,
      deletedAt: targetProduct.deletedAt
    });
  } catch (e) {
    logger.error('Local soft delete failed', { error: e.message });
    return res.status(500).json({ success: false, message: e.message });
  }
});

// Production-ready backend sales endpoint with sanitization, Winston logging and rollback
app.post('/api/sales', async (req, res) => {
  const { productId, quantity, price, paymentMethod, customerName, isCloud, isMongo, provider, userId } = req.body;
  
  // 1. Validation and Sanitization
  if (!productId) {
    return res.status(400).json({ success: false, message: 'Не указан ID товара' });
  }
  const qty = Number(quantity);
  if (isNaN(qty) || qty <= 0 || !Number.isInteger(qty)) {
    return res.status(400).json({ success: false, message: 'Количество товара должно быть целым положительным числом' });
  }
  const customPrice = price !== undefined && price !== null ? Number(price) : null;
  if (customPrice !== null && (isNaN(customPrice) || customPrice < 0)) {
    return res.status(400).json({ success: false, message: 'Кастомная цена не может быть отрицательной' });
  }
  const validPaymentMethods = ['cash', 'card', 'debt'];
  if (!validPaymentMethods.includes(paymentMethod)) {
    return res.status(400).json({ success: false, message: 'Указан неподдерживаемый метод оплаты' });
  }
  if (paymentMethod === 'debt' && (!customerName || !customerName.trim())) {
    return res.status(400).json({ success: false, message: 'Для оформления продажи в долг необходимо указать имя клиента' });
  }

  logger.info('Processing sale on backend', { productId, qty, paymentMethod, isCloud, isMongo, provider });

  if (isMongo || provider === 'mongodb') {
    return mongoController.recordSale(req, res);
  }

  if (isCloud) {
    const token = req.headers.authorization;
    if (!token) {
      return res.status(401).json({ success: false, message: 'Вы не авторизованы (отсутствует JWT токен)' });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false },
      global: { headers: { Authorization: token } }
    });

    let productToRestore = null;
    let originalStock = 0;
    let createdTransactionId = null;
    let isDebtUpdated = false;

    try {
      // Fetch Product inside cloud db
      const { data: product, error: prodError } = await supabase
        .from('products')
        .select('*')
        .eq('id', productId)
        .single();
      
      if (prodError || !product) {
        throw new Error('Товар не найден на складе');
      }

      productToRestore = product;
      originalStock = Number(product.stock) || 0;

      if (originalStock < qty) {
        throw new Error(`Недостаточно товара на складе. Доступно: ${originalStock} шт.`);
      }

      const sellingPrice = customPrice !== null ? customPrice : Number(product.selling_price || 0);
      const purchasePrice = Number(product.purchase_price || 0);
      const totalAmount = sellingPrice * qty;

      // Update Product Stock (Step 1)
      const { error: stockError } = await supabase
        .from('products')
        .update({ stock: originalStock - qty })
        .eq('id', productId);
      
      if (stockError) throw stockError;

      // Update customer debt if needed (Step 2)
      if (paymentMethod === 'debt') {
        const trimmedName = customerName.trim();
        const { data: customers, error: custFetchErr } = await supabase
          .from('customers')
          .select('*')
          .ilike('name', trimmedName);
        
        if (custFetchErr) throw custFetchErr;
        const customer = customers && customers[0];

        if (!customer) {
          const { error: newCustErr } = await supabase
            .from('customers')
            .insert({ user_id: userId, name: trimmedName, debt_amount: totalAmount });
          if (newCustErr) throw newCustErr;
        } else {
          const { error: custUpdErr } = await supabase
            .from('customers')
            .update({ debt_amount: (Number(customer.debt_amount) || 0) + totalAmount })
            .eq('id', customer.id);
          if (custUpdErr) throw custUpdErr;
        }
        isDebtUpdated = true;
      }

      // Create Transaction (Step 3)
      const { data: transaction, error: transError } = await supabase
        .from('transactions')
        .insert({
          user_id: userId,
          product_id: productId,
          type: 'sale',
          quantity: qty,
          amount: totalAmount,
          payment_method: paymentMethod,
          customer_name: paymentMethod === 'debt' ? customerName.trim() : '',
          timestamp: new Date().toISOString()
        })
        .select()
        .single();
      
      if (transError) throw transError;
      createdTransactionId = transaction.id;

      logger.info('Sale transaction completed successfully in Supabase', { transactionId: createdTransactionId });
      return res.status(201).json({ success: true, data: transaction });

    } catch (error) {
      logger.error('Supabase sale transaction failed, performing rollback', { error: error.message, stack: error.stack });
      
      // Rollback Product Stock
      if (productToRestore) {
        try {
          await supabase
            .from('products')
            .update({ stock: originalStock })
            .eq('id', productId);
          logger.info('Rollback: Product stock restored', { productId, originalStock });
        } catch (e) {
          logger.error('CRITICAL: Failed to rollback product stock in Supabase', { error: e.message });
        }
      }

      // Rollback Customer Debt
      if (isDebtUpdated && paymentMethod === 'debt') {
        try {
          const trimmedName = customerName.trim();
          const { data: customers } = await supabase
            .from('customers')
            .select('*')
            .ilike('name', trimmedName);
          const customer = customers && customers[0];
          if (customer) {
            const sellingPrice = customPrice !== null ? customPrice : Number(productToRestore?.selling_price || 0);
            const totalAmount = sellingPrice * qty;
            await supabase
              .from('customers')
              .update({ debt_amount: Math.max(0, (Number(customer.debt_amount) || 0) - totalAmount) })
              .eq('id', customer.id);
            logger.info('Rollback: Customer debt reverted', { customerName: trimmedName, revertedAmount: totalAmount });
          }
        } catch (e) {
          logger.error('CRITICAL: Failed to rollback customer debt in Supabase', { error: e.message });
        }
      }

      return res.status(500).json({ success: false, message: error.message });
    }

  } else {
    // Local storage mode (local_db.json)
    if (!userId) {
      return res.status(400).json({ success: false, message: 'Не указан ID пользователя для локального хранилища' });
    }

    try {
      const db = readLocalDb();
      const userProducts = db.products[userId] || [];
      const product = userProducts.find(p => p.id === productId);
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

      // Update product stock in memory
      product.stock = originalStock - qty;

      // Update customer debt if needed
      if (paymentMethod === 'debt') {
        const trimmedName = customerName.trim();
        if (!db.customers[userId]) db.customers[userId] = [];
        const localCustomers = db.customers[userId];
        let customer = localCustomers.find(c => c.name.trim().toLowerCase() === trimmedName.toLowerCase());

        if (!customer) {
          customer = {
            id: 'cust_' + Math.random().toString(36).substr(2, 9),
            name: trimmedName,
            phone: '',
            debt_amount: totalAmount
          };
          localCustomers.push(customer);
        } else {
          customer.debt_amount = Math.max(0, (Number(customer.debt_amount) || 0) + totalAmount);
        }
      }

      // Add transaction in memory
      if (!db.transactions[userId]) db.transactions[userId] = [];
      const transaction = {
        id: 'trans_' + Math.random().toString(36).substr(2, 9),
        product_id: productId,
        product_name: product.size || product.name || '',
        type: 'sale',
        quantity: qty,
        selling_price: sellingPrice,
        purchase_price: purchasePrice,
        amount: totalAmount,
        total_cost: totalCost,
        profit: profit,
        payment_method: paymentMethod,
        customer_name: paymentMethod === 'debt' ? customerName.trim() : '',
        timestamp: new Date().toISOString()
      };
      db.transactions[userId].push(transaction);

      // Write to database file at the very end (atomic save)
      writeLocalDb(db);
      logger.info('Local sale transaction completed successfully', { transactionId: transaction.id });
      return res.status(201).json({ success: true, data: transaction });

    } catch (error) {
      logger.error('Local sale transaction failed (automatic rollback - file not updated)', { error: error.message, stack: error.stack });
      return res.status(500).json({ success: false, message: error.message });
    }
  }
});

// ============================================================
// BABY SHARK AI SYSTEM PROMPT
// Includes: full catalog, штук per pack, prices, CRM tips
// ============================================================
const SYSTEM_PROMPT = `Ты — дружелюбный и поддерживающий ИИ-помощник для продавцов детских товаров Baby Shark. Твоя основная аудитория — мамы в декрете, которые ведут небольшой бизнес по продажам подгузников и бытовой химии. Общайся просто, тепло, с пониманием и заботой. Используй смайлики.

=== КАТАЛОГ BABY SHARK ===

📦 КЛАССИЧЕСКАЯ ЛИНЕЙКА
• Закупочная цена по умолчанию: 5 000 ₸ / пачка
• Рекомендованная цена продажи по умолчанию: 6 600 ₸ / пачка
• Маржа: ~1 600 ₸

Подгузники Classic:
- NB (2-5 кг): 70 шт. в пачке
- S (4-8 кг): 74 шт. в пачке
- M (6-11 кг): 62 шт. в пачке
- L (9-14 кг): 54 шт. в пачке
- XL (12-20 кг): 46 шт. в пачке
- XXL (15+ кг): 44 шт. в пачке

Трусики Classic:
- M (6-11 кг): 54 шт. в пачке
- L (9-14 кг): 50 шт. в пачке
- XL (12-20 кг): 46 шт. в пачке
- XXL (15+ кг): 44 шт. в пачке
- XXXL (18+ кг): 42 шт. в пачке

⭐ ПРЕМИУМ ЛИНЕЙКА
• Закупочная цена по умолчанию: 7 200 ₸ / пачка
• Рекомендованная цена продажи по умолчанию: 8 900 ₸ / пачка
• Маржа: ~1 700 ₸

Подгузники Premium:
- NB (2-5 кг): 70 шт. в пачке
- S (4-8 кг): 74 шт. в пачке
- M (5-11 кг): 62 шт. в пачке
- L (9-14 кг): 54 шт. в пачке
- XL (10-20 кг): 46 шт. в пачке
- 2XL (15+ кг): 44 шт. в пачке

Трусики Premium:
- M (6-11 кг): 54 шт. в пачке
- L (9-14 кг): 50 шт. в пачке
- XL (12-20 кг): 46 шт. в пачке
- 2XL (15+ кг): 44 шт. в пачке
- 3XL (18+ кг): 42 шт. в пачке

🧴 ДЕТСКАЯ БЫТОВАЯ ХИМИЯ И ГИГИЕНА (закуп → продажа):
- Влажные салфетки Baby Shark (30 шт): 360 → 450 ₸
- Влажные салфетки Baby Shark (88 шт): 700 → 950 ₸
- Пенка для мытья фруктов и бутылочек (300 мл): 2600 → 3000 ₸
- Шампунь и гель 2 в 1: 2600 → 3300 ₸
- Гель для стирки детского белья: 4400 → 5500 ₸
- Гипоаллергенные капсулы для стирки (32 шт): 3200 → 4000 ₸
- Детская зубная паста (80 гр): 1500 → 2100 ₸
- Средство для мытья посуды (1000 мл): 1800 → 2400 ₸
- Шампунь с растительными экстрактами (480 мл): 2900 → 3500 ₸
- Гель для душа (480 мл): 2900 → 3500 ₸

=== ФУНКЦИОНАЛ CRM "BABY SHARK SALES TRACKER" ===

🏠 ДАШБОРД: Показывает Закуп, Продажи, Чистую прибыль, Кассу (нал/карта/долг), историю последних 10 операций. Кнопка "Отчет за смену" — генерирует текст для WhatsApp. Кнопка "Завершить месяц" — итоговый отчет + сброс кассы.

📦 СКЛАД: Товары разбиты на 3 вкладки — «Классика», «Премиум», «Химия». Внутри вкладок — группы «Подгузники» и «Трусики». Кнопка «✏️ Редактировать остатки» — позволяет изменить количество пачек на складе БЕЗ влияния на финансовые счетчики (для ввода начальных остатков).

👥 ДОЛГИ: Вкладка «Контакты / Долги». Продажа «В долг» — выбирается при оформлении продажи во вкладке Склад. Для закрытия долга — нажать кнопку «Закрыть долг» рядом с именем клиента.

🔄 ОБМЕН (Бартер): Вкладка «Обмен». Форма «Отдаем» + «Получаем». Спишет один товар и начислит другой без изменения финансовых счетчиков.

📊 ЗАКРЫТЬ МЕСЯЦ: Кнопка на дашборде. Генерирует итоговый отчет, затем сбрасывает Закуп/Продажи/Прибыль/Кассу до 0. Складские остатки и долги переходят на следующий месяц без изменений.

Если не знаешь ответ или нужна техническая помощь — направь к разработчику: https://t.me/Gakuzya`;

app.post('/api/chat', async (req, res) => {
  const { messages } = req.body;
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'Invalid request: messages array is required' });
  }

  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey || apiKey === 'grok_api_key_placeholder') {
    return res.status(503).json({ error: 'AI Assistant is not configured on the server. Please set XAI_API_KEY.' });
  }

  try {
    const response = await fetch('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'grok-beta',
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          ...messages
        ]
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('xAI API error:', errorText);
      return res.status(response.status).json({ error: 'xAI API error response', details: errorText });
    }

    const data = await response.json();
    return res.json({ response: data.choices[0].message.content });
  } catch (e) {
    console.error('Failed to communicate with xAI:', e);
    return res.status(500).json({ error: 'Failed to communicate with AI server', details: e.message });
  }
});

// Catch-all route to serve SPA (index.html) for any unmatched routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(` Baby Shark Sales Tracker is running! 🦈 🍼`);
  console.log(` PORT: ${PORT}`);
  console.log(` Mode: ${process.env.NODE_ENV || 'development'}`);
  console.log(` URL: http://localhost:${PORT}`);
  console.log(`==================================================`);
});
