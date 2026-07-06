// routes/admin.js — powers the Fulfillment Queue, Users, and Payments panels
const express = require('express');
const db = require('../db/db');
const { requireAdmin } = require('../middleware/auth');
const router = express.Router();

// GET /api/admin/users
router.get('/admin/users', requireAdmin, async (req, res) => {
  const users = await db.allAsync(
    `SELECT id, name, email, phone, subscription_plan, subscription_status,
            applications_remaining, subscription_expiry, created_at
     FROM users ORDER BY created_at DESC`
  );
  res.json(users);
});

// PATCH /api/admin/users/:id/deactivate
router.patch('/admin/users/:id/deactivate', requireAdmin, async (req, res) => {
  await db.runAsync(`UPDATE users SET subscription_status = 'inactive' WHERE id = ?`, [req.params.id]);
  res.json({ success: true });
});

// GET /api/admin/payments
router.get('/admin/payments', requireAdmin, async (req, res) => {
  const payments = await db.allAsync(`
    SELECT p.id, p.amount, p.plan, p.status, p.mpesa_receipt, p.created_at,
           u.name AS user_name, u.email AS user_email
    FROM pending_payments p
    JOIN users u ON u.id = p.user_id
    ORDER BY p.created_at DESC
  `);
  res.json(payments);
});

// GET /api/admin/fulfillment-queue — paid users waiting for YOU to apply on their behalf
router.get('/admin/fulfillment-queue', requireAdmin, async (req, res) => {
  const queue = await db.allAsync(`
    SELECT a.id, a.job_title, a.company, a.match_score, a.status, a.created_at,
           u.name AS user_name, u.phone AS user_phone
    FROM applications a
    JOIN users u ON u.id = a.user_id
    WHERE a.status = 'pending'
    ORDER BY a.created_at ASC
  `);
  res.json(queue);
});

// POST /api/admin/applications — log a job you're about to apply for, for a specific user
router.post('/admin/applications', requireAdmin, async (req, res) => {
  const { userId, jobTitle, company, matchScore } = req.body;
  const result = await db.runAsync(
    `INSERT INTO applications (user_id, job_title, company, match_score, status)
     VALUES (?, ?, ?, ?, 'pending')`,
    [userId, jobTitle, company, matchScore]
  );
  res.json({ success: true, id: result.lastID });
});

// PATCH /api/admin/applications/:id/mark-applied
router.patch('/admin/applications/:id/mark-applied', requireAdmin, async (req, res) => {
  await db.runAsync(
    `UPDATE applications SET status = 'applied', applied_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [req.params.id]
  );

  // Deduct one application credit from the user
  const app = await db.getAsync(`SELECT user_id FROM applications WHERE id = ?`, [req.params.id]);
  if (app) {
    await db.runAsync(
      `UPDATE users SET applications_remaining = MAX(applications_remaining - 1, 0) WHERE id = ?`,
      [app.user_id]
    );
  }

  res.json({ success: true });
});

module.exports = router;
