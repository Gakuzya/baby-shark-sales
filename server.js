const express = require('express');
const compression = require('compression');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Enable Gzip compression to optimize speed for mobile devices
app.use(compression());

// Serve static assets from public folder
app.use(express.static(path.join(__dirname, 'public')));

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
