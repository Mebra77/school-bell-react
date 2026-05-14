-- Fix Saturday schedule and add sample entries

-- Enable Saturday (day 5 = Saturday)
UPDATE weekly_schedules SET is_enabled = 1 WHERE day_of_week = 5;

-- Add sample schedule entries for Saturday
-- First find Saturday schedule_id (use LIMIT 1 to avoid duplicate issues)
SET @saturday_id = (SELECT id FROM weekly_schedules WHERE day_of_week = 5 LIMIT 1);

-- Insert sample bell times for Saturday
INSERT IGNORE INTO schedule_entries (schedule_id, ring_time, label, duration_seconds) VALUES
(@saturday_id, '08:00:00', 'Morning Study Start', 5),
(@saturday_id, '10:30:00', 'Break Time', 3),
(@saturday_id, '11:00:00', 'Study Session', 5),
(@saturday_id, '13:00:00', 'Lunch Break', 3),
(@saturday_id, '14:00:00', 'Afternoon Study', 5),
(@saturday_id, '16:30:00', 'Study End', 5);

-- Also add entries for special day "etude time" (id = 19)
INSERT IGNORE INTO schedule_entries (special_day_id, ring_time, label, duration_seconds) VALUES
(19, '08:00:00', 'Etude Start', 5),
(19, '10:30:00', 'Etude Break', 3),
(19, '11:00:00', 'Etude Continue', 5),
(19, '13:00:00', 'Lunch', 3),
(19, '14:00:00', 'Etude Afternoon', 5),
(19, '16:30:00', 'Etude End', 5);
