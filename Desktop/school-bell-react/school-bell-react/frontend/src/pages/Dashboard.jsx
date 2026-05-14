import { useEffect, useState } from 'react';
import Layout from '../components/Layout.jsx';
import { api } from '../lib/api.js';
import { useAuth } from '../AuthContext.jsx';

// Function to get current time in Kigali timezone (UTC+2)
const getKigaliTime = () => {
  const now = new Date();
  // Kigali is UTC+2, so we add 2 hours to UTC time
  const utcTime = now.getTime() + (now.getTimezoneOffset() * 60000);
  return new Date(utcTime + (2 * 3600000));
};

export default function Dashboard() {
  const { user } = useAuth();
  const [today, setToday] = useState(null);
  const [esp32, setEsp32] = useState({ status: 'checking' });
  const [now, setNow] = useState(new Date());
  const [weeklySchedules, setWeeklySchedules] = useState([]);
  const [dbOverview, setDbOverview] = useState(null);
  const [dbOverviewError, setDbOverviewError] = useState('');
  const [currentDayIndex, setCurrentDayIndex] = useState(() => {
    const today = getKigaliTime();
    return (today.getDay() + 6) % 7; // Start with today's day
  });
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const [ringMsg, setRingMsg] = useState('');
  const [ringing, setRinging] = useState(false);
  const [currentDate, setCurrentDate] = useState(new Date().toDateString());
  const [activelyRinging, setActivelyRinging] = useState(false);
  const [ringingBell, setRingingBell] = useState(null);

  useEffect(() => {
    const t = setInterval(() => {
      const kigaliTime = getKigaliTime();
      setNow(kigaliTime);
      
      // Check if day has changed and reset schedule if needed (using Kigali time)
      const newDate = kigaliTime.toDateString();
      if (newDate !== currentDate) {
        setCurrentDate(newDate);
        // Move to next day automatically
        const nextDayIndex = (currentDayIndex + 1) % 7;
        setCurrentDayIndex(nextDayIndex);
        // Force schedule refresh for new day
        window.dispatchEvent(new CustomEvent('scheduleUpdated'));
      }
    }, 1000);
    return () => clearInterval(t);
  }, [currentDate, currentDayIndex]);

  useEffect(() => {
    const loadSchedule = () => {
      // Add timestamp to prevent caching - use new endpoint with ring status
      const timestamp = Date.now();
      api(`/api/schedule/today-with-rings?t=${timestamp}`)
        .then(data => {
          setToday(data);
          
          // Check if any bell is actively ringing (using Kigali time)
          const currentTime = getKigaliTime();
          const ringingEntry = data.entries?.find(entry => {
            const [h, m, s] = entry.ring_time.split(':');
            const ringStart = new Date(); 
            ringStart.setHours(+h, +m, +s || 0, 0);
            const ringEnd = new Date(ringStart.getTime() + entry.duration_seconds * 1000);
            return currentTime >= ringStart && currentTime <= ringEnd;
          });
          
          setActivelyRinging(!!ringingEntry);
          setRingingBell(ringingEntry);
        })
        .catch(() => setToday({ entries: [], day_name: '', date: '' }));
    };

    const loadWeeklySchedules = () => {
      api('/api/schedule')
        .then(data => {
          setWeeklySchedules(data);
        })
        .catch(() => setWeeklySchedules([]));
    };

    const loadDbOverview = () => {
      api('/api/dashboard/overview')
        .then(data => {
          setDbOverview(data);
          setDbOverviewError('');
        })
        .catch((e) => {
          setDbOverview(null);
          setDbOverviewError(e.message);
        });
    };
    
    loadSchedule(); // Initial load
    loadWeeklySchedules(); // Load weekly schedules
    loadDbOverview(); // Load everything stored in the database
    const check = () => api('/api/check-status').then(setEsp32).catch(() => setEsp32({ status: 'offline' }));
    check();
    
    // Check ESP32 status every 30 seconds
    const esp32Interval = setInterval(check, 30000);
    
    // Refresh schedule data every 3 seconds for more immediate updates
    const scheduleInterval = setInterval(loadSchedule, 3000);
    
    // Listen for custom event when schedule is updated
    const handleScheduleUpdate = () => {
      loadSchedule(); // Immediate refresh when schedule changes
      loadWeeklySchedules();
      loadDbOverview();
    };
    
    window.addEventListener('scheduleUpdated', handleScheduleUpdate);
    
    return () => {
      clearInterval(esp32Interval);
      clearInterval(scheduleInterval);
      window.removeEventListener('scheduleUpdated', handleScheduleUpdate);
    };
  }, []);

  const ringNow = async () => {
    setRinging(true); setRingMsg('');
    try { await api('/api/ring-now', { method: 'POST' }); setRingMsg('✓ Bell ringing requested!'); }
    catch (e) { setRingMsg('✗ ' + e.message); }
    finally { setRinging(false); setTimeout(() => setRingMsg(''), 3000); }
  };

  
  
  const fmtTime = (t) => { const [h, m] = t.split(':'); const d = new Date(); d.setHours(+h, +m); return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
  const isPast = (t) => { const [h, m] = t.split(':'); const d = new Date(); d.setHours(+h, +m, 0); return d < now; };
  const getScheduleStatus = (ringTime, duration, hasRung) => {
    const [h, m, s] = ringTime.split(':');
    const ringStart = new Date(); ringStart.setHours(+h, +m, +s || 0, 0);
    const ringEnd = new Date(ringStart.getTime() + duration * 1000);
    
    // Check if bell is currently ringing (outgoing status) - using Kigali time
    if (now >= ringStart && now <= ringEnd) {
      return { status: 'outgoing', text: '🔔 Outgoing', class: 'status-outgoing' };
    } 
    // Check if bell has actually rung today (not just time passed)
    else if (hasRung) {
      return { status: 'done', text: '✅ Done', class: 'status-done' };
    }
    // Check if bell is upcoming today - using Kigali time
    else if (now < ringStart) {
      const diffMs = ringStart - now;
      const diffMins = Math.floor(diffMs / 60000);
      const diffSecs = Math.floor((diffMs % 60000) / 1000);
      
      // If it's within the next hour, show as "outgoing" (about to ring)
      if (diffMs < 3600000) { // Less than 1 hour
        return { status: 'outgoing', text: `🔔 Outgoing in ${diffMins}m ${diffSecs}s`, class: 'status-outgoing' };
      } else {
        return { status: 'upcoming', text: `⏰ Upcoming in ${diffMins}m ${diffSecs}s`, class: 'status-upcoming' };
      }
    } 
    // Time passed but bell hasn't rung yet (should ring but hasn't)
    else {
      return { status: 'pending', text: '⏳ Pending', class: 'status-pending' };
    }
  };

  return (
    <Layout>
      <div className="dashboard-screen">
      {/* Visual Bell Ringing Alert */}
      {activelyRinging && ringingBell && (
        <div className="bell-ringing-alert">
          <div className="bell-icon">🔔</div>
          <div>
            <div style={{ fontSize: 16, marginBottom: 5 }}>BELL IS RINGING NOW!</div>
            <div style={{ fontSize: 12, opacity: 0.9 }}>
              {ringingBell.label} - {ringingBell.ring_time.slice(0, 5)}
            </div>
            <div style={{ fontSize: 11, opacity: 0.8, marginTop: 3 }}>
              Duration: {ringingBell.duration_seconds} seconds
            </div>
          </div>
        </div>
      )}

      <div className={`card green dashboard-hero ${activelyRinging ? 'bell-vibrating' : ''}`}>
        <div style={{ fontSize: 24, fontWeight: 'bold', marginBottom: 8 }}>🕐 {now.toLocaleTimeString()}</div>
        <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>📍 Kigali, Rwanda Time (UTC+2)</div>
        <h2>Welcome, {user?.username}!</h2>
        <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={ringNow} disabled={ringing}>
          🔔 {ringing ? 'Ringing…' : 'Ring Bell Now'}
        </button>
        {ringMsg && <div style={{ marginTop: 10 }}>{ringMsg}</div>}
        {activelyRinging && (
          <div style={{ marginTop: 10, color: '#ffc107', fontWeight: 'bold' }}>
            🔔 Bell Actively Ringing!
          </div>
        )}
      </div>

      <div className="card orange today-card">
        <h3>Today's Schedule — {today?.day_name} {today?.date}
          {today?.special && (
            <span className="badge">
              Special: {today.special.label}
              {today.special.usingWeekly && <span> (Using Weekly Schedule)</span>}
            </span>
          )}
        </h3>
        
        {/* Upcoming Bells Alert */}
        {today?.entries?.length > 0 && (() => {
          const upcomingBells = today.entries.filter(entry => {
            const [h, m, s] = entry.ring_time.split(':');
            const ringTime = new Date();
            ringTime.setHours(+h, +m, +s || 0, 0);
            return ringTime > now && ringTime <= new Date(now.getTime() + 3600000); // Next hour
          });
          
          if (upcomingBells.length > 0) {
            const nextBell = upcomingBells[0];
            const [h, m, s] = nextBell.ring_time.split(':');
            const ringTime = new Date();
            ringTime.setHours(+h, +m, +s || 0, 0);
            const diffMs = ringTime - now;
            const diffMins = Math.floor(diffMs / 60000);
            const diffSecs = Math.floor((diffMs % 60000) / 1000);
            
            return (
              <div style={{ 
                background: 'rgba(255, 193, 7, 0.1)', 
                border: '1px solid #ffc107', 
                borderRadius: '8px', 
                padding: '12px', 
                marginBottom: '15px',
                textAlign: 'center'
              }}>
                <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#856404' }}>
                  ⏰ NEXT BELL IN {diffMins}m {diffSecs}s (Kigali Time)
                </div>
                <div style={{ fontSize: '12px', color: '#856404', marginTop: '4px' }}>
                  {nextBell.label} - {nextBell.ring_time.slice(0, 5)}
                </div>
              </div>
            );
          }
          return null;
        })()}
        {today?.entries?.length ? (
          <div>
            <div style={{ 
              background: '#e3f2fd', 
              padding: '10px', 
              borderRadius: '6px', 
              marginBottom: '15px',
              textAlign: 'center',
              fontSize: '14px',
              fontWeight: 'bold',
              color: '#1565c0'
            }}>
              📅 Showing schedule for: {today?.day_name} ({today?.date})
            </div>
            <table className="table">
              <thead><tr><th>Time</th><th>Event</th><th>Duration</th><th>Status</th></tr></thead>
              <tbody>
                {today.entries.map((e, i) => {
                  const status = getScheduleStatus(e.ring_time, e.duration_seconds, e.hasRung);
                  const isActivelyRinging = status.status === 'outgoing' && 
                    (() => {
                      const [h, m, s] = e.ring_time.split(':');
                      const ringStart = new Date(); 
                      ringStart.setHours(+h, +m, +s || 0, 0);
                      const ringEnd = new Date(ringStart.getTime() + e.duration_seconds * 1000);
                      const currentTime = getKigaliTime();
                      return currentTime >= ringStart && currentTime <= ringEnd;
                    })();
                  
                  return (
                    <tr key={i} className={
                      isActivelyRinging ? 'bell-vibrating' :
                      status.status === 'ringing' ? 'ringing-row' : 
                      status.status === 'outgoing' ? 'outgoing-row' : 
                      status.status === 'pending' ? 'pending-row' : ''
                    }>
                      <td>
                        <strong>{fmtTime(e.ring_time)}</strong>
                        <div style={{ fontSize: '10px', color: '#666', marginTop: '2px' }}>
                          {today?.day_name?.slice(0, 3).toUpperCase()}
                        </div>
                      </td>
                      <td>
                        {e.label}
                        <div style={{ fontSize: '10px', color: '#666', marginTop: '2px' }}>
                          📅 {today?.day_name}
                        </div>
                      </td>
                      <td>{e.duration_seconds} seconds</td>
                      <td><span className={`status-badge ${status.class}`}>{status.text}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: 20 }}>
            <div style={{ fontSize: '14px', color: '#666', marginBottom: '10px' }}>
              📅 {today?.day_name} ({today?.date})
            </div>
            <p>No bells scheduled for today.</p>
          </div>
        )}
      </div>

      <div className="card orange system-card">
        <h3>System Status</h3>
        <p style={{ margin: '10px 0' }}><strong>ESP32 Device:</strong>{' '}
          {esp32.status === 'online' ? <span className="online">✓ Online</span> : <span className="offline">0 {esp32.status === 'checking' ? 'Checking…' : 'Offline'}</span>}
        </p>
        <p style={{ margin: '10px 0' }}><strong>Last seen:</strong> {esp32.last_seen || '—'}</p>
        <p style={{ margin: '10px 0' }}><strong>Bells today:</strong> {today?.entries?.length || 0}</p>
      </div>

      <div className="card database-dashboard db-card">
        <h3>Database Dashboard</h3>
        {dbOverviewError && <div className="alert error">{dbOverviewError}</div>}
        {!dbOverview && !dbOverviewError && <p>Loading database records...</p>}
        {dbOverview && (
          <>
            <div className="db-summary-grid">
              <div><strong>Database</strong><span>{dbOverview.database?.name}</span></div>
              <div><strong>Weekly Bells</strong><span>{dbOverview.counts?.weekly_entries || 0}</span></div>
              <div><strong>Special Days</strong><span>{dbOverview.counts?.special_days || 0}</span></div>
              <div><strong>Special Bells</strong><span>{dbOverview.counts?.special_entries || 0}</span></div>
              <div><strong>Recent Rings</strong><span>{dbOverview.counts?.recent_rings || 0}</span></div>
              <div><strong>Users</strong><span>{dbOverview.counts?.users || 0}</span></div>
            </div>

            <h4 style={{ margin: '18px 0 10px' }}>Special Days From Database</h4>
            {dbOverview.special?.length ? (
              <div className="db-list">
                {dbOverview.special.map((day) => (
                  <div className="db-list-row" key={day.id}>
                    <div>
                      <strong>{day.calendar_date}</strong>
                      {day.end_date && day.end_date !== day.calendar_date && <span> to {day.end_date}</span>}
                      <div className="db-muted">{day.label}</div>
                    </div>
                    <span className={day.enabled ? 'db-pill active' : 'db-pill inactive'}>
                      {day.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    <span>{day.entries.length} bell(s)</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="db-empty">No special days saved yet.</div>
            )}

            <h4 style={{ margin: '18px 0 10px' }}>Recent Bell Ring History</h4>
            {dbOverview.recent_rings?.length ? (
              <table className="db-table">
                <thead><tr><th>Date</th><th>Time</th><th>Bell</th><th>Recorded</th></tr></thead>
                <tbody>
                  {dbOverview.recent_rings.map((ring) => (
                    <tr key={ring.id}>
                      <td>{ring.ring_date}</td>
                      <td>{ring.ring_time}</td>
                      <td>{ring.label || `Entry #${ring.schedule_entry_id}`}</td>
                      <td>{ring.created_at || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="db-empty">No bell ring history recorded yet.</div>
            )}
          </>
        )}
      </div>

      <div className="card orange weekly-card">
        <h3>
          {currentDayIndex === (getKigaliTime().getDay() + 6) % 7 ? '📅 Today\'s Schedule' : `📅 ${DAYS[currentDayIndex]} Schedule`}
          {currentDayIndex !== (getKigaliTime().getDay() + 6) % 7 && (
            <button 
              className="btn btn-primary"
              onClick={() => setCurrentDayIndex((getKigaliTime().getDay() + 6) % 7)}
              style={{ fontSize: '12px', padding: '4px 8px', marginLeft: '10px' }}
            >
              Back to Today
            </button>
          )}
        </h3>
        
        <div className="schedule-day-nav" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', background: '#f8f9fa', padding: '10px', borderRadius: '6px' }}>
          <button 
            className="btn btn-secondary"
            onClick={() => setCurrentDayIndex((prev) => (prev - 1 + 7) % 7)}
            style={{ fontSize: '12px', padding: '6px 12px' }}
          >
            ← {DAYS[(currentDayIndex - 1 + 7) % 7]}
          </button>
          
          <span style={{ 
            background: currentDayIndex === (getKigaliTime().getDay() + 6) % 7 ? '#28a745' : '#007bff', 
            color: 'white', 
            padding: '8px 16px', 
            borderRadius: '6px', 
            fontSize: '16px',
            fontWeight: 'bold'
          }}>
            {DAYS[currentDayIndex]} {currentDayIndex === (getKigaliTime().getDay() + 6) % 7 && '(Today)'}
          </span>
          
          <button 
            className="btn btn-secondary"
            onClick={() => setCurrentDayIndex((prev) => (prev + 1) % 7)}
            style={{ fontSize: '12px', padding: '6px 12px' }}
          >
            {DAYS[(currentDayIndex + 1) % 7]} →
          </button>
        </div>
        
        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '15px' }}>
          {weeklySchedules.filter((_, index) => index === currentDayIndex).map(schedule => (
            <div key={schedule.day} style={{ 
              border: schedule.enabled ? '2px solid #28a745' : '1px solid #ddd',
              borderRadius: '8px', 
              padding: '20px',
              background: schedule.enabled ? '#f8fff8' : 'white'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                <h4 style={{ margin: 0, color: '#333', fontSize: '18px' }}>{schedule.day_name}</h4>
                <span style={{ 
                  background: schedule.enabled ? '#28a745' : '#dc3545', 
                  color: 'white', 
                  padding: '6px 12px', 
                  borderRadius: '4px', 
                  fontSize: '12px',
                  fontWeight: 'bold'
                }}>
                  {schedule.enabled ? 'Active' : 'Inactive'}
                </span>
              </div>
              
              <div style={{ fontSize: '14px', color: '#666', marginBottom: '15px' }}>
                Total Bells: <strong>{schedule.entries.length}</strong>
              </div>
              
                            
              {schedule.entries.length > 0 ? (
                <div style={{ fontSize: '13px', color: '#333' }}>
                  <div style={{ fontWeight: 'bold', marginBottom: '10px', fontSize: '15px' }}>
                    🔔 Schedule Times for {schedule.day_name}:
                  </div>
                  {schedule.entries.map((entry, index) => (
                    <div key={index} className="schedule-entry-item" style={{ 
                      padding: '12px', 
                      marginBottom: '8px',
                      border: '1px solid #e9ecef',
                      borderRadius: '8px',
                      background: '#f8f9fa',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '14px',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.1)'
                    }}>
                      <div className="schedule-entry-main" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{ 
                          background: '#007bff', 
                          color: 'white', 
                          padding: '4px 8px', 
                          borderRadius: '4px', 
                          fontSize: '12px',
                          fontWeight: 'bold',
                          minWidth: '50px',
                          textAlign: 'center'
                        }}>
                          {entry.ring_time.slice(0, 5)}
                        </div>
                        <div>
                          <div style={{ fontWeight: 'bold', color: '#333' }}>{entry.label}</div>
                          <div style={{ fontSize: '11px', color: '#666', marginTop: '2px' }}>
                            📅 {schedule.day_name} • ⏰ {entry.duration_seconds}s duration
                          </div>
                        </div>
                      </div>
                      <div style={{ 
                        background: '#28a745', 
                        color: 'white', 
                        padding: '4px 8px', 
                        borderRadius: '12px', 
                        fontSize: '10px',
                        fontWeight: 'bold'
                      }}>
                        {schedule.day_name.slice(0, 3).toUpperCase()}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: '13px', color: '#999', textAlign: 'center', padding: '20px' }}>
                  No bells scheduled for {schedule.day_name}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      </div>
    </Layout>
  );
}
