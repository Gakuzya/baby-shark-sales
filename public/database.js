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
    this.dbProvider = localStorage.getItem('baby_shark_db_provider') || 'local';
    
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

  getProvider() {
    if (this.isCloud()) return 'supabase';
    return this.dbProvider || 'local';
  }

  isMongo() {
    return this.getProvider() === 'mongodb';
  }

  setProvider(provider) {
    const allowed = ['local', 'mongodb', 'supabase'];
    this.dbProvider = allowed.includes(provider) ? provider : 'local';
    localStorage.setItem('baby_shark_db_provider', this.dbProvider);
    return this.dbProvider;
  }

  async getMongoStatus() {
    try {
      const response = await fetch('/api/mongo/status');
      if (response.ok) return await response.json();
    } catch (e) {
      console.warn('Failed to fetch MongoDB status', e);
    }
    return { connected: false, stateLabel: 'disconnected', uriConfigured: false };
  }

  async saveMongoConfig(uri) {
    try {
      const response = await fetch('/api/mongo/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uri })
      });
      const data = await response.json();
      if (data.success && data.connected) {
        this.setProvider('mongodb');
      }
      return data;
    } catch (e) {
      return { success: false, message: e.message };
    }
  }

  async syncToMongo() {
    if (!this.currentUser) return { success: false, message: 'Вы не авторизованы' };
    try {
      const db = await this.getLocalDb();
      const userId = this.currentUser.id;
      const response = await fetch('/api/mongo/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          products: db.products[userId] || [],
          transactions: db.transactions[userId] || [],
          customers: db.customers[userId] || []
        })
      });
      return await response.json();
    } catch (e) {
      return { success: false, message: e.message };
    }
  }

  async getSupabaseToken() {
    if (!this.supabase) return null;
    try {
      const { data } = await this.supabase.auth.getSession();
      return data && data.session ? data.session.access_token : null;
    } catch (e) {
      return null;
    }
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
        last_seen: new Date().toISOString(),
        banned_until: null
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

        // Check if user is banned
        const { data: profile, error: profileErr } = await this.supabase
          .from('profiles')
          .select('banned_until')
          .eq('id', data.user.id)
          .single();

        if (profile && profile.banned_until && new Date(profile.banned_until) > new Date()) {
          const banTime = new Date(profile.banned_until).toLocaleString('ru-RU');
          await this.supabase.auth.signOut();
          return { success: false, error: `Ваш аккаунт заблокирован до ${banTime}` };
        }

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

      if (user.banned_until && new Date(user.banned_until) > new Date()) {
        const banTime = new Date(user.banned_until).toLocaleString('ru-RU');
        return { success: false, error: `Ваш аккаунт заблокирован до ${banTime}` };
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
    const catalog = window.SEED_CATALOG || (typeof SEED_CATALOG !== 'undefined' ? SEED_CATALOG : []);
    const defaultProducts = catalog.map(item => ({
      id: item.id,
      size: item.size,
      stock: 0,
      purchase_price: item.defaultPurchasePrice,
      selling_price: item.defaultRetailPrice,
      notes: item.notes || '',
      category: item.category,
      defaultPurchasePrice: item.defaultPurchasePrice,
      defaultRetailPrice: item.defaultRetailPrice,
      sortOrder: item.sortOrder
    }));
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

  async getProducts(options = {}) {
    if (!this.currentUser) return [];
    const includeDeleted = Boolean(options && options.includeDeleted);

    if (this.isMongo()) {
      try {
        const qs = new URLSearchParams({
          userId: this.currentUser.id,
          includeDeleted: includeDeleted ? 'true' : 'false'
        });
        const response = await fetch(`/api/mongo/products?${qs.toString()}`);
        if (response.ok) {
          const payload = await response.json();
          if (payload.success && Array.isArray(payload.data)) {
            return payload.data.map(p => ({
              ...p,
              id: p.legacyId || p._id,
              size: p.size || p.name,
              sortOrder: p.sortOrder !== undefined ? p.sortOrder : 999,
              defaultPurchasePrice: p.purchase_price,
              defaultRetailPrice: p.selling_price
            }));
          }
        }
      } catch (e) {
        console.warn('Mongo getProducts failed, falling back to local cache', e);
      }
    }

    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('products')
          .select('*')
          .order('sortOrder', { ascending: true });
        if (error) throw error;
        const mapped = data.map(p => ({
          ...p,
          sortOrder: p.sortOrder !== undefined && p.sortOrder !== null ? p.sortOrder : 999,
          defaultPurchasePrice: p.defaultPurchasePrice || p.purchase_price,
          defaultRetailPrice: p.defaultRetailPrice || p.selling_price
        }));
        return includeDeleted ? mapped : mapped.filter(p => !p.isDeleted);
      } catch (e) {
        console.error('Supabase getProducts failed, falling back to local cache', e);
      }
    }

    // Local Storage
    const db = await this.getLocalDb();
    const allProducts = db.products[this.currentUser.id] || [];
    
    // Migration for older records
    allProducts.forEach(p => {
      if (p.sortOrder === undefined || p.sortOrder === null) {
        p.sortOrder = 999;
      }
      if (p.defaultPurchasePrice === undefined || p.defaultPurchasePrice === null) {
        p.defaultPurchasePrice = p.purchase_price;
      }
      if (p.defaultRetailPrice === undefined || p.defaultRetailPrice === null) {
        p.defaultRetailPrice = p.selling_price;
      }
    });

    const filtered = includeDeleted ? allProducts : allProducts.filter(p => !p.isDeleted);

    return filtered.sort((a, b) => {
      const diff = (a.sortOrder || 999) - (b.sortOrder || 999);
      if (diff !== 0) return diff;
      return (a.size || '').localeCompare(b.size || '');
    });
  }

  async saveProduct(product) {
    if (!this.currentUser) return null;

    if (this.isCloud()) {
      try {
        const productData = {
          ...product,
          user_id: this.currentUser.id
        };
        
        // Clean undefined properties for partial updates
        Object.keys(productData).forEach(key => {
          if (productData[key] === undefined) {
            delete productData[key];
          }
        });
        
        let result;
        if (product.id) {
          // For updates, remove system/read-only fields that might fail Supabase policy/schema checks
          const updateData = { ...productData };
          delete updateData.id;
          delete updateData.created_at;
          delete updateData.user_id;

          result = await this.supabase
            .from('products')
            .update(updateData)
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
        // Strip undefined properties for partial updates in local storage too
        const cleanProduct = { ...product };
        Object.keys(cleanProduct).forEach(key => {
          if (cleanProduct[key] === undefined) {
            delete cleanProduct[key];
          }
        });
        products[idx] = { ...products[idx], ...cleanProduct };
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

    if (this.isMongo()) {
      try {
        const response = await fetch(`/api/mongo/products/${encodeURIComponent(productId)}?userId=${encodeURIComponent(this.currentUser.id)}`, {
          method: 'DELETE'
        });
        if (response.ok) {
          const data = await response.json();
          if (data.success) return true;
        }
      } catch (e) {
        console.warn('Mongo softDeleteProduct failed, falling back to local soft delete', e);
      }
    }

    if (this.isCloud()) {
      try {
        // Soft Delete if column exists, fallback to hard delete only if needed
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

    // Local Storage Soft Delete (preserves historical sales integrity)
    try {
      await fetch(`/api/local/products/${encodeURIComponent(productId)}?userId=${encodeURIComponent(this.currentUser.id)}`, {
        method: 'DELETE'
      });
    } catch (e) {}

    const db = await this.getLocalDb();
    const products = db.products[this.currentUser.id] || [];
    const target = products.find(p => p.id === productId);
    if (!target) return false;
    target.isDeleted = true;
    target.deletedAt = new Date().toISOString();
    await this.saveLocalDb(db);
    return true;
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

    // Redirection to production-ready backend sales endpoint
    if (transaction.type === 'sale' && transaction.product_id && !(transaction.customer_name && transaction.customer_name.startsWith('EXCHANGE_JSON:'))) {
      try {
        const token = await this.getSupabaseToken();
        const response = await fetch('/api/sales', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': token ? `Bearer ${token}` : ''
          },
          body: JSON.stringify({
            productId: transaction.product_id,
            quantity: transaction.quantity,
            price: transaction.amount / transaction.quantity,
            paymentMethod: transaction.payment_method,
            customerName: transaction.customer_name,
            isCloud: this.isCloud(),
            isMongo: this.isMongo(),
            provider: this.getProvider(),
            userId: this.currentUser.id
          })
        });

        const resData = await response.json();
        if (!response.ok || !resData.success) {
          throw new Error(resData.message || 'Ошибка сервера при проведении продажи');
        }
        return resData.data;
      } catch (e) {
        console.error('Backend addTransaction (sale) failed:', e);
        if (typeof showNotification !== 'undefined') {
          showNotification(e.message, 'error');
        }
        return null;
      }
    }

    try {
      if (transaction.product_id) {
        // Adjust product stock in DB
        const products = await this.getProducts();
        const product = products.find(p => p.id === transaction.product_id);
        if (!product) return null;

        let newStock = Number(product.stock);
        if (isNaN(newStock)) newStock = 0;

        const txQty = Number(transaction.quantity);
        if (isNaN(txQty)) throw new Error('Некорректное количество товара в операции');

        if (transaction.type === 'purchase') {
          newStock += txQty;
        } else if (transaction.type === 'sale') {
          newStock = Math.max(0, newStock - txQty);
        }

        // Update Product Stock
        const saveRes = await this.updateStockOnly(product.id, newStock);
        if (!saveRes) {
          throw new Error('Не удалось обновить остаток товара на складе');
        }
      }

      // Adjust Customer Debt if transaction is sale and in debt
      if (transaction.type === 'sale' && transaction.payment_method === 'debt' && transaction.customer_name) {
        const debtRes = await this.adjustCustomerDebt(transaction.customer_name, parseFloat(transaction.amount) || 0);
        if (!debtRes) {
          throw new Error('Не удалось обновить долг клиента');
        }
      }

      // Save Transaction
      if (this.isCloud()) {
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
    } catch (e) {
      console.error('addTransaction failed:', e);
      return null;
    }
  }

  async deleteTransaction(transactionId) {
    if (!this.currentUser) return false;

    // Find transaction to reverse its stock effects
    const transactions = await this.getTransactions();
    const trans = transactions.find(t => t.id === transactionId);
    if (!trans) return false;

    try {
      // Reverse Stock Effect
      if (trans.product_id) {
        const products = await this.getProducts();
        const product = products.find(p => p.id === trans.product_id);
        if (product) {
          const prodStock = Number(product.stock) || 0;
          const transQty = Number(trans.quantity) || 0;
          const newStock = trans.type === 'purchase' ? Math.max(0, prodStock - transQty) : prodStock + transQty;
          const saveRes = await this.updateStockOnly(product.id, newStock);
          if (!saveRes) throw new Error('Failed to revert product stock');
        }
      }

      // Reverse Barter/Exchange Effect (represented as EXCHANGE_JSON in customer_name)
      if (trans.customer_name && trans.customer_name.startsWith('EXCHANGE_JSON:')) {
        const data = JSON.parse(trans.customer_name.substring(14));
        const products = await this.getProducts();
        
        // Reverse Give: add stock back to what we gave away
        const prodGive = products.find(p => p.id === data.give_id);
        if (prodGive) {
          const giveStock = Number(prodGive.stock) || 0;
          const giveQty = Number(data.give_qty) || 0;
          const saveRes = await this.updateStockOnly(prodGive.id, giveStock + giveQty);
          if (!saveRes) throw new Error('Failed to revert exchange give product stock');
        }
        
        // Reverse Get: subtract stock from what we received
        const prodGet = products.find(p => p.id === data.get_id);
        if (prodGet) {
          const getStock = Number(prodGet.stock) || 0;
          const getQty = Number(data.get_qty) || 0;
          const saveRes = await this.updateStockOnly(prodGet.id, Math.max(0, getStock - getQty));
          if (!saveRes) throw new Error('Failed to revert exchange get product stock');
        }
      }

      // Reverse Customer Debt if necessary
      if (trans.type === 'sale' && trans.customer_name && !trans.customer_name.startsWith('EXCHANGE_JSON:')) {
        const transAmount = parseFloat(trans.amount) || 0;
        if (trans.payment_method === 'debt') {
          // Undoing a sale made in debt: reduce debt
          const debtRes = await this.adjustCustomerDebt(trans.customer_name, -transAmount);
          if (!debtRes) throw new Error('Failed to adjust customer debt');
        } else if (!trans.product_id && (trans.payment_method === 'cash' || trans.payment_method === 'card')) {
          // Undoing a debt payment: increase debt back
          const debtRes = await this.adjustCustomerDebt(trans.customer_name, transAmount);
          if (!debtRes) throw new Error('Failed to adjust customer debt');
        }
      }

      if (this.isCloud()) {
        const { error } = await this.supabase
          .from('transactions')
          .delete()
          .eq('id', transactionId);
        if (error) throw error;
        return true;
      }

      // Local Storage
      const db = await this.getLocalDb();
      const userTransactions = db.transactions[this.currentUser.id] || [];
      db.transactions[this.currentUser.id] = userTransactions.filter(t => t.id !== transactionId);
      await this.saveLocalDb(db);
      return true;
    } catch (e) {
      console.error('deleteTransaction failed:', e);
      return false;
    }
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

    const giveQtyNum = Number(giveQty) || 0;
    const getQtyNum = Number(getQty) || 0;
    const giveStock = Number(prodGive.stock) || 0;
    const getStock = Number(prodGet.stock) || 0;

    if (giveStock < giveQtyNum) {
      return { success: false, error: `Недостаточно товара на складе для отдачи. Доступно: ${giveStock} шт.` };
    }

    // Modify stock counts
    prodGive.stock = Math.max(0, giveStock - giveQtyNum);
    prodGet.stock = getStock + getQtyNum;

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
        give_qty: giveQtyNum,
        get_id: getProductId,
        get_qty: getQtyNum,
        details: `Обмен: Отдали ${prodGive.size} x${giveQtyNum} -> Получили ${prodGet.size} x${getQtyNum}`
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

  async generateSellerCode(durationDays = 30) {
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
          .insert({ code: code, duration_days: durationDays })
          .select();
        if (error) {
          if (error.code === '23505') {
            return this.generateSellerCode(durationDays);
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
      return this.generateSellerCode(durationDays);
    }

    const newCode = {
      code: code,
      user_id: null,
      created_at: new Date().toISOString(),
      used_at: null,
      duration_days: durationDays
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

        // Also update profiles with the code's specific duration
        const durationDays = targetCode.duration_days || 30;
        const subscriptionEnd = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();

        const { error: profileErr } = await this.supabase
          .from('profiles')
          .update({ 
            invite_code: targetCode.code,
            subscription_end: subscriptionEnd
          })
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
    const durationDays = codes[idx].duration_days || 30;
    codes[idx].user_id = this.currentUser.id;
    codes[idx].used_at = new Date().toISOString();

    const accounts = db.accounts || [];
    const accIdx = accounts.findIndex(a => a.id === this.currentUser.id);
    if (accIdx !== -1) {
      accounts[accIdx].seller_code = actualCode;
      accounts[accIdx].subscription_end = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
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
        
        totalProductsCount += products.filter(p => !p.isDeleted).length;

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
            const cost = t.purchase_price !== undefined ? parseFloat(t.purchase_price) : (prod ? parseFloat(prod.purchase_price) : 0);
            const itemProfit = t.profit !== undefined ? parseFloat(t.profit) : (parseFloat(t.amount) - (cost * t.quantity));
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
        // Perform updates directly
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
          online: p.last_seen ? (Date.now() - new Date(p.last_seen).getTime() < 120000) : false,
          banned_until: p.banned_until || null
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
      online: a.last_seen ? (Date.now() - new Date(a.last_seen).getTime() < 120000) : false,
      banned_until: a.banned_until || null
    }));
  }

  async banUser(userId, durationDays) {
    if (!this.isAdmin()) return { success: false, error: 'Доступ запрещен' };

    let bannedUntilStr = null;
    if (durationDays !== 'unban') {
      const days = parseInt(durationDays);
      const date = new Date();
      date.setDate(date.getDate() + days);
      bannedUntilStr = date.toISOString();
    }

    if (this.isCloud()) {
      try {
        const { error } = await this.supabase
          .from('profiles')
          .update({ banned_until: bannedUntilStr })
          .eq('id', userId);
        if (error) throw error;
        return { success: true, message: durationDays === 'unban' ? 'Пользователь успешно разблокирован!' : `Пользователь заблокирован!` };
      } catch (e) {
        console.error('Supabase banUser failed', e);
        return { success: false, error: e.message };
      }
    }

    // Local
    const db = await this.getLocalDb();
    const accounts = db.accounts || [];
    const idx = accounts.findIndex(a => a.id === userId);
    if (idx !== -1) {
      accounts[idx].banned_until = bannedUntilStr;
      db.accounts = accounts;
      await this.saveLocalDb(db);
      return { success: true, message: durationDays === 'unban' ? 'Пользователь успешно разблокирован!' : `Пользователь заблокирован!` };
    }
    return { success: false, error: 'Пользователь не найден' };
  }

  async checkBanStatus() {
    if (!this.currentUser) return { isBanned: false };
    if (this.isAdmin()) return { isBanned: false };

    if (this.isCloud()) {
      try {
        const { data, error } = await this.supabase
          .from('profiles')
          .select('banned_until')
          .eq('id', this.currentUser.id)
          .single();
        if (error) throw error;
        if (data && data.banned_until && new Date(data.banned_until) > new Date()) {
          return { isBanned: true, bannedUntil: new Date(data.banned_until).toLocaleString('ru-RU') };
        }
      } catch (e) {
        console.error('Failed to check cloud ban status', e);
      }
      return { isBanned: false };
    }

    // Local
    const db = await this.getLocalDb();
    const accounts = db.accounts || [];
    const acc = accounts.find(a => a.id === this.currentUser.id);
    if (acc && acc.banned_until && new Date(acc.banned_until) > new Date()) {
      return { isBanned: true, bannedUntil: new Date(acc.banned_until).toLocaleString('ru-RU') };
    }
    return { isBanned: false };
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

  async deleteUserAccount(userId) {
    if (!this.isAdmin()) return { success: false, error: 'Доступ запрещен' };

    if (this.isCloud()) {
      try {
        // Release any seller codes tied to this user
        await this.supabase
          .from('seller_codes')
          .update({ user_id: null, used_at: null })
          .eq('user_id', userId);
        // Delete profile row
        const { error } = await this.supabase
          .from('profiles')
          .delete()
          .eq('id', userId);
        if (error) throw error;
        return { success: true };
      } catch (e) {
        console.error('Supabase deleteUserAccount failed', e);
        return { success: false, error: e.message };
      }
    }

    // Local
    const db = await this.getLocalDb();
    const accounts = db.accounts || [];
    const acc = accounts.find(a => a.id === userId);
    if (!acc) return { success: false, error: 'Пользователь не найден' };
    // Safety: do not delete admin accounts
    if (acc.is_admin) return { success: false, error: 'Нельзя удалить аккаунт администратора' };
    // Release seller code
    const codes = db.seller_codes || [];
    const codeIdx = codes.findIndex(c => c.user_id === userId);
    if (codeIdx !== -1) {
      codes[codeIdx].user_id = null;
      codes[codeIdx].used_at = null;
    }
    db.seller_codes = codes;
    db.accounts = accounts.filter(a => a.id !== userId);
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
