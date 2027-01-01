if (!process.env.REMINDER_RUN_TOKEN) {
  console.error('REMINDER_RUN_TOKEN is not configured.');
  process.exit(1);
}
const target = new URL('/api/reminders/run', process.env.SPLITBOARD_URL);
if (target.protocol !== 'https:') throw Error('Splitboard must use HTTPS');
let ok = false;
for (let attempt = 0; attempt < 3; attempt++) {
  try {
    const response = await fetch(target, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(75000),
      headers: { Authorization: `Bearer ${process.env.REMINDER_RUN_TOKEN}` }
    });
    if (response.ok) {
      const { sent, failed } = await response.json();
      console.log(JSON.stringify({ sent, failed }));
      ok = true; break;
    }
    console.error(`Reminder endpoint returned HTTP ${response.status}.`);
    if (response.status === 401 || response.status === 403) break;
  } catch { console.error('Reminder endpoint is temporarily unavailable.'); }
}
if (!ok) process.exitCode = 1;
