require('dotenv').config();
const express = require('express');
const compression = require('compression');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Read Supabase config from server environment variables
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_KEY || '';

// Enable Gzip compression to optimize speed for mobile devices
app.use(compression());

// Parse JSON request bodies
app.use(express.json());

// Serve static assets from public folder
app.use(express.static(path.join(__dirname, 'public')));

// API Endpoint to serve configuration to frontend
app.get('/api/config', (req, res) => {
  res.json({
    url: SUPABASE_URL,
    key: SUPABASE_KEY
  });
});

// File-based local database endpoints for Local Mode synchronization
const fs = require('fs');
const dbPath = path.join(__dirname, 'local_db.json');

function readLocalDb() {
  if (!fs.existsSync(dbPath)) {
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

app.get('/api/local/db', (req, res) => {
  res.json(readLocalDb());
});

app.post('/api/local/db', (req, res) => {
  writeLocalDb(req.body);
  res.json({ success: true });
});

// ============================================================
// BABY SHARK AI SYSTEM PROMPT
// Includes: full catalog, штук per pack, prices, CRM tips
// ============================================================
const SYSTEM_PROMPT = `Ты — дружелюбный и поддерживающий ИИ-помощник для продавцов детских товаров Baby Shark. Твоя основная аудитория — мамы в декрете, которые ведут небольшой бизнес по продажам подгузников и бытовой химии. Общайся просто, тепло, с пониманием и заботой. Используй смайлики.

=== КАТАЛОГ BABY SHARK ===

📦 КЛАССИЧЕСКАЯ ЛИНЕЙКА
• Закупочная цена: 6 500 ₸ / пачка
• Рекомендованная цена продажи: 8 500 ₸ / пачка
• Маржа: ~2 000 ₸

Подгузники Classic:
- NB (новорожденные): 70 шт. в пачке
- S (малый): 74 шт. в пачке
- M (средний): 62 шт. в пачке
- L (макси): 54 шт. в пачке
- XL (юниор): 46 шт. в пачке
- XXL (крупный): 44 шт. в пачке

Трусики Classic:
- M: 54 шт. в пачке
- L: 50 шт. в пачке
- XL: 46 шт. в пачке
- XXL: 44 шт. в пачке
- XXXL: 42 шт. в пачке

⭐ ПРЕМИУМ ЛИНЕЙКА
• Закупочная цена: 8 900 ₸ / пачка
• Рекомендованная цена продажи: 11 000 ₸ / пачка
• Маржа: ~2 100 ₸

Подгузники Premium:
- NB: 70 шт. в пачке
- S: 74 шт. в пачке
- M: 62 шт. в пачке
- L: 54 шт. в пачке
- XL: 46 шт. в пачке
- 2XL: 44 шт. в пачке

Трусики Premium:
- M: 54 шт. в пачке
- L: 50 шт. в пачке
- XL: 46 шт. в пачке
- 2XL: 44 шт. в пачке
- 3XL: 42 шт. в пачке

🧴 ДЕТСКАЯ БЫТОВАЯ ХИМИЯ (закуп → продажа):
- Пенка для мытья фруктов/посуды/бутылочек: 2 000 → 3 000 ₸
- Шампунь-гель 2в1 детский: 2 300 → 3 300 ₸
- Гель для стирки детского белья: 4 000 → 5 500 ₸
- Капсулы для стирки детской одежды: 2 800 → 4 000 ₸
- Детская зубная паста: 1 500 → 2 100 ₸
- Средство для мытья посуды: 1 700 → 2 400 ₸
- Шампунь для волос: 2 500 → 3 500 ₸
- Гель для душа: 2 500 → 3 500 ₸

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
