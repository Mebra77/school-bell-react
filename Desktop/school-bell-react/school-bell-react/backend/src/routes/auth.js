import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Missing credentials' });

  const [rows] = await pool.query('SELECT id, username, password_hash FROM users WHERE username = ?', [username]);
  if (!rows.length) return res.status(401).json({ error: 'Invalid credentials' });

  const ok = await bcrypt.compare(password, rows[0].password_hash);
  if (!ok) return res.status(401).json({ error: 'Invalid credentials' });

  const user = { id: rows[0].id, username: rows[0].username };
  const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
  const isDefault = await bcrypt.compare('admin123', rows[0].password_hash);
  
  res.json({ user, token, isDefaultPassword: isDefault });
});

router.post('/logout', (req, res) => {
  // With JWT, logout is handled client-side by removing token
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  // JWT middleware already verified and attached user to req.user
  res.json({ user: req.user });
});

router.post('/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Missing fields' });
  if (newPassword.length < 4) return res.status(400).json({ error: 'Password too short (min 4)' });

  const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!rows.length) return res.status(404).json({ error: 'User not found' });

  const ok = await bcrypt.compare(currentPassword, rows[0].password_hash);
  if (!ok) return res.status(400).json({ error: 'Current password is incorrect' });

  const hash = await bcrypt.hash(newPassword, 10);
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
  
  // With JWT, we don't destroy session, just return success
  res.json({ ok: true });
});

export default router;
