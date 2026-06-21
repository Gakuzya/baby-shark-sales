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
