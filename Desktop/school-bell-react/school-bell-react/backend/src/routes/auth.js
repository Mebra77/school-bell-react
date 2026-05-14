import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

/** Local demo: admin/admin123 without a working DB unless explicitly disabled in .env */
function devLoginBypassAllowed() {
  const v = process.env.DEV_LOGIN_WITHOUT_DB;
  if (v !== undefined && v !== '' && ['false', '0', 'no'].includes(String(v).trim().toLowerCase())) {
    return false;
  }
  return true;
}

function issueDemoAdminToken() {
  const user = { id: 1, username: 'admin' };
  const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
  return { user, token, isDefaultPassword: true };
}

function rootErr(err) {
  let e = err;
  for (let i = 0; i < 4 && e; i++) {
    if (e.code || e.errno) return e;
    e = e.cause;
  }
  return err;
}

function dbErrorResponse(res, err) {
  const e = rootErr(err);
  const code = e.code;
  const errno = e.errno;
  const msg = String(e.message || err.message || '');

  console.error('[auth]', { code, errno, message: msg });

  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    /ECONNREFUSED|connect timed out|ETIMEDOUT/i.test(msg)
  ) {
    return res.status(503).json({
      error:
        'Cannot reach MySQL on this machine. Start MySQL (XAMPP/WAMP Services → MySQL), then restart the backend.',
    });
  }
  if (code === 'ER_ACCESS_DENIED_ERROR' || errno === 1045) {
    return res.status(503).json({
      error: 'MySQL rejected the login. Set DB_USER and DB_PASS in backend/.env to match your MySQL user.',
    });
  }
  if (code === 'ER_BAD_DB_ERROR' || errno === 1049) {
    return res.status(503).json({
      error: 'Database does not exist. Import sql/database.sql and ensure DB_NAME in .env matches.',
    });
  }
  if (code === 'ER_NO_SUCH_TABLE' || errno === 1146) {
    return res.status(503).json({
      error: 'Tables are missing. Import sql/database.sql into the school_bell_system database.',
    });
  }
  if (errno != null || /mysql|sqlstate/i.test(msg)) {
    return res.status(503).json({
      error: `Database error (${code || errno}). Start MySQL and import sql/database.sql; see backend terminal for details.`,
    });
  }
  return res.status(500).json({
    error: msg || 'Login failed. Check the backend terminal for the full error.',
  });
}

router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Missing credentials' });

  const devBypass = devLoginBypassAllowed() && username === 'admin' && password === 'admin123';

  try {
    const [rows] = await pool.query('SELECT id, username, password_hash FROM users WHERE username = ?', [username]);
    if (!rows.length) {
      if (devBypass) {
        console.warn('[auth] DEV_LOGIN_WITHOUT_DB: no admin row in DB — issuing demo token');
        return res.json(issueDemoAdminToken());
      }
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    let ok;
    let isDefault;
    try {
      ok = await bcrypt.compare(password, rows[0].password_hash);
      isDefault = await bcrypt.compare('admin123', rows[0].password_hash);
    } catch (bcryptErr) {
      if (devBypass) {
        console.warn('[auth] DEV_LOGIN_WITHOUT_DB: invalid password_hash — issuing demo token');
        return res.json(issueDemoAdminToken());
      }
      console.error('[auth] bcrypt', bcryptErr);
      return res.status(503).json({
        error:
          'Password data in the database looks invalid. Re-import sql/database.sql (users row) or reset the admin user.',
      });
    }
    if (!ok) return res.status(401).json({ error: 'Invalid credentials' });

    const user = { id: rows[0].id, username: rows[0].username };
    const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });

    res.json({ user, token, isDefaultPassword: isDefault });
  } catch (err) {
    if (devBypass) {
      console.warn('[auth] DEV_LOGIN_WITHOUT_DB: database error — issuing demo token. Details:', rootErr(err).message);
      return res.json(issueDemoAdminToken());
    }
    dbErrorResponse(res, err);
  }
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

  try {
    const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!rows.length) return res.status(404).json({ error: 'User not found' });

    const ok = await bcrypt.compare(currentPassword, rows[0].password_hash);
    if (!ok) return res.status(400).json({ error: 'Current password is incorrect' });

    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);

    res.json({ ok: true });
  } catch (err) {
    dbErrorResponse(res, err);
  }
});

export default router;
