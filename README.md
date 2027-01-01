# Splitboard

Shared stopwatches with live day/week totals, lap notes, and saved sessions. **Reset all** preserves a frozen copy of every stopwatch, including laps and notes, then stops and zeros the active stopwatches. Expand rows under Saved sessions to read the notes. No automatic midnight reset.

## Run

Use Node.js 22 or newer and PostgreSQL. Set `DATABASE_URL` and a random `APP_ACCESS_CODE` of at least 24 characters in the environment. Copy `.env.example` for reference (the server reads environment variables, not `.env` automatically).

```
npm ci
npm test
npm start
```

Open http://localhost:3000 and enter the access code. Use the same code on your phone. The server stores all session data in PostgreSQL, so it survives web-service restarts and deployments. Dates use America/New_York; weeks start Monday.

An optional `INITIAL_SESSION_STATE` environment variable imports an existing session JSON into an empty database only. Never commit session data or credentials. The `/health` endpoint checks database readiness.

## Render

Deploy the Node server with `npm ci` as the build command and `npm start` as the start command. Configure `DATABASE_URL` with the database's internal connection string, and set `APP_ACCESS_CODE` as a secret environment variable. Use `/health` for the health check. The public URL requires the access code before showing stopwatch data.

Free Render Postgres expires after 30 days. Use a paid database for ongoing storage. A free web service can spin down on idle; stopwatch elapsed time still derives from persisted timestamps when it wakes.

The original Cloudflare Sites build remains available through `npm run build:sites`; the Node/Render deployment does not depend on it.

The default Render Blueprint uses an external PostgreSQL database (for example, Railway). Set `DATABASE_URL` to its **public/TCP-proxy** URL because Render cannot access Railway's private hostname. Keep the connection URL in Render environment variables and, if using Actions reminders, an encrypted GitHub Actions repository secret. Never commit it. `deploy/render-persistent.yaml` is an optional alternative that provisions paid Render Postgres.


## Hourly push reminders

The Node/PostgreSQL deployment supports opt-in Web Push on each device, daily at 10 AM, 11 AM, noon, and each hour through midnight in America/New_York (15 reminders; DST follows Eastern time). Subscriptions persist in a separate `push_subscriptions` table; stopwatch data is unchanged.

Generate VAPID keys once (`npx web-push generate-vapid-keys --json`). Store VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (your public HTTPS site URL or contact mailto URL) as secrets on both the web service and scheduler. Keep keys stable across deploys. Do not commit private keys or subscription details.

The reminder scheduler is `.github/workflows/hourly-reminders.yml`. It calls the authenticated `/api/reminders/run` endpoint at `0 0,10-23 * * *` in `America/New_York`, including midnight and DST automatically. GitHub wakes the Render web service if needed; Splitboard reads its database and sends push messages. No database credentials are copied to GitHub and no Render cron service is provisioned.

Generate a dedicated random `REMINDER_RUN_TOKEN` (at least 32 random bytes). Store the same value as a Render environment variable and an encrypted GitHub Actions repository secret under Settings → Secrets and variables → Actions. Keep this token separate from the app access code. The workflow uses `scripts/trigger-reminders.mjs`, with bounded retries for cold starts and delivery failures. The Node web service needs the persistent VAPID settings described above. Do not rotate VAPID keys after devices subscribe unless you plan to re-enable those devices.

The workflow must be on the repository's default branch and Actions enabled. Use **Actions → Hourly log reminders → Run workflow** to exercise the current slot; it deliberately sends nothing outside the allowed hours or after minute 19. Use the in-app test button to test a device at other times. Do not pass arbitrary past timestamps to replay missed hours.

GitHub schedules are best effort: jobs can be delayed or dropped, especially at the start of the hour. The sender accepts starts through minute 19; later jobs are skipped rather than replaying old reminders. A run starts immediately when GitHub schedules it; there is no always-running process. Public-repository schedules may be disabled after 60 days without repository activity. Check the Actions run history periodically. See https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule.

Standard hosted runners are free for public repositories; private repositories use the owner's included compute allowance and can incur overage charges. This workflow schedules 15 runs/day (450–465/month), plus manual runs. Confirm the account's allowance and spending limit before enabling if the repository is private. See https://docs.github.com/en/billing/concepts/product-billing/github-actions.

Concurrent runs claim each device/hour atomically. Transient failures release the claim for a retry within that window; the runner exits nonzero so monitoring can alert. A crash after claim can miss that hour rather than duplicate it. Expired subscriptions are removed. Push delivery itself remains best effort with a five-minute TTL after sending. No production delivery has been verified yet.

On each device, sign in, select Enable on this device, and allow notifications. On iOS/iPadOS 16.4+, first add the site to the Home Screen and open that installed web app. Desktop delivery with the tab closed depends on browser background support and OS permissions; it cannot wake a powered-off computer. Use Send test reminder, close Splitboard, and confirm receipt separately on phone and desktop. Disable affects only the current device.

Manual validation before production enablement:
1. Configure persistent keys and the Actions reminder token; enable the workflow on the default branch and confirm its logs and database connectivity.
2. Enable on phone and desktop. Send a test to each with the site closed; expect a notification opening Splitboard.
3. Confirm scheduled delivery at 10 AM and midnight Eastern, none at 1–9 AM, and stable local hours across DST.
4. Disable one device; expect the other device to continue. Revoke permission/expire a subscription; expect no repeated failed sends for expired endpoints.
5. Restart the service and scheduler; subscriptions persist and rerunning a completed slot does not duplicate notifications.

Live scheduler provisioning and physical-device delivery remain NOT RUN until explicitly verified. The static Sites build has no Web Push backend; deploy this feature using the Node server.
