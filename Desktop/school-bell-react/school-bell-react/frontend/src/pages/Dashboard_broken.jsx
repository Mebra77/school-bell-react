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
  const [currentDayIndex, setCurrentDayIndex] = useState(() => {
    const today = getKigaliTime();
    return (today.getDay() + 6) % 7; // Start with today's day
  });
  const [scheduleTemplates, setScheduleTemplates] = useState([
    { id: 1, name: '1 Hour Schedule', type: 'hourly', duration: 1, entries: [] },
    { id: 2, name: '7 Hour Schedule', type: 'daily', duration: 7, entries: [] }
  ]);
  const [selectedTemplate, setSelectedTemplate] = useState(null);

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
    
    loadSchedule(); // Initial load
    loadWeeklySchedules(); // Load weekly schedules
    const check = () => api('/api/check-status').then(setEsp32).catch(() => setEsp32({ status: 'offline' }));
    check();
    
    // Check ESP32 status every 30 seconds
    const esp32Interval = setInterval(check, 30000);
    
    // Refresh schedule data every 3 seconds for more immediate updates
    const scheduleInterval = setInterval(loadSchedule, 3000);
    
    // Listen for custom event when schedule is updated
    const handleScheduleUpdate = () => {
      loadSchedule(); // Immediate refresh when schedule changes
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

  const createScheduleTemplate = async (templateId) => {
    const template = scheduleTemplates.find(t => t.id === templateId);
    if (!template) return;
    
    try {
      const currentTime = getKigaliTime();
      const startTime = new Date(currentTime);
      startTime.setHours(8, 0, 0, 0); // Start at 8:00 AM
      
      const entries = [];
      const interval = template.type === 'hourly' ? 1 : 7; // 1 hour or 7 hours
      
      for (let i = 0; i < 24; i += interval) {
        const ringTime = new Date(startTime);
        ringTime.setHours(8 + i);
        
        entries.push({
          ring_time: ringTime.toTimeString().slice(0, 8),
          label: template.type === 'hourly' ? `Hour ${Math.floor(i/interval) + 1} Bell` : `Period ${Math.floor(i/interval) + 1}`,
          duration_seconds: 5
        });
      }
      
      // Create schedules for all days of the week
      for (let day = 0; day < 7; day++) {
        await api(`/api/schedule/${day}`, {
          method: 'PUT',
          body: JSON.stringify({
            is_enabled: true,
            entries: entries
          })
        });
      }
      
      // Update template entries
      const updatedTemplates = scheduleTemplates.map(t => 
        t.id === templateId ? { ...t, entries } : t
      );
      setScheduleTemplates(updatedTemplates);
      
      // Refresh weekly schedules
      loadWeeklySchedules();
      
    } catch (e) {
      console.error('Error creating schedule:', e);
    }
  };

  const createDaySchedule = async (dayIndex) => {
    try {
      const entries = [
        { ring_time: '08:00:00', label: 'Morning Bell', duration_seconds: 5 },
        { ring_time: '12:00:00', label: 'Lunch Bell', duration_seconds: 5 },
        { ring_time: '16:00:00', label: 'Afternoon Bell', duration_seconds: 5 }
      ];
      
      await api(`/api/schedule/${dayIndex}`, {
        method: 'PUT',
        body: JSON.stringify({
          is_enabled: true,
          entries: entries
        })
      });
      
      // Refresh weekly schedules
      window.dispatchEvent(new CustomEvent('scheduleUpdated'));
      
    } catch (e) {
      console.error('Error creating day schedule:', e);
    }
  };

  const deleteScheduleTemplate = async (templateId) => {
    try {
      // Delete all schedules for all days
      for (let day = 0; day < 7; day++) {
        await api(`/api/schedule/${day}`, { method: 'DELETE' });
      }
      
      // Clear template entries
      const updatedTemplates = scheduleTemplates.map(t => 
        t.id === templateId ? { ...t, entries: [] } : t
      );
      setScheduleTemplates(updatedTemplates);
      
      // Refresh weekly schedules
      window.dispatchEvent(new CustomEvent('scheduleUpdated'));
      
    } catch (e) {
      console.error('Error deleting schedule:', e);
    }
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

      <div className={`card green ${activelyRinging ? 'bell-vibrating' : ''}`}>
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

      <div className="card orange">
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
                    <td><strong>{fmtTime(e.ring_time)}</strong></td>
                    <td>{e.label}</td>
                    <td>{e.duration_seconds} seconds</td>
                    <td><span className={`status-badge ${status.class}`}>{status.text}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p style={{ textAlign: 'center', padding: 20 }}>No bells scheduled for today.</p>
        )}
      </div>

      <div className="card orange">
        <h3>System Status</h3>
        <p style={{ margin: '10px 0' }}><strong>ESP32 Device:</strong>{' '}
          {esp32.status === 'online' ? <span className="online">✓ Online</span> : <span className="offline">0 {esp32.status === 'checking' ? 'Checking…' : 'Offline'}</span>}
        </p>
        <p style={{ margin: '10px 0' }}><strong>Last seen:</strong> {esp32.last_seen || '—'}</p>
        <p style={{ margin: '10px 0' }}><strong>Bells today:</strong> {today?.entries?.length || 0}</p>
      </div>

      <div className="card orange">
        <h3>Current Day Schedule - {DAYS[currentDayIndex]}</h3>
        
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
          <button 
            className="btn btn-primary"
            onClick={() => setCurrentDayIndex((prev) => (prev - 1 + 7) % 7)}
            style={{ fontSize: '12px', padding: '6px 12px' }}
          >
            ← Previous Day
          </button>
          
          <span style={{ 
            background: '#007bff', 
            color: 'white', 
            padding: '6px 12px', 
            borderRadius: '4px', 
            fontSize: '14px',
            fontWeight: 'bold'
          }}>
            Day {currentDayIndex + 1}
          </span>
          
          <button 
            className="btn btn-primary"
            onClick={() => setCurrentDayIndex((prev) => (prev + 1) % 7)}
            style={{ fontSize: '12px', padding: '6px 12px' }}
          >
            Next Day →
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
                  <div style={{ fontWeight: 'bold', marginBottom: '10px', fontSize: '15px' }}>🔔 Schedule Times:</div>
                  {schedule.entries.map((entry, index) => (
                    <div key={index} style={{ 
                      padding: '8px 0', 
                      borderBottom: '1px solid #eee',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '14px'
                    }}>
                      <span style={{ fontWeight: 'bold', color: '#007bff' }}>{entry.ring_time.slice(0, 5)}</span>
                      <span>{entry.label}</span>
                      <span style={{ color: '#666', fontSize: '12px' }}>{entry.duration_seconds}s</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: '13px', color: '#999', textAlign: 'center', padding: '20px' }}>
                  No bells scheduled for this day
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
        
        <div className="card orange">
        <h3>Weekly Schedule Table</h3>
        <div style={{ overflowX: 'auto', marginBottom: '20px' }}>
          <table className="table" style={{ fontSize: '14px' }}>
            <thead>
              <tr>
                <th>Day</th>
                <th>Status</th>
                <th>Bells</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {weeklySchedules.map((schedule, index) => (
                <tr key={index}>
                  <td style={{ fontWeight: 'bold' }}>{schedule.day_name}</td>
                  <td>
                    <span style={{ 
                      background: schedule.enabled ? '#28a745' : '#dc3545', 
                      color: 'white', 
                      padding: '2px 6px', 
                      borderRadius: '4px', 
                      fontSize: '11px'
                    }}>
                      {schedule.enabled ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>{schedule.entries.length} bells</td>
                  <td>
                    <button 
                      className="btn btn-primary"
                      onClick={() => createDaySchedule(index)}
                      style={{ fontSize: '11px', padding: '4px 8px' }}
                    >
                      {schedule.entries.length > 0 ? 'Update' : 'Add'} Schedule
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

          </Layout>
  );
}
