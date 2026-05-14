import { useEffect, useState } from 'react';
import Layout from '../components/Layout.jsx';
import { api } from '../lib/api.js';

const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];

export default function Schedule() {
  const [week, setWeek] = useState([]);
  const [active, setActive] = useState(0);
  const [msg, setMsg] = useState('');
  const [copyFrom, setCopyFrom] = useState(0);

  const load = () =>
    api('/api/schedule')
      .then(setWeek)
      .catch(() => {
        setWeek(
          Array.from({ length: 7 }, (_, day) => ({
            day,
            day_name: DAYS[day],
            schedule_id: null,
            enabled: day < 5,
            entries: [],
          })),
        );
        setMsg('Could not load schedule (is the API running on port 4000?)');
      });
  useEffect(() => { load(); }, []);

  const day = week[active];
  const updateEntry = (i, field, val) => {
    const copy = [...week];
    copy[active] = { ...copy[active], entries: copy[active].entries.map((e, idx) => idx === i ? { ...e, [field]: val } : e) };
    setWeek(copy);
  };
  const addEntry = () => {
    const copy = [...week];
    copy[active] = { ...copy[active], entries: [...copy[active].entries, { ring_time: '08:00', label: '', duration_seconds: 5 }] };
    setWeek(copy);
  };
  const removeEntry = (i) => {
    const copy = [...week];
    copy[active] = { ...copy[active], entries: copy[active].entries.filter((_, idx) => idx !== i) };
    setWeek(copy);
  };
  const deleteEntryImmediately = async (entryId, entryLabel) => {
    if (!confirm(`Are you sure you want to delete "${entryLabel || 'this schedule entry'}"?\n\nThis will immediately delete it from the database and update the dashboard.`)) {
      return;
    }

    try {
      await api(`/api/schedule/entry/${entryId}`, { method: 'DELETE' });
      setMsg('✓ Schedule entry deleted successfully!');
      setTimeout(() => setMsg(''), 2500);
      // Reload the schedule data to reflect the deletion
      await load();
      
      // Trigger dashboard update immediately
      window.dispatchEvent(new CustomEvent('scheduleUpdated'));
    } catch (e) {
      setMsg('✗ ' + e.message);
      setTimeout(() => setMsg(''), 2500);
    }
  };
  const toggleEnabled = (e) => {
    const copy = [...week];
    copy[active] = { ...copy[active], enabled: e.target.checked };
    setWeek(copy);
  };
  const save = async () => {
    setMsg('');
    try {
      // Format times properly before saving - ensure HH:MM:SS format
      const formattedEntries = day.entries.map(e => ({
        ...e,
        ring_time: e.ring_time.includes(':') ? 
          (e.ring_time.split(':').length === 2 ? `${e.ring_time}:00` : e.ring_time) : 
          e.ring_time
      }));
      
      await api(`/api/schedule/${day.day}`, { method: 'PUT', body: { is_enabled: day.enabled, entries: formattedEntries } });
      setMsg('✓ Schedule updated!');
      setTimeout(() => setMsg(''), 2500);
      
      // Trigger dashboard update immediately
      window.dispatchEvent(new CustomEvent('scheduleUpdated'));
    } catch (e) { setMsg('✗ ' + e.message); }
  };
  const copyAll = async () => {
    if (!confirm('Copy this schedule to ALL other days? This overwrites existing schedules.')) return;
    await api('/api/schedule/copy', { method: 'POST', body: { source_day: copyFrom } });
    await load();
    setMsg('✓ Copied to all days!');
    setTimeout(() => setMsg(''), 2500);
  };
  const clearAllEntries = async () => {
    const confirmation = prompt(
      '⚠️ DANGER: This will delete ALL schedule entries from the database!\n\n' +
      'Type "DELETE ALL" to confirm this action:\n\n' +
      'This cannot be undone!'
    );
    
    if (confirmation !== 'DELETE ALL') {
      setMsg('✗ Cancelled - confirmation text did not match');
      setTimeout(() => setMsg(''), 3000);
      return;
    }

    try {
      const result = await api('/api/schedule/clear-all', { method: 'DELETE' });
      setMsg(`✅ ${result.message}`);
      setTimeout(() => setMsg(''), 5000);
      await load(); // Reload schedule data
      
      // Trigger dashboard update immediately
      window.dispatchEvent(new CustomEvent('scheduleUpdated'));
    } catch (e) {
      setMsg('✗ ' + e.message);
      setTimeout(() => setMsg(''), 3000);
    }
  };

  if (!day) return <Layout><p>Loading…</p></Layout>;

  return (
    <Layout>
      <h2 style={{ marginBottom: 16 }}>Weekly Schedule Management</h2>
      {msg && <div className="alert success">{msg}</div>}

      <div className="card" style={{ background: '#08752e', color: 'white', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>📋 Copy Schedule:</strong>
        <select value={copyFrom} onChange={(e) => setCopyFrom(+e.target.value)} style={{ width: 'auto' }}>
          {DAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}
        </select>
        <button className="btn btn-warning" onClick={copyAll}>Copy to All Days</button>
      </div>

      <div className="tabs">
        {DAYS.map((d, i) => (
          <button key={i} className={`tab ${i === active ? 'active' : ''}`} onClick={() => setActive(i)}>{d}</button>
        ))}
      </div>

      <div className="card" style={{ background: '#3f4e91', color: 'white' }}>
        <div className="form-group">
          <label><input type="checkbox" checked={day.enabled} onChange={toggleEnabled} /> Enable {DAYS[day.day]}</label>
        </div>
        <h3>Bell Schedule Entries</h3>
        {day.entries.map((e, i) => (
          <div className="entry-row" key={i}>
            <input type="time" step="1" value={e.ring_time?.slice(0, 5)} onChange={(ev) => updateEntry(i, 'ring_time', ev.target.value)} />
            <input type="text" placeholder="Event label" value={e.label} onChange={(ev) => updateEntry(i, 'label', ev.target.value)} />
            <input type="number" min="1" max="60" value={e.duration_seconds} onChange={(ev) => updateEntry(i, 'duration_seconds', +ev.target.value)} />
            <div style={{ display: 'flex', gap: '5px' }}>
              {e.id && (
                <button 
                  className="btn btn-danger" 
                  onClick={() => deleteEntryImmediately(e.id, e.label)}
                  title="Delete permanently from database"
                  style={{ fontSize: '12px', padding: '8px 12px' }}
                >
                  🗑️ Delete
                </button>
              )}
              <button 
                className="btn btn-warning" 
                onClick={() => removeEntry(i)}
                title="Remove from current editing (save to apply)"
                style={{ fontSize: '12px', padding: '8px 12px' }}
              >
                ✖️ Remove
              </button>
            </div>
          </div>
        ))}
        <button className="btn btn-success" style={{ marginTop: 10 }} onClick={addEntry}>+ Add Entry</button>
        <div style={{ marginTop: 20 }}>
          <button className="btn btn-primary" onClick={save}>Save Schedule</button>
          <button 
            className="btn btn-danger" 
            onClick={clearAllEntries}
            style={{ marginLeft: '10px', background: '#dc3545' }}
            title="Delete ALL schedule entries from database"
          >
            🗑️ Clear All Entries
          </button>
        </div>
      </div>
    </Layout>
  );
}
