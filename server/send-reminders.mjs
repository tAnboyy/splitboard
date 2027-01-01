import pg from 'pg';
import { databaseOptions } from './database.mjs';
import { createReminders } from './reminders.mjs';
const pool = new pg.Pool(databaseOptions(process.env));
try {
  for (const key of ['DATABASE_URL', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']) {
    if (!process.env[key]) throw Error(`Missing required setting: ${key}`);
  }
  const reminders = await createReminders(pool);
  if (!reminders.configured) throw Error('Configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT');
  const result = await reminders.tick();
  console.log(JSON.stringify(result));
  if (result.failed) process.exitCode = 1;
} catch {
  console.error('Reminder run failed. Check database connectivity and required database/VAPID secrets.');
  process.exitCode = 1;
} finally { await pool.end(); }
