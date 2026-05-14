import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { isMysqlUnavailable } from '../lib/mysqlErrors.js';

const router = Router();
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

router.get('/overview', requireAuth, async (_req, res) => {
  try {
    const [weeklyRows] = await pool.query(
      'SELECT id, day_of_week, is_enabled FROM weekly_schedules ORDER BY day_of_week',
    );
    const [weeklyEntries] = await pool.query(
      `SELECT id, schedule_id, ring_time, label, duration_seconds, should_ring
       FROM schedule_entries
       WHERE schedule_id IS NOT NULL
       ORDER BY schedule_id, ring_time`,
    );
    const [specialDays] = await pool.query(
      'SELECT id, calendar_date, end_date, label, is_enabled FROM special_days ORDER BY calendar_date',
    );
    const [specialEntries] = await pool.query(
      `SELECT id, special_day_id, ring_time, end_time, label, duration_seconds, should_ring
       FROM schedule_entries
       WHERE special_day_id IS NOT NULL
       ORDER BY special_day_id, ring_time`,
    );
    const [recentRings] = await pool.query(
      `SELECT brh.id, brh.schedule_entry_id, brh.ring_time, brh.ring_date, brh.created_at,
              se.label
       FROM bell_ring_history brh
       LEFT JOIN schedule_entries se ON se.id = brh.schedule_entry_id
       ORDER BY brh.ring_date DESC, brh.ring_time DESC, brh.id DESC
       LIMIT 20`,
    );
    const [users] = await pool.query('SELECT id, username, created_at FROM users ORDER BY id');

    const weekly = weeklyRows.map((row) => ({
      day: row.day_of_week,
      day_name: DAYS[row.day_of_week],
      schedule_id: row.id,
      enabled: row.is_enabled === 1,
      entries: weeklyEntries.filter((entry) => entry.schedule_id === row.id),
    }));

    const special = specialDays.map((day) => ({
      ...day,
      enabled: day.is_enabled === 1,
      entries: specialEntries.filter((entry) => entry.special_day_id === day.id),
    }));

    const counts = {
      weekly_days: weeklyRows.length,
      weekly_entries: weeklyEntries.length,
      special_days: specialDays.length,
      special_entries: specialEntries.length,
      recent_rings: recentRings.length,
      users: users.length,
    };

    res.json({
      database: { ok: true, name: process.env.DB_NAME || 'school_bell_system' },
      counts,
      weekly,
      special,
      recent_rings: recentRings,
      users,
    });
  } catch (err) {
    if (isMysqlUnavailable(err)) {
      return res.status(503).json({
        database: { ok: false, name: process.env.DB_NAME || 'school_bell_system' },
        error: 'Database is not available. Start MySQL and import sql/database.sql.',
      });
    }
    console.error('[dashboard] GET /overview', err);
    res.status(500).json({ error: err.message });
  }
});

export default router;
