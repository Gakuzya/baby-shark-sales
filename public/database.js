// Database Abstraction Layer for Baby Shark Sales Tracker
// Supports local-first storage (localStorage) and cloud sync (Supabase)

// Helper to hash password locally using Web Crypto API
async function hashPassword(password) {
  const utf8 = new TextEncoder().encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', utf8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

class DatabaseManager {
  constructor() {
    this.currentUser = null;
    this.supabase = null;
    this.onAuthCallback = null;
    
    // Load existing session if any
    this.loadSession();
    // Initialize Supabase if credentials exist
    this.initSupabase();
  }

  async getLocalDb() {
    try {
      const response = await fetch('/api/local/db');
      if (response.ok) {
        const db = await response.json();
        if (!db.accounts) db.accounts = [];
        if (!db.seller_codes) db.seller_codes = [];
        if (!db.activity_log) db.activity_log = [];
        if (!db.products) db.products = {};
        if (!db.transactions) db.transactions = {};
        if (!db.customers) db.customers = {};
        localStorage.setItem('baby_shark_local_db', JSON.stringify(db));
        return db;
      }
    } catch (e) {
      console.warn('Failed to fetch local database from server, using localStorage cache', e);
    }
    const cache = localStorage.getItem('baby_shark_local_db');
    if (cache) {
      try {
        const db = JSON.parse(cache);
        if (!db.accounts) db.accounts = [];
        if (!db.seller_codes) db.seller_codes = [];
        if (!db.activity_log) db.activity_log = [];
        if (!db.products) db.products = {};
        if (!db.transactions) db.transactions = {};
        if (!db.customers) db.customers = {};
        return db;
      } catch (e) {}
    }
    return {
      accounts: [],
      seller_codes: [],
      activity_log: [],
      products: {},
      transactions: {},
      customers: {}
    };
  }

  async saveLocalDb(db) {
    localStorage.setItem('baby_shark_local_db', JSON.stringify(db));
    try {
      const response = await fetch('/api/local/db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(db)
      });
      return response.ok;
    } catch (e) {
      console.warn('Failed to save local database to server', e);
      return false;
    }
  }

  // Set auth state change listener
  onAuthStateChange(callback) {
    this.onAuthCallback = callback;
    // Immediate invocation with current state
    if (callback) callback(this.currentUser);
  }

  // Trigger auth state callback
  triggerAuthChange() {
    if (this.onAuthCallback) {
      this.onAuthCallback(this.currentUser);
    }
  }

  // Load user session from localStorage
  loadSession() {
    const session = localStorage.getItem('baby_shark_session');
    if (session) {
      try {
        this.currentUser = JSON.parse(session);
      } catch (e) {
        console.error('Failed to parse session', e);
        this.currentUser = null;
      }
    }
  }

  // Initialize Supabase client if configured
  async initSupabase() {
    let config = this.getSupabaseConfig();
    
    // Fallback: fetch configuration from server backend endpoint
    if (!config || !config.url || !config.key) {
      try {
        const response = await fetch('/api/config');
        if (response.ok) {
          const apiConfig = await response.json();
          if (apiConfig.url && apiConfig.key) {
            config = apiConfig;
            localStorage.setItem('baby_shark_supabase_config', JSON.stringify(config));
          }
        }
      } catch (e) {
        console.error('Failed to retrieve Supabase config from server:', e);
      }
    }

    if (config && config.url && config.key && window.supabase) {
      try {
        this.supabase = window.supabase.createClient(config.url, config.key);
        console.log('Supabase successfully initialized');
        this.triggerAuthChange();
      } catch (e) {
        console.error('Failed to initialize Supabase client:', e);
        this.supabase = null;
      }
    } else {
      this.supabase = null;
    }
  }

  // Get Supabase configuration
  getSupabaseConfig() {
    const config = localStorage.getItem('baby_shark_supabase_config');
    if (config) {
      try {
        return JSON.parse(config);
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  // Set Supabase configuration
  async setSupabaseConfig(url, key) {
    if (!url || !key) {
      localStorage.removeItem('baby_shark_supabase_config');
      this.supabase = null;
      return { success: true, message: 'Cloud configuration removed. Reverted to Local storage.' };
    }

    try {
      // Test connection
      if (window.supabase) {
        const testClient = window.supabase.createClient(url, key);
        // Just verify client creation
        localStorage.setItem('baby_shark_supabase_config', JSON.stringify({ url, key }));
        this.supabase = testClient;
        
        // If logged in, we try to sync / verify
        return { success: true, message: 'Supabase connected successfully!' };
      } else {
        throw new Error('Supabase SDK not loaded');
      }
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  isCloud() {
    return this.supabase !== null && this.currentUser !== null && this.currentUser.provider === 'supabase';
  }

  // ================= AUTHENTICATION =================

  async signUp(email, password) {
    const normalizedEmail = email.trim().toLowerCase();
    
    // Prevent registering with reserved 'admin' username/email
    if (normalizedEmail === 'admin') {
      return { success: false, error: 'Имя пользователя "Admin" зарезервировано за администратором системы' };
    }
    
    // Cloud Auth if Supabase is connected
    if (this.supabase) {
      try {
        const { data, error } = await this.supabase.auth.signUp({
          email: normalizedEmail,
          password: password
        });
        if (error) throw error;
        
        this.currentUser = {
          id: data.user.id,
          email: data.user.email,
          provider: 'supabase'
        };
        localStorage.setItem('baby_shark_session', JSON.stringify(this.currentUser));
        await this.logActivity(data.user.email, 'login');
        this.triggerAuthChange();
        return { success: true, user: this.currentUser };
      } catch (e) {
        return { success: false, error: e.message };
      }
    }

    // Local Storage Auth Fallback
    try {
      const db = await this.getLocalDb();
      const accounts = db.accounts || [];
      const userExists = accounts.some(acc => acc.email === normalizedEmail);
      
      if (userExists) {
        return { success: false, error: 'Пользователь с таким email уже существует' };
      }

      const passwordHash = await hashPassword(password);
      const userId = 'local_' + Math.random().toString(36).substr(2, 9);
      const OWNER_EMAIL = 'gakuzya@gmail.com';
      const isOwner = normalizedEmail === OWNER_EMAIL;
      const subscriptionEnd = isOwner ? null : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(); // 30 days trial
      const newUser = { 
        id: userId, 
        email: normalizedEmail, 
        passwordHash, 
        is_admin: isOwner, 
        seller_code: null,
        subscription_end: subscriptionEnd,
        last_seen: new Date().toISOString()
      };
      
      accounts.push(newUser);
      db.accounts = accounts;
      
      this.currentUser = { id: userId, email: normalizedEmail, provider: 'local', is_admin: isOwner };
      localStorage.setItem('baby_shark_session', JSON.stringify(this.currentUser));
      
      // Initialize default products for new local user
      this.initializeDefaultData(db, userId);

      // Log activity
      const actionText = 'Вошел(а) в систему';
      db.activity_log.push({
        email: normalizedEmail,
        action: actionText,
        timestamp: new Date().toISOString()
      });
      if (db.activity_log.length > 200) {
        db.activity_log.shift();
      }

      await this.saveLocalDb(db);
      this.triggerAuthChange();
      return { success: true, user: this.currentUser };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async signIn(email, password) {
    const normalizedEmail = email.trim().toLowerCase();

    // Check for hardcoded Admin credentials
    if (normalizedEmail === 'admin' && password === 'admin777') {
      this.currentUser = {
        id: 'admin_root',
        email: 'Admin',
        provider: 'local',
        is_admin: true
      };
      localStorage.setItem('baby_shark_session', JSON.stringify(this.currentUser));
      await this.logActivity('Admin', 'login');
      this.triggerAuthChange();
      return { success: true, user: this.currentUser };
    }

    // Cloud Auth if Supabase is connected
    if (this.supabase) {
      try {
        const { data, error } = await this.supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password: password
        });
        if (error) throw error;

        this.currentUser = {
          id: data.user.id,
          email: data.user.email,
          provider: 'supabase'
        };
        localStorage.setItem('baby_shark_session', JSON.stringify(this.currentUser));
        await this.logActivity(data.user.email, 'login');
        this.triggerAuthChange();
        return { success: true, user: this.currentUser };
      } catch (e) {
        return { success: false, error: e.message };
      }
    }

    // Local Storage Auth Fallback
    try {
      const db = await this.getLocalDb();
      const accounts = db.accounts || [];
      const passwordHash = await hashPassword(password);
      
      const user = accounts.find(acc => acc.email === normalizedEmail && acc.passwordHash === passwordHash);
      
      if (!user) {
        return { success: false, error: 'Неверный email или пароль' };
      }

      this.currentUser = { id: user.id, email: user.email, provider: 'local', is_admin: user.is_admin };
      localStorage.setItem('baby_shark_session', JSON.stringify(this.currentUser));

      db.activity_log.push({
        email: user.email,
        action: 'Вошел(а) в систему',
        timestamp: new Date().toISOString()
      });
      if (db.activity_log.length > 200) {
        db.activity_log.shift();
      }
      await this.saveLocalDb(db);

      this.triggerAuthChange();
      return { success: true, user: this.currentUser };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  async signOut() {
    if (this.currentUser) {
      await this.logActivity(this.currentUser.email || this.currentUser.id, 'logout');
    }
    if (this.supabase) {
      await this.supabase.auth.signOut();
    }
    this.currentUser = null;
    localStorage.removeItem('baby_shark_session');
    this.triggerAuthChange();
    return { success: true };
  }

  async logActivity(email, action) {
    try {
      const db = await this.getLocalDb();
      const actionText = action === 'login' ? 'Вошел(а) в систему' : 'Вышел(а) из системы';
      db.activity_log.push({
        email: email,
        action: actionText,
        timestamp: new Date().toISOString()
      });
      if (db.activity_log.length > 200) {
        db.activity_log.shift();
      }
      await this.saveLocalDb(db);
    } catch (e) {
      console.error('Failed to log activity', e);
    }
  }

  async getActivityLogs() {
    try {
      const db = await this.getLocalDb();
      return db.activity_log || [];
    } catch (e) {
      console.error('Failed to get activity logs', e);
      return [];
    }
  }

  getCurrentUser() {
    return this.currentUser;
  }

  // Load Baby Shark product catalog for new users
  // FIX: Financial counters start at 0 (no demo transactions)
  initializeDefaultData(db, userId) {
    // ===== BABY SHARK CATALOG =====
    // category: 'classic-diapers' | 'classic-pants' | 'premium-diapers' | 'premium-pants' | 'chemistry'
    const defaultProducts = [
      // --- Классика: Подгузники (закуп 6500, прод. 8500) ---
      { id: 'bs_cd_nb',  size: 'Классика | Подгузники NB',   stock: 0, purchase_price: 6500, selling_price: 8500, notes: '70 шт. в пачке', category: 'classic-diapers' },
      { id: 'bs_cd_s',   size: 'Классика | Подгузники S',    stock: 0, purchase_price: 6500, selling_price: 8500, notes: '74 шт. в пачке', category: 'classic-diapers' },
      { id: 'bs_cd_m',   size: 'Классика | Подгузники M',    stock: 0, purchase_price: 6500, selling_price: 8500, notes: '62 шт. в пачке', category: 'classic-diapers' },
      { id: 'bs_cd_l',   size: 'Классика | Подгузники L',    stock: 0, purchase_price: 6500, selling_price: 8500, notes: '54 шт. в пачке', category: 'classic-diapers' },
      { id: 'bs_cd_xl',  size: 'Классика | Подгузники XL',   stock: 0, purchase_price: 6500, selling_price: 8500, notes: '46 шт. в пачке', category: 'classic-diapers' },
      { id: 'bs_cd_xxl', size: 'Классика | Подгузники XXL',  stock: 0, purchase_price: 6500, selling_price: 8500, notes: '44 шт. в пачке', category: 'classic-diapers' },
      // --- Классика: Трусики (закуп 6500, прод. 8500) ---
      { id: 'bs_cp_m',    size: 'Классика | Трусики M',      stock: 0, purchase_price: 6500, selling_price: 8500, notes: '54 шт. в пачке', category: 'classic-pants' },
      { id: 'bs_cp_l',    size: 'Классика | Трусики L',      stock: 0, purchase_price: 6500, selling_price: 8500, notes: '50 шт. в пачке', category: 'classic-pants' },
      { id: 'bs_cp_xl',   size: 'Классика | Трусики XL',     stock: 0, purchase_price: 6500, selling_price: 8500, notes: '46 шт. в пачке', category: 'classic-pants' },
      { id: 'bs_cp_xxl',  size: 'Классика | Трусики XXL',    stock: 0, purchase_price: 6500, selling_price: 8500, notes: '44 шт. в пачке', category: 'classic-pants' },
      { id: 'bs_cp_xxxl', size: 'Классика | Трусики XXXL',   stock: 0, purchase_price: 6500, selling_price: 8500, notes: '42 шт. в пачке', category: 'classic-pants' },
      // --- Премиум: Подгузники (закуп 8900, прод. 11000) ---
      { id: 'bs_pd_nb',  size: 'Премиум | Подгузники NB',    stock: 0, purchase_price: 8900, selling_price: 11000, notes: '70 шт. в пачке', category: 'premium-diapers' },
      { id: 'bs_pd_s',   size: 'Премиум | Подгузники S',     stock: 0, purchase_price: 8900, selling_price: 11000, notes: '74 шт. в пачке', category: 'premium-diapers' },
      { id: 'bs_pd_m',   size: 'Премиум | Подгузники M',     stock: 0, purchase_price: 8900, selling_price: 11000, notes: '62 шт. в пачке', category: 'premium-diapers' },
      { id: 'bs_pd_l',   size: 'Премиум | Подгузники L',     stock: 0, purchase_price: 8900, selling_price: 11000, notes: '54 шт. в пачке', category: 'premium-diapers' },
      { id: 'bs_pd_xl',  size: 'Премиум | Подгузники XL',    stock: 0, purchase_price: 8900, selling_price: 11000, notes: '46 шт. в пачке', category: 'premium-diapers' },
      { id: 'bs_pd_2xl', size: 'Премиум | Подгузники 2XL',   stock: 0, purchase_price: 8900, selling_price: 11000, notes: '44 шт. в пачке', category: 'premium-diapers' },
      // --- Премиум: Трусики (закуп 8900, прод. 11000) ---
      { id: 'bs_pp_m',   size: 'Премиум | Трусики M',        stock: 0, purchase_price: 8900, selling_price: 11000, notes: '54 шт. в пачке', category: 'premium-pants' },
      { id: 'bs_pp_l',   size: 'Премиум | Трусики L',        stock: 0, purchase_price: 8900, selling_price: 11000, notes: '50 шт. в пачке', category: 'premium-pants' },
      { id: 'bs_pp_xl',  size: 'Премиум | Трусики XL',       stock: 0, purchase_price: 8900, selling_price: 11000, notes: '46 шт. в пачке', category: 'premium-pants' },
      { id: 'bs_pp_2xl', size: 'Премиум | Трусики 2XL',      stock: 0, purchase_price: 8900, selling_price: 11000, notes: '44 шт. в пачке', category: 'premium-pants' },
      { id: 'bs_pp_3xl', size: 'Премиум | Трусики 3XL',      stock: 0, purchase_price: 8900, selling_price: 11000, notes: '42 шт. в пачке', category: 'premium-pants' },
      // --- Бытовая Химия ---
      { id: 'bs_ch_1',  size: 'Пенка для мытья',             stock: 0, purchase_price: 2000, selling_price: 3000, notes: 'Фрукты, посуда, бутылочки', category: 'chemistry' },
      { id: 'bs_ch_2',  size: 'Шампунь-гель 2в1',            stock: 0, purchase_price: 2300, selling_price: 3300, notes: 'Детский 2в1', category: 'chemistry' },
      { id: 'bs_ch_3',  size: 'Гель для стирки',             stock: 0, purchase_price: 4000, selling_price: 5500, notes: 'Для детского белья', category: 'chemistry' },
      { id: 'bs_ch_4',  size: 'Капсулы для стирки',          stock: 0, purchase_price: 2800, selling_price: 4000, notes: 'Для детской одежды', category: 'chemistry' },
      { id: 'bs_ch_5',  size: 'Зубная паста',                stock: 0, purchase_price: 1500, selling_price: 2100, notes: 'Детская', category: 'chemistry' },
      { id: 'bs_ch_6',  size: 'Средство для посуды',         stock: 0, purchase_price: 1700, selling_price: 2400, notes: '', category: 'chemistry' },
      { id: 'bs_ch_7',  size: 'Шампунь',                     stock: 0, purchase_price: 2500, selling_price: 3500, notes: 'Для волос', category: 'chemistry' },
      { id: 'bs_ch_8',  size: 'Гель для душа',               stock: 0, purchase_price: 2500, selling_price: 3500, notes: '', category: 'chemistry' }
    ];
    if (!db.products) db.products = {};
    db.products[userId] = defaultProducts;

    // FIX: Financial counters start at ZERO — no demo transactions
    if (!db.transactions) db.transactions = {};
    db.transactions[userId] = [];

    // FIX: No demo debts — clean customer list
    if (!db.customers) db.customers = {};
    db.customers[userId] = [];
  }

  // ================= STOCK ONLY UPDATE (does NOT affect financial counters) =================
  // Use this for "Edit Stock" feature — updates stock quantity only, no transaction recorded
  async updateStockOnly(productId, newStock) {
    if (!this.currentUser) return false;

    if (this.isCloud()) {
      try {
        const { error } = await this.supabase
          .from('products')
          .update({ stock: newStock })
          .eq('id', productId);
        if (error) throw error;
        return true;
      } catch (e) {
        console.error('Supabase updateStockOnly failed', e);
        return false;
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    const products = db.products[this.currentUser.id] || [];
    const idx = products.findIndex(p => p.id === productId);
    if (idx !== -1) {
      products[idx].stock = Math.max(0, parseInt(newStock) || 0);
      db.products[this.currentUser.id] = products;
      await this.saveLocalDb(db);
      return true;
    }
    return false;
  }

  // ================= PRODUCTS CRUD =================

  async getProducts() {
    if (!this.currentUser) return [];

    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('products')
          .select('*')
          .order('size', { ascending: true });
        if (error) throw error;
        return data;
      } catch (e) {
        console.error('Supabase getProducts failed, falling back to local cache', e);
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    const products = db.products[this.currentUser.id] || [];
    return products.sort((a, b) => a.size.localeCompare(b.size));
  }

  async saveProduct(product) {
    if (!this.currentUser) return null;

    if (this.isCloud()) {
      try {
        const productData = {
          ...product,
          user_id: this.currentUser.id
        };
        
        let result;
        if (product.id) {
          result = await this.supabase
            .from('products')
            .update(productData)
            .eq('id', product.id)
            .select();
        } else {
          delete productData.id; // Let DB generate UUID
          result = await this.supabase
            .from('products')
            .insert(productData)
            .select();
        }
        if (result.error) throw result.error;
        return result.data[0];
      } catch (e) {
        console.error('Supabase saveProduct failed', e);
        return null;
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    if (!db.products[this.currentUser.id]) db.products[this.currentUser.id] = [];
    const products = db.products[this.currentUser.id];

    if (product.id) {
      const idx = products.findIndex(p => p.id === product.id);
      if (idx !== -1) {
        products[idx] = { ...products[idx], ...product };
      }
    } else {
      product.id = 'prod_' + Math.random().toString(36).substr(2, 9);
      products.push(product);
    }
    
    db.products[this.currentUser.id] = products;
    await this.saveLocalDb(db);
    return product;
  }

  async deleteProduct(productId) {
    if (!this.currentUser) return false;

    if (this.isCloud()) {
      try {
        const { error } = await this.supabase
          .from('products')
          .delete()
          .eq('id', productId);
        if (error) throw error;
        return true;
      } catch (e) {
        console.error('Supabase deleteProduct failed', e);
        return false;
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    const products = db.products[this.currentUser.id] || [];
    const lengthBefore = products.length;
    db.products[this.currentUser.id] = products.filter(p => p.id !== productId);
    await this.saveLocalDb(db);
    return db.products[this.currentUser.id].length < lengthBefore;
  }

  // ================= TRANSACTIONS CRUD =================

  async getTransactions() {
    if (!this.currentUser) return [];

    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('transactions')
          .select('*')
          .order('timestamp', { ascending: false });
        if (error) throw error;
        return data;
      } catch (e) {
        console.error('Supabase getTransactions failed', e);
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    const transactions = db.transactions[this.currentUser.id] || [];
    return transactions.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  }

  async addTransaction(transaction) {
    if (!this.currentUser) return null;

    if (transaction.product_id) {
      // Adjust product stock in DB
      const products = await this.getProducts();
      const product = products.find(p => p.id === transaction.product_id);
      if (!product) return null;

      let newStock = product.stock;
      if (transaction.type === 'purchase') {
        newStock += transaction.quantity;
      } else if (transaction.type === 'sale') {
        newStock = Math.max(0, newStock - transaction.quantity);
      }

      // Update Product Stock
      product.stock = newStock;
      await this.saveProduct(product);
    }

    // Adjust Customer Debt if transaction is sale and in debt
    if (transaction.type === 'sale' && transaction.payment_method === 'debt' && transaction.customer_name) {
      await this.adjustCustomerDebt(transaction.customer_name, parseFloat(transaction.amount));
    }

    // Save Transaction
    if (this.isCloud()) {
      try {
        const transData = {
          ...transaction,
          user_id: this.currentUser.id
        };
        delete transData.id; // DB auto-gen
        
        const { data, error } = await this.supabase
          .from('transactions')
          .insert(transData)
          .select();
          
        if (error) throw error;
        return data[0];
      } catch (e) {
        console.error('Supabase addTransaction failed', e);
        return null;
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    if (!db.transactions[this.currentUser.id]) db.transactions[this.currentUser.id] = [];
    
    transaction.id = 'trans_' + Math.random().toString(36).substr(2, 9);
    if (!transaction.timestamp) {
      transaction.timestamp = new Date().toISOString();
    }
    db.transactions[this.currentUser.id].push(transaction);
    await this.saveLocalDb(db);
    
    return transaction;
  }

  async deleteTransaction(transactionId) {
    if (!this.currentUser) return false;

    // Find transaction to reverse its stock effects
    const transactions = await this.getTransactions();
    const trans = transactions.find(t => t.id === transactionId);
    if (!trans) return false;

    // Reverse Stock Effect
    if (trans.product_id) {
      const products = await this.getProducts();
      const product = products.find(p => p.id === trans.product_id);
      if (product) {
        if (trans.type === 'purchase') {
          product.stock = Math.max(0, product.stock - trans.quantity);
        } else if (trans.type === 'sale') {
          product.stock += trans.quantity;
        }
        await this.saveProduct(product);
      }
    }

    // Reverse Barter/Exchange Effect (represented as EXCHANGE_JSON in customer_name)
    if (trans.customer_name && trans.customer_name.startsWith('EXCHANGE_JSON:')) {
      try {
        const data = JSON.parse(trans.customer_name.substring(14));
        const products = await this.getProducts();
        
        // Reverse Give: add stock back to what we gave away
        const prodGive = products.find(p => p.id === data.give_id);
        if (prodGive) {
          prodGive.stock += data.give_qty;
          await this.saveProduct(prodGive);
        }
        
        // Reverse Get: subtract stock from what we received
        const prodGet = products.find(p => p.id === data.get_id);
        if (prodGet) {
          prodGet.stock = Math.max(0, prodGet.stock - data.get_qty);
          await this.saveProduct(prodGet);
        }
      } catch (e) {
        console.error('Failed to reverse exchange stock on deletion', e);
      }
    }

    // Reverse Customer Debt if necessary
    if (trans.type === 'sale' && trans.customer_name && !trans.customer_name.startsWith('EXCHANGE_JSON:')) {
      if (trans.payment_method === 'debt') {
        // Undoing a sale made in debt: reduce debt
        await this.adjustCustomerDebt(trans.customer_name, -parseFloat(trans.amount));
      } else if (!trans.product_id && (trans.payment_method === 'cash' || trans.payment_method === 'card')) {
        // Undoing a debt payment: increase debt back
        await this.adjustCustomerDebt(trans.customer_name, parseFloat(trans.amount));
      }
    }

    if (this.isCloud()) {
      try {
        const { error } = await this.supabase
          .from('transactions')
          .delete()
          .eq('id', transactionId);
        if (error) throw error;
        return true;
      } catch (e) {
        console.error('Supabase deleteTransaction failed', e);
        return false;
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    const userTransactions = db.transactions[this.currentUser.id] || [];
    db.transactions[this.currentUser.id] = userTransactions.filter(t => t.id !== transactionId);
    await this.saveLocalDb(db);
    return true;
  }

  async exchangeProducts(giveProductId, giveQty, getProductId, getQty) {
    if (!this.currentUser) return { success: false, error: 'Вы не авторизованы' };

    const products = await this.getProducts();
    const prodGive = products.find(p => p.id === giveProductId);
    const prodGet = products.find(p => p.id === getProductId);

    if (!prodGive) {
      return { success: false, error: 'Товар "Отдаем" не найден' };
    }
    if (!prodGet) {
      return { success: false, error: 'Товар "Получаем" не найден' };
    }
    if (prodGive.stock < giveQty) {
      return { success: false, error: `Недостаточно товара на складе для отдачи. Доступно: ${prodGive.stock} шт.` };
    }

    // Modify stock counts
    prodGive.stock -= giveQty;
    prodGet.stock += getQty;

    const resGive = await this.saveProduct(prodGive);
    const resGet = await this.saveProduct(prodGet);

    if (!resGive || !resGet) {
      return { success: false, error: 'Не удалось обновить остатки товаров' };
    }

    // Create exchange log
    const exchangeTrans = {
      product_id: null,
      type: 'sale',
      quantity: 1,
      amount: 0,
      payment_method: 'card',
      customer_name: 'EXCHANGE_JSON:' + JSON.stringify({
        give_id: giveProductId,
        give_qty: giveQty,
        get_id: getProductId,
        get_qty: getQty,
        details: `Обмен: Отдали ${prodGive.size} x${giveQty} -> Получили ${prodGet.size} x${getQty}`
      }),
      timestamp: new Date().toISOString()
    };

    if (this.isCloud()) {
      try {
        const transData = {
          ...exchangeTrans,
          user_id: this.currentUser.id
        };
        const { error } = await this.supabase
          .from('transactions')
          .insert(transData);
        if (error) throw error;
      } catch (e) {
        console.error('Supabase exchange log failed', e);
      }
    } else {
      const db = await this.getLocalDb();
      if (!db.transactions[this.currentUser.id]) db.transactions[this.currentUser.id] = [];
      exchangeTrans.id = 'trans_' + Math.random().toString(36).substr(2, 9);
      db.transactions[this.currentUser.id].push(exchangeTrans);
      await this.saveLocalDb(db);
    }

    return { success: true, message: 'Обмен успешно завершен!' };
  }

  async clearMonthlyTransactions() {
    if (!this.currentUser) return false;

    if (this.isCloud()) {
      try {
        const { error } = await this.supabase
          .from('transactions')
          .delete()
          .eq('user_id', this.currentUser.id);
        if (error) throw error;
        return true;
      } catch (e) {
        console.error('Supabase clearMonthlyTransactions failed', e);
        return false;
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    db.transactions[this.currentUser.id] = [];
    await this.saveLocalDb(db);
    return true;
  }

  // ================= CUSTOMERS & DEBTS =================

  async getCustomers() {
    if (!this.currentUser) return [];

    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('customers')
          .select('*')
          .order('name', { ascending: true });
        if (error) throw error;
        return data;
      } catch (e) {
        console.error('Supabase getCustomers failed', e);
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    return db.customers[this.currentUser.id] || [];
  }

  async adjustCustomerDebt(customerName, amountDiff) {
    if (!this.currentUser) return null;

    const customers = await this.getCustomers();
    let customer = customers.find(c => c.name.trim().toLowerCase() === customerName.trim().toLowerCase());

    if (!customer) {
      customer = {
        name: customerName,
        phone: '',
        debt_amount: 0.00
      };
    }

    customer.debt_amount = Math.max(0, parseFloat(customer.debt_amount) + amountDiff);

    if (this.isCloud()) {
      try {
        const customerData = {
          ...customer,
          user_id: this.currentUser.id
        };
        
        let result;
        if (customer.id) {
          result = await this.supabase
            .from('customers')
            .update(customerData)
            .eq('id', customer.id)
            .select();
        } else {
          result = await this.supabase
            .from('customers')
            .insert(customerData)
            .select();
        }
        if (result.error) throw result.error;
        return result.data[0];
      } catch (e) {
        console.error('Supabase adjustCustomerDebt failed', e);
        return null;
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    if (!db.customers[this.currentUser.id]) db.customers[this.currentUser.id] = [];
    const localCustomers = db.customers[this.currentUser.id];

    if (!customer.id) {
      customer.id = 'cust_' + Math.random().toString(36).substr(2, 9);
      localCustomers.push(customer);
    } else {
      const idx = localCustomers.findIndex(c => c.id === customer.id);
      if (idx !== -1) {
        localCustomers[idx] = customer;
      }
    }

    db.customers[this.currentUser.id] = localCustomers;
    await this.saveLocalDb(db);
    return customer;
  }

  async updateCustomer(customer) {
    if (!this.currentUser) return null;

    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('customers')
          .update(customer)
          .eq('id', customer.id)
          .select();
        if (error) throw error;
        return data[0];
      } catch (e) {
        console.error('Supabase updateCustomer failed', e);
        return null;
      }
    }

    const db = await this.getLocalDb();
    const localCustomers = db.customers[this.currentUser.id] || [];
    const idx = localCustomers.findIndex(c => c.id === customer.id);
    if (idx !== -1) {
      localCustomers[idx] = { ...localCustomers[idx], ...customer };
      db.customers[this.currentUser.id] = localCustomers;
      await this.saveLocalDb(db);
      return customer;
    }
    return null;
  }

  async deleteCustomer(customerId) {
    if (!this.currentUser) return false;

    if (this.isCloud()) {
      try {
        const { error } = await this.supabase
          .from('customers')
          .delete()
          .eq('id', customerId);
        if (error) throw error;
        return true;
      } catch (e) {
        console.error('Supabase deleteCustomer failed', e);
        return false;
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    const localCustomers = db.customers[this.currentUser.id] || [];
    const lengthBefore = localCustomers.length;
    db.customers[this.currentUser.id] = localCustomers.filter(c => c.id !== customerId);
    await this.saveLocalDb(db);
    return db.customers[this.currentUser.id].length < lengthBefore;
  }

  // Sync Local Storage data to Cloud (Supabase)
  async syncLocalToCloud() {
    if (!this.isCloud()) return { success: false, error: 'Cloud database is not connected' };

    try {
      const localUserId = this.currentUser.id;
      const db = await this.getLocalDb();
      const localProducts = db.products[localUserId] || [];
      const localTransactions = db.transactions[localUserId] || [];
      const localCustomers = db.customers[localUserId] || [];

      // 1. Sync Products
      for (const p of localProducts) {
        const prodData = { size: p.size, stock: p.stock, purchase_price: p.purchase_price, selling_price: p.selling_price, notes: p.notes, user_id: this.currentUser.id };
        await this.supabase.from('products').insert(prodData);
      }

      // Re-fetch products from cloud
      const cloudProducts = await this.getProducts();

      // 2. Sync Customers
      for (const c of localCustomers) {
        const custData = { name: c.name, phone: c.phone, debt_amount: c.debt_amount, user_id: this.currentUser.id };
        await this.supabase.from('customers').insert(custData);
      }

      // 3. Sync Transactions
      for (const t of localTransactions) {
        const localProd = localProducts.find(p => p.id === t.product_id);
        if (localProd) {
          const cloudProd = cloudProducts.find(p => p.size === localProd.size);
          if (cloudProd) {
            const transData = {
              product_id: cloudProd.id,
              type: t.type,
              quantity: t.quantity,
              amount: t.amount,
              payment_method: t.payment_method,
              customer_name: t.customer_name,
              timestamp: t.timestamp,
              user_id: this.currentUser.id
            };
            await this.supabase.from('transactions').insert(transData);
          }
        }
      }

      return { success: true, message: 'Все локальные данные успешно синхронизированы в облако!' };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  isAdmin() {
    if (!this.currentUser) return false;
    // Hardcoded special admin account OR the owner email
    if (this.currentUser.id === 'admin_root' || (this.currentUser.email && this.currentUser.email.toLowerCase() === 'admin')) {
      return true;
    }
    const OWNER_EMAIL = 'gakuzya@gmail.com';
    if (this.currentUser.email && this.currentUser.email.toLowerCase() === OWNER_EMAIL) {
      return true;
    }
    if (this.currentUser.is_admin) {
      return true;
    }
    return false;
  }

  async isUserActivated() {
    if (!this.currentUser) return false;
    if (this.isAdmin()) return true;

    if (this.currentUser.provider === 'local') {
      const db = await this.getLocalDb();
      const accounts = db.accounts || [];
      const acc = accounts.find(a => a.id === this.currentUser.id);
      return acc ? !!acc.seller_code : false;
    }

    // Supabase
    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('profiles')
          .select('invite_code')
          .eq('id', this.currentUser.id)
          .single();
        
        if (error) {
          if (error.code === 'PGRST116') { // Record not found fallback
            const { data: codeData } = await this.supabase
              .from('seller_codes')
              .select('code')
              .eq('user_id', this.currentUser.id);
            return codeData && codeData.length > 0;
          }
          throw error;
        }
        return data && !!data.invite_code;
      } catch (e) {
        console.error('Supabase isUserActivated failed', e);
        return false;
      }
    }
    return false;
  }


  async addCustomer(name, phone, debt = 0) {
    if (!this.currentUser) return null;
    const customers = await this.getCustomers();
    
    // Check if customer with same name already exists
    let customer = customers.find(c => c.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (customer) {
      customer.phone = phone || '';
      customer.debt_amount = parseFloat(debt) || 0.00;
      return await this.updateCustomer(customer);
    }

    customer = {
      name: name,
      phone: phone || '',
      debt_amount: parseFloat(debt) || 0.00
    };

    if (this.isCloud()) {
      try {
        const customerData = {
          ...customer,
          user_id: this.currentUser.id
        };
        const { data, error } = await this.supabase
          .from('customers')
          .insert(customerData)
          .select();
        if (error) throw error;
        return data[0];
      } catch (e) {
        console.error('Supabase addCustomer failed', e);
        return null;
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    if (!db.customers[this.currentUser.id]) db.customers[this.currentUser.id] = [];
    customer.id = 'cust_' + Math.random().toString(36).substr(2, 9);
    db.customers[this.currentUser.id].push(customer);
    await this.saveLocalDb(db);
    return customer;
  }

  normalizeCodeForComparison(c) {
    if (!c) return '';
    return c.trim().toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
  }

  async generateSellerCode() {
    if (!this.isAdmin()) return { success: false, error: 'Доступ запрещен' };

    // Use clean character set (exclude ambiguous O, 0, I, 1)
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXY23456789';
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }

    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('seller_codes')
          .insert({ code: code })
          .select();
        if (error) {
          if (error.code === '23505') {
            return this.generateSellerCode();
          }
          throw error;
        }
        return { success: true, code: data[0] };
      } catch (e) {
        console.error('Supabase generateSellerCode failed', e);
        return { success: false, error: e.message };
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    const codes = db.seller_codes || [];
    if (codes.some(c => c.code === code)) {
      return this.generateSellerCode();
    }

    const newCode = {
      code: code,
      user_id: null,
      created_at: new Date().toISOString(),
      used_at: null
    };
    codes.push(newCode);
    db.seller_codes = codes;
    await this.saveLocalDb(db);
    return { success: true, code: newCode };
  }

  async getSellerCodes() {
    if (!this.isAdmin()) return [];

    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('seller_codes')
          .select('*')
          .order('created_at', { ascending: false });
        if (error) throw error;
        return data;
      } catch (e) {
        console.error('Supabase getSellerCodes failed', e);
        return [];
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    return [...(db.seller_codes || [])].reverse();
  }

  async verifyAndUseCode(code) {
    if (!this.currentUser) return { success: false, error: 'Пользователь не активирован' };
    const cleanCodeNormalized = this.normalizeCodeForComparison(code);

    if (this.isCloud()) {
      try {
        const { data: verifyData, error: verifyErr } = await this.supabase
          .from('seller_codes')
          .select('*');
        
        if (verifyErr) throw verifyErr;
        
        const targetCode = verifyData.find(c => this.normalizeCodeForComparison(c.code) === cleanCodeNormalized);
        if (!targetCode) {
          return { success: false, error: 'Код не существует' };
        }
        
        if (targetCode.user_id) {
          return { success: false, error: 'Этот код уже использован' };
        }

        const { data: updateData, error: updateErr } = await this.supabase
          .from('seller_codes')
          .update({
            user_id: this.currentUser.id,
            used_at: new Date().toISOString()
          })
          .eq('code', targetCode.code)
          .select();
        
        if (updateErr) throw updateErr;

        // Also update profiles
        const { error: profileErr } = await this.supabase
          .from('profiles')
          .update({ invite_code: targetCode.code })
          .eq('id', this.currentUser.id);
        
        if (profileErr) throw profileErr;

        return { success: true, message: 'Код успешно активирован!' };
      } catch (e) {
        console.error('Supabase verifyAndUseCode failed', e);
        return { success: false, error: e.message };
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    const codes = db.seller_codes || [];
    const idx = codes.findIndex(c => this.normalizeCodeForComparison(c.code) === cleanCodeNormalized);

    if (idx === -1) {
      return { success: false, error: 'Код не существует' };
    }

    if (codes[idx].user_id) {
      return { success: false, error: 'Этот код уже использован' };
    }

    const actualCode = codes[idx].code;
    codes[idx].user_id = this.currentUser.id;
    codes[idx].used_at = new Date().toISOString();

    const accounts = db.accounts || [];
    const accIdx = accounts.findIndex(a => a.id === this.currentUser.id);
    if (accIdx !== -1) {
      accounts[accIdx].seller_code = actualCode;
    }

    db.seller_codes = codes;
    db.accounts = accounts;
    await this.saveLocalDb(db);

    return { success: true, message: 'Код успешно активирован!' };
  }

  async getGlobalStats() {
    if (!this.isAdmin()) return null;

    if (this.isCloud()) {
      try {
        const { data: products, error: prodErr } = await this.supabase.from('products').select('*');
        const { data: transactions, error: transErr } = await this.supabase.from('transactions').select('*');
        const { data: customers, error: custErr } = await this.supabase.from('customers').select('*');
        const { data: codes, error: codeErr } = await this.supabase.from('seller_codes').select('*');

        if (prodErr) throw prodErr;
        if (transErr) throw transErr;
        if (custErr) throw custErr;
        if (codeErr) throw codeErr;

        const totalPurchases = transactions
          .filter(t => t.type === 'purchase')
          .reduce((sum, t) => sum + parseFloat(t.amount), 0);

        const totalSales = transactions
          .filter(t => t.type === 'sale' && t.product_id)
          .reduce((sum, t) => sum + parseFloat(t.amount), 0);

        let netProfit = 0;
        transactions.filter(t => t.type === 'sale' && t.product_id).forEach(t => {
          const prod = products.find(p => p.id === t.product_id);
          const cost = prod ? parseFloat(prod.purchase_price) : 0;
          netProfit += parseFloat(t.amount) - (cost * t.quantity);
        });

        const sellerIds = new Set(codes.filter(c => c.user_id !== null).map(c => c.user_id));
        const totalSellers = sellerIds.size;
        const totalProducts = products.length;

        // Group stats by user_id
        const userStatsMap = {};
        codes.forEach(c => {
          if (c.user_id) {
            userStatsMap[c.user_id] = {
              email: `Код: ${c.code}`,
              sales: 0,
              profit: 0,
              debt: 0,
              packsSold: 0,
              is_admin: false
            };
          }
        });

        customers.forEach(cust => {
          if (cust.user_id) {
            if (!userStatsMap[cust.user_id]) {
              userStatsMap[cust.user_id] = { email: `ID: ${cust.user_id.substring(0, 8)}`, sales: 0, profit: 0, debt: 0, packsSold: 0, is_admin: false };
            }
            userStatsMap[cust.user_id].debt += parseFloat(cust.debt_amount) || 0;
          }
        });

        transactions.forEach(t => {
          if (t.user_id) {
            if (!userStatsMap[t.user_id]) {
              userStatsMap[t.user_id] = { email: `ID: ${t.user_id.substring(0, 8)}`, sales: 0, profit: 0, debt: 0, packsSold: 0, is_admin: false };
            }
            if (t.type === 'sale' && t.product_id) {
              userStatsMap[t.user_id].sales += parseFloat(t.amount);
              userStatsMap[t.user_id].packsSold += t.quantity;
              const prod = products.find(p => p.id === t.product_id);
              const cost = prod ? parseFloat(prod.purchase_price) : 0;
              userStatsMap[t.user_id].profit += parseFloat(t.amount) - (cost * t.quantity);
            }
          }
        });

        const sellersList = Object.values(userStatsMap);

        return {
          totalSales,
          totalPurchases,
          netProfit,
          totalSellers,
          totalProducts,
          sellers: sellersList
        };
      } catch (e) {
        console.error('Supabase getGlobalStats failed', e);
        return { totalSales: 0, totalPurchases: 0, netProfit: 0, totalSellers: 0, totalProducts: 0, sellers: [] };
      }
    }

    // Local Storage
    try {
      const db = await this.getLocalDb();
      const accounts = db.accounts || [];
      const sellerAccounts = accounts.filter(a => !a.is_admin);

      let totalSales = 0;
      let totalPurchases = 0;
      let netProfit = 0;
      let totalProductsCount = 0;
      const sellersList = [];

      accounts.forEach(acc => {
        const userId = acc.id;
        const products = db.products[userId] || [];
        const transactions = db.transactions[userId] || [];
        const customers = db.customers[userId] || [];
        
        totalProductsCount += products.length;

        let accSales = 0;
        let accProfit = 0;
        let accPacksSold = 0;
        const accDebt = customers.reduce((sum, c) => sum + (parseFloat(c.debt_amount) || 0), 0);

        transactions.forEach(t => {
          if (t.type === 'purchase') {
            totalPurchases += parseFloat(t.amount);
          } else if (t.type === 'sale' && t.product_id) {
            totalSales += parseFloat(t.amount);
            accSales += parseFloat(t.amount);
            accPacksSold += t.quantity;
            const prod = products.find(p => p.id === t.product_id);
            const cost = prod ? parseFloat(prod.purchase_price) : 0;
            const itemProfit = parseFloat(t.amount) - (cost * t.quantity);
            netProfit += itemProfit;
            accProfit += itemProfit;
          }
        });

        sellersList.push({
          email: acc.email,
          sales: accSales,
          profit: accProfit,
          debt: accDebt,
          packsSold: accPacksSold,
          is_admin: acc.is_admin
        });
      });

      return {
        totalSales,
        totalPurchases,
        netProfit,
        totalSellers: sellerAccounts.length,
        totalProducts: totalProductsCount,
        sellers: sellersList
      };
    } catch (e) {
      console.error('Local getGlobalStats failed', e);
      return { totalSales: 0, totalPurchases: 0, netProfit: 0, totalSellers: 0, totalProducts: 0, sellers: [] };
    }
  }

  // ================= SUBSCRIPTION & ACCOUNT CONTROLS =================

  async checkSubscriptionStatus() {
    if (!this.currentUser) return { success: false, expired: false };
    if (this.isAdmin()) return { success: true, expired: false, subscriptionEnd: null };

    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('profiles')
          .select('subscription_end')
          .eq('id', this.currentUser.id)
          .single();
        if (error) throw error;

        const subEnd = data.subscription_end;
        if (!subEnd) return { success: true, expired: false, subscriptionEnd: null }; // Unlimited

        const expired = new Date(subEnd) < new Date();
        return { success: true, expired, subscriptionEnd: subEnd };
      } catch (e) {
        console.error('Failed to check cloud subscription status', e);
        return { success: false, expired: false };
      }
    }

    // Local
    const db = await this.getLocalDb();
    const accounts = db.accounts || [];
    const acc = accounts.find(a => a.id === this.currentUser.id);
    if (!acc) return { success: false, expired: false };

    const subEnd = acc.subscription_end;
    if (!subEnd) return { success: true, expired: false, subscriptionEnd: null };

    const expired = new Date(subEnd) < new Date();
    return { success: true, expired, subscriptionEnd: subEnd };
  }

  async updateUserActiveStatus() {
    if (!this.currentUser) return;
    const nowStr = new Date().toISOString();

    if (this.isCloud()) {
      try {
        await this.supabase
          .from('profiles')
          .update({ last_seen: nowStr })
          .eq('id', this.currentUser.id);
      } catch (e) {
        console.error('Failed to update cloud heartbeat', e);
      }
      return;
    }

    // Local
    const db = await this.getLocalDb();
    const accounts = db.accounts || [];
    const idx = accounts.findIndex(a => a.id === this.currentUser.id);
    if (idx !== -1) {
      accounts[idx].last_seen = nowStr;
      db.accounts = accounts;
      await this.saveLocalDb(db);
    }
  }

  async sendPasswordResetEmail(email) {
    const normalizedEmail = email.trim().toLowerCase();

    if (this.supabase) {
      try {
        const { error } = await this.supabase.auth.resetPasswordForEmail(normalizedEmail, {
          redirectTo: window.location.origin
        });
        if (error) throw error;
        return { success: true, message: 'Ссылка для сброса пароля отправлена на ваш Email!' };
      } catch (e) {
        return { success: false, error: e.message };
      }
    }

    // Local Storage Mock
    const db = await this.getLocalDb();
    const accounts = db.accounts || [];
    const accIdx = accounts.findIndex(a => a.email === normalizedEmail);
    if (accIdx === -1) {
      return { success: false, error: 'Пользователь с таким email не найден' };
    }

    // Reset password to '123456' for local mock demo
    const newHash = await hashPassword('123456');
    accounts[accIdx].passwordHash = newHash;
    db.accounts = accounts;
    await this.saveLocalDb(db);
    return { success: true, message: 'Режим офлайн: пароль сброшен в "123456". Введите его для входа.' };
  }

  async updateAccountDetails(newEmail, newPassword, currentPassword) {
    if (!this.currentUser) return { success: false, error: 'Вы не авторизованы' };
    const emailToChange = newEmail ? newEmail.trim().toLowerCase() : null;

    if (this.isCloud()) {
      try {
        // 1. Re-authenticate to verify current password
        const { error: authErr } = await this.supabase.auth.signInWithPassword({
          email: this.currentUser.email,
          password: currentPassword
        });
        if (authErr) {
          return { success: false, error: 'Неверный текущий пароль для подтверждения изменений' };
        }

        // 2. Perform updates
        if (emailToChange && emailToChange !== this.currentUser.email) {
          const { error: emailErr } = await this.supabase.auth.updateUser({ email: emailToChange });
          if (emailErr) throw emailErr;
          
          // Update profile email as well
          await this.supabase.from('profiles').update({ email: emailToChange }).eq('id', this.currentUser.id);
          this.currentUser.email = emailToChange;
          localStorage.setItem('baby_shark_session', JSON.stringify(this.currentUser));
        }

        if (newPassword) {
          const { error: passErr } = await this.supabase.auth.updateUser({ password: newPassword });
          if (passErr) throw passErr;
        }

        return { success: true, message: 'Данные аккаунта успешно обновлены!' };
      } catch (e) {
        return { success: false, error: e.message };
      }
    }

    // Local
    const db = await this.getLocalDb();
    const accounts = db.accounts || [];
    const idx = accounts.findIndex(a => a.id === this.currentUser.id);
    if (idx === -1) return { success: false, error: 'Пользователь не найден' };

    const currentHash = await hashPassword(currentPassword);
    if (accounts[idx].passwordHash !== currentHash) {
      return { success: false, error: 'Неверный текущий пароль для подтверждения изменений' };
    }

    if (emailToChange && emailToChange !== this.currentUser.email) {
      const emailExists = accounts.some((a, i) => i !== idx && a.email === emailToChange);
      if (emailExists) {
        return { success: false, error: 'Этот email уже занят другим аккаунтом' };
      }
      accounts[idx].email = emailToChange;
      this.currentUser.email = emailToChange;
      localStorage.setItem('baby_shark_session', JSON.stringify(this.currentUser));
    }

    if (newPassword) {
      accounts[idx].passwordHash = await hashPassword(newPassword);
    }

    db.accounts = accounts;
    await this.saveLocalDb(db);
    this.triggerAuthChange();
    return { success: true, message: 'Данные аккаунта успешно обновлены!' };
  }

  // ================= ADMIN FUNCTIONS =================

  async getUsersList() {
    if (!this.isAdmin()) return [];

    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('profiles')
          .select('*');
        if (error) throw error;

        return data.map(p => ({
          id: p.id,
          email: p.email,
          invite_code: p.invite_code || '—',
          subscription_end: p.subscription_end,
          last_seen: p.last_seen,
          online: p.last_seen ? (Date.now() - new Date(p.last_seen).getTime() < 120000) : false
        }));
      } catch (e) {
        console.error('Supabase getUsersList failed', e);
        return [];
      }
    }

    // Local
    const db = await this.getLocalDb();
    const accounts = db.accounts || [];
    return accounts.map(a => ({
      id: a.id,
      email: a.email,
      invite_code: a.seller_code || '—',
      subscription_end: a.subscription_end,
      last_seen: a.last_seen,
      online: a.last_seen ? (Date.now() - new Date(a.last_seen).getTime() < 120000) : false
    }));
  }

  async extendUserSubscription(userId, monthsCount) {
    if (!this.isAdmin()) return { success: false, error: 'Доступ запрещен' };

    let newDateStr = null;
    if (monthsCount !== 'unlimited') {
      const months = parseInt(monthsCount);
      let baseDate = new Date();
      
      // Calculate from current expiration if in future, else from now
      if (this.isCloud()) {
        try {
          const { data } = await this.supabase
            .from('profiles')
            .select('subscription_end')
            .eq('id', userId)
            .single();
          if (data && data.subscription_end && new Date(data.subscription_end) > new Date()) {
            baseDate = new Date(data.subscription_end);
          }
        } catch (e) {}
      } else {
        const db = await this.getLocalDb();
        const accounts = db.accounts || [];
        const acc = accounts.find(a => a.id === userId);
        if (acc && acc.subscription_end && new Date(acc.subscription_end) > new Date()) {
          baseDate = new Date(acc.subscription_end);
        }
      }
      
      baseDate.setMonth(baseDate.getMonth() + months);
      newDateStr = baseDate.toISOString();
    } // If unlimited, it stays null

    if (this.isCloud()) {
      try {
        const { error } = await this.supabase
          .from('profiles')
          .update({ subscription_end: newDateStr })
          .eq('id', userId);
        if (error) throw error;
        return { success: true, message: 'Подписка пользователя успешно продлена!' };
      } catch (e) {
        console.error('Supabase extendUserSubscription failed', e);
        return { success: false, error: e.message };
      }
    }

    // Local
    const db = await this.getLocalDb();
    const accounts = db.accounts || [];
    const idx = accounts.findIndex(a => a.id === userId);
    if (idx !== -1) {
      accounts[idx].subscription_end = newDateStr;
      db.accounts = accounts;
      await this.saveLocalDb(db);
      return { success: true, message: 'Подписка пользователя успешно продлена!' };
    }
    return { success: false, error: 'Пользователь не найден' };
  }

  async deleteUnusedCode(code) {
    if (!this.isAdmin()) return { success: false, error: 'Доступ запрещен' };

    if (this.isCloud()) {
      try {
        const { error } = await this.supabase
          .from('seller_codes')
          .delete()
          .eq('code', code)
          .is('user_id', null);
        if (error) throw error;
        return { success: true };
      } catch (e) {
        console.error('Supabase deleteUnusedCode failed', e);
        return { success: false, error: e.message };
      }
    }

    // Local
    const db = await this.getLocalDb();
    const codes = db.seller_codes || [];
    const codeObj = codes.find(c => c.code === code);
    if (codeObj && codeObj.user_id) {
      return { success: false, error: 'Код уже использован и не может быть удален' };
    }
    db.seller_codes = codes.filter(c => c.code !== code);
    await this.saveLocalDb(db);
    return { success: true };
  }

  async massDeleteUnusedCodes() {
    if (!this.isAdmin()) return { success: false, error: 'Доступ запрещен' };

    if (this.isCloud()) {
      try {
        const { error } = await this.supabase
          .from('seller_codes')
          .delete()
          .is('user_id', null);
        if (error) throw error;
        return { success: true };
      } catch (e) {
        console.error('Supabase massDeleteUnusedCodes failed', e);
        return { success: false, error: e.message };
      }
    }

    // Local
    const db = await this.getLocalDb();
    const codes = db.seller_codes || [];
    db.seller_codes = codes.filter(c => c.user_id !== null); // Keep only used ones
    await this.saveLocalDb(db);
    return { success: true };
  }
}

// Expose global database instance
window.db = new DatabaseManager();
