# Architecture — Scheduled Multi-Channel Notification & Fallback Engine

## 1. Components & Data Flow

| Component | Tech | Role |
|---|---|---|
| Client | React + TS, MUI, TanStack Query, Axios | Schedule form, burst button, dashboard (provider controls, queue metrics, notifications table) |
| API | Express + TS, Zod | Validates payloads, writes SQL, enqueues jobs, exposes metrics/provider toggles. Never waits for delivery. |
| SQL | PostgreSQL + Prisma | Source of truth: `notifications`, `delivery_attempts` |
| Queue | Redis + BullMQ (`delivery` queue) | Holds delayed/waiting/active jobs. Retries: 5 attempts, exponential backoff from 5s |
| Worker | Separate Node process (`npm run dev:worker`) | Pulls jobs, calls mock providers, writes attempts + final status |
| Mock providers | In-worker functions | Mode read from Redis key `provider:{channel}:mode` = `HEALTHY` (~300ms) / `SLOW` (~2500ms) / `FAIL_503` |

Provider mode lives in Redis (not an API variable), so a toggle from the dashboard is seen by the worker on its next job.

## 2. Notification State Machine

| From | To | Trigger |
|---|---|---|
| — | `SCHEDULED` | POST (SQL insert) |
| `SCHEDULED` | `SCHEDULED` | Reschedule (conditional UPDATE + move BullMQ job) |
| `SCHEDULED` | `CANCELLED` | Cancel (`UPDATE ... WHERE status='SCHEDULED'`) |
| `SCHEDULED` | `PROCESSING` | Worker claims (`UPDATE ... WHERE status='SCHEDULED'`) |
| `PROCESSING` | `DELIVERED` | Primary succeeds |
| `PROCESSING` | `RETRYING` | Primary fails, attempts left |
| `RETRYING` | `PROCESSING` | Backoff elapsed |
| `PROCESSING` | `FALLBACK` | Primary exhausted and fallback set |
| `PROCESSING` | `FAILED` | Primary exhausted, no fallback |
| `FALLBACK` | `DELIVERED` | Fallback succeeds |
| `FALLBACK` | `FAILED` | Fallback exhausted |

Each transition out of `PROCESSING`/`FALLBACK` also writes one `delivery_attempts` row (channel, attempt #, status, latency_ms, error).

Rules:
- **Cancel/reschedule only from `SCHEDULED`.** Once a worker has claimed a job, the API returns `409 Conflict`.
- **Worker claims before sending.** If the claim updates 0 rows (because the job was cancelled or already claimed), the worker drops the job without sending.

## 3. Where Partial Failure Can Happen

| # | Failure point | What breaks | Mitigation |
|---|---|---|---|
| 1 | API crashes **after SQL insert, before `queue.add`** | Row stuck in `SCHEDULED`, no job | Reconciler sweep |
| 2 | Worker crashes **after provider success, before SQL `DELIVERED`** | Job stalls → BullMQ retries → possible duplicate | Idempotency key + `SENDING` marker (see 4a) |
| 3 | Provider **slow / 503** | Worker concurrency eaten, retries pile up | Timeouts, backoff, fallback channel, per-channel isolation (see 5a) |
| 4 | Redis restarts **without persistence** | Delayed jobs lost; SQL still says `SCHEDULED` | AOF on + reconciler re-enqueues from SQL |
| 5 | Cancel races the worker | Message sent after user cancelled | Atomic conditional UPDATE |

## 4. Delivery Guarantees & Crash Recovery

The guarantee is **at-least-once delivery, with duplicates kept rare**. Exactly-once is not possible across a provider boundary that we do not control.

### 4a. Worker crashes after the provider delivered, before SQL says `DELIVERED`

BullMQ sees the lock expire, marks the job **stalled**, and runs it again. To avoid a second send:

1. **Write an attempt row before calling the provider.** Insert a `delivery_attempts` row with `status='SENDING'` and `idempotency_key = notificationId:channel`, then call the provider.
2. **Pass the idempotency key to the provider.** Real providers (SendGrid, Twilio, SES via message dedup, etc.) accept one and drop repeat sends.
3. **Check for a leftover `SENDING` row on retry.** If one exists for that key, the worker doesn't resend blindly:
   - it asks the provider for the message status by key or provider message id, if the provider supports that;
   - otherwise it marks the notification `DELIVERED_UNCONFIRMED` for manual review instead of sending again.
4. **Keep the crash window small.** Make the SQL update the very next statement after the provider call returns, and keep `maxStalledCount` low (1) so a flapping worker does not resend repeatedly.

What's left: if the provider has no idempotency support and no status lookup, a crash in that window can still cause one duplicate. That's the cost of at-least-once delivery.

## 5. Production Hardening

### 5a. Provider outages: keep a broken EMAIL provider from blocking SMS

- **One queue per channel** (`delivery-email`, `delivery-sms`), each with its own worker pool and concurrency. A slow EMAIL provider then only uses up EMAIL workers.
- **Hard timeouts** on every provider call (`AbortController`, about 5s). A `SLOW` provider then fails fast instead of holding a worker.
- **Circuit breaker per channel.** After N failures in a window, the breaker opens: call `queue.pause()` on that channel, or send straight to the fallback channel. A probe job closes the breaker once the provider recovers.
- **Rate limiter** per queue (BullMQ `limiter: { max, duration }`) to stay under provider quotas. The "Burst 15" button exercises this.
- **Fallback on a separate queue.** When EMAIL is exhausted, a new job goes onto `delivery-sms`, so the fallback is also isolated from the broken channel.

**Redis settings BullMQ depends on:**

| Setting | Why |
|---|---|
| `maxmemory-policy noeviction` | With any eviction policy, Redis can silently delete job keys under memory pressure. BullMQ warns about this at startup. |
| `appendonly yes`, `appendfsync everysec` | Delayed jobs survive a restart, losing about 1s at most. RDB alone can lose minutes. |
| `removeOnComplete: { age: 3600, count: 1000 }`, `removeOnFail: { age: 7 * 86400 }` | Stops Redis from growing forever. SQL already holds the permanent history, so Redis doesn't need to. |
| Managed Redis with a replica | Failover, so the queue isn't a single point of failure |

### 5b. Observability

**Structured logs** (JSON via pino), keyed by `notificationId`, `jobId`, `channel`, `attempt`:
`notification.created`, `job.enqueued`, `attempt.started`, `attempt.succeeded{latencyMs}`, `attempt.failed{error, latencyMs}`, `fallback.triggered`, `job.stalled`, `notification.cancelled`.

**Metrics** (Prometheus):
- `notifications_total{status}`
- `delivery_attempts_total{channel, result}`
- `provider_latency_ms{channel}` as a histogram (p50/p95/p99)
- `queue_jobs{queue, state}` from `getJobCounts()`
- `fallback_total{from, to}`
- `stalled_jobs_total`
- `oldest_waiting_job_age_seconds`

**Alerts:**
- Provider error rate above 20% for 5 minutes on any channel
- p95 provider latency above 2s
- `waiting` count rising and oldest-waiting age above 60s, meaning workers are down or stuck
- Any `SCHEDULED` row more than 2 minutes past `send_at`, meaning the dual-write was lost and the reconciler isn't catching it
- `failed` count spiking, or the circuit breaker opening
- Redis memory above 80%, or a Redis eviction event

### Intentional shortcuts in this 4-hour build & cleanup plan

| Shortcut | Cleanup |
|---|---|
| Single `delivery` queue for both channels | Split into per-channel queues with their own concurrency (5a) |
| No reconciler or outbox; dual-write can lose a job | Add the reconciler repeatable job, then move to an outbox |
| Mock providers run inside the worker, mode read from Redis on every send | Use real provider SDKs behind an interface, with timeouts and idempotency keys |
| No idempotency key on sends | Add the `SENDING` attempt row and pass the key to the provider (4a) |
| `removeOnFail: false` keeps failed jobs forever | Age-based retention |
| Prisma enum `PENDING/SENT/FAILED/CANCELED` doesn't match the state machine above | Migrate to `SCHEDULED/PROCESSING/RETRYING/FALLBACK/DELIVERED/FAILED/CANCELLED` |
| No auth, permissive CORS, `console.log` logging | Add auth, a CORS allowlist, pino logging, and request IDs |
| Dashboard polls queue metrics every 2s | Fine at this scale; move to SSE or WebSocket if many dashboards are open |
| No tests | Integration tests for cancel-vs-claim races and for fallback paths, against real Postgres and Redis (Testcontainers) |
