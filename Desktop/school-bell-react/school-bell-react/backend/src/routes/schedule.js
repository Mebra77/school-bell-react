import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { isMysqlUnavailable } from '../lib/mysqlErrors.js';

const router = Router();
const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];

function emptyWeekPayload() {
  return Array.from({ length: 7 }, (_, day) => ({
    day,
    day_name: DAYS[day],
    schedule_id: null,
    enabled: day < 5,
    entries: [],
  }));
}

function todayMeta() {
  const today = new Date();
  return {
    isoDate: today.toISOString().slice(0, 10),
    dayIdx: (today.getDay() + 6) % 7,
  };
}

// Helper: ensure each day_of_week 0..6 has a row in weekly_schedules
async function ensureWeekRows() {
  for (let d = 0; d < 7; d++) {
    await pool.query(
      'INSERT IGNORE INTO weekly_schedules (day_of_week, is_enabled) VALUES (?, 1)',
      [d]
    );
  }
}

// GET /api/schedule  -> all 7 days
router.get('/', requireAuth, async (req, res) => {
  try {
    await ensureWeekRows();
    const [weeks] = await pool.query('SELECT id, day_of_week, is_enabled FROM weekly_schedules ORDER BY day_of_week');
    const result = [];
    for (const w of weeks) {
      const [entries] = await pool.query(
        'SELECT id, ring_time, label, duration_seconds FROM schedule_entries WHERE schedule_id = ? ORDER BY ring_time',
        [w.id]
      );
      result.push({
        day: w.day_of_week,
        day_name: DAYS[w.day_of_week],
        schedule_id: w.id,
        enabled: w.is_enabled === 1,
        entries,
      });
    }
    res.json(result);
  } catch (err) {
    if (isMysqlUnavailable(err)) {
      console.warn('[schedule] GET / — MySQL unavailable, returning empty week');
      return res.json(emptyWeekPayload());
    }
    console.error('[schedule] GET /', err);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/schedule/:dayOfWeek  -> replace all entries + enabled flag
router.put('/:dayOfWeek', requireAuth, async (req, res) => {
  let conn;
  try {
    const day = Number(req.params.dayOfWeek);
    if (Number.isNaN(day) || day < 0 || day > 6) return res.status(400).json({ error: 'Invalid day' });
    const { is_enabled = true, entries = [] } = req.body || {};

    await ensureWeekRows();
    const [rows] = await pool.query('SELECT id FROM weekly_schedules WHERE day_of_week = ?', [day]);
    const scheduleId = rows[0].id;

    conn = await pool.getConnection();
    await conn.beginTransaction();
    await conn.query('UPDATE weekly_schedules SET is_enabled = ? WHERE id = ?', [is_enabled ? 1 : 0, scheduleId]);
    await conn.query('DELETE FROM schedule_entries WHERE schedule_id = ?', [scheduleId]);
    for (const e of entries) {
      if (!e.ring_time || !e.label) continue;
      await conn.query(
        'INSERT INTO schedule_entries (schedule_id, ring_time, label, duration_seconds) VALUES (?,?,?,?)',
        [scheduleId, e.ring_time, e.label, Number(e.duration_seconds) || 5]
      );
    }
    await conn.commit();
    res.json({ ok: true });
  } catch (err) {
    if (conn) await conn.rollback();
    if (isMysqlUnavailable(err)) {
      console.warn('[schedule] PUT /:dayOfWeek - MySQL unavailable');
      return res.status(503).json({
        error: 'Cannot save schedule because MySQL is not running or the database is not ready. Start MySQL and import sql/database.sql.',
      });
    }
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});

// POST /api/schedule/copy   { source_day }
router.post('/copy', requireAuth, async (req, res) => {
  const source = Number(req.body?.source_day);
  if (Number.isNaN(source) || source < 0 || source > 6) return res.status(400).json({ error: 'Invalid source day' });

  await ensureWeekRows();
  const [srcRows] = await pool.query('SELECT id FROM weekly_schedules WHERE day_of_week = ?', [source]);
  const [entries] = await pool.query(
    'SELECT ring_time, label, duration_seconds FROM schedule_entries WHERE schedule_id = ?',
    [srcRows[0].id]
  );

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (let d = 0; d < 7; d++) {
      if (d === source) continue;
      const [tgt] = await conn.query('SELECT id FROM weekly_schedules WHERE day_of_week = ?', [d]);
      const tgtId = tgt[0].id;
      await conn.query('DELETE FROM schedule_entries WHERE schedule_id = ?', [tgtId]);
      for (const e of entries) {
        await conn.query(
          'INSERT INTO schedule_entries (schedule_id, ring_time, label, duration_seconds) VALUES (?,?,?,?)',
          [tgtId, e.ring_time, e.label, e.duration_seconds]
        );
      }
    }
    await conn.commit();
    res.json({ ok: true });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

// GET /api/schedule/today  -> today's entries (show both special and weekly)
router.get('/today', requireAuth, async (req, res) => {
  const { isoDate, dayIdx } = todayMeta();

  try {
    const [special] = await pool.query(
      'SELECT id, label, is_enabled FROM special_days WHERE calendar_date = ?',
      [isoDate]
    );

    const [weeklyEntries] = await pool.query(
      `SELECT se.ring_time, se.label, se.duration_seconds
       FROM schedule_entries se
       JOIN weekly_schedules ws ON ws.id = se.schedule_id
       WHERE ws.day_of_week = ? AND ws.is_enabled = 1
       ORDER BY se.ring_time`,
      [dayIdx]
    );

    if (special.length && special[0].is_enabled === 1) {
      const [specialEntries] = await pool.query(
        'SELECT ring_time, label, duration_seconds FROM schedule_entries WHERE special_day_id = ? ORDER BY ring_time',
        [special[0].id]
      );

      const entriesToShow = specialEntries.length > 0 ? specialEntries : weeklyEntries;

      return res.json({
        date: isoDate,
        day_name: DAYS[dayIdx],
        special: {
          label: special[0].label,
          hasEntries: specialEntries.length > 0,
          usingWeekly: specialEntries.length === 0,
        },
        entries: entriesToShow,
      });
    }

    res.json({
      date: isoDate,
      day_name: DAYS[dayIdx],
      special: null,
      entries: weeklyEntries,
    });
  } catch (err) {
    if (isMysqlUnavailable(err)) {
      console.warn('[schedule] GET /today — MySQL unavailable, returning empty');
      return res.json({ date: isoDate, day_name: DAYS[dayIdx], special: null, entries: [] });
    }
    console.error('[schedule] GET /today', err);
    res.status(500).json({ error: err.message });
  }
});

// DEBUG: Get today's schedule without auth (temporary)
router.get('/debug/today', async (req, res) => {
  try {
    const today = new Date();
    const isoDate = today.toISOString().slice(0, 10);
    const dayIdx = (today.getDay() + 6) % 7; // JS: 0=Sun..6=Sat -> our 0=Mon..6=Sun

    const [special] = await pool.query(
      'SELECT id, label, is_enabled FROM special_days WHERE calendar_date = ?',
      [isoDate]
    );

    if (special.length && special[0].is_enabled === 1) {
      const [entries] = await pool.query(
        'SELECT ring_time, label, duration_seconds FROM schedule_entries WHERE special_day_id = ? ORDER BY ring_time',
        [special[0].id]
      );
      
      // If special day has no entries, fall back to weekly schedule
      if (entries.length === 0) {
        const [weeklyEntries] = await pool.query(
          `SELECT se.ring_time, se.label, se.duration_seconds
           FROM schedule_entries se
           JOIN weekly_schedules ws ON ws.id = se.schedule_id
           WHERE ws.day_of_week = ? AND ws.is_enabled = 1
           ORDER BY se.ring_time`,
          [dayIdx]
        );
        return res.json({
          date: isoDate, day_name: DAYS[dayIdx],
          special: { label: special[0].label, fallback: true }, 
          entries: weeklyEntries,
          debug: 'special_day_fallback_to_weekly'
        });
      }
      
      return res.json({
        date: isoDate, day_name: DAYS[dayIdx],
        special: { label: special[0].label }, entries,
        debug: 'special_day'
      });
    }

    const [entries] = await pool.query(
      `SELECT se.ring_time, se.label, se.duration_seconds
       FROM schedule_entries se
       JOIN weekly_schedules ws ON ws.id = se.schedule_id
       WHERE ws.day_of_week = ? AND ws.is_enabled = 1
       ORDER BY se.ring_time`,
      [dayIdx]
    );
    res.json({ 
      date: isoDate, day_name: DAYS[dayIdx], special: null, entries,
      debug: 'weekly_schedule',
      day_of_week: dayIdx
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DEBUG: Get all schedules to see what exists
router.get('/debug/all', async (req, res) => {
  try {
    const [weeks] = await pool.query('SELECT id, day_of_week, is_enabled FROM weekly_schedules ORDER BY day_of_week');
    const result = [];
    for (const w of weeks) {
      const [entries] = await pool.query(
        'SELECT id, ring_time, label, duration_seconds FROM schedule_entries WHERE schedule_id = ? ORDER BY ring_time',
        [w.id]
      );
      result.push({
        day: w.day_of_week,
        day_name: DAYS[w.day_of_week],
        schedule_id: w.id,
        enabled: w.is_enabled === 1,
        entries,
      });
    }
    
    const [special] = await pool.query('SELECT * FROM special_days ORDER BY calendar_date');
    const [specialEntries] = await pool.query('SELECT * FROM schedule_entries WHERE special_day_id IS NOT NULL');
    
    res.json({ 
      weekly_schedules: result,
      special_days: special,
      special_entries: specialEntries
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// TEMP: Fix Saturday schedule (remove after use)
router.post('/fix-saturday', async (req, res) => {
  try {
    // Enable Saturday (day 5 = Saturday)
    await pool.query('UPDATE weekly_schedules SET is_enabled = 1 WHERE day_of_week = 5');
    
    // Get Saturday schedule_id
    const [saturday] = await pool.query('SELECT id FROM weekly_schedules WHERE day_of_week = 5');
    const saturdayId = saturday[0].id;
    
    // Clear existing entries for Saturday
    await pool.query('DELETE FROM schedule_entries WHERE schedule_id = ?', [saturdayId]);
    
    // Add sample schedule entries for Saturday
    await pool.query(
      'INSERT INTO schedule_entries (schedule_id, ring_time, label, duration_seconds) VALUES (?,?,?,?)',
      [saturdayId, '08:00:00', 'Morning Study Start', 5]
    );
    await pool.query(
      'INSERT INTO schedule_entries (schedule_id, ring_time, label, duration_seconds) VALUES (?,?,?,?)',
      [saturdayId, '10:30:00', 'Break Time', 3]
    );
    await pool.query(
      'INSERT INTO schedule_entries (schedule_id, ring_time, label, duration_seconds) VALUES (?,?,?,?)',
      [saturdayId, '11:00:00', 'Study Session', 5]
    );
    await pool.query(
      'INSERT INTO schedule_entries (schedule_id, ring_time, label, duration_seconds) VALUES (?,?,?,?)',
      [saturdayId, '13:00:00', 'Lunch Break', 3]
    );
    await pool.query(
      'INSERT INTO schedule_entries (schedule_id, ring_time, label, duration_seconds) VALUES (?,?,?,?)',
      [saturdayId, '14:00:00', 'Afternoon Study', 5]
    );
    await pool.query(
      'INSERT INTO schedule_entries (schedule_id, ring_time, label, duration_seconds) VALUES (?,?,?,?)',
      [saturdayId, '16:30:00', 'Study End', 5]
    );
    
    res.json({ success: true, message: 'Saturday schedule has been enabled with sample entries' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/schedule/entry/:entryId -> delete individual schedule entry
router.delete('/entry/:entryId', requireAuth, async (req, res) => {
  try {
    const entryId = Number(req.params.entryId);
    if (Number.isNaN(entryId) || entryId <= 0) {
      return res.status(400).json({ error: 'Invalid entry ID' });
    }

    // First check if the entry exists and get its details
    const [entry] = await pool.query(
      'SELECT id, schedule_id, special_day_id FROM schedule_entries WHERE id = ?',
      [entryId]
    );

    if (entry.length === 0) {
      return res.status(404).json({ error: 'Schedule entry not found' });
    }

    // Delete the entry
    await pool.query('DELETE FROM schedule_entries WHERE id = ?', [entryId]);

    res.json({ 
      success: true, 
      message: 'Schedule entry deleted successfully',
      deletedEntry: entry[0]
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/schedule/clear-all -> delete all schedule entries (DANGEROUS - for admin use only)
router.delete('/clear-all', requireAuth, async (req, res) => {
  try {
    // Get count before deletion for confirmation
    const [count] = await pool.query('SELECT COUNT(*) as total FROM schedule_entries');
    const totalEntries = count[0].total;
    
    if (totalEntries === 0) {
      return res.json({ success: true, message: 'No schedule entries to delete', deletedCount: 0 });
    }
    
    // Delete all schedule entries
    const [result] = await pool.query('DELETE FROM schedule_entries');
    
    res.json({ 
      success: true, 
      message: `Successfully deleted ${result.affectedRows} schedule entries`,
      deletedCount: result.affectedRows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/schedule/entry - Add a new schedule entry
router.post('/entry', requireAuth, async (req, res) => {
  const { dayOfWeek, ring_time, label, duration_seconds = 5 } = req.body || {};
  
  if (dayOfWeek === undefined || !ring_time || !label) {
    return res.status(400).json({ error: 'Missing required fields: dayOfWeek, ring_time, label' });
  }
  
  if (dayOfWeek < 0 || dayOfWeek > 6) {
    return res.status(400).json({ error: 'Invalid dayOfWeek (must be 0-6)' });
  }

  try {
    await ensureWeekRows();
    
    // Get the schedule_id for the specified day
    const [scheduleRows] = await pool.query(
      'SELECT id FROM weekly_schedules WHERE day_of_week = ?',
      [dayOfWeek]
    );
    
    if (scheduleRows.length === 0) {
      return res.status(404).json({ error: 'Schedule not found for this day' });
    }
    
    const scheduleId = scheduleRows[0].id;
    
    // Insert the new entry
    const [result] = await pool.query(
      'INSERT INTO schedule_entries (schedule_id, ring_time, label, duration_seconds) VALUES (?, ?, ?, ?)',
      [scheduleId, ring_time, label, duration_seconds]
    );
    
    // Get the newly created entry
    const [newEntry] = await pool.query(
      'SELECT id, ring_time, label, duration_seconds FROM schedule_entries WHERE id = ?',
      [result.insertId]
    );
    
    res.json({ 
      success: true, 
      message: 'Schedule entry added successfully',
      entry: newEntry[0]
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/schedule/record-ring - Record when a bell actually rings
router.post('/record-ring', requireAuth, async (req, res) => {
  const { entryId, ringTime } = req.body || {};
  if (!entryId || !ringTime) {
    return res.status(400).json({ error: 'Missing entryId or ringTime' });
  }

  try {
    const today = new Date().toISOString().slice(0, 10);
    
    // Check if this ring has already been recorded today
    const [existing] = await pool.query(
      'SELECT id FROM bell_ring_history WHERE schedule_entry_id = ? AND ring_date = ?',
      [entryId, today]
    );
    
    if (existing.length > 0) {
      return res.json({ alreadyRecorded: true, message: 'Ring already recorded today' });
    }
    
    // Record the bell ring
    await pool.query(
      'INSERT INTO bell_ring_history (schedule_entry_id, ring_time, ring_date) VALUES (?, ?, ?)',
      [entryId, ringTime, today]
    );
    
    res.json({ success: true, message: 'Bell ring recorded successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/schedule/today-with-rings - Get today's schedule with ring status
router.get('/today-with-rings', requireAuth, async (req, res) => {
  const { isoDate, dayIdx } = todayMeta();

  try {
    // Get today's schedule entries
    const [special] = await pool.query(
      'SELECT id, label, is_enabled FROM special_days WHERE calendar_date = ?',
      [isoDate]
    );

    let entries = [];
    if (special.length && special[0].is_enabled === 1) {
      const [scheduleEntries] = await pool.query(
        'SELECT se.id, se.ring_time, se.label, se.duration_seconds FROM schedule_entries se WHERE se.special_day_id = ? ORDER BY se.ring_time',
        [special[0].id]
      );
      entries = scheduleEntries;
    } else {
      const [scheduleEntries] = await pool.query(
        `SELECT se.id, se.ring_time, se.label, se.duration_seconds
         FROM schedule_entries se
         JOIN weekly_schedules ws ON ws.id = se.schedule_id
         WHERE ws.day_of_week = ? AND ws.is_enabled = 1
         ORDER BY se.ring_time`,
        [dayIdx]
      );
      entries = scheduleEntries;
    }

    // Get ring history for today
    const [ringHistory] = await pool.query(
      'SELECT schedule_entry_id FROM bell_ring_history WHERE ring_date = ?',
      [isoDate]
    );
    
    const rangEntryIds = new Set(ringHistory.map(r => r.schedule_entry_id));
    
    // Add ring status to each entry
    const entriesWithStatus = entries.map(entry => ({
      ...entry,
      hasRung: rangEntryIds.has(entry.id)
    }));

    res.json({
      date: isoDate,
      day_name: DAYS[dayIdx],
      special: special.length ? { label: special[0].label } : null,
      entries: entriesWithStatus,
    });
  } catch (err) {
    if (isMysqlUnavailable(err)) {
      console.warn('[schedule] GET /today-with-rings — MySQL unavailable, returning empty');
      return res.json({
        date: isoDate,
        day_name: DAYS[dayIdx],
        special: null,
        entries: [],
      });
    }
    console.error('[schedule] GET /today-with-rings', err);
    res.status(500).json({ error: err.message });
  }
});
export default router;
