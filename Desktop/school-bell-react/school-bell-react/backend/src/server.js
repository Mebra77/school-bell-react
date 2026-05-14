import express from 'express';
import session from 'express-session';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { pool } from './db/pool.js';
import authRoutes from './routes/auth.js';
import scheduleRoutes from './routes/schedule.js';
import specialDayRoutes from './routes/special-days.js';
import dashboardRoutes from './routes/dashboard.js';
import deviceRoutes from './routes/device.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = express();
app.use(express.json());
const corsOrigins = process.env.CORS_ORIGIN?.split(',').map((s) => s.trim()).filter(Boolean);
const devLocal = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (corsOrigins?.length) {
      return corsOrigins.includes(origin)
        ? callback(null, true)
        : callback(new Error('Not allowed by CORS'));
    }
    return devLocal.test(origin)
      ? callback(null, true)
      : callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 8 },
}));

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.get('/api/health/db', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'connected' });
  } catch (e) {
    const err = e.cause || e;
    res.status(503).json({
      ok: false,
      database: 'error',
      code: err.code,
      errno: err.errno,
      message: err.message || String(e),
    });
  }
});
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/schedule', scheduleRoutes);
app.use('/api/special-days', specialDayRoutes);
app.use('/api', deviceRoutes); // /api/ring-now, /api/update-status, /api/check-status

const PORT = process.env.PORT || 4000;
app.listen(PORT, '0.0.0.0', async () => {
  console.log(`✅ School Bell backend listening on http://127.0.0.1:${PORT} (all interfaces)`);
  let mysqlOk = false;
  try {
    const c = await pool.getConnection();
    c.release();
    console.log('✅ MySQL connection OK');
    mysqlOk = true;
  } catch (e) {
    console.error('❌ MySQL:', e.code || e.message, '— fix DB then restart (import sql/database.sql, check backend/.env)');
  }
  const demoLoginOn =
    process.env.DEV_LOGIN_WITHOUT_DB !== 'false' && process.env.DEV_LOGIN_WITHOUT_DB !== '0';
  if (!mysqlOk && demoLoginOn) {
    console.warn('⚠️  Demo login enabled: use admin / admin123 until MySQL is working.');
  }
});
