// server.js — entry point. Run with: node server.js
require('dotenv').config();
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json());

app.use('/api', require('./routes/auth'));
app.use('/api', require('./routes/cv'));
app.use('/api', require('./routes/mpesa'));
app.use('/api', require('./routes/admin'));

app.get('/', (req, res) => res.send('Africa JobBot AI backend is running'));

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
