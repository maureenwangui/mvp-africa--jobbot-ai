// routes/mpesa.js — Real M-Pesa Daraja STK Push integration
const express = require('express');
const axios = require('axios');
const db = require('../db/db');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();

const BASE_URL = process.env.MPESA_ENV === 'production'
  ? 'https://api.safaricom.co.ke'
  : 'https://sandbox.safaricom.co.ke';

const PLANS = {
  monthly: { amount: 500, label: 'Monthly Plan', applications: 200 },
  six_month: { amount: 2400, label: '6-Month Plan', applications: 1500 },
  twelve_month: { amount: 4000, label: '12-Month Plan', applications: null },
};

async function getAccessToken() {
  const auth = Buffer.from(
    `${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`
  ).toString('base64');

  const { data } = await axios.get(
    `${BASE_URL}/oauth/v1/generate?grant_type=client_credentials`,
    { headers: { Authorization: `Basic ${auth}` } }
  );
  return data.access_token;
}

function getTimestamp() {
  const d = new Date();
  const pad = (n) => n.toString().padStart(2, '0');
  return (
    d.getFullYear().toString() + pad(d.getMonth() + 1) + pad(d.getDate()) +
    pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds())
  );
}

function getPassword(timestamp) {
  const str = `${process.env.MPESA_SHORTCODE}${process.env.MPESA_PASSKEY}${timestamp}`;
  return Buffer.from(str).toString('base64');
}

// POST /api/mpesa/stk-push  (requires login — userId comes from the token, not the request body)
router.post('/mpesa/stk-push', requireAuth, async (req, res) => {
  const { phone, plan } = req.body;
  const userId = req.userId;

  const selectedPlan = PLANS[plan];
  if (!selectedPlan) return res.status(400).json({ error: 'Invalid plan selected' });
  if (!phone) return res.status(400).json({ error: 'Phone number is required' });

  try {
    const token = await getAccessToken();
    const timestamp = getTimestamp();
    const password = getPassword(timestamp);

    const { data } = await axios.post(
      `${BASE_URL}/mpesa/stkpush/v1/processrequest`,
      {
        BusinessShortCode: process.env.MPESA_SHORTCODE,
        Password: password,
        Timestamp: timestamp,
        TransactionType: 'CustomerPayBillOnline',
        Amount: selectedPlan.amount,
        PartyA: phone,
        PartyB: process.env.MPESA_SHORTCODE,
        PhoneNumber: phone,
        CallBackURL: process.env.MPESA_CALLBACK_URL,
        AccountReference: `JOBBOT-${userId}`,
        TransactionDesc: `Africa JobBot ${selectedPlan.label}`,
      },
      { headers: { Authorization: `Bearer ${token}` } }
    );

    await db.runAsync(
      `INSERT INTO pending_payments (checkout_request_id, user_id, plan, amount, status)
       VALUES (?, ?, ?, ?, 'pending')`,
      [data.CheckoutRequestID, userId, plan, selectedPlan.amount]
    );

    res.json({ success: true, checkoutRequestId: data.CheckoutRequestID });
  } catch (err) {
    console.error('STK Push error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Failed to initiate payment. Please try again.' });
  }
});

// POST /api/mpesa/callback — Safaricom calls this automatically, never call it yourself
router.post('/mpesa/callback', async (req, res) => {
  const callback = req.body.Body?.stkCallback;
  if (!callback) return res.status(400).json({ error: 'Invalid callback payload' });

  const { CheckoutRequestID, ResultCode } = callback;

  try {
    const pending = await db.getAsync(
      `SELECT * FROM pending_payments WHERE checkout_request_id = ?`,
      [CheckoutRequestID]
    );
    if (!pending) return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });

    if (ResultCode === 0) {
      const items = callback.CallbackMetadata.Item;
      const receipt = items.find((i) => i.Name === 'MpesaReceiptNumber')?.Value;

      const plan = PLANS[pending.plan];
      const expiryDays = pending.plan === 'monthly' ? 30 : pending.plan === 'six_month' ? 180 : 365;
      const expiryDate = new Date(Date.now() + expiryDays * 86400000).toISOString();

      await db.runAsync(
        `UPDATE users SET subscription_plan = ?, subscription_status = 'active',
         applications_remaining = ?, subscription_expiry = ? WHERE id = ?`,
        [pending.plan, plan.applications, expiryDate, pending.user_id]
      );

      await db.runAsync(
        `UPDATE pending_payments SET status = 'completed', mpesa_receipt = ? WHERE checkout_request_id = ?`,
        [receipt, CheckoutRequestID]
      );
    } else {
      await db.runAsync(
        `UPDATE pending_payments SET status = 'failed' WHERE checkout_request_id = ?`,
        [CheckoutRequestID]
      );
    }

    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } catch (err) {
    console.error('Callback processing error:', err);
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }
});

// GET /api/mpesa/status/:checkoutRequestId — frontend polls this while waiting for PIN entry
router.get('/mpesa/status/:checkoutRequestId', requireAuth, async (req, res) => {
  const record = await db.getAsync(
    `SELECT status FROM pending_payments WHERE checkout_request_id = ?`,
    [req.params.checkoutRequestId]
  );
  res.json({ status: record?.status || 'unknown' });
});

module.exports = router;
