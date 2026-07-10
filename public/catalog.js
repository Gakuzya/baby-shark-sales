// =============================================================
// BABY SHARK — MASTER PRODUCT CATALOG (Single Source of Truth)
// Used by: database.js (Seed Data) and app.js (Smart Add Modal)
// =============================================================

const SEED_CATALOG = [
  // ==================== КЛАССИКА: ПОДГУЗНИКИ ====================
  {
    id: 'bs_cd_nb',
    size: 'Классика | Подгузники NB (2-5 кг)',
    category: 'classic-diapers',
    notes: '70 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 10
  },
  {
    id: 'bs_cd_s',
    size: 'Классика | Подгузники S (4-8 кг)',
    category: 'classic-diapers',
    notes: '74 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 20
  },
  {
    id: 'bs_cd_m',
    size: 'Классика | Подгузники M (6-11 кг)',
    category: 'classic-diapers',
    notes: '62 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 30
  },
  {
    id: 'bs_cd_l',
    size: 'Классика | Подгузники L (9-14 кг)',
    category: 'classic-diapers',
    notes: '54 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 40
  },
  {
    id: 'bs_cd_xl',
    size: 'Классика | Подгузники XL (12-20 кг)',
    category: 'classic-diapers',
    notes: '46 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 50
  },
  {
    id: 'bs_cd_xxl',
    size: 'Классика | Подгузники XXL (15+ кг)',
    category: 'classic-diapers',
    notes: '44 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 60
  },

  // ==================== КЛАССИКА: ТРУСИКИ ====================
  {
    id: 'bs_cp_m',
    size: 'Классика | Трусики M (6-11 кг)',
    category: 'classic-pants',
    notes: '54 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 10
  },
  {
    id: 'bs_cp_l',
    size: 'Классика | Трусики L (9-14 кг)',
    category: 'classic-pants',
    notes: '50 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 20
  },
  {
    id: 'bs_cp_xl',
    size: 'Классика | Трусики XL (12-20 кг)',
    category: 'classic-pants',
    notes: '46 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 30
  },
  {
    id: 'bs_cp_xxl',
    size: 'Классика | Трусики XXL (15+ кг)',
    category: 'classic-pants',
    notes: '44 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 40
  },
  {
    id: 'bs_cp_xxxl',
    size: 'Классика | Трусики XXXL (18+ кг)',
    category: 'classic-pants',
    notes: '42 шт. в пачке',
    defaultPurchasePrice: 5000,
    defaultRetailPrice: 6600,
    sortOrder: 50
  },

  // ==================== ПРЕМИУМ: ПОДГУЗНИКИ ====================
  {
    id: 'bs_pd_nb',
    size: 'Премиум | Подгузники NB (2-5 кг)',
    category: 'premium-diapers',
    notes: '70 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 10
  },
  {
    id: 'bs_pd_s',
    size: 'Премиум | Подгузники S (4-8 кг)',
    category: 'premium-diapers',
    notes: '74 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 20
  },
  {
    id: 'bs_pd_m',
    size: 'Премиум | Подгузники M (5-11 кг)',
    category: 'premium-diapers',
    notes: '62 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 30
  },
  {
    id: 'bs_pd_l',
    size: 'Премиум | Подгузники L (9-14 кг)',
    category: 'premium-diapers',
    notes: '54 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 40
  },
  {
    id: 'bs_pd_xl',
    size: 'Премиум | Подгузники XL (10-20 кг)',
    category: 'premium-diapers',
    notes: '46 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 50
  },
  {
    id: 'bs_pd_2xl',
    size: 'Премиум | Подгузники 2XL (15+ кг)',
    category: 'premium-diapers',
    notes: '44 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 60
  },

  // ==================== ПРЕМИУМ: ТРУСИКИ ====================
  {
    id: 'bs_pp_m',
    size: 'Премиум | Трусики M (6-11 кг)',
    category: 'premium-pants',
    notes: '54 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 10
  },
  {
    id: 'bs_pp_l',
    size: 'Премиум | Трусики L (9-14 кг)',
    category: 'premium-pants',
    notes: '50 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 20
  },
  {
    id: 'bs_pp_xl',
    size: 'Премиум | Трусики XL (12-20 кг)',
    category: 'premium-pants',
    notes: '46 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 30
  },
  {
    id: 'bs_pp_2xl',
    size: 'Премиум | Трусики 2XL (15+ кг)',
    category: 'premium-pants',
    notes: '44 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 40
  },
  {
    id: 'bs_pp_3xl',
    size: 'Премиум | Трусики 3XL (18+ кг)',
    category: 'premium-pants',
    notes: '42 шт. в пачке',
    defaultPurchasePrice: 7200,
    defaultRetailPrice: 8900,
    sortOrder: 50
  },

  // ==================== ГИГИЕНА И ХИМИЯ ====================
  {
    id: 'bs_ch_wipes30',
    size: 'Влажные салфетки Baby Shark (30 шт)',
    category: 'chemistry',
    notes: '',
    defaultPurchasePrice: 360,
    defaultRetailPrice: 450,
    sortOrder: 10
  },
  {
    id: 'bs_ch_wipes88',
    size: 'Влажные салфетки Baby Shark (88 шт)',
    category: 'chemistry',
    notes: '',
    defaultPurchasePrice: 700,
    defaultRetailPrice: 950,
    sortOrder: 20
  },
  {
    id: 'bs_ch_foam',
    size: 'Пенка для мытья фруктов и бутылочек (300 мл)',
    category: 'chemistry',
    notes: '',
    defaultPurchasePrice: 2600,
    defaultRetailPrice: 3000,
    sortOrder: 30
  },
  {
    id: 'bs_ch_shampoo2in1',
    size: 'Шампунь и гель 2 в 1',
    category: 'chemistry',
    notes: '',
    defaultPurchasePrice: 2600,
    defaultRetailPrice: 3300,
    sortOrder: 40
  },
  {
    id: 'bs_ch_laundry',
    size: 'Гель для стирки детского белья',
    category: 'chemistry',
    notes: '',
    defaultPurchasePrice: 4400,
    defaultRetailPrice: 5500,
    sortOrder: 50
  },
  {
    id: 'bs_ch_pods',
    size: 'Гипоаллергенные капсулы для стирки (32 шт)',
    category: 'chemistry',
    notes: '',
    defaultPurchasePrice: 3200,
    defaultRetailPrice: 4000,
    sortOrder: 60
  },
  {
    id: 'bs_ch_toothpaste',
    size: 'Детская зубная паста (80 гр)',
    category: 'chemistry',
    notes: '',
    defaultPurchasePrice: 1500,
    defaultRetailPrice: 2100,
    sortOrder: 70
  },
  {
    id: 'bs_ch_dish',
    size: 'Средство для мытья посуды (1000 мл)',
    category: 'chemistry',
    notes: '',
    defaultPurchasePrice: 1800,
    defaultRetailPrice: 2400,
    sortOrder: 80
  },
  {
    id: 'bs_ch_shampoo',
    size: 'Шампунь с растительными экстрактами (480 мл)',
    category: 'chemistry',
    notes: '',
    defaultPurchasePrice: 2900,
    defaultRetailPrice: 3500,
    sortOrder: 90
  },
  {
    id: 'bs_ch_shower',
    size: 'Гель для душа (480 мл)',
    category: 'chemistry',
    notes: '',
    defaultPurchasePrice: 2900,
    defaultRetailPrice: 3500,
    sortOrder: 100
  }
];

// Export for use in both Node.js (server) and browser
if (typeof module !== 'undefined' && module.exports) {
  module.exports = SEED_CATALOG;
}
if (typeof window !== 'undefined') {
  window.SEED_CATALOG = SEED_CATALOG;
}
