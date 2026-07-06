// routes/cv.js — CV upload (storage only; you review it manually for now)
const express = require('express');
const multer = require('multer');
const path = require('path');
const db = require('../db/db');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, '../uploads')),
  filename: (req, file, cb) => {
    const unique = `${req.userId}-${Date.now()}${path.extname(file.originalname)}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.pdf', '.docx'];
    if (!allowed.includes(path.extname(file.originalname).toLowerCase())) {
      return cb(new Error('Only PDF and DOCX files are allowed'));
    }
    cb(null, true);
  },
});

// POST /api/cv/upload  (multipart/form-data, field name: "cv")
router.post('/cv/upload', requireAuth, upload.single('cv'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  try {
    await db.runAsync(`UPDATE users SET cv_path = ? WHERE id = ?`, [req.file.filename, req.userId]);
    res.json({ success: true, message: 'CV uploaded successfully. We\'ll review it and match you with jobs shortly.' });
  } catch (err) {
    console.error('CV upload error:', err);
    res.status(500).json({ error: 'Upload failed. Please try again.' });
  }
});

module.exports = router;
