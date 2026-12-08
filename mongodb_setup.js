require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const SEED_CATALOG = require('./public/catalog');
const Product = require('./models/Product');
const Sale = require('./models/Sale');
const Customer = require('./models/Customer');

const DEMO_USER_ID = 'local_demo_seller';
const DEMO_USER_EMAIL = 'seller@babyshark.kz';
const DEMO_USER_PASS = 'babyshark2026';

/**
 * Deterministic PRNG (Mulberry32) so generated monthly data is reproducible.
 */
function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Build realistic 30-day dataset (March 1 - March 30, 2026) including 2 soft-deleted items.
 */
function buildMonthlyDataset() {
  const rng = createRng(202604);

  // Select 22 active items from SEED_CATALOG (mix of classic, premium, chemistry)
  const selectedIds = new Set([
    'bs_cd_nb', 'bs_cd_s', 'bs_cd_m', 'bs_cd_l', 'bs_cd_xl', 'bs_cd_xxl',
    'bs_cp_m', 'bs_cp_l', 'bs_cp_xl', 'bs_cp_xxl',
    'bs_pd_s', 'bs_pd_m', 'bs_pd_l', 'bs_pd_xl',
    'bs_pp_m', 'bs_pp_l', 'bs_pp_xl',
    'bs_ch_wipes30', 'bs_ch_wipes88', 'bs_ch_laundry', 'bs_ch_pods', 'bs_ch_shampoo2in1'
  ]);

  const activeCatalog = SEED_CATALOG.filter(item => selectedIds.has(item.id));

  // Initial stock map per product
  const products = activeCatalog.map((item, idx) => {
    const initialStock = item.category === 'chemistry'
      ? 14 + Math.floor(rng() * 14)
      : 16 + Math.floor(rng() * 16);

    return {
      id: item.id,
      size: item.size,
      stock: initialStock,
      purchase_price: item.defaultPurchasePrice,
      selling_price: item.defaultRetailPrice,
      notes: item.notes || '',
      category: item.category,
      defaultPurchasePrice: item.defaultPurchasePrice,
      defaultRetailPrice: item.defaultRetailPrice,
      sortOrder: item.sortOrder || (idx + 1) * 10,
      isDeleted: false,
      deletedAt: null
    };
  });

  // Add 2 soft-deleted (archived) products that had sales early in the month
  const archivedProducts = [
    {
      id: 'bs_arch_eco_m',
      size: 'Классика | Эко-подгузники M (архив, 60 шт)',
      stock: 0,
      purchase_price: 4600,
      selling_price: 6100,
      notes: 'Сезонная упаковка (выведена из ассортимента)',
      category: 'classic-diapers',
      defaultPurchasePrice: 4600,
      defaultRetailPrice: 6100,
      sortOrder: 95,
      isDeleted: true,
      deletedAt: '2026-03-18T14:20:00.000Z'
    },
    {
      id: 'bs_arch_lotion',
      size: 'Детский увлажняющий лосьон Baby Shark (250 мл)',
      stock: 0,
      purchase_price: 1900,
      selling_price: 2600,
      notes: 'Лимитированная серия (снята с поставки)',
      category: 'chemistry',
      defaultPurchasePrice: 1900,
      defaultRetailPrice: 2600,
      sortOrder: 115,
      isDeleted: true,
      deletedAt: '2026-03-22T11:05:00.000Z'
    }
  ];

  // Track available stock for simulation (we add initial restock + mid-month restock)
  const simProducts = [...products, ...archivedProducts];
  const transactions = [];

  // Customers list
  const customers = [
    { id: 'cust_01', name: 'Айгерим (мкр. Самал)', phone: '+7 707 412 8831', debt_amount: 0 },
    { id: 'cust_02', name: 'Мадина (соседка)', phone: '+7 705 319 4410', debt_amount: 0 },
    { id: 'cust_03', name: 'Динара К.', phone: '+7 777 820 1592', debt_amount: 0 },
    { id: 'cust_04', name: 'Гульназ Т.', phone: '+7 701 645 7704', debt_amount: 0 },
    { id: 'cust_05', name: 'Салтанат А.', phone: '+7 702 910 3365', debt_amount: 0 },
    { id: 'cust_06', name: 'Алия (ЖК Арман)', phone: '+7 747 552 1980', debt_amount: 0 },
    { id: 'cust_07', name: 'Зарина Б.', phone: '+7 708 114 6209', debt_amount: 0 }
  ];

  let txSeq = 1;

  // Initial restock batches (March 1 and March 14) so purchases reflect real operations
  const restockDates = [
    { day: 1, hour: 9, minute: 15, items: ['bs_cd_m', 'bs_cd_l', 'bs_cp_l', 'bs_pd_m', 'bs_pp_l', 'bs_ch_wipes88', 'bs_arch_eco_m'] },
    { day: 10, hour: 10, minute: 30, items: ['bs_cd_s', 'bs_cd_xl', 'bs_cp_m', 'bs_pd_l', 'bs_ch_laundry', 'bs_arch_lotion'] },
    { day: 20, hour: 11, minute: 10, items: ['bs_cd_l', 'bs_cp_l', 'bs_cp_xl', 'bs_pp_m', 'bs_ch_pods'] }
  ];

  restockDates.forEach(batch => {
    batch.items.forEach((pid, idx) => {
      const prod = simProducts.find(p => p.id === pid);
      if (!prod) return;
      const qty = prod.isDeleted ? 5 : 6 + Math.floor(rng() * 5);
      const amount = prod.purchase_price * qty;
      prod.stock += qty;
      const ts = new Date(Date.UTC(2026, 2, batch.day, batch.hour - 5, batch.minute + idx * 3, 0)).toISOString();
      transactions.push({
        id: `trans_p_${pad2(txSeq++)}`,
        product_id: prod.id,
        product_name: prod.size,
        type: 'purchase',
        quantity: qty,
        purchase_price: prod.purchase_price,
        selling_price: prod.selling_price,
        amount,
        total_cost: amount,
        profit: 0,
        payment_method: 'card',
        customer_name: '',
        timestamp: ts
      });
    });
  });

  // Generate 30 days of sales (March 1 - March 30, 2026)
  for (let day = 1; day <= 30; day++) {
    const dateObj = new Date(Date.UTC(2026, 2, day, 12, 0, 0));
    const dow = dateObj.getUTCDay(); // 0 Sun, 6 Sat
    const isWeekend = dow === 0 || dow === 6;
    const salesToday = isWeekend ? (4 + Math.floor(rng() * 3)) : (3 + Math.floor(rng() * 3));

    for (let s = 0; s < salesToday; s++) {
      // Pick eligible products: archived ones only before their deletedAt date
      const eligible = simProducts.filter(p => {
        if (p.stock <= 0) return false;
        if (p.id === 'bs_arch_eco_m' && day > 17) return false;
        if (p.id === 'bs_arch_lotion' && day > 21) return false;
        return true;
      });
      if (eligible.length === 0) continue;

      // Bias slightly toward archived items on early days so they have clear sales history
      let prod;
      if (day <= 16 && rng() < 0.14) {
        const arch = eligible.find(p => p.isDeleted);
        prod = arch || eligible[Math.floor(rng() * eligible.length)];
      } else {
        prod = eligible[Math.floor(rng() * eligible.length)];
      }

      const maxQty = Math.min(prod.stock, prod.category === 'chemistry' ? 3 : 2);
      const qty = Math.max(1, 1 + Math.floor(rng() * maxQty));
      const sellingPrice = prod.selling_price;
      const purchasePrice = prod.purchase_price;
      const amount = sellingPrice * qty;
      const totalCost = purchasePrice * qty;
      const profit = amount - totalCost;

      prod.stock -= qty;

      const payRoll = rng();
      let paymentMethod = 'cash';
      let customerName = '';
      if (payRoll < 0.50) {
        paymentMethod = 'cash';
      } else if (payRoll < 0.88) {
        paymentMethod = 'card';
      } else {
        paymentMethod = 'debt';
        const cust = customers[Math.floor(rng() * customers.length)];
        customerName = cust.name;
        cust.debt_amount += amount;
      }

      const hour = 9 + Math.floor((s + 1) * (11 / (salesToday + 1)) + rng() * 1.2);
      const minute = Math.floor(rng() * 59);
      const ts = new Date(Date.UTC(2026, 2, day, Math.max(4, hour - 5), minute, Math.floor(rng() * 50))).toISOString();

      transactions.push({
        id: `trans_s_${String(txSeq++).padStart(3, '0')}`,
        product_id: prod.id,
        product_name: prod.size,
        type: 'sale',
        quantity: qty,
        selling_price: sellingPrice,
        purchase_price: purchasePrice,
        amount,
        total_cost: totalCost,
        profit,
        payment_method: paymentMethod,
        customer_name: customerName,
        timestamp: ts
      });
    }

    // Periodic debt repayments on days 12, 22, 28
    if (day === 12 || day === 22 || day === 28) {
      const debtors = customers.filter(c => c.debt_amount > 0);
      if (debtors.length > 0) {
        const cust = debtors[0];
        const repayAmount = day === 28 ? Math.round(cust.debt_amount * 0.5) : cust.debt_amount;
        if (repayAmount > 0) {
          cust.debt_amount = Math.max(0, cust.debt_amount - repayAmount);
          const ts = new Date(Date.UTC(2026, 2, day, 13, 15, 0)).toISOString();
          transactions.push({
            id: `trans_r_${String(txSeq++).padStart(3, '0')}`,
            product_id: null,
            product_name: '',
            type: 'sale',
            quantity: 1,
            selling_price: repayAmount,
            purchase_price: 0,
            amount: repayAmount,
            total_cost: 0,
            profit: 0,
            payment_method: day === 22 ? 'cash' : 'card',
            customer_name: cust.name,
            timestamp: ts
          });
        }
      }
    }
  }

  // Ensure archived products have 0 remaining stock
  simProducts.forEach(p => {
    if (p.isDeleted) p.stock = 0;
  });

  // Sort transactions newest first
  transactions.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  const accounts = [
    {
      id: DEMO_USER_ID,
      email: DEMO_USER_EMAIL,
      passwordHash: sha256(DEMO_USER_PASS),
      is_admin: false,
      seller_code: 'SHRK',
      subscription_end: '2027-03-31T23:59:59.000Z',
      last_seen: '2026-03-30T19:45:00.000Z',
      banned_until: null
    }
  ];

  const seller_codes = [
    {
      code: 'SHRK',
      user_id: DEMO_USER_ID,
      created_at: '2026-02-28T10:00:00.000Z',
      used_at: '2026-03-01T08:30:00.000Z',
      duration_days: 365
    },
    {
      code: 'BS26',
      user_id: null,
      created_at: '2026-03-15T12:00:00.000Z',
      used_at: null,
      duration_days: 30
    },
    {
      code: 'DEMO',
      user_id: null,
      created_at: '2026-03-20T09:00:00.000Z',
      used_at: null,
      duration_days: 30
    }
  ];

  const activity_log = [
    { email: DEMO_USER_EMAIL, action: 'Вошел(а) в систему', timestamp: '2026-03-01T08:35:00.000Z' },
    { email: 'Admin', action: 'Вошел(а) в систему', timestamp: '2026-03-15T11:58:00.000Z' },
    { email: DEMO_USER_EMAIL, action: 'Вошел(а) в систему', timestamp: '2026-03-18T09:10:00.000Z' },
    { email: DEMO_USER_EMAIL, action: 'Вошел(а) в систему', timestamp: '2026-03-30T09:02:00.000Z' }
  ];

  const localDb = {
    accounts,
    seller_codes,
    activity_log,
    products: { [DEMO_USER_ID]: simProducts },
    transactions: { [DEMO_USER_ID]: transactions },
    customers: { [DEMO_USER_ID]: customers }
  };

  const stats = computeMonthlyStats(simProducts, transactions, customers);
  return { localDb, stats };
}

/**
 * Compute exact aggregated statistics for reporting & charts.
 */
function computeMonthlyStats(products, transactions, customers) {
  const productSales = transactions.filter(t => t.type === 'sale' && t.product_id);
  const purchases = transactions.filter(t => t.type === 'purchase');
  const repayments = transactions.filter(t => t.type === 'sale' && !t.product_id);

  let totalRevenue = 0;
  let totalCost = 0;
  let totalProfit = 0;
  let totalPacksSold = 0;
  let cashTotal = 0;
  let cardTotal = 0;
  let debtTotal = 0;
  let archivedRevenue = 0;
  let archivedProfit = 0;
  let archivedPacks = 0;

  const dailyMap = {};
  for (let d = 1; d <= 30; d++) {
    const key = `2026-03-${pad2(d)}`;
    dailyMap[key] = { date: key, day: d, revenue: 0, cost: 0, profit: 0, salesCount: 0, packs: 0 };
  }

  const productPerf = {};
  const categoryMap = {};

  productSales.forEach(t => {
    const prod = products.find(p => p.id === t.product_id);
    const rev = Number(t.amount);
    const cost = Number(t.total_cost);
    const prof = Number(t.profit);
    const qty = Number(t.quantity);

    totalRevenue += rev;
    totalCost += cost;
    totalProfit += prof;
    totalPacksSold += qty;

    if (t.payment_method === 'cash') cashTotal += rev;
    if (t.payment_method === 'card') cardTotal += rev;
    if (t.payment_method === 'debt') debtTotal += rev;

    if (prod && prod.isDeleted) {
      archivedRevenue += rev;
      archivedProfit += prof;
      archivedPacks += qty;
    }

    const dayKey = t.timestamp.slice(0, 10);
    if (dailyMap[dayKey]) {
      dailyMap[dayKey].revenue += rev;
      dailyMap[dayKey].cost += cost;
      dailyMap[dayKey].profit += prof;
      dailyMap[dayKey].salesCount += 1;
      dailyMap[dayKey].packs += qty;
    }

    const pName = prod ? prod.size : t.product_name;
    if (!productPerf[t.product_id]) {
      productPerf[t.product_id] = {
        id: t.product_id,
        name: pName,
        isDeleted: Boolean(prod && prod.isDeleted),
        packs: 0,
        revenue: 0,
        profit: 0
      };
    }
    productPerf[t.product_id].packs += qty;
    productPerf[t.product_id].revenue += rev;
    productPerf[t.product_id].profit += prof;

    const cat = prod ? prod.category : 'other';
    if (!categoryMap[cat]) {
      categoryMap[cat] = { category: cat, revenue: 0, profit: 0, packs: 0 };
    }
    categoryMap[cat].revenue += rev;
    categoryMap[cat].profit += prof;
    categoryMap[cat].packs += qty;
  });

  // Include debt repayments in cash/card register totals just like app.js
  repayments.forEach(t => {
    if (t.payment_method === 'cash') cashTotal += Number(t.amount);
    if (t.payment_method === 'card') cardTotal += Number(t.amount);
  });

  const totalPurchases = purchases.reduce((sum, t) => sum + Number(t.amount), 0);
  const totalRepayments = repayments.reduce((sum, t) => sum + Number(t.amount), 0);
  const activeDebtTotal = customers.reduce((sum, c) => sum + Number(c.debt_amount || 0), 0);
  const activeProducts = products.filter(p => !p.isDeleted);
  const archivedProductsList = products.filter(p => p.isDeleted);
  const remainingStockPacks = activeProducts.reduce((sum, p) => sum + Number(p.stock || 0), 0);
  const remainingStockCostValue = activeProducts.reduce((sum, p) => sum + (Number(p.stock || 0) * Number(p.purchase_price || 0)), 0);

  const topProducts = Object.values(productPerf)
    .sort((a, b) => b.profit - a.profit)
    .slice(0, 10);

  return {
    period: '2026-03-01 — 2026-03-30 (30 дней)',
    demoCredentials: {
      userId: DEMO_USER_ID,
      email: DEMO_USER_EMAIL,
      password: DEMO_USER_PASS,
      adminEmail: 'Admin',
      sellerCode: 'SHRK'
    },
    counts: {
      totalProducts: products.length,
      activeProducts: activeProducts.length,
      archivedProducts: archivedProductsList.length,
      totalTransactions: transactions.length,
      salesTransactions: productSales.length,
      purchaseTransactions: purchases.length,
      repaymentTransactions: repayments.length,
      customersCount: customers.length,
      totalPacksSold,
      remainingStockPacks
    },
    financials: {
      totalRevenue,
      totalCost,
      totalProfit,
      marginPercent: totalRevenue > 0 ? Number(((totalProfit / totalRevenue) * 100).toFixed(2)) : 0,
      totalPurchases,
      cashRegisterTotal: cashTotal,
      cardRegisterTotal: cardTotal,
      debtSalesTotal: debtTotal,
      totalRepayments,
      activeDebtTotal,
      remainingStockCostValue,
      archivedRevenue,
      archivedProfit,
      archivedPacks
    },
    archivedProducts: archivedProductsList.map(p => ({
      id: p.id,
      name: p.size,
      deletedAt: p.deletedAt,
      perf: productPerf[p.id] || { packs: 0, revenue: 0, profit: 0 }
    })),
    dailyBreakdown: Object.values(dailyMap),
    categoryBreakdown: Object.values(categoryMap),
    topProducts
  };
}

async function seedMongo(localDb) {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI не задан в .env. Для локального режима используйте: node mongodb_setup.js --local');
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const products = localDb.products[DEMO_USER_ID] || [];
  const transactions = localDb.transactions[DEMO_USER_ID] || [];
  const customers = localDb.customers[DEMO_USER_ID] || [];

  await Product.deleteMany({ userId: DEMO_USER_ID });
  await Sale.deleteMany({ userId: DEMO_USER_ID });
  await Customer.deleteMany({ userId: DEMO_USER_ID });

  const prodDocs = await Product.insertMany(
    products.map(p => ({
      userId: DEMO_USER_ID,
      legacyId: p.id,
      name: p.size,
      size: p.size,
      category: p.category,
      notes: p.notes || '',
      stock: p.stock,
      purchase_price: p.purchase_price,
      selling_price: p.selling_price,
      sortOrder: p.sortOrder,
      isDeleted: Boolean(p.isDeleted),
      deletedAt: p.deletedAt ? new Date(p.deletedAt) : null
    }))
  );

  const idMap = new Map(prodDocs.map(d => [d.legacyId, d._id]));

  await Customer.insertMany(
    customers.map(c => ({
      userId: DEMO_USER_ID,
      legacyId: c.id,
      name: c.name,
      phone: c.phone || '',
      debtAmount: c.debt_amount || 0
    }))
  );

  const saleDocs = transactions
    .filter(t => t.type === 'sale' && t.product_id && idMap.has(t.product_id))
    .map(t => ({
      userId: DEMO_USER_ID,
      productId: idMap.get(t.product_id),
      legacyProductId: t.product_id,
      productName: t.product_name,
      quantity: t.quantity,
      sellingPrice: t.selling_price,
      purchasePrice: t.purchase_price,
      totalAmount: t.amount,
      totalCost: t.total_cost,
      profit: t.profit,
      paymentMethod: t.payment_method,
      customerName: t.customer_name || '',
      timestamp: new Date(t.timestamp)
    }));

  if (saleDocs.length > 0) {
    await Sale.insertMany(saleDocs);
  }

  console.log(`MongoDB seeded: ${prodDocs.length} products, ${saleDocs.length} sales, ${customers.length} customers.`);
  await mongoose.disconnect();
}

async function main() {
  const isLocalOnly = process.argv.includes('--local');
  const { localDb, stats } = buildMonthlyDataset();

  const demoPath = path.join(__dirname, 'demo_monthly_db.json');
  const localPath = path.join(__dirname, 'local_db.json');
  fs.writeFileSync(demoPath, JSON.stringify(localDb, null, 2), 'utf8');
  fs.writeFileSync(localPath, JSON.stringify(localDb, null, 2), 'utf8');

  const reportsDir = path.join(__dirname, '..', 'baby-shark-reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const statsPath = path.join(reportsDir, 'monthly_stats.json');
  fs.writeFileSync(statsPath, JSON.stringify(stats, null, 2), 'utf8');

  console.log(`Generated 30-day dataset written to demo_monthly_db.json, local_db.json, and ${statsPath}`);
  console.log(`Summary: ${stats.counts.salesTransactions} sales, revenue=${stats.financials.totalRevenue} KZT, profit=${stats.financials.totalProfit} KZT, archivedProducts=${stats.counts.archivedProducts}`);

  if (!isLocalOnly) {
    await seedMongo(localDb);
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('Seed failed:', err.message);
    process.exit(1);
  });
}

module.exports = { buildMonthlyDataset, computeMonthlyStats };
