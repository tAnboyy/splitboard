import webpush from 'web-push';

const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function reminderSlot(now = new Date()) {
  const parts = Object.fromEntries(formatter.formatToParts(now).map(p => [p.type, p.value]));
  const hour = Number(parts.hour);
  // Midnight completes the previous day's final hour. Never replay old reminders.
  if (Number(parts.minute) >= 20 || (hour !== 0 && hour < 10)) return null;
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}`;
}
export function validSubscription(value) {
  try {
    const url = new URL(value.endpoint);
    const host = url.hostname;
    const trusted = host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' || host === 'web.push.apple.com' || host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com');
    return trusted && url.protocol === 'https:' && !url.username && !url.password && !url.port && value.endpoint.length < 4096 && /^[A-Za-z0-9_-]{87}$/.test(value.keys?.p256dh) && /^[A-Za-z0-9_-]{22}$/.test(value.keys?.auth);
  } catch { return false; }
}
export async function createReminders(pool, env = process.env, sender = webpush.sendNotification.bind(webpush)) {
  const configured = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);
  if (configured) webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  await pool.query(`CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT PRIMARY KEY, subscription JSONB NOT NULL, last_slot TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  async function send(subscription, tag) {
    await sender(subscription, JSON.stringify({ title: 'Time to log your hour', body: 'What did you do this past hour? Open Splitboard to log it.', tag }), { TTL: 300, urgency: 'high', timeout: 10000 });
  }
  return {
    configured,
    publicKey: configured ? env.VAPID_PUBLIC_KEY : null,
    async subscribe(subscription) {
      await pool.query('INSERT INTO push_subscriptions (endpoint, subscription) VALUES ($1, $2) ON CONFLICT (endpoint) DO UPDATE SET subscription = $2, updated_at = now()', [subscription.endpoint, JSON.stringify(subscription)]);
    },
    async unsubscribe(endpoint) { await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]); },
    async test(subscription) { await send(subscription, 'splitboard-test'); },
    async tick(now = new Date()) {
      const slot = reminderSlot(now);
      if (!configured || !slot) return { sent: 0, failed: 0 };
      // Atomic claims prevent duplicate sends from concurrent cron runs or restarts.
      const { rows } = await pool.query('UPDATE push_subscriptions SET last_slot = $1 WHERE last_slot IS DISTINCT FROM $1 RETURNING endpoint, subscription', [slot]);
      let sent = 0, failed = 0;
      for (const row of rows) {
        try { await send(row.subscription, `splitboard-${slot}`); sent++; }
        catch (error) {
          failed++;
          if (error.statusCode === 404 || error.statusCode === 410) await this.unsubscribe(row.endpoint);
          else await pool.query('UPDATE push_subscriptions SET last_slot = NULL WHERE endpoint = $1 AND last_slot = $2', [row.endpoint, slot]);
        }
      }
      return { sent, failed };
    }
  };
}
