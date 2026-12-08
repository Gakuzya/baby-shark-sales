// Application Controller for Baby Shark Sales Tracker
// Manages state, UI reactive updates, modals, forms, and report generation

const state = {
  allProducts: [],
  products: [],
  transactions: [],
  customers: [],
  currentUser: null,
  activeTab: 'dashboard', // dashboard, stock, customers, settings
  activeModal: null, // 'purchase', 'sale', 'product'
  selectedProduct: null,
  activeStockTab: 'classic', // 'classic' | 'premium' | 'chemistry'
  isEditStockMode: false,
  // Helper state for forms
  formQty: 1,
  formPaymentMethod: 'card',
  formCustomerName: '',
  formPrice: 0
};

// Format currency
function formatMoney(amount) {
  return new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'KZT', maximumFractionDigits: 0 })
    .format(amount)
    .replace('KZT', '₸');
}

// Format date and time consistently for operation history
function formatDateTime(dateVal) {
  if (!dateVal) return 'Неизвестное время';
  const dateObj = new Date(dateVal);
  if (isNaN(dateObj.getTime())) return 'Неизвестное время';
  const day = String(dateObj.getDate()).padStart(2, '0');
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const year = dateObj.getFullYear();
  const hours = String(dateObj.getHours()).padStart(2, '0');
  const minutes = String(dateObj.getMinutes()).padStart(2, '0');
  return `${day}.${month}.${year} в ${hours}:${minutes}`;
}

// Custom confirmation modal helper
function showConfirm(title, message) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    document.getElementById('confirm-title').innerText = title;
    document.getElementById('confirm-message').innerText = message;

    modal.classList.remove('hidden');
    modal.classList.add('flex');

    const cancelBtn = document.getElementById('confirm-cancel-btn');
    const yesBtn = document.getElementById('confirm-yes-btn');

    const cleanup = (value) => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      cancelBtn.onclick = null;
      yesBtn.onclick = null;
      resolve(value);
    };

    cancelBtn.onclick = () => cleanup(false);
    yesBtn.onclick = () => cleanup(true);
  });
}

// Initial load
document.addEventListener('DOMContentLoaded', () => {
  if (window.location.search.includes('clear=true')) {
    localStorage.clear();
    const url = new URL(window.location);
    url.searchParams.delete('clear');
    window.history.replaceState({}, '', url);
  }
  initApp();
});

function adjustNavigationForRole() {
  const isAdmin = window.db.isAdmin();
  
  // Navigation elements
  const tabs = document.querySelectorAll('.nav-tab');
  const gearPC = document.getElementById('seller-settings-btn-pc');
  const optMobile = document.getElementById('seller-settings-btn-mobile');
  
  tabs.forEach(tab => {
    const tabName = tab.getAttribute('data-tab');
    if (isAdmin) {
      if (tabName === 'admin') {
        tab.classList.remove('hidden');
      } else {
        tab.classList.add('hidden');
      }
    } else {
      if (tabName === 'admin') {
        tab.classList.add('hidden');
      } else {
        tab.classList.remove('hidden');
      }
    }
  });

  if (gearPC) {
    if (isAdmin) {
      gearPC.classList.add('hidden');
    } else {
      gearPC.classList.remove('hidden');
    }
  }

  if (optMobile) {
    if (isAdmin) {
      optMobile.classList.add('hidden');
    } else {
      optMobile.classList.remove('hidden');
    }
  }

  // Switch to the correct default tab
  if (isAdmin) {
    switchTab('admin');
  } else {
    switchTab('dashboard');
  }
}

let activeHeartbeatInterval = null;

function showSubscriptionExpiredScreen() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.add('hidden');
  document.getElementById('activation-screen').classList.add('hidden');
  document.getElementById('expired-subscription-screen').classList.remove('hidden');
  document.getElementById('expired-subscription-screen').classList.add('flex');
  document.getElementById('chat-toggle').classList.add('hidden');
}

function initApp() {
  // Listen to Database Auth changes
  window.db.onAuthStateChange(async (user) => {
    state.currentUser = user;
    if (activeHeartbeatInterval) {
      clearInterval(activeHeartbeatInterval);
      activeHeartbeatInterval = null;
    }

    if (user) {
      const activated = await window.db.isUserActivated();
      if (activated) {
        // Check ban status
        const banStatus = await window.db.checkBanStatus();
        if (banStatus.isBanned) {
          showNotification(`Ваш аккаунт заблокирован до ${banStatus.bannedUntil}`, 'error');
          window.db.signOut();
          return;
        }

        // Check subscription expiry
        const subStatus = await window.db.checkSubscriptionStatus();
        if (subStatus.success && subStatus.expired) {
          showSubscriptionExpiredScreen();
          return;
        }

        // Hide expired screen if it was active
        document.getElementById('expired-subscription-screen').classList.add('hidden');

        showAppScreen();
        loadSellerSettings();
        fetchAndRenderAll();
        adjustNavigationForRole();

        // Heartbeat active user status check (every 30 seconds, non-admin only)
        if (!window.db.isAdmin()) {
          window.db.updateUserActiveStatus();
          activeHeartbeatInterval = setInterval(async () => {
            const banStatus = await window.db.checkBanStatus();
            if (banStatus.isBanned) {
              showNotification(`Ваш аккаунт заблокирован до ${banStatus.bannedUntil}`, 'error');
              window.db.signOut();
              return;
            }
            window.db.updateUserActiveStatus();
          }, 30000);
        }
      } else {
        showActivationScreen();
      }
    } else {
      document.getElementById('expired-subscription-screen').classList.add('hidden');
      showAuthScreen();
    }
  });

  // Bind Navigation
  const navTabs = document.querySelectorAll('.nav-tab');
  navTabs.forEach(tab => {
    tab.addEventListener('click', (e) => {
      const tabName = tab.getAttribute('data-tab');
      switchTab(tabName);
    });
  });

  // Auth Forms
  document.getElementById('login-form').addEventListener('submit', handleLogin);
  document.getElementById('signup-form').addEventListener('submit', handleSignup);
  document.getElementById('logout-btn').addEventListener('submit', (e) => e.preventDefault()); // Will trigger programmatically
  document.getElementById('logout-btn').onclick = () => window.db.signOut();
  document.getElementById('logout-btn-pc').onclick = () => window.db.signOut();

  // Activation Page
  document.getElementById('activation-form').addEventListener('submit', handleActivationSubmit);
  document.getElementById('activation-logout-btn').onclick = () => window.db.signOut();

  // Toggle Login/Signup views
  document.getElementById('go-to-signup').onclick = () => {
    document.getElementById('login-section').classList.add('hidden');
    document.getElementById('signup-section').classList.remove('hidden');
  };
  document.getElementById('go-to-login').onclick = () => {
    document.getElementById('signup-section').classList.add('hidden');
    document.getElementById('login-section').classList.remove('hidden');
  };

  // Forgot password
  const forgotLink = document.getElementById('forgot-password-link');
  if (forgotLink) {
    forgotLink.onclick = () => {
      const modal = document.getElementById('forgot-password-modal');
      modal.classList.remove('hidden');
      modal.classList.add('flex');
    };
  }

  const forgotForm = document.getElementById('forgot-password-form');
  if (forgotForm) {
    forgotForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.isSubmitting) return;
      state.isSubmitting = true;
      setTimeout(() => { state.isSubmitting = false; }, 1000);

      const email = document.getElementById('forgot-email').value;
      showLoader(true);
      const res = await window.db.sendPasswordResetEmail(email);
      showLoader(false);
      if (res.success) {
        showNotification(res.message, 'success');
        closeModal();
      } else {
        showNotification(res.error || 'Ошибка сброса пароля', 'error');
      }
    });
  }

  // Expired logout
  const expiredLogoutBtn = document.getElementById('expired-logout-btn');
  if (expiredLogoutBtn) {
    expiredLogoutBtn.onclick = () => {
      document.getElementById('expired-subscription-screen').classList.add('hidden');
      window.db.signOut();
    };
  }

  // Transaction Modals Inputs & Helper Buttons
  setupFormHelpers();

  // Customer addition
  document.getElementById('add-customer-btn').onclick = () => openCustomerModal();
  document.getElementById('customer-form').addEventListener('submit', handleSaveCustomer);

  // Settings Forms
  document.getElementById('supabase-config-form').addEventListener('submit', saveSupabaseConfig);
  document.getElementById('sync-db-btn').onclick = syncLocalData;
  const mongoForm = document.getElementById('mongo-config-form');
  if (mongoForm) {
    mongoForm.addEventListener('submit', saveMongoConfigHandler);
  }
  const syncMongoBtn = document.getElementById('sync-mongo-btn');
  if (syncMongoBtn) {
    syncMongoBtn.onclick = syncMongoDataHandler;
  }
  
  // Seller Settings Modal bindings
  const openSellerSettings = () => {
    loadSellerSettings();
    const modal = document.getElementById('seller-settings-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  };
  document.getElementById('seller-settings-btn-pc').onclick = openSellerSettings;
  document.getElementById('seller-settings-btn-mobile').onclick = openSellerSettings;
  document.getElementById('seller-settings-form').addEventListener('submit', saveSellerSettings);

  // Admin buttons
  document.getElementById('admin-generate-code-btn').onclick = handleGenerateSellerCode;

  const adminMassDeleteBtn = document.getElementById('admin-mass-delete-codes-btn');
  if (adminMassDeleteBtn) {
    adminMassDeleteBtn.onclick = async () => {
      const confirmMass = await showConfirm('Удалить неиспользованные коды', 'Вы уверены, что хотите удалить все сгенерированные, но не использованные коды?');
      if (!confirmMass) return;
      showLoader(true);
      const res = await window.db.massDeleteUnusedCodes();
      showLoader(false);
      if (res.success) {
        showNotification('Коды успешно очищены', 'success');
        renderAdminPanel();
      } else {
        showNotification(res.error || 'Ошибка удаления кодов', 'error');
      }
    };
  }

  // New Product Modal
  document.getElementById('add-product-btn').onclick = () => openProductModal();
  document.getElementById('add-product-btn-pc').onclick = () => openProductModal();
  document.getElementById('product-form').addEventListener('submit', handleSaveProduct);
  setupSmartProductModal();

  // Pay Debt Modal bindings
  const payDebtForm = document.getElementById('pay-debt-form');
  if (payDebtForm) {
    payDebtForm.addEventListener('submit', handlePayDebtSubmit);
  }

  const payDebtMethodButtons = document.querySelectorAll('.pay-debt-method-btn');
  payDebtMethodButtons.forEach(btn => {
    btn.onclick = () => {
      payDebtMethodButtons.forEach(b => {
        b.classList.remove('border-sky-600', 'bg-sky-50', 'text-sky-700', 'dark:bg-sky-950/40', 'dark:text-sky-400');
        b.classList.add('border-slate-200', 'dark:border-slate-700');
      });
      btn.classList.add('border-sky-600', 'bg-sky-50', 'text-sky-700', 'dark:bg-sky-950/40', 'dark:text-sky-400');
      btn.classList.remove('border-slate-200', 'dark:border-slate-700');
      state.payDebtMethod = btn.id.includes('cash') ? 'cash' : 'card';
    };
  });

  // Close modals when clicking overlay
  const modals = document.querySelectorAll('.modal-overlay');
  modals.forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
  });

  // Floating Chat init
  if (window.chatController) {
    window.chatController.init();
  }

  // Exchange Form
  const exchangeForm = document.getElementById('exchange-form');
  if (exchangeForm) {
    exchangeForm.addEventListener('submit', handleExchangeSubmit);
  }

  // Close Month Button
  const closeMonthBtn = document.getElementById('close-month-btn');
  if (closeMonthBtn) {
    closeMonthBtn.onclick = handleCloseMonth;
  }
  
  const closeMonthModalClose = document.getElementById('close-month-modal-close');
  if (closeMonthModalClose) {
    closeMonthModalClose.onclick = () => {
      const modal = document.getElementById('close-month-modal');
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    };
  }
}

// Switching tab sections
function switchTab(tabName) {
  state.activeTab = tabName;
  
  // Hide all sections
  document.querySelectorAll('.app-section').forEach(sec => sec.classList.add('hidden'));
  // Show target section
  const targetSec = document.getElementById(`${tabName}-section`);
  if (targetSec) {
    targetSec.classList.remove('hidden');
    targetSec.classList.add('animate-fade-in');
  }

  // Update nav buttons styling (mobile bottom nav + PC sidebar)
  const navTabs = document.querySelectorAll('.nav-tab');
  navTabs.forEach(tab => {
    if (tab.getAttribute('data-tab') === tabName) {
      tab.classList.add('active-tab');
      // Highlight icon
      tab.querySelector('svg').classList.add('text-sky-600', 'fill-sky-50');
    } else {
      tab.classList.remove('active-tab');
      tab.querySelector('svg').classList.remove('text-sky-600', 'fill-sky-50');
    }
  });

  // Re-fetch data if needed
  if (tabName === 'dashboard') {
    renderDashboard();
  } else if (tabName === 'stock') {
    renderStock();
  } else if (tabName === 'customers') {
    renderCustomers();
  } else if (tabName === 'exchange') {
    renderExchangePage();
  } else if (tabName === 'admin') {
    renderAdminPanel();
  }
}

// Fetch and render everything
async function fetchAndRenderAll() {
  showLoader(true);
  try {
    state.allProducts = await window.db.getProducts({ includeDeleted: true });
    state.products = state.allProducts.filter(p => !p.isDeleted);
    state.transactions = await window.db.getTransactions();
    state.customers = await window.db.getCustomers();
    
    renderDashboard();
    renderStock();
    renderCustomers();
    if (window.db.isAdmin()) {
      renderAdminPanel();
    }
  } catch (e) {
    console.error('Failed to load data', e);
  } finally {
    showLoader(false);
  }
}

// AUTH HANDLERS
async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;
  
  showLoader(true);
  const res = await window.db.signIn(email, password);
  showLoader(false);
  
  if (res.success) {
    showNotification('Успешный вход!', 'success');
  } else {
    showNotification(res.error || 'Ошибка входа', 'error');
  }
}

async function handleSignup(e) {
  e.preventDefault();
  const email = document.getElementById('signup-email').value;
  const password = document.getElementById('signup-password').value;
  const confirmPassword = document.getElementById('signup-confirm-password').value;

  if (password !== confirmPassword) {
    showNotification('Пароли не совпадают', 'error');
    return;
  }

  showLoader(true);
  const res = await window.db.signUp(email, password);
  showLoader(false);

  if (res.success) {
    showNotification('Регистрация успешна!', 'success');
  } else {
    showNotification(res.error || 'Ошибка регистрации', 'error');
  }
}

function showAuthScreen() {
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('app-screen').classList.add('hidden');
  document.getElementById('activation-screen').classList.add('hidden');
  document.getElementById('activation-screen').classList.remove('flex');
  document.getElementById('expired-subscription-screen').classList.add('hidden');
  document.getElementById('chat-toggle').classList.add('hidden');
}

function showAppScreen() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.remove('hidden');
  document.getElementById('activation-screen').classList.add('hidden');
  document.getElementById('activation-screen').classList.remove('flex');
  document.getElementById('expired-subscription-screen').classList.add('hidden');
  document.getElementById('chat-toggle').classList.remove('hidden');
  document.getElementById('user-email-display').innerText = state.currentUser.email;
  document.getElementById('user-email-display-pc').innerText = state.currentUser.email;
}

// ================= RENDER FUNCTIONS =================

// 1. DASHBOARD
function renderDashboard() {
  // Filter out barter/exchange transactions from general finances
  const nonExchangeTransactions = state.transactions.filter(t => !(t.customer_name && t.customer_name.startsWith('EXCHANGE_JSON:')));

  // Sum purchases
  const purchasesTotal = nonExchangeTransactions
    .filter(t => t.type === 'purchase')
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  // Sum sales (only normal product sales)
  const salesTotal = nonExchangeTransactions
    .filter(t => t.type === 'sale' && t.product_id)
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  // Profit calculation (Sale Amount - COGS, preserving soft-deleted product history)
  const catalogSource = state.allProducts && state.allProducts.length ? state.allProducts : state.products;
  let profitTotal = 0;
  nonExchangeTransactions.filter(t => t.type === 'sale' && t.product_id).forEach(t => {
    if (t.profit !== undefined && t.profit !== null && !isNaN(Number(t.profit))) {
      profitTotal += Number(t.profit);
      return;
    }
    const prod = catalogSource.find(p => p.id === t.product_id);
    const purchaseCost = t.purchase_price !== undefined ? parseFloat(t.purchase_price) : (prod ? parseFloat(prod.purchase_price) : 0);
    const saleProfit = parseFloat(t.amount) - (purchaseCost * t.quantity);
    profitTotal += saleProfit;
  });

  // Cash registers (by payment method, includes debt payments)
  const cashSales = nonExchangeTransactions
    .filter(t => t.type === 'sale' && t.payment_method === 'cash')
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  const cardSales = nonExchangeTransactions
    .filter(t => t.type === 'sale' && t.payment_method === 'card')
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  // Current outstanding debt is the sum of all customer debts
  const totalOutstandingDebt = state.customers
    .reduce((sum, c) => sum + (parseFloat(c.debt_amount) || 0), 0);

  // Update UI values
  document.getElementById('purchases-sum').innerText = formatMoney(purchasesTotal);
  document.getElementById('sales-sum').innerText = formatMoney(salesTotal);
  
  const profitEl = document.getElementById('profit-sum');
  profitEl.innerText = formatMoney(profitTotal);
  if (profitTotal < 0) {
    profitEl.className = 'text-2xl md:text-3xl font-extrabold text-red-600 font-brand';
  } else {
    profitEl.className = 'text-2xl md:text-3xl font-extrabold text-emerald-600 font-brand';
  }

  // Update register stats
  document.getElementById('cash-register-stat').innerText = formatMoney(cashSales);
  document.getElementById('card-register-stat').innerText = formatMoney(cardSales);
  document.getElementById('debt-register-stat').innerText = formatMoney(totalOutstandingDebt);

  // Render recent 10 transactions
  const historyList = document.getElementById('recent-actions-list');
  historyList.innerHTML = '';

  const recentTrans = state.transactions.slice(0, 10);
  if (recentTrans.length === 0) {
    historyList.innerHTML = `
      <div class="text-center py-8 text-slate-400">
        <svg class="w-10 h-10 mx-auto mb-3 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"></path></svg>
        <p class="text-sm font-medium">Нет операций за сегодня. Начните продажу в разделе «Склад»!</p>
      </div>`;
  } else {
    recentTrans.forEach(t => {
      const isExchange = t.customer_name && t.customer_name.startsWith('EXCHANGE_JSON:');
      let prodName = '';
      let isRepayment = false;
      
      if (isExchange) {
        try {
          const data = JSON.parse(t.customer_name.substring(14));
          prodName = data.details;
        } catch (e) {
          prodName = 'Обмен товара';
        }
      } else {
        const prod = catalogSource.find(p => p.id === t.product_id);
        if (prod) {
          prodName = prod.isDeleted
            ? `${prod.size} <span class="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-semibold">архив</span>`
            : prod.size;
        } else {
          prodName = t.product_id ? (t.product_name || 'Архивный товар') : `Погашение долга: ${t.customer_name}`;
        }
        isRepayment = !t.product_id && t.type === 'sale';
      }
      
      const itemEl = document.createElement('div');
      itemEl.className = 'flex justify-between items-center bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm hover:border-sky-100 transition-colors animate-slide-up';
      
      const isSale = t.type === 'sale';
      
      const typeBadge = isExchange
        ? `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">Обмен</span>`
        : isRepayment
        ? `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-600 dark:bg-purple-950/40 dark:text-purple-400">Оплата</span>`
        : isSale 
        ? `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-600">Продажа</span>`
        : `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-50 text-sky-600">Закуп</span>`;

      const payMethodText = (isSale && !isExchange)
        ? `(${t.payment_method === 'cash' ? 'Нал' : t.payment_method === 'card' ? 'Карта' : 'В долг'})`
        : '';
        
      const dateVal = t.timestamp || t.created_at;
      const time = formatDateTime(dateVal);

      let iconSvg = '';
      let iconBg = '';
      if (isExchange) {
        iconSvg = `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"></path></svg>`;
        iconBg = 'bg-amber-50 text-amber-500 dark:bg-amber-950/40 dark:text-amber-400';
      } else if (isRepayment) {
        iconSvg = `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>`;
        iconBg = 'bg-purple-50 text-purple-500 dark:bg-purple-950/40 dark:text-purple-400';
      } else if (isSale) {
        iconSvg = `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"></path></svg>`;
        iconBg = 'bg-emerald-50 text-emerald-500';
      } else {
        iconSvg = `<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 13l-7 7-7-7m14-6l-7 7-7-7"></path></svg>`;
        iconBg = 'bg-sky-50 text-sky-500';
      }

      const qtyText = isExchange ? '' : `<span>•</span> <span>${t.quantity} шт.</span> <span>•</span>`;
      const amountColor = isExchange ? 'text-amber-600' : isSale ? 'text-emerald-600' : 'text-sky-600';
      const amountText = isExchange ? '—' : `${isSale ? '+' : '-'}${formatMoney(t.amount)}`;

      itemEl.innerHTML = `
        <div class="flex items-center space-x-3">
          <div class="p-2 rounded-xl ${iconBg}">
            ${iconSvg}
          </div>
          <div>
            <div class="font-semibold text-slate-800 text-sm md:text-base">${prodName}</div>
            <div class="text-xs text-slate-400 flex items-center space-x-1">
              <span>${time}</span>
              ${qtyText}
              ${typeBadge}
              <span>${payMethodText}</span>
            </div>
          </div>
        </div>
        <div class="flex items-center space-x-2">
          <span class="font-bold text-sm md:text-base ${amountColor}">
            ${amountText}
          </span>
          <button onclick="handleUndoTransaction('${t.id}')" class="p-2 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all" title="Удалить запись">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
          </button>
        </div>
      `;
      historyList.appendChild(itemEl);
    });
  }

  // Setup shift report click handler
  document.getElementById('generate-report-btn').onclick = generateShiftReport;
}

// 2. WAREHOUSE / PRODUCTS — with category tabs
function renderStock() {
  const stockGrid = document.getElementById('products-grid');
  stockGrid.innerHTML = '';

  if (state.products.length === 0) {
    stockGrid.innerHTML = `
      <div class="col-span-full text-center py-12 bg-white rounded-3xl border border-dashed border-slate-200">
        <svg class="w-12 h-12 mx-auto text-slate-300 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"></path></svg>
        <p class="text-slate-500 font-medium">Ваш склад пуст. Добавьте первый размер!</p>
        <button onclick="openProductModal()" class="mt-4 px-5 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-2xl shadow-sm text-sm font-semibold transition-all">
          + Добавить товар
        </button>
      </div>`;
    return;
  }

  // ===== CATEGORY TABS =====
  // Map product category field -> tab id
  const tabConfig = [
    { id: 'classic',   label: '🍼 Классика',       cats: ['classic-diapers', 'classic-pants'] },
    { id: 'premium',   label: '⭐ Премиум',         cats: ['premium-diapers', 'premium-pants'] },
    { id: 'chemistry', label: '🧴 Химия',            cats: ['chemistry'] }
  ];

  // Determine active tab — check if stored tab has products
  const tab = state.activeStockTab || 'classic';

  // Build tab navigation HTML
  const tabNavHtml = tabConfig.map(t => `
    <button data-stock-tab="${t.id}"
      class="stock-tab-btn px-4 py-2.5 rounded-2xl text-sm font-bold transition-all ${
        t.id === tab
          ? 'bg-sky-600 text-white shadow-md'
          : 'bg-white text-slate-500 hover:bg-sky-50 hover:text-sky-700 border border-slate-200'
      }">${t.label}</button>
  `).join('');

  // Edit stock toggle button
  const editStockBtnHtml = `
    <button id="toggle-edit-stock-btn"
      class="ml-auto px-4 py-2.5 rounded-2xl text-xs font-bold transition-all ${
        state.isEditStockMode
          ? 'bg-emerald-600 text-white shadow'
          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
      }">
      ${state.isEditStockMode ? '✅ Завершить' : '✏️ Редактировать остатки'}
    </button>`;

  // Put header above grid
  const headerEl = document.createElement('div');
  headerEl.className = 'col-span-full space-y-3 mb-1';
  headerEl.innerHTML = `
    <div class="flex flex-wrap items-center gap-2">
      ${tabNavHtml}
      ${editStockBtnHtml}
    </div>`;
  stockGrid.appendChild(headerEl);

  // Bind tab buttons
  headerEl.querySelectorAll('.stock-tab-btn').forEach(btn => {
    btn.onclick = () => {
      state.activeStockTab = btn.getAttribute('data-stock-tab');
      renderStock();
    };
  });

  // Bind Edit Stock toggle
  document.getElementById('toggle-edit-stock-btn').onclick = () => {
    state.isEditStockMode = !state.isEditStockMode;
    renderStock();
  };

  // Filter products for active tab
  const activeCats = tabConfig.find(t => t.id === tab)?.cats || [];

  // For diaper tabs, show sub-groups
  const groupNames = {
    'classic-diapers': '📦 Подгузники',
    'classic-pants':   '👖 Трусики',
    'premium-diapers': '📦 Подгузники Premium',
    'premium-pants':   '👖 Трусики Premium',
    'chemistry':       ''
  };

  // Render each category group for current tab
  activeCats.forEach(cat => {
    const catProducts = state.products.filter(p =>
      (p.category === cat) ||
      // Fallback: classify by name for older records without category field
      (!p.category && classifyProductByName(p.size) === cat)
    );
    if (catProducts.length === 0) return;

    if (groupNames[cat]) {
      const groupHeader = document.createElement('div');
      groupHeader.className = 'col-span-full';
      groupHeader.innerHTML = `
        <h4 class="font-extrabold text-slate-600 text-sm uppercase tracking-widest border-b border-slate-100 pb-2 mt-2">
          ${groupNames[cat]}
        </h4>`;
      stockGrid.appendChild(groupHeader);
    }

    catProducts.forEach(p => {
      const card = document.createElement('div');
      const isLowStock = p.stock < 3;

      // In edit-stock mode, show quantity input instead of action buttons
      if (state.isEditStockMode) {
        card.className = 'bg-white rounded-3xl border border-sky-200 p-4 shadow-sm transition-all flex flex-col justify-between animate-slide-up';
        card.innerHTML = `
          <div>
            <div class="flex justify-between items-start mb-2">
              <h3 class="font-extrabold text-slate-800 text-base font-brand leading-tight">${p.size.replace(/^[^|]+\| /, '')}</h3>
              <span class="text-xs text-sky-600 bg-sky-50 px-2 py-1 rounded-xl font-bold">${formatMoney(p.selling_price)}</span>
            </div>
            <p class="text-[10px] text-slate-400 mb-3">${p.notes || ''}</p>
            <label class="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">Остаток (пачек)</label>
            <div class="flex items-center space-x-2">
              <button type="button" onclick="adjustEditStock('${p.id}', -1)" class="w-10 h-10 bg-slate-100 hover:bg-slate-200 rounded-xl font-bold text-slate-700 flex items-center justify-center active:scale-95">−</button>
              <input type="number" id="edit-stock-${p.id}" value="${p.stock}" min="0" class="flex-1 text-center h-10 rounded-xl bg-sky-50 border border-sky-200 focus:outline-none focus:border-sky-500 font-bold text-lg text-sky-800">
              <button type="button" onclick="adjustEditStock('${p.id}', 1)" class="w-10 h-10 bg-sky-100 hover:bg-sky-200 rounded-xl font-bold text-sky-700 flex items-center justify-center active:scale-95">+</button>
            </div>
          </div>
          <button onclick="saveEditStock('${p.id}')" class="mt-3 w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-sm transition-all active:scale-95">💾 Сохранить</button>
        `;
      } else {
        card.className = `bg-white rounded-3xl border p-5 shadow-sm transition-all duration-200 flex flex-col justify-between hover:shadow-md ${
          isLowStock ? 'low-stock-alert' : 'border-slate-100'
        } animate-slide-up`;

        const isOutOfStock = p.stock <= 0;
        const saleBtn = isOutOfStock
          ? `<button disabled class="py-3 px-4 bg-slate-300 dark:bg-slate-700 text-slate-400 dark:text-slate-500 cursor-not-allowed font-bold rounded-2xl text-sm flex items-center justify-center space-x-1.5">
              <span>💸 Нет на складе</span>
             </button>`
          : `<button onclick="openTransactionModal('${p.id}', 'sale')" class="py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-sm transition-all shadow-sm flex items-center justify-center space-x-1.5 active:scale-95">
              <span>💸 Продать</span>
             </button>`;

        // Short name (remove category prefix for display)
        const displayName = p.size.includes(' | ') ? p.size.split(' | ')[1] : p.size;

        card.innerHTML = `
        <div>
          <div class="flex justify-between items-start mb-3">
            <h3 class="font-extrabold text-slate-800 text-lg md:text-xl font-brand">${displayName}</h3>
            <div class="flex space-x-1">
              <button onclick="openProductModal('${p.id}')" class="p-2 text-slate-400 hover:text-sky-600 hover:bg-sky-50 rounded-xl transition-all">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>
              </button>
              <button onclick="handleDeleteProduct('${p.id}')" class="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
              </button>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2 mb-4">
            <div class="bg-slate-50 p-2.5 rounded-2xl text-center">
              <span class="text-[10px] text-slate-400 uppercase tracking-wide">Закуп</span>
              <div class="font-bold text-slate-700 text-sm md:text-base">${formatMoney(p.purchase_price)}</div>
            </div>
            <div class="bg-sky-50 p-2.5 rounded-2xl text-center">
              <span class="text-[10px] text-sky-500 uppercase tracking-wide">Продажа</span>
              <div class="font-bold text-sky-700 text-sm md:text-base">${formatMoney(p.selling_price)}</div>
            </div>
          </div>

          <div class="flex items-center justify-between mb-4 bg-slate-50 rounded-2xl px-4 py-3">
            <span class="text-sm font-semibold text-slate-500">Остаток:</span>
            <div class="flex items-center space-x-2">
              <span class="text-lg font-extrabold ${isLowStock ? 'text-rose-600 font-brand animate-pulse' : 'text-slate-800'}">
                ${p.stock} пачек
              </span>
              ${isLowStock
                ? `<span class="bg-rose-100 text-rose-700 text-[10px] px-2 py-0.5 rounded-full font-bold animate-pulse">Мало!</span>`
                : ''}
            </div>
          </div>

          ${p.notes ? `<p class="text-xs text-slate-400 mb-4 bg-slate-50 p-2.5 rounded-xl border border-slate-100">${p.notes}</p>` : ''}
        </div>

        <div class="grid grid-cols-2 gap-3 mt-2">
          <button onclick="openTransactionModal('${p.id}', 'purchase')" class="py-3 px-4 bg-sky-50 hover:bg-sky-100 text-sky-700 font-bold rounded-2xl text-sm transition-all border border-sky-100 flex items-center justify-center space-x-1.5 active:scale-95">
            <span>📦 + Закуп</span>
          </button>
          ${saleBtn}
        </div>
        `;
      }

      stockGrid.appendChild(card);
    });
  });
}

// Helper: classify product by name (fallback for records without category field)
function classifyProductByName(name) {
  const n = name.toLowerCase();
  if (n.includes('классика') && n.includes('трусик')) return 'classic-pants';
  if (n.includes('классика')) return 'classic-diapers';
  if (n.includes('премиум') && n.includes('трусик')) return 'premium-pants';
  if (n.includes('премиум')) return 'premium-diapers';
  if (n.includes('пенка') || n.includes('гель') || n.includes('шампунь') || n.includes('капсул') || n.includes('паста') || n.includes('посуд')) return 'chemistry';
  return 'classic-diapers'; // fallback
}

// Edit-Stock mode helpers (do NOT affect financial counters)
function adjustEditStock(productId, delta) {
  const input = document.getElementById(`edit-stock-${productId}`);
  if (!input) return;
  const current = parseInt(input.value) || 0;
  input.value = Math.max(0, current + delta);
}

async function saveEditStock(productId) {
  const input = document.getElementById(`edit-stock-${productId}`);
  if (!input) return;
  const newStock = parseInt(input.value) || 0;

  showLoader(true);
  const ok = await window.db.updateStockOnly(productId, newStock);
  showLoader(false);

  if (ok) {
    showNotification('Остаток обновлен (без влияния на кассу)', 'success');
    // Update local state immediately for reactivity
    const prod = state.products.find(p => p.id === productId);
    if (prod) prod.stock = newStock;
    renderStock();
    renderDashboard();
  } else {
    showNotification('Не удалось сохранить остаток', 'error');
  }
}

// 3. CUSTOMERS
function renderCustomers() {
  const custList = document.getElementById('customers-list');
  custList.innerHTML = '';

  if (state.customers.length === 0) {
    custList.innerHTML = `
      <div class="text-center py-12 bg-white dark:bg-slate-800 rounded-3xl border border-slate-100 dark:border-slate-700">
        <svg class="w-12 h-12 mx-auto text-slate-300 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"></path></svg>
        <p class="text-slate-400 text-sm font-medium">Список клиентов пуст. Добавьте первого должника!</p>
      </div>`;
    return;
  }

  // Sort: active debts first (descending), then alphabetically by name
  const sortedCustomers = [...state.customers].sort((a, b) => {
    const debtA = parseFloat(a.debt_amount) || 0;
    const debtB = parseFloat(b.debt_amount) || 0;
    if (debtA !== debtB) {
      return debtB - debtA;
    }
    return a.name.localeCompare(b.name);
  });

  sortedCustomers.forEach(c => {
    const item = document.createElement('div');
    item.className = 'bg-white dark:bg-slate-800 rounded-3xl p-5 border border-slate-100 dark:border-slate-700 shadow-sm flex flex-col md:flex-row justify-between md:items-center space-y-4 md:space-y-0 animate-slide-up';
    
    const hasDebt = parseFloat(c.debt_amount) > 0;
    const debtBadge = hasDebt
      ? `<div class="font-extrabold text-rose-600 dark:text-rose-400 text-lg font-brand">${formatMoney(c.debt_amount)}</div>`
      : `<div class="font-extrabold text-emerald-600 dark:text-emerald-400 text-xs font-brand bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-xl">Нет долгов 🎉</div>`;

    const actionButton = hasDebt
      ? `<button onclick="handlePayDebt('${c.id}', '${c.name}', ${c.debt_amount})" class="py-2.5 px-4 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 font-bold rounded-2xl text-xs transition-all active:scale-95">
          💸 Закрыть долг
         </button>`
      : `<button onclick="handleDeleteCustomer('${c.id}', '${c.name}')" class="py-2.5 px-4 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 font-bold rounded-2xl text-xs transition-all active:scale-95">
          🗑️ Удалить
         </button>`;

    const editButton = `<button onclick="openCustomerModal('${c.id}')" class="p-2 text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-slate-700/50 rounded-xl transition-all" title="Редактировать">
      <svg class="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>
    </button>`;

    item.innerHTML = `
      <div class="flex items-center space-x-4">
        <div class="w-12 h-12 rounded-full ${hasDebt ? 'bg-rose-50 text-rose-500 dark:bg-rose-950/40 dark:text-rose-400' : 'bg-emerald-50 text-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-400'} flex items-center justify-center font-extrabold text-lg">
          ${c.name.charAt(0).toUpperCase()}
        </div>
        <div>
          <h4 class="font-bold text-slate-800 dark:text-white text-base md:text-lg">${c.name}</h4>
          ${c.phone 
            ? `<a href="tel:${c.phone}" class="text-xs text-sky-600 dark:text-sky-400 font-medium hover:underline flex items-center space-x-1">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.94.725l.548 2.2a1 1 0 01-.321.988l-1.305.98a10.582 10.582 0 004.872 4.872l.98-1.305a1 1 0 01.988-.321l2.2.548a1 1 0 01.725.94V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"></path></svg>
                <span>${c.phone}</span>
               </a>` 
            : '<span class="text-xs text-slate-400 dark:text-slate-500">Нет телефона</span>'}
        </div>
      </div>
      
      <div class="flex items-center justify-between md:justify-end space-x-4 border-t md:border-t-0 pt-3 md:pt-0 border-slate-100 dark:border-slate-700">
        <div class="text-left md:text-right mr-1">
          <span class="text-[10px] text-slate-400 uppercase tracking-wide">Баланс</span>
          ${debtBadge}
        </div>
        <div class="flex items-center space-x-1.5">
          ${editButton}
          ${actionButton}
        </div>
      </div>
    `;

    custList.appendChild(item);
  });
}

// ================= ACTION HANDLERS =================

// Save Supabase Config
async function saveSupabaseConfig(e) {
  e.preventDefault();
  const url = document.getElementById('supabase-url').value.trim();
  const key = document.getElementById('supabase-key').value.trim();

  showLoader(true);
  const res = await window.db.setSupabaseConfig(url, key);
  showLoader(false);

  if (res.success) {
    showNotification(res.message, 'success');
    window.db.initSupabase();
    fetchAndRenderAll();
  } else {
    showNotification(`Ошибка подключения: ${res.error}`, 'error');
  }
}

// Sync Local DB with Supabase
async function syncLocalData() {
  if (!window.db.isCloud()) {
    showNotification('Сначала подключите Supabase в настройках!', 'warning');
    return;
  }

  const confirmSync = await showConfirm('Выгрузка в облако', 'Вы действительно хотите выгрузить локальные данные с этого устройства в облако? Это объединит существующие записи.');
  if (!confirmSync) return;

  showLoader(true);
  const res = await window.db.syncLocalToCloud();
  showLoader(false);

  if (res.success) {
    showNotification(res.message, 'success');
    fetchAndRenderAll();
  } else {
    showNotification(`Ошибка синхронизации: ${res.error}`, 'error');
  }
}

// Handle transaction confirmation
async function handleTransactionSubmit(e) {
  e.preventDefault();

  if (state.isSubmitting) return;
  state.isSubmitting = true;
  setTimeout(() => { state.isSubmitting = false; }, 1000);
  
  const p = state.selectedProduct;
  const qty = parseInt(state.formQty);
  const amount = state.formPrice * qty;
  const type = state.activeModal; // 'purchase' or 'sale'
  const payMethod = state.formPaymentMethod;
  const custName = state.formCustomerName.trim();

  if (qty <= 0) {
    showNotification('Укажите количество больше нуля', 'warning');
    return;
  }

  if (type === 'sale' && p.stock < qty) {
    const proceed = await showConfirm('Недостаточно товара', `Остаток на складе (${p.stock} пачек) меньше, чем продается (${qty} пачек). Склад уйдет в ноль. Продолжить?`);
    if (!proceed) return;
  }

  if (type === 'sale' && payMethod === 'debt' && !custName) {
    showNotification('Для продажи в долг необходимо указать имя клиента!', 'warning');
    return;
  }

  const newTrans = {
    product_id: p.id,
    type: type,
    quantity: qty,
    amount: amount,
    payment_method: payMethod,
    customer_name: payMethod === 'debt' ? custName : '',
    timestamp: new Date().toISOString()
  };

  showLoader(true);
  const res = await window.db.addTransaction(newTrans);
  showLoader(false);

  if (res) {
    showNotification(type === 'sale' ? 'Продажа успешно проведена!' : 'Закуп успешно сохранен!', 'success');
    closeModal();
    fetchAndRenderAll();
  } else {
    showNotification('Ошибка проведения операции', 'error');
  }
}

// Undo Transaction (delete with inventory reverse)
async function handleUndoTransaction(id) {
  const confirmUndo = await showConfirm('Отмена операции', 'Вы уверены, что хотите удалить эту операцию? Это отменит изменение остатка на складе и долга.');
  if (!confirmUndo) return;

  showLoader(true);
  const res = await window.db.deleteTransaction(id);
  showLoader(false);

  if (res) {
    showNotification('Запись удалена, склад и долги скорректированы.', 'success');
    fetchAndRenderAll();
  } else {
    showNotification('Не удалось удалить запись', 'error');
  }
}

// Delete product (Soft Delete: archives product without breaking historical sales)
async function handleDeleteProduct(id) {
  const p = state.products.find(prod => prod.id === id);
  if (!p) return;

  const confirmDelete = await showConfirm(
    'Перенести товар в архив (Soft Delete)',
    `Перенести "${p.size}" в архив? Товар скроется из активного каталога, но вся история продаж и чистая прибыль сохранятся.`
  );
  if (!confirmDelete) return;

  showLoader(true);
  const res = await window.db.deleteProduct(id);
  showLoader(false);

  if (res) {
    showNotification('Товар перенесен в архив (Soft Delete) без потери истории продаж', 'success');
    fetchAndRenderAll();
  } else {
    showNotification('Ошибка при архивации товара', 'error');
  }
}

// Handle Close Debt (Open Modal)
async function handlePayDebt(id, name, amount) {
  const modal = document.getElementById('pay-debt-modal');
  if (!modal) return;

  // Pre-fill inputs
  document.getElementById('pay-debt-cust-id').value = id;
  document.getElementById('pay-debt-cust-name').value = name;
  document.getElementById('pay-debt-display-name').innerText = name;
  document.getElementById('pay-debt-display-limit').innerText = formatMoney(amount);
  
  const amountInput = document.getElementById('pay-debt-amount');
  amountInput.value = amount;
  amountInput.max = amount;

  // Setup default method highlight
  const defaultMethod = state.settings ? state.settings.defaultPayment : 'card';
  const methodToUse = defaultMethod === 'debt' ? 'card' : defaultMethod; // can't pay debt in debt!
  state.payDebtMethod = methodToUse;

  const payDebtMethodButtons = document.querySelectorAll('.pay-debt-method-btn');
  payDebtMethodButtons.forEach(btn => {
    const isTarget = btn.id.includes(methodToUse);
    if (isTarget) {
      btn.classList.remove('border-slate-200', 'dark:border-slate-700');
      btn.classList.add('border-sky-600', 'bg-sky-50', 'text-sky-700', 'dark:bg-sky-950/40', 'dark:text-sky-400');
    } else {
      btn.classList.remove('border-sky-600', 'bg-sky-50', 'text-sky-700', 'dark:bg-sky-950/40', 'dark:text-sky-400');
      btn.classList.add('border-slate-200', 'dark:border-slate-700');
    }
  });

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

// Handle pay-debt-form submission
async function handlePayDebtSubmit(e) {
  e.preventDefault();

  if (state.isSubmitting) return;
  state.isSubmitting = true;
  setTimeout(() => { state.isSubmitting = false; }, 1000);
  
  const id = document.getElementById('pay-debt-cust-id').value;
  const name = document.getElementById('pay-debt-cust-name').value;
  const amountPaid = parseFloat(document.getElementById('pay-debt-amount').value) || 0;
  const method = state.payDebtMethod || 'card';

  if (amountPaid <= 0) {
    showNotification('Укажите сумму больше нуля', 'warning');
    return;
  }

  showLoader(true);

  // 1. Add general transaction without product_id
  const newTrans = {
    product_id: null,
    type: 'sale',
    quantity: 1,
    amount: amountPaid,
    payment_method: method,
    customer_name: name,
    timestamp: new Date().toISOString()
  };

  const res = await window.db.addTransaction(newTrans);
  if (res) {
    // 2. Adjust customer debt
    await window.db.adjustCustomerDebt(name, -amountPaid);
    
    showLoader(false);
    showNotification(`Внесено ${formatMoney(amountPaid)} для "${name}".`, 'success');
    closeModal();
    fetchAndRenderAll();
  } else {
    showLoader(false);
    showNotification('Ошибка при обработке оплаты', 'error');
  }
}

// Create / Edit Product
async function handleSaveProduct(e) {
  e.preventDefault();

  if (state.isSubmitting) return;
  state.isSubmitting = true;
  setTimeout(() => { state.isSubmitting = false; }, 1000);

  const id = document.getElementById('prod-id').value;
  const purchase_price = parseFloat(document.getElementById('prod-purchase-price').value) || 0;
  const selling_price = parseFloat(document.getElementById('prod-selling-price').value) || 0;
  const stock = parseInt(document.getElementById('prod-stock').value) || 0;
  const notes = document.getElementById('prod-notes').value.trim();

  let size = '';
  let category = '';
  let defaultPurchasePrice = 0;
  let defaultRetailPrice = 0;
  let sortOrder = 999;

  if (id) {
    // Edit Mode
    size = document.getElementById('prod-size').value.trim();
    if (!size) {
      showNotification('Укажите название или размер товара', 'warning');
      return;
    }
    const existing = state.products.find(p => p.id === id);
    category = existing ? existing.category : classifyProductByName(size);
    defaultPurchasePrice = existing ? existing.defaultPurchasePrice : purchase_price;
    defaultRetailPrice = existing ? existing.defaultRetailPrice : selling_price;
    sortOrder = existing ? (existing.sortOrder || 999) : 999;
  } else {
    // Create Mode
    if (currentProductMode === 'catalog') {
      const selectedSkuId = document.getElementById('prod-catalog-sku').value;
      if (!selectedSkuId) {
        showNotification('Выберите товар из каталога или переключитесь в ручной режим', 'warning');
        return;
      }
      const catalog = window.SEED_CATALOG || (typeof SEED_CATALOG !== 'undefined' ? SEED_CATALOG : []);
      const item = catalog.find(x => x.id === selectedSkuId);
      if (!item) {
        showNotification('Выбранный товар не найден в каталоге', 'error');
        return;
      }
      size = item.size;
      category = item.category;
      defaultPurchasePrice = item.defaultPurchasePrice;
      defaultRetailPrice = item.defaultRetailPrice;
      sortOrder = item.sortOrder;
    } else {
      // Manual Mode
      size = document.getElementById('prod-size').value.trim();
      if (!size) {
        showNotification('Укажите название или размер товара', 'warning');
        return;
      }
      category = document.getElementById('prod-manual-category').value;
      defaultPurchasePrice = purchase_price;
      defaultRetailPrice = selling_price;
      sortOrder = 999;
    }
  }

  const productData = {
    size,
    purchase_price,
    selling_price,
    notes,
    category,
    defaultPurchasePrice,
    defaultRetailPrice,
    sortOrder
  };

  if (id) {
    productData.id = id;
  } else {
    productData.stock = stock;
  }

  showLoader(true);
  const res = await window.db.saveProduct(productData);
  showLoader(false);

  if (res) {
    showNotification(id ? 'Товар успешно обновлен!' : 'Товар успешно добавлен на склад!', 'success');
    closeModal();
    fetchAndRenderAll();
  } else {
    showNotification('Не удалось сохранить товар', 'error');
  }
}

// ================= MODAL CONTROLLERS =================

// Open transaction modal (Purchase / Sale)
function openTransactionModal(productId, type) {
  const p = state.products.find(prod => prod.id === productId);
  if (!p) return;

  state.selectedProduct = p;
  state.activeModal = type;
  
  // Reset form values
  state.formQty = 1;
  state.formPaymentMethod = state.settings ? state.settings.defaultPayment : 'card';
  state.formCustomerName = '';
  state.formPrice = type === 'sale' ? p.selling_price : p.purchase_price;

  // Render elements in modal
  document.getElementById('trans-modal-title').innerText = type === 'sale' ? 'Оформить Продажу' : 'Зафиксировать Закуп';
  document.getElementById('trans-prod-name').innerText = p.size;
  document.getElementById('trans-prod-stock').innerText = p.stock;
  
  document.getElementById('trans-qty').value = state.formQty;
  document.getElementById('trans-price').value = state.formPrice;

  // Show/Hide fields based on type
  const saleFields = document.getElementById('trans-sale-fields');
  if (type === 'sale') {
    saleFields.classList.remove('hidden');
    // Highlight default payment button
    const defaultMethod = state.settings ? state.settings.defaultPayment : 'card';
    const payButtons = document.querySelectorAll('.pay-method-btn');
    payButtons.forEach(btn => {
      if (btn.getAttribute('data-method') === defaultMethod) {
        btn.classList.add('border-sky-600', 'bg-sky-50', 'text-sky-700');
      } else {
        btn.classList.remove('border-sky-600', 'bg-sky-50', 'text-sky-700');
      }
    });
    const debtInputContainer = document.getElementById('debt-customer-container');
    if (defaultMethod === 'debt') {
      debtInputContainer.classList.remove('hidden');
    } else {
      debtInputContainer.classList.add('hidden');
    }
  } else {
    saleFields.classList.add('hidden');
  }

  // Update total preview
  updateTransactionTotal();

  // Show Modal
  const modal = document.getElementById('transaction-modal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

// Open Product Form Modal
function openProductModal(productId) {
  const modal = document.getElementById('product-modal');
  const title = document.getElementById('product-modal-title');
  
  // Clear form
  document.getElementById('product-form').reset();
  document.getElementById('prod-id').value = '';
  
  const modeContainer = document.getElementById('prod-mode-container');
  const catalogFields = document.getElementById('prod-catalog-fields');
  const manualFields = document.getElementById('prod-manual-fields');
  const stockField = document.getElementById('prod-stock-container');
  const sizeInput = document.getElementById('prod-size');

  if (productId) {
    // Edit mode
    const p = state.products.find(prod => prod.id === productId);
    if (p) {
      title.innerText = 'Редактировать Товар';
      document.getElementById('prod-id').value = p.id;
      
      // Hide mode selector and catalog fields, show manual fields prefilled
      modeContainer.classList.add('hidden');
      catalogFields.classList.add('hidden');
      manualFields.classList.remove('hidden');
      
      sizeInput.value = p.size;
      sizeInput.setAttribute('required', 'true');
      
      document.getElementById('prod-purchase-price').value = p.purchase_price;
      document.getElementById('prod-selling-price').value = p.selling_price;
      document.getElementById('prod-notes').value = p.notes || '';
      
      stockField.classList.add('hidden'); // hide stock on edit
    }
  } else {
    // Create mode
    title.innerText = 'Новый Товар';
    
    // Show mode selector, default to catalog mode
    modeContainer.classList.remove('hidden');
    catalogFields.classList.remove('hidden');
    manualFields.classList.add('hidden');
    
    sizeInput.value = '';
    sizeInput.removeAttribute('required');
    
    stockField.classList.remove('hidden'); // show stock on create
    
    // Default to catalog tab selection
    if (document.getElementById('prod-mode-catalog-btn')) {
      document.getElementById('prod-mode-catalog-btn').click();
    }
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeModal() {
  document.querySelectorAll('.modal-overlay').forEach(modal => {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  });
  state.selectedProduct = null;
  state.activeModal = null;
}

// Setup Form Helper buttons: custom increments, payment selection
function setupFormHelpers() {
  // Quantity helpers
  document.getElementById('qty-minus-1').onclick = () => adjustQty(state.settings ? -state.settings.qtyBtn1 : -1);
  document.getElementById('qty-plus-1').onclick = () => adjustQty(state.settings ? state.settings.qtyBtn1 : 1);
  document.getElementById('qty-plus-5').onclick = () => adjustQty(state.settings ? state.settings.qtyBtn2 : 5);
  
  document.getElementById('trans-qty').oninput = (e) => {
    let val = parseInt(e.target.value);
    if (isNaN(val) || val < 1) {
      val = 1;
      e.target.value = 1;
    }
    state.formQty = val;
    updateTransactionTotal();
  };

  document.getElementById('trans-price').oninput = (e) => {
    let val = parseFloat(e.target.value);
    if (isNaN(val) || val < 0) {
      val = 0;
      e.target.value = 0;
    }
    state.formPrice = val;
    updateTransactionTotal();
  };

  // Payment method selection
  const payButtons = document.querySelectorAll('.pay-method-btn');
  payButtons.forEach(btn => {
    btn.onclick = () => {
      payButtons.forEach(b => b.classList.remove('border-sky-600', 'bg-sky-50', 'text-sky-700'));
      btn.classList.add('border-sky-600', 'bg-sky-50', 'text-sky-700');
      
      const method = btn.getAttribute('data-method');
      state.formPaymentMethod = method;

      const debtInputContainer = document.getElementById('debt-customer-container');
      if (method === 'debt') {
        debtInputContainer.classList.remove('hidden');
        debtInputContainer.classList.add('animate-slide-up');
      } else {
        debtInputContainer.classList.add('hidden');
      }
    };
  });

  // Customer Name binding
  document.getElementById('trans-customer-name').oninput = (e) => {
    state.formCustomerName = e.target.value;
  };

  // Confirm button
  document.getElementById('trans-submit-btn').onclick = handleTransactionSubmit;
  document.getElementById('trans-cancel-btn').onclick = closeModal;
  document.getElementById('prod-cancel-btn').onclick = closeModal;
}

function adjustQty(amount) {
  const current = parseInt(state.formQty) || 1;
  const updated = Math.max(1, current + amount);
  state.formQty = updated;
  document.getElementById('trans-qty').value = updated;
  updateTransactionTotal();
}

function updateTransactionTotal() {
  const total = state.formQty * state.formPrice;
  document.getElementById('trans-total-preview').innerText = formatMoney(total);
}

// ================= SHIFT REPORT GENERATION =================

function generateShiftReport() {
  const timeString = new Date().toLocaleString('ru-RU');
  
  // Calculate statistics
  const purchasesTotal = state.transactions
    .filter(t => t.type === 'purchase')
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  const salesTotal = state.transactions
    .filter(t => t.type === 'sale' && t.product_id)
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  // Sales count by product size (preserving archived products)
  const catalogSource = state.allProducts && state.allProducts.length ? state.allProducts : state.products;
  const salesSummary = {};
  state.transactions.filter(t => t.type === 'sale' && t.product_id).forEach(t => {
    const prod = catalogSource.find(p => p.id === t.product_id);
    const name = prod ? (prod.isDeleted ? `${prod.size} (архив)` : prod.size) : (t.product_name || 'Архивный товар');
    salesSummary[name] = (salesSummary[name] || 0) + t.quantity;
  });

  let profitTotal = 0;
  state.transactions.filter(t => t.type === 'sale' && t.product_id).forEach(t => {
    if (t.profit !== undefined && t.profit !== null && !isNaN(Number(t.profit))) {
      profitTotal += Number(t.profit);
      return;
    }
    const prod = catalogSource.find(p => p.id === t.product_id);
    const cost = t.purchase_price !== undefined ? parseFloat(t.purchase_price) : (prod ? parseFloat(prod.purchase_price) : 0);
    profitTotal += parseFloat(t.amount) - (cost * t.quantity);
  });

  const cashSales = state.transactions
    .filter(t => t.type === 'sale' && t.payment_method === 'cash')
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  const cardSales = state.transactions
    .filter(t => t.type === 'sale' && t.payment_method === 'card')
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  const debtSales = state.transactions
    .filter(t => t.type === 'sale' && t.payment_method === 'debt')
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  // Build report string
  let reportText = `🦈 *Отчет по продажам "Baby Shark"* 🍼\n`;
  reportText += `📅 _Дата смены: ${timeString}_\n`;
  reportText += `--------------------------------------\n\n`;
  
  reportText += `📦 *Продано товаров за смену:*\n`;
  let totalPacks = 0;
  for (const [prodName, qty] of Object.entries(salesSummary)) {
    reportText += `• ${prodName}: *${qty} шт.*\n`;
    totalPacks += qty;
  }
  
  if (totalPacks === 0) {
    reportText += `• _Нет продаж за смену_\n`;
  }
  
  reportText += `\n💵 *Детализация кассы (Выручка):*\n`;
  reportText += `  • Наличные: *${formatMoney(cashSales)}*\n`;
  reportText += `  • Карта: *${formatMoney(cardSales)}*\n`;
  reportText += `  • В долг: *${formatMoney(debtSales)}*\n`;
  reportText += `💰 *Итого Выручка:* *${formatMoney(salesTotal)}*\n\n`;
  
  reportText += `📈 *Чистая прибыль:* *${formatMoney(profitTotal)}*\n`;
  reportText += `📉 *Сумма закупок за смену:* *${formatMoney(purchasesTotal)}*\n\n`;
  reportText += `--------------------------------------\n`;
  reportText += `🦈 _Создано в приложении Baby Shark Sales Tracker_`;

  // Display Report in Share Modal
  const modal = document.getElementById('report-modal');
  const textarea = document.getElementById('report-text-area');
  
  textarea.value = reportText;
  modal.classList.remove('hidden');
  modal.classList.add('flex');

  // Copy to clipboard
  document.getElementById('copy-report-btn').onclick = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      showNotification('Отчет скопирован в буфер обмена!', 'success');
    } catch (err) {
      // Fallback selection copy
      textarea.select();
      document.execCommand('copy');
      showNotification('Отчет скопирован!', 'success');
    }
  };

  // Share WhatsApp
  document.getElementById('share-wa-btn').onclick = () => {
    const encodedText = encodeURIComponent(reportText.replace(/\*/g, '')); // Remove markdown asterisks for simple SMS formatting
    window.open(`https://api.whatsapp.com/send?text=${encodedText}`, '_blank');
  };

  // Share Telegram
  document.getElementById('share-tg-btn').onclick = () => {
    const encodedText = encodeURIComponent(reportText);
    window.open(`https://t.me/share/url?url=${encodedText}`, '_blank');
  };
  
  document.getElementById('report-close-btn').onclick = () => {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  };
}

// ================= NOTIFICATION AND LOADER HELPERS =================

function showNotification(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `fixed top-5 left-1/2 -translate-x-1/2 z-50 flex items-center space-x-2 px-4 py-3 rounded-2xl shadow-lg border text-sm font-semibold transition-all duration-300 transform -translate-y-5 opacity-0 ${
    type === 'success' ? 'bg-emerald-50 border-emerald-100 text-emerald-800' :
    type === 'error' ? 'bg-rose-50 border-rose-100 text-rose-800' :
    type === 'warning' ? 'bg-amber-50 border-amber-100 text-amber-800' :
    'bg-sky-50 border-sky-100 text-sky-800'
  }`;

  const icon = type === 'success' 
    ? `<svg class="w-5 h-5 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>`
    : type === 'error'
    ? `<svg class="w-5 h-5 text-rose-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>`
    : `<svg class="w-5 h-5 text-sky-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>`;

  toast.innerHTML = `${icon}<span>${message}</span>`;
  document.body.appendChild(toast);

  // Trigger animation
  setTimeout(() => {
    toast.classList.remove('-translate-y-5', 'opacity-0');
    toast.classList.add('translate-y-0', 'opacity-100');
  }, 10);

  // Auto remove
  setTimeout(() => {
    toast.classList.remove('translate-y-0', 'opacity-100');
    toast.classList.add('-translate-y-5', 'opacity-0');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

function showLoader(visible) {
  const loader = document.getElementById('global-loader');
  if (!loader) return;
  if (visible) {
    loader.classList.remove('hidden');
    loader.classList.add('flex');
  } else {
    loader.classList.add('hidden');
    loader.classList.remove('flex');
  }
}
window.showNotification = showNotification;

// ================= NEW HELPERS FOR ACCESS CODES, DEBTORS AND SETTINGS =================

function showActivationScreen() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.add('hidden');
  document.getElementById('activation-screen').classList.remove('hidden');
  document.getElementById('activation-screen').classList.add('flex');
  document.getElementById('chat-toggle').classList.add('hidden');
}

async function handleActivationSubmit(e) {
  e.preventDefault();
  const code = document.getElementById('activation-code').value;
  showLoader(true);
  const res = await window.db.verifyAndUseCode(code);
  showLoader(false);
  if (res.success) {
    showNotification(res.message, 'success');
    window.db.triggerAuthChange();
  } else {
    showNotification(res.error || 'Ошибка активации', 'error');
  }
}

function openCustomerModal(customerId) {
  const modal = document.getElementById('customer-modal');
  const title = modal.querySelector('h3');
  document.getElementById('customer-form').reset();
  document.getElementById('cust-id').value = '';
  document.getElementById('cust-debt').value = 0;

  if (customerId) {
    const c = state.customers.find(cust => cust.id === customerId);
    if (c) {
      title.innerText = 'Редактировать должника';
      document.getElementById('cust-id').value = c.id;
      document.getElementById('cust-name').value = c.name;
      document.getElementById('cust-phone').value = c.phone || '';
      document.getElementById('cust-debt').value = c.debt_amount || 0;
    }
  } else {
    title.innerText = 'Новый Должник / Контакт';
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

async function handleSaveCustomer(e) {
  e.preventDefault();

  if (state.isSubmitting) return;
  state.isSubmitting = true;
  setTimeout(() => { state.isSubmitting = false; }, 1000);

  const id = document.getElementById('cust-id').value;
  const name = document.getElementById('cust-name').value.trim();
  const phone = document.getElementById('cust-phone').value.trim();
  const debt = parseFloat(document.getElementById('cust-debt').value) || 0;

  if (!name) {
    showNotification('Введите имя клиента', 'warning');
    return;
  }

  showLoader(true);
  let res;
  if (id) {
    const c = state.customers.find(cust => cust.id === id);
    if (c) {
      c.name = name;
      c.phone = phone;
      c.debt_amount = debt;
      res = await window.db.updateCustomer(c);
    }
  } else {
    res = await window.db.addCustomer(name, phone, debt);
  }
  showLoader(false);

  if (res) {
    showNotification('Данные клиента сохранены!', 'success');
    closeModal();
    fetchAndRenderAll();
  } else {
    showNotification('Не удалось сохранить клиента', 'error');
  }
}

async function handleDeleteCustomer(id, name) {
  const confirmDelete = await showConfirm('Удалить контакт', `Вы уверены, что хотите удалить "${name}"?`);
  if (!confirmDelete) return;

  showLoader(true);
  const success = await window.db.deleteCustomer(id);
  showLoader(false);

  if (success) {
    showNotification('Контакт успешно удален', 'success');
    fetchAndRenderAll();
  } else {
    showNotification('Не удалось удалить контакт', 'error');
  }
}

// Seller settings logic
function loadSellerSettings() {
  if (!state.currentUser) return;
  const defaults = {
    darkMode: false,
    hideProfit: false,
    qtyBtn1: 1,
    qtyBtn2: 5,
    defaultPayment: 'card'
  };

  const key = `baby_shark_settings_${state.currentUser.id}`;
  const stored = localStorage.getItem(key);
  let settings = defaults;
  if (stored) {
    try {
      settings = { ...defaults, ...JSON.parse(stored) };
    } catch (e) {}
  }
  state.settings = settings;

  // Pre-fill inputs in Settings modal
  const dm = document.getElementById('modal-settings-dark-mode');
  const hp = document.getElementById('modal-settings-hide-profit');
  const q1 = document.getElementById('modal-settings-qty-btn-1');
  const q2 = document.getElementById('modal-settings-qty-btn-2');
  const dp = document.getElementById('modal-settings-default-payment');

  if (dm) dm.checked = settings.darkMode;
  if (hp) hp.checked = settings.hideProfit;
  if (q1) q1.value = settings.qtyBtn1;
  if (q2) q2.value = settings.qtyBtn2;
  if (dp) dp.value = settings.defaultPayment;

  // Also pre-fill mobile/pc bottom card email display
  const emPC = document.getElementById('user-email-display-pc');
  const emMob = document.getElementById('user-email-display');
  if (emPC) emPC.innerText = state.currentUser.email;
  if (emMob) emMob.innerText = state.currentUser.email;

  applySellerSettings();
}

function applySellerSettings() {
  const settings = state.settings;
  if (!settings) return;

  // 1. Dark Mode
  if (settings.darkMode) {
    document.documentElement.classList.add('dark');
    document.body.classList.add('dark', 'bg-slate-900', 'text-slate-100');
    document.body.classList.remove('bg-slate-50', 'text-slate-800');
  } else {
    document.documentElement.classList.remove('dark');
    document.body.classList.remove('dark', 'bg-slate-900', 'text-slate-100');
    document.body.classList.add('bg-slate-50', 'text-slate-800');
  }

  // 2. Hide Profit Card on shifts page
  const profitCard = document.getElementById('profit-sum')?.closest('.bg-white');
  if (profitCard) {
    if (settings.hideProfit) {
      profitCard.classList.add('hidden');
    } else {
      profitCard.classList.remove('hidden');
    }
  }

  // 3. Update Transaction modal helper quantity buttons labels
  const btn1 = document.getElementById('qty-plus-1');
  const btn5 = document.getElementById('qty-plus-5');
  if (btn1) btn1.innerText = `+${settings.qtyBtn1}`;
  if (btn5) btn5.innerText = `+${settings.qtyBtn2}`;
}

async function saveSellerSettings(e) {
  if (e) e.preventDefault();
  if (!state.currentUser) return;

  if (state.isSubmitting) return;
  state.isSubmitting = true;
  setTimeout(() => { state.isSubmitting = false; }, 1000);

  const darkMode = document.getElementById('modal-settings-dark-mode').checked;
  const hideProfit = document.getElementById('modal-settings-hide-profit').checked;
  const qtyBtn1 = parseInt(document.getElementById('modal-settings-qty-btn-1').value) || 1;
  const qtyBtn2 = parseInt(document.getElementById('modal-settings-qty-btn-2').value) || 5;
  const defaultPayment = document.getElementById('modal-settings-default-payment').value;

  // Credential updates
  const newEmail = document.getElementById('settings-new-email').value.trim();
  const newPassword = document.getElementById('settings-new-password').value;

  if (newEmail || newPassword) {
    showLoader(true);
    const updateRes = await window.db.updateAccountDetails(newEmail, newPassword);
    showLoader(false);
    
    if (!updateRes.success) {
      showNotification(updateRes.error || 'Ошибка изменения аккаунта', 'error');
      return;
    } else {
      showNotification(updateRes.message, 'success');
      // Reset input fields
      document.getElementById('settings-new-email').value = '';
      document.getElementById('settings-new-password').value = '';
    }
  }

  state.settings = { darkMode, hideProfit, qtyBtn1, qtyBtn2, defaultPayment };

  const key = `baby_shark_settings_${state.currentUser.id}`;
  localStorage.setItem(key, JSON.stringify(state.settings));

  applySellerSettings();
  closeModal();
  showNotification('Настройки сохранены!', 'success');
}

// Toggle password field visibility (show/hide)
function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const isHidden = input.type === 'password';
  input.type = isHidden ? 'text' : 'password';
  const icon = btn.querySelector('svg');
  if (icon) {
    if (isHidden) {
      icon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"/>';
    } else {
      icon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>';
    }
  }
}
window.togglePasswordVisibility = togglePasswordVisibility;

// Admin sub-tab navigation
function switchAdminTab(tabName) {
  const tabs = ['sellers', 'codes', 'history'];
  tabs.forEach(t => {
    const panel = document.getElementById('admin-panel-' + t);
    const btn = document.getElementById('admin-tab-' + t);
    if (panel) panel.classList.add('hidden');
    if (btn) {
      btn.classList.remove('bg-white', 'dark:bg-slate-800', 'text-sky-600', 'shadow-sm');
      btn.classList.add('text-slate-500', 'dark:text-slate-400');
    }
  });
  const activePanel = document.getElementById('admin-panel-' + tabName);
  const activeBtn = document.getElementById('admin-tab-' + tabName);
  if (activePanel) activePanel.classList.remove('hidden');
  if (activeBtn) {
    activeBtn.classList.add('bg-white', 'dark:bg-slate-800', 'text-sky-600', 'shadow-sm');
    activeBtn.classList.remove('text-slate-500', 'dark:text-slate-400');
  }
  if (tabName === 'history') {
    renderAdminActivityLogs();
  }
}
window.switchAdminTab = switchAdminTab;

// Render activity logs (called lazily when history tab opens)
async function renderAdminActivityLogs() {
  const logsList = document.getElementById('admin-activity-logs-list');
  if (!logsList) return;
  logsList.innerHTML = '<tr><td colspan="3" class="py-4 text-center text-slate-400"><div class="inline-block w-5 h-5 border-2 border-sky-400 border-t-transparent rounded-full animate-spin"></div></td></tr>';
  const logs = await window.db.getActivityLogs();
  const reversedLogs = [...logs].reverse();
  logsList.innerHTML = '';
  if (reversedLogs.length === 0) {
    logsList.innerHTML = '<tr><td colspan="3" class="py-4 text-center text-slate-400">' + String.fromCharCode(78,101,116,32,122,97,112,105,115,101,106,32,111,32,112,111,115,101,115,104,99,104,101,110,105,121,97,104,46) + '</td></tr>';
  } else {
    reversedLogs.forEach(log => {
      const timeFormatted = new Date(log.timestamp).toLocaleString('ru-RU');
      const isLogin = log.action.includes('\u0412\u043e\u0448\u0435\u043b');
      const tr = document.createElement('tr');
      tr.className = 'border-b border-slate-100 dark:border-slate-700 text-slate-700 dark:text-slate-300';
      tr.innerHTML = '<td class="py-3.5 px-2 font-semibold text-xs md:text-sm truncate max-w-[180px]" title="' + log.email + '">' + log.email + '</td>' +
        '<td class="py-3.5 px-2 text-xs md:text-sm"><span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ' +
        (isLogin ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400') +
        '">' + log.action + '</span></td>' +
        '<td class="py-3.5 px-2 text-slate-400 text-xs">' + timeFormatted + '</td>';
      logsList.appendChild(tr);
    });
  }
}

// MongoDB & Provider Management Handlers
function selectDbProvider(provider) {
  const active = window.db.setProvider(provider);
  updateProviderButtonsUI(active);
  const label = active === 'mongodb' ? 'MongoDB' : active === 'supabase' ? 'Supabase' : 'Local JSON';
  showNotification(`Активный провайдер БД переключен на: ${label}`, 'info');
  renderAdminPanel();
}
window.selectDbProvider = selectDbProvider;

function updateProviderButtonsUI(activeProvider) {
  const buttons = document.querySelectorAll('.db-provider-btn');
  buttons.forEach(btn => {
    const isSelected = btn.id === `provider-btn-${activeProvider}`;
    if (isSelected) {
      btn.classList.add('border-sky-600', 'bg-sky-50', 'text-sky-700');
      btn.classList.remove('border-slate-200', 'dark:border-slate-700');
    } else {
      btn.classList.remove('border-sky-600', 'bg-sky-50', 'text-sky-700');
      btn.classList.add('border-slate-200', 'dark:border-slate-700');
    }
  });
}

async function saveMongoConfigHandler(e) {
  e.preventDefault();
  const uri = (document.getElementById('mongo-uri')?.value || '').trim();
  showLoader(true);
  const res = await window.db.saveMongoConfig(uri);
  showLoader(false);
  if (res.success && res.connected) {
    showNotification(res.message, 'success');
  } else if (res.success) {
    showNotification(res.message, 'warning');
  } else {
    showNotification(res.message || 'Ошибка подключения к MongoDB', 'error');
  }
  renderAdminPanel();
}

async function syncMongoDataHandler() {
  showLoader(true);
  const res = await window.db.syncToMongo();
  showLoader(false);
  if (res.success) {
    showNotification(res.message || 'Данные синхронизированы в MongoDB', 'success');
  } else {
    showNotification(res.message || 'Не удалось синхронизировать данные в MongoDB', 'error');
  }
}

// Admin panel rendering
async function renderAdminPanel() {
  showLoader(true);
  const stats = await window.db.getGlobalStats();
  const codes = await window.db.getSellerCodes();
  const mongoStatus = await window.db.getMongoStatus();
  showLoader(false);

  updateProviderButtonsUI(window.db.getProvider());
  const mongoBadge = document.getElementById('mongo-status-badge');
  const mongoDetails = document.getElementById('mongo-details');
  if (mongoBadge) {
    if (mongoStatus.connected) {
      mongoBadge.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800"><span class="w-1.5 h-1.5 bg-emerald-500 rounded-full mr-1.5 animate-pulse"></span> MongoDB подключена (${mongoStatus.dbName || 'baby_shark_sales'})</span>`;
    } else {
      mongoBadge.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800"><span class="w-1.5 h-1.5 bg-amber-500 rounded-full mr-1.5"></span> MongoDB: ${mongoStatus.stateLabel || 'disconnected'} (активен резерв Local JSON)</span>`;
    }
  }
  if (mongoDetails) {
    let activeCount = (state.products || []).length;
    let totalCount = (state.allProducts || []).length;
    if (window.db.isAdmin() || totalCount === 0) {
      try {
        const localDb = await window.db.getLocalDb();
        const allItems = Object.values(localDb.products || {}).flat();
        totalCount = allItems.length;
        activeCount = allItems.filter(p => !p.isDeleted).length;
      } catch (e) {}
    }
    const archivedCount = Math.max(0, totalCount - activeCount);
    mongoDetails.innerText = `URI настроен: ${mongoStatus.uriConfigured ? 'да' : 'нет'} • Активный провайдер: ${window.db.getProvider().toUpperCase()} • Позиций в каталоге: ${activeCount} активных, ${archivedCount} в архиве (Soft Delete).`;
  }

  // Hide stats and cloud config if logged in as Admin, showing ONLY logs and code generation
  const isSystemAdmin = window.db.isAdmin();
  const kpiStats = document.getElementById('admin-kpi-stats');
  const supabaseConfig = document.getElementById('admin-supabase-config');
  const sellersStatsCard = document.getElementById('admin-sellers-stats-card');
  
  if (isSystemAdmin) {
    if (kpiStats) kpiStats.classList.add('hidden');
    if (supabaseConfig) supabaseConfig.classList.add('hidden');
    if (sellersStatsCard) sellersStatsCard.classList.add('hidden');
  } else {
    if (kpiStats) kpiStats.classList.remove('hidden');
    if (supabaseConfig) supabaseConfig.classList.remove('hidden');
    if (sellersStatsCard) sellersStatsCard.classList.remove('hidden');
  }

  // Pre-fill Cloud Settings URL and Key
  const config = window.db.getSupabaseConfig();
  if (config) {
    const urlInput = document.getElementById('supabase-url');
    const keyInput = document.getElementById('supabase-key');
    if (urlInput) urlInput.value = config.url || '';
    if (keyInput) keyInput.value = config.key || '';
  }

  const isCloud = window.db.isCloud();
  const statusEl = document.getElementById('supabase-status-badge');
  const syncBtn = document.getElementById('sync-db-btn');
  const detailsEl = document.getElementById('supabase-details');

  if (statusEl) {
    if (isCloud) {
      statusEl.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
        <span class="w-1.5 h-1.5 bg-emerald-500 rounded-full mr-1.5 animate-pulse"></span> Подключено к Supabase (Облако)
      </span>`;
      if (syncBtn) syncBtn.classList.remove('hidden');
      if (detailsEl) detailsEl.innerHTML = `<p class="text-xs text-slate-400 mt-2">Ваша база данных автоматически изолируется и шифруется с помощью RLS политик. Данные других пользователей вам недоступны.</p>`;
    } else {
      statusEl.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-100 text-sky-800">
        <span class="w-1.5 h-1.5 bg-sky-400 rounded-full mr-1.5"></span> Локальный режим (localStorage)
      </span>`;
      if (syncBtn) syncBtn.classList.add('hidden');
      if (detailsEl) detailsEl.innerHTML = `<p class="text-xs text-slate-400 mt-2">Приложение сохраняет все данные только на вашем смартфоне. Данные изолированы по учетным записям внутри этого устройства.</p>`;
    }
  }

  if (stats) {
    document.getElementById('admin-total-sales').innerText = formatMoney(stats.totalSales);
    document.getElementById('admin-total-purchases').innerText = formatMoney(stats.totalPurchases);
    
    const profitEl = document.getElementById('admin-total-profit');
    profitEl.innerText = formatMoney(stats.netProfit);
    if (stats.netProfit < 0) {
      profitEl.className = 'text-xl md:text-2xl font-extrabold text-red-600 font-brand';
    } else {
      profitEl.className = 'text-xl md:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 font-brand';
    }

    document.getElementById('admin-total-sellers').innerText = stats.totalSellers;

    // Render sellers stats list
    const sellersStatsList = document.getElementById('admin-sellers-stats-list');
    if (sellersStatsList) {
      sellersStatsList.innerHTML = '';
      if (!stats.sellers || stats.sellers.length === 0) {
        sellersStatsList.innerHTML = `
          <tr>
            <td colspan="5" class="py-4 text-center text-slate-400 dark:text-slate-500">Нет данных по продавцам.</td>
          </tr>`;
      } else {
        stats.sellers.forEach(s => {
          const tr = document.createElement('tr');
          tr.className = 'border-b border-slate-100 dark:border-slate-700';
          tr.innerHTML = `
            <td class="py-3 px-2 font-semibold text-slate-800 dark:text-slate-300 text-xs md:text-sm truncate max-w-[150px]" title="${s.email}">${s.email} ${s.is_admin ? '<span class="text-[9px] bg-sky-50 text-sky-600 px-1.5 py-0.5 rounded-md font-bold ml-1">Админ</span>' : ''}</td>
            <td class="py-3 px-2 text-slate-700 dark:text-slate-300 text-xs md:text-sm font-brand font-bold">${formatMoney(s.sales)}</td>
            <td class="py-3 px-2 text-emerald-600 dark:text-emerald-400 text-xs md:text-sm font-brand font-bold">${formatMoney(s.profit)}</td>
            <td class="py-3 px-2 text-rose-600 dark:text-rose-400 text-xs md:text-sm font-brand font-bold">${formatMoney(s.debt)}</td>
            <td class="py-3 px-2 text-slate-500 dark:text-slate-400 text-xs md:text-sm">${s.packsSold} шт.</td>
          `;
          sellersStatsList.appendChild(tr);
        });
      }
    }
  }

  // (Activity logs are loaded lazily in renderAdminActivityLogs when the History tab is clicked)

  // Render seller codes
  const codesList = document.getElementById('admin-codes-list');
  codesList.innerHTML = '';

  if (codes.length === 0) {
    codesList.innerHTML = `
      <tr>
        <td colspan="6" class="py-4 text-center text-slate-400 dark:text-slate-500">Коды еще не сгенерированы. Нажмите "+ Сгенерировать код" вверху.</td>
      </tr>`;
  } else {
    const accounts = JSON.parse(localStorage.getItem('baby_shark_accounts') || '[]');
    
    codes.forEach(c => {
      let userEmail = '—';
      if (c.user_id) {
        if (c.user_id.startsWith('local_')) {
          const acc = accounts.find(a => a.id === c.user_id);
          userEmail = acc ? acc.email : 'Продавец';
        } else {
          userEmail = `ID: ${c.user_id.substring(0, 8)}...`;
        }
      }

      const isUsed = !!c.user_id;
      const statusBadge = isUsed
        ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400">Использован</span>`
        : `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400">Свободен</span>`;

      const duration = c.duration_days || 30;
      let durationText = '';
      if (duration === 1) durationText = '1 сутки';
      else if (duration === 2) durationText = '2 суток';
      else if (duration === 3) durationText = '3 суток';
      else durationText = `${duration} дней`;

      const dateCreated = new Date(c.created_at).toLocaleDateString([], { day: '2-digit', month: '2-digit', year: 'numeric' });

      const deleteAction = isUsed
        ? `<span class="text-slate-400 text-xs">—</span>`
        : `<button onclick="handleDeleteCode('${c.code}')" class="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-all" title="Удалить код">
             <svg class="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
           </button>`;

      const tr = document.createElement('tr');
      tr.className = 'border-b border-slate-100 dark:border-slate-700';
      tr.innerHTML = `
        <td class="py-3.5 px-2 font-mono font-bold tracking-widest text-sm text-sky-600 dark:text-sky-400">${c.code}</td>
        <td class="py-3.5 px-2 font-semibold text-slate-700 dark:text-slate-300 text-xs">${durationText}</td>
        <td class="py-3.5 px-2">${statusBadge}</td>
        <td class="py-3.5 px-2 font-medium text-slate-500 dark:text-slate-400 text-xs">${userEmail}</td>
        <td class="py-3.5 px-2 text-slate-400 text-xs">${dateCreated}</td>
        <td class="py-3.5 px-2">${deleteAction}</td>
      `;
      codesList.appendChild(tr);
    });
  }

  // Render user subscriptions list
  const usersList = document.getElementById('admin-users-list');
  if (usersList) {
    usersList.innerHTML = '';
    const users = await window.db.getUsersList();
    
    // Filter out root admin users
    const sellersOnly = users.filter(u => u.email.toLowerCase() !== 'admin' && u.email.toLowerCase() !== 'gakuzya@gmail.com');
    
    if (sellersOnly.length === 0) {
      usersList.innerHTML = `
        <tr>
          <td colspan="5" class="py-4 text-center text-slate-400 dark:text-slate-500">Нет зарегистрированных продавцов.</td>
        </tr>`;
    } else {
      sellersOnly.forEach(u => {
        const tr = document.createElement('tr');
        tr.className = 'border-b border-slate-100 dark:border-slate-700 text-slate-700 dark:text-slate-300';
        
        const subEndText = u.subscription_end 
          ? new Date(u.subscription_end).toLocaleDateString([], { day: '2-digit', month: '2-digit', year: 'numeric' }) 
          : 'Безлимит ∞';
          
        const expired = u.subscription_end ? new Date(u.subscription_end) < new Date() : false;
        const subBadge = u.subscription_end 
          ? (expired 
              ? `<span class="text-rose-600 font-bold">${subEndText} (Истекла)</span>`
              : `<span class="text-slate-800 dark:text-slate-200 font-semibold">${subEndText}</span>`)
          : `<span class="text-emerald-600 font-bold">Безлимит ∞</span>`;
          
        const statusBadge = u.online 
          ? `<span class="inline-flex items-center text-emerald-600 font-semibold"><span class="w-2 h-2 bg-emerald-500 rounded-full mr-1.5 animate-pulse"></span> Онлайн</span>`
          : `<span class="inline-flex items-center text-slate-400"><span class="w-2 h-2 bg-slate-350 dark:bg-slate-650 rounded-full mr-1.5"></span> Офлайн</span>`;
          
        const isBanned = u.banned_until && new Date(u.banned_until) > new Date();
        const banText = isBanned 
          ? new Date(u.banned_until).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) 
          : '';
        const banBadge = isBanned
          ? `<span class="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-455 ml-1.5" title="Заблокирован до ${banText}">🚫 Бан</span>`
          : '';

        tr.innerHTML = `
          <td class="py-3 px-2 font-semibold truncate max-w-[150px]" title="${u.email}">${u.email}${banBadge}</td>
          <td class="py-3 px-2 font-mono font-bold text-sky-600 dark:text-sky-400">${u.invite_code}</td>
          <td class="py-3 px-2">${statusBadge}</td>
          <td class="py-3 px-2 text-xs">${subBadge}</td>
          <td class="py-3 px-2">
            <select onchange="handleExtendSubscription('${u.id}', this)" class="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold focus:outline-none bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white cursor-pointer transition-all">
              <option value="">Выбрать...</option>
              <option value="1">+1 мес</option>
              <option value="2">+2 мес</option>
              <option value="3">+3 мес</option>
              <option value="6">+6 мес</option>
              <option value="unlimited">Безлимит</option>
            </select>
          </td>
          <td class="py-3 px-2">
            <select onchange="handleBanUser('${u.id}', this)" class="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold focus:outline-none bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white cursor-pointer transition-all">
              <option value="">Выбрать...</option>
              <option value="1">1 день</option>
              <option value="3">3 дня</option>
              <option value="7">1 неделя</option>
              ${isBanned ? '<option value="unban">Разбанить</option>' : ''}
            </select>
          </td>
          <td class="py-3 px-2">
            <button onclick="handleDeleteUserAccount('${u.id}', '${u.email}')" class="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-all" title="\u0423\u0434\u0430\u043b\u0438\u0442\u044c \u0430\u043a\u043a\u0430\u0443\u043d\u0442">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </td>
        `;
        usersList.appendChild(tr);
      });
    }
  }
}

async function handleExtendSubscription(userId, selectEl) {
  const value = selectEl.value;
  if (!value) return;

  const confirmExtend = await showConfirm('Продлить подписку', `Вы уверены, что хотите продлить подписку для этого продавца?`);
  if (!confirmExtend) {
    selectEl.value = '';
    return;
  }

  showLoader(true);
  const res = await window.db.extendUserSubscription(userId, value);
  showLoader(false);

  if (res.success) {
    showNotification(res.message, 'success');
    renderAdminPanel();
  } else {
    showNotification(res.error || 'Ошибка продления подписки', 'error');
    selectEl.value = '';
  }
}
window.handleExtendSubscription = handleExtendSubscription;

async function handleBanUser(userId, selectEl) {
  const value = selectEl.value;
  if (!value) return;

  const actionText = value === 'unban' ? 'разблокировать пользователя' : `заблокировать пользователя на ${value} дн.`;
  const confirmBan = await showConfirm('Изменение статуса блокировки', `Вы уверены, что хотите ${actionText}?`);
  if (!confirmBan) {
    selectEl.value = '';
    return;
  }

  showLoader(true);
  const res = await window.db.banUser(userId, value);
  showLoader(false);

  if (res.success) {
    showNotification(res.message, 'success');
    renderAdminPanel();
  } else {
    showNotification(res.error || 'Ошибка изменения статуса блокировки', 'error');
    selectEl.value = '';
  }
}
window.handleBanUser = handleBanUser;

async function handleDeleteUserAccount(userId, email) {
  const confirmDelete = await showConfirm(
    '\u0423\u0434\u0430\u043b\u0438\u0442\u044c \u0430\u043a\u043a\u0430\u0443\u043d\u0442 \u043f\u0440\u043e\u0434\u0430\u0432\u0446\u0430',
    '\u0412\u044b \u0443\u0432\u0435\u0440\u0435\u043d\u044b, \u0447\u0442\u043e \u0445\u043e\u0442\u0438\u0442\u0435 \u0443\u0434\u0430\u043b\u0438\u0442\u044c \u0430\u043a\u043a\u0430\u0443\u043d\u0442 "' + email + '"? \u0412\u0441\u0435 \u0434\u0430\u043d\u043d\u044b\u0435 \u0431\u0443\u0434\u0443\u0442 \u0443\u0442\u0435\u0440\u044f\u043d\u044b \u0431\u0435\u0437\u0432\u043e\u0437\u0432\u0440\u0430\u0442\u043d\u043e.'
  );
  if (!confirmDelete) return;

  showLoader(true);
  const res = await window.db.deleteUserAccount(userId);
  showLoader(false);

  if (res.success) {
    showNotification('\u0410\u043a\u043a\u0430\u0443\u043d\u0442 \u0443\u0434\u0430\u043b\u0435\u043d', 'success');
    renderAdminPanel();
  } else {
    showNotification(res.error || '\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0443\u0434\u0430\u043b\u0438\u0442\u044c \u0430\u043a\u043a\u0430\u0443\u043d\u0442', 'error');
  }
}
window.handleDeleteUserAccount = handleDeleteUserAccount;

async function handleDeleteCode(code) {
  const confirmDelete = await showConfirm('Удалить код доступа', `Вы уверены, что хотите удалить код ${code}?`);
  if (!confirmDelete) return;

  showLoader(true);
  const res = await window.db.deleteUnusedCode(code);
  showLoader(false);
  
  if (res.success) {
    showNotification('Код удален', 'success');
    renderAdminPanel();
  } else {
    showNotification(res.error || 'Не удалось удалить код', 'error');
  }
}
window.handleDeleteCode = handleDeleteCode;

async function handleGenerateSellerCode() {
  const durationSelect = document.getElementById('admin-code-duration-select');
  const durationDays = durationSelect ? parseInt(durationSelect.value) || 30 : 30;

  showLoader(true);
  const res = await window.db.generateSellerCode(durationDays);
  showLoader(false);
  if (res.success) {
    showNotification('Код доступа успешно сгенерирован!', 'success');
    renderAdminPanel();
  } else {
    showNotification(res.error || 'Не удалось сгенерировать код', 'error');
  }
}

// ================= EXCHANGE & CLOSE MONTH FUNCTIONS =================

async function renderExchangePage() {
  const giveSelect = document.getElementById('exchange-give-product');
  const getSelect = document.getElementById('exchange-get-product');
  if (!giveSelect || !getSelect) return;

  showLoader(true);
  state.products = await window.db.getProducts();
  showLoader(false);

  giveSelect.innerHTML = '<option value="">-- Выберите товар --</option>';
  getSelect.innerHTML = '<option value="">-- Выберите товар --</option>';

  state.products.forEach(p => {
    const optionText = `${p.size} (Остаток: ${p.stock} шт.)`;
    const optGive = document.createElement('option');
    optGive.value = p.id;
    optGive.innerText = optionText;
    giveSelect.appendChild(optGive);

    const optGet = document.createElement('option');
    optGet.value = p.id;
    optGet.innerText = p.size;
    getSelect.appendChild(optGet);
  });
}

async function handleExchangeSubmit(e) {
  e.preventDefault();
  if (state.isSubmitting) return;
  state.isSubmitting = true;
  setTimeout(() => { state.isSubmitting = false; }, 1000);

  const giveProductId = document.getElementById('exchange-give-product').value;
  const giveQty = parseInt(document.getElementById('exchange-give-qty').value);
  const getProductId = document.getElementById('exchange-get-product').value;
  const getQty = parseInt(document.getElementById('exchange-get-qty').value);

  if (!giveProductId || !getProductId) {
    showNotification('Выберите оба товара для обмена', 'warning');
    return;
  }

  if (giveProductId === getProductId) {
    showNotification('Товары для обмена должны быть разными!', 'warning');
    return;
  }

  if (giveQty <= 0 || getQty <= 0) {
    showNotification('Количество должно быть больше нуля', 'warning');
    return;
  }

  showLoader(true);
  const res = await window.db.exchangeProducts(giveProductId, giveQty, getProductId, getQty);
  showLoader(false);

  if (res.success) {
    showNotification(res.message || 'Обмен успешно выполнен!', 'success');
    document.getElementById('exchange-form').reset();
    switchTab('dashboard');
    fetchAndRenderAll();
  } else {
    showNotification(res.error || 'Ошибка при выполнении обмена', 'error');
  }
}

async function handleCloseMonth() {
  const proceed = await showConfirm(
    'Завершить месяц?',
    'Вы действительно хотите завершить текущий месяц? Все финансовые показатели кассы будут обнулены, история операций очищена. Остатки на складе и долги сохранятся без изменений.'
  );
  if (!proceed) return;

  const timeString = new Date().toLocaleString('ru-RU');
  
  // Calculate statistics for the monthly report
  const purchasesTotal = state.transactions
    .filter(t => t.type === 'purchase')
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  const salesTotal = state.transactions
    .filter(t => t.type === 'sale' && t.product_id)
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  const catalogSource = state.allProducts && state.allProducts.length ? state.allProducts : state.products;
  const salesSummary = {};
  state.transactions.filter(t => t.type === 'sale' && t.product_id).forEach(t => {
    const prod = catalogSource.find(p => p.id === t.product_id);
    const name = prod ? (prod.isDeleted ? `${prod.size} (архив)` : prod.size) : (t.product_name || 'Архивный товар');
    salesSummary[name] = (salesSummary[name] || 0) + t.quantity;
  });

  let profitTotal = 0;
  state.transactions.filter(t => t.type === 'sale' && t.product_id).forEach(t => {
    if (t.profit !== undefined && t.profit !== null && !isNaN(Number(t.profit))) {
      profitTotal += Number(t.profit);
      return;
    }
    const prod = catalogSource.find(p => p.id === t.product_id);
    const cost = t.purchase_price !== undefined ? parseFloat(t.purchase_price) : (prod ? parseFloat(prod.purchase_price) : 0);
    profitTotal += parseFloat(t.amount) - (cost * t.quantity);
  });

  const cashSales = state.transactions
    .filter(t => t.type === 'sale' && t.payment_method === 'cash')
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  const cardSales = state.transactions
    .filter(t => t.type === 'sale' && t.payment_method === 'card')
    .reduce((sum, t) => sum + parseFloat(t.amount), 0);

  const totalOutstandingDebt = state.customers
    .reduce((sum, c) => sum + (parseFloat(c.debt_amount) || 0), 0);

  let reportText = `📊 *Итоговый отчет за месяц - "Baby Shark"* 🍼\n`;
  reportText += `📅 _Закрытие периода: ${timeString}_\n`;
  reportText += `--------------------------------------\n\n`;
  
  reportText += `📦 *Продано товаров за месяц:*\n`;
  let totalPacks = 0;
  for (const [prodName, qty] of Object.entries(salesSummary)) {
    reportText += `• ${prodName}: *${qty} шт.*\n`;
    totalPacks += qty;
  }
  
  if (totalPacks === 0) {
    reportText += `• _Нет продаж за месяц_\n`;
  }
  
  reportText += `\n💵 *Финансовые итоги:*\n`;
  reportText += `  • Выручка наличные: *${formatMoney(cashSales)}*\n`;
  reportText += `  • Выручка карты: *${formatMoney(cardSales)}*\n`;
  reportText += `  • Закуплено товара: *${formatMoney(purchasesTotal)}*\n`;
  reportText += `  • Текущие активные долги: *${formatMoney(totalOutstandingDebt)}*\n\n`;
  
  reportText += `💰 *Итого Выручка:* *${formatMoney(salesTotal)}*\n`;
  reportText += `📈 *Итого Чистая прибыль:* *${formatMoney(profitTotal)}*\n\n`;
  reportText += `--------------------------------------\n`;
  reportText += `🦈 _Baby Shark Sales Tracker_`;

  const modal = document.getElementById('close-month-modal');
  const textarea = document.getElementById('close-month-text-area');
  
  textarea.value = reportText;
  modal.classList.remove('hidden');
  modal.classList.add('flex');

  showLoader(true);
  const cleared = await window.db.clearMonthlyTransactions();
  showLoader(false);

  if (cleared) {
    showNotification('Финансовый период закрыт, показатели кассы обнулены.', 'success');
    fetchAndRenderAll();
  } else {
    showNotification('Не удалось сбросить транзакции в базе данных', 'error');
  }

  document.getElementById('copy-month-report-btn').onclick = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      showNotification('Месячный отчет скопирован в буфер обмена!', 'success');
    } catch (err) {
      textarea.select();
      document.execCommand('copy');
      showNotification('Месячный отчет скопирован!', 'success');
    }
  };
}

// ===============================================================
// CRITICAL FIX: Export all functions used in inline onclick=""
// attributes inside dynamically generated innerHTML to window.
// Without this, the browser cannot resolve them and buttons fail.
// This fixes the debtor pay/delete bug and all similar issues.
// ===============================================================
window.openProductModal       = openProductModal;
window.openTransactionModal   = openTransactionModal;
window.handleDeleteProduct    = handleDeleteProduct;
window.handleUndoTransaction  = handleUndoTransaction;
window.handlePayDebt          = handlePayDebt;
window.openCustomerModal      = openCustomerModal;
window.closeModal             = closeModal;
// Edit-stock mode helpers
window.adjustEditStock        = adjustEditStock;
window.saveEditStock          = saveEditStock;

// Smart Product Modal Logic
let currentProductMode = 'catalog'; // 'catalog' | 'manual'
let currentCatalogCategory = 'classic'; // 'classic' | 'premium' | 'chemistry'
let currentCatalogType = 'diapers'; // 'diapers' | 'pants'

function setupSmartProductModal() {
  const catalogBtn = document.getElementById('prod-mode-catalog-btn');
  const manualBtn = document.getElementById('prod-mode-manual-btn');
  const catSelect = document.getElementById('prod-catalog-category');
  const typeContainer = document.getElementById('prod-catalog-type-container');
  const diaperBtn = document.getElementById('prod-catalog-type-diapers');
  const pantsBtn = document.getElementById('prod-catalog-type-pants');
  const skuSelect = document.getElementById('prod-catalog-sku');
  
  const catalogFields = document.getElementById('prod-catalog-fields');
  const manualFields = document.getElementById('prod-manual-fields');
  
  if (!catalogBtn) return;
  
  catalogBtn.onclick = () => {
    currentProductMode = 'catalog';
    catalogBtn.classList.add('bg-white', 'dark:bg-slate-800', 'text-sky-700', 'dark:text-sky-400', 'shadow-sm');
    catalogBtn.classList.remove('text-slate-500', 'dark:text-slate-400');
    manualBtn.classList.remove('bg-white', 'dark:bg-slate-800', 'text-sky-700', 'dark:text-sky-400', 'shadow-sm');
    manualBtn.classList.add('text-slate-500', 'dark:text-slate-400');
    
    catalogFields.classList.remove('hidden');
    manualFields.classList.add('hidden');
    
    document.getElementById('prod-size').removeAttribute('required');
    updateCatalogSkuOptions();
  };
  
  manualBtn.onclick = () => {
    currentProductMode = 'manual';
    manualBtn.classList.add('bg-white', 'dark:bg-slate-800', 'text-sky-700', 'dark:text-sky-400', 'shadow-sm');
    manualBtn.classList.remove('text-slate-500', 'dark:text-slate-400');
    catalogBtn.classList.remove('bg-white', 'dark:bg-slate-800', 'text-sky-700', 'dark:text-sky-400', 'shadow-sm');
    catalogBtn.classList.add('text-slate-500', 'dark:text-slate-400');
    
    manualFields.classList.remove('hidden');
    catalogFields.classList.add('hidden');
    
    document.getElementById('prod-size').setAttribute('required', 'true');
    document.getElementById('prod-purchase-price').value = '';
    document.getElementById('prod-selling-price').value = '';
    document.getElementById('prod-notes').value = '';
  };
  
  catSelect.onchange = (e) => {
    currentCatalogCategory = e.target.value;
    if (currentCatalogCategory === 'chemistry') {
      typeContainer.classList.add('hidden');
    } else {
      typeContainer.classList.remove('hidden');
    }
    updateCatalogSkuOptions();
  };
  
  diaperBtn.onclick = () => {
    currentCatalogType = 'diapers';
    diaperBtn.classList.add('border-sky-600', 'bg-sky-50', 'text-sky-700', 'dark:border-sky-600', 'dark:bg-sky-950/40', 'dark:text-sky-400');
    diaperBtn.classList.remove('border-slate-200', 'dark:border-slate-700', 'text-slate-500', 'dark:text-slate-400');
    pantsBtn.classList.remove('border-sky-600', 'bg-sky-50', 'text-sky-700', 'dark:bg-sky-950/40', 'dark:text-sky-400');
    pantsBtn.classList.add('border-slate-200', 'dark:border-slate-700', 'text-slate-500', 'dark:text-slate-400');
    updateCatalogSkuOptions();
  };
  
  pantsBtn.onclick = () => {
    currentCatalogType = 'pants';
    pantsBtn.classList.add('border-sky-600', 'bg-sky-50', 'text-sky-700', 'dark:bg-sky-950/40', 'dark:text-sky-400');
    pantsBtn.classList.remove('border-slate-200', 'dark:border-slate-700', 'text-slate-500', 'dark:text-slate-400');
    diaperBtn.classList.remove('border-sky-600', 'bg-sky-50', 'text-sky-700', 'dark:bg-sky-950/40', 'dark:text-sky-400');
    diaperBtn.classList.add('border-slate-200', 'dark:border-slate-700', 'text-slate-500', 'dark:text-slate-400');
    updateCatalogSkuOptions();
  };
  
  skuSelect.onchange = (e) => {
    const selectedSkuId = e.target.value;
    const catalog = window.SEED_CATALOG || (typeof SEED_CATALOG !== 'undefined' ? SEED_CATALOG : []);
    const item = catalog.find(x => x.id === selectedSkuId);
    if (item) {
      document.getElementById('prod-purchase-price').value = item.defaultPurchasePrice;
      document.getElementById('prod-selling-price').value = item.defaultRetailPrice;
      document.getElementById('prod-notes').value = item.notes || '';
    }
  };
}

function updateCatalogSkuOptions() {
  const skuSelect = document.getElementById('prod-catalog-sku');
  if (!skuSelect) return;
  skuSelect.innerHTML = '';
  
  let targetCat = '';
  if (currentCatalogCategory === 'chemistry') {
    targetCat = 'chemistry';
  } else {
    targetCat = `${currentCatalogCategory}-${currentCatalogType}`;
  }
  
  const catalog = window.SEED_CATALOG || (typeof SEED_CATALOG !== 'undefined' ? SEED_CATALOG : []);
  const candidates = catalog.filter(x => x.category === targetCat);
  
  const existingNames = state.products.map(p => p.size.toLowerCase());
  const existingIds = state.products.map(p => p.id);
  
  const missing = candidates.filter(item => {
    return !existingIds.includes(item.id) && !existingNames.includes(item.size.toLowerCase());
  });
  
  if (missing.length === 0) {
    skuSelect.innerHTML = '<option value="">(Все товары этой категории добавлены)</option>';
    document.getElementById('prod-purchase-price').value = '';
    document.getElementById('prod-selling-price').value = '';
    document.getElementById('prod-notes').value = '';
    return;
  }
  
  missing.forEach(item => {
    const opt = document.createElement('option');
    opt.value = item.id;
    const displayName = item.size.includes(' | ') ? item.size.split(' | ')[1] : item.size;
    opt.innerText = displayName;
    skuSelect.appendChild(opt);
  });
  
  skuSelect.value = missing[0].id;
  document.getElementById('prod-purchase-price').value = missing[0].defaultPurchasePrice;
  document.getElementById('prod-selling-price').value = missing[0].defaultRetailPrice;
  document.getElementById('prod-notes').value = missing[0].notes || '';
}
