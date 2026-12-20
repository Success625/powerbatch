# AI extraction quota and budget safeguards

PowerBatch's AI order extraction is the only feature that spends provider credits. This post-hackathon release adds a shared, atomic quota while keeping the public demo ungated and leaving every deterministic feature unlimited.

## Limits

| Limit | Default | Configuration | Scope |
|---|---:|---|---|
| Visitor extraction limit | **3 requests** | `AI_RATE_LIMIT_MAX` | Rolling window per hashed visitor/IP |
| Visitor rolling window | **3600 seconds** | `AI_RATE_LIMIT_WINDOW_SECONDS` | Sliding window per visitor |
| Shared daily quota | **30 requests** | `AI_DAILY_REQUEST_CAP` | All visitors, per West Africa Time (UTC+1) calendar day |

Only successful quota consumption right before an OpenAI request counts. Invalid requests, missing server API key, optional emergency access-code failures, and requests blocked by either limit do not call the model. A blocked visitor does not consume the shared daily quota, and a globally blocked request does not consume the visitor's hourly allowance.

## Atomic distributed enforcement

- Storage: **Upstash for Redis** connected through the Vercel Marketplace **Free** plan (no credit card; limits apply). Credentials are injected as Vercel environment variables (`KV_REST_API_URL` / `KV_REST_API_TOKEN`; direct Upstash deployments may use `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`).
- No new npm dependency: the server calls the Upstash REST API with the built-in `fetch` and executes one Lua script via `EVAL` per extraction.
- Keys:
  - `pb:ai:v1:visitor:<hmac>` — sorted set of accepted request IDs scored by epoch milliseconds; expires after the rolling window.
  - `pb:ai:v1:global:<YYYY-MM-DD>` — integer counter for the current WAT calendar day; expires at the next WAT midnight.
- In one atomic Redis step, the script prunes expired visitor hits, checks the visitor limit, checks the shared daily quota, and only if both allow: adds the visitor hit, refreshes its expiry, increments the daily counter and sets its expiry. Concurrent serverless instances cannot over-admit.
- Production requires this store. If it is missing, times out (3 second client timeout) or returns an error, **AI extraction fails closed** with HTTP `503 quota_unavailable` and manual-entry guidance. The provider is never called without a completed quota check. The rest of PowerBatch (manual entry, scheduling, negotiation, contingency, offline PWA) runs client-side and is unaffected.
- Local non-production development without Redis uses an in-process store with the same rules; it is never used in production and is not distributed.

## Trusted visitor identity and privacy

- On Vercel, the handler trusts only platform-controlled request headers, preferring `x-vercel-forwarded-for` (then `x-forwarded-for` / `x-real-ip`). Vercel overwrites these at the edge; caller-supplied values are not forwarded. Invalid or missing platform values share one `unknown` bucket rather than bypassing quota.
- Off Vercel, all forwarding headers are ignored by default (requests share one local bucket). Self-hosted deployments behind a trusted reverse proxy that overwrites `X-Forwarded-For` may opt in with `AI_TRUST_PROXY_HEADERS=1`.
- The raw IP is never stored or logged. The quota database stores only an HMAC-SHA256 derived key (`AI_QUOTA_HASH_SALT` secret recommended; fixed fallback salt for local development). No customer messages, order text, headers, API keys or raw IPs are written to Redis or logs.
- Shared NAT/proxy IPs share a visitor allowance; that is an accepted limitation of IP-based visitor accounting.

## User feedback and optional emergency gate

- When blocked, `/api/extract-orders` returns HTTP `429` with `Retry-After`, `error: "rate_limited"`, `scope` (`visitor` or `global`), `retryAfterSeconds` and `retryAt`, plus a natural message stating the applicable limit, the WAT retry time, and that manual entry continues to work. The Incoming work panel shows the message and the existing "Enter this order manually instead" action.
- The hosted demo remains **ungated** — no login or access code. The optional `AI_DEMO_ACCESS_CODE` emergency gate remains in server/UI code and is disabled whenever unset. When enabled, it is checked before quota consumption and never bypasses the quota.
- Manual order entry, scheduling, negotiation, contingency analysis, replies and offline use have no quota.

## Infrastructure setup (free tier)

1. In the Vercel project, install **Upstash for Redis** on the **Free** plan and connect it to Production and Preview. This requires accepting Upstash Marketplace terms in the Vercel dashboard/browser. Do not select a billable plan for the portfolio deployment.
2. Confirm Vercel injects the REST URL/token (`KV_REST_API_URL`, `KV_REST_API_TOKEN`). No database schema or migration is required; keys are created with expiries on first use.
3. Configure/confirm limit variables if overriding defaults: `AI_RATE_LIMIT_MAX=3`, `AI_RATE_LIMIT_WINDOW_SECONDS=3600`, `AI_DAILY_REQUEST_CAP=30` (or remove overrides so code defaults apply).
4. Optionally set a random secret `AI_QUOTA_HASH_SALT` for visitor key hashing.
5. Keep `AI_DEMO_ACCESS_CODE` unset for the public demo. Redeploy so functions receive the storage credentials.

## Provider-level spending safeguards (OpenAI dashboard)

The application quota is the first line of defence; a provider-side limit is the backstop if the app is misconfigured or abused. These are configured in the OpenAI platform by the project owner (not by repository code) and must be checked before relying on them:

1. Use a **dedicated OpenAI project and API key** for PowerBatch; do not reuse a personal key across projects.
2. In the OpenAI project's **Limits/Billing** settings, set a **monthly budget / usage limit** appropriate to a portfolio demo (for example a small hard cap in USD) and configure email alerts at low thresholds.
3. Disable automatic recharge or auto top-up if available, or keep a separate low-limit project so a key compromise cannot draw on unrelated credits.
4. Restrict the key to the project/model used (`gpt-6-luna` by default); rotate the key if exposed and update the Vercel environment variable.
5. Keep these code-level safeguards in place: `OPENAI_API_KEY` server-only, `store: false`, 20-second timeout, zero SDK retries, 1,500-token ceiling, strict Zod/structured-output schema, request-size/message-length validation, best-effort optional gate, and these distributed quotas.

## Verification — post-hackathon release v1.1.1 (20 Dec 2026)

- **Automated:** `npm test` **128/128 pass**, `npm run typecheck` clean, `npm run build` successful. New coverage includes quota-store semantics and Upstash driver error handling, trusted Vercel/proxy client identity and spoof resistance, hashing (no raw IP), config bounds, handler ordering (invalid/missing-key/access-code failures never consume quota), helpful 429 bodies, fail-closed store errors, and client passthrough without automatic retries.
- **Real Redis concurrency (persistent Upstash Free resource provisioned through Vercel Marketplace, isolated test key prefix):**
  - 20 concurrent requests from the same visitor: **exactly 3 allowed**, 17 visitor-blocked, Redis `ZCARD` 3, bounded TTL.
  - 40 concurrent requests from distinct visitors: **exactly 30 allowed**, 10 globally blocked, Redis daily counter 30 with expiry at next WAT midnight.
  - Blocked global request did **not** consume the visitor's bucket (`ZCARD` 0); after WAT midnight the new day allowed requests. A real 2-second rolling-window test blocked the 4th request and allowed again after expiry.
- **Local production route (real Redis, invalid provider key to avoid spend):** three same-visitor requests reached the provider step (502) and the fourth returned **429** with `Retry-After`, `scope: visitor`, `retryAt` and natural guidance; a second visitor still reached the provider step. Store outage (unreachable Redis) returned **503 `quota_unavailable`** with manual guidance and never called the provider. Server output/log scan contained no customer message, client IP or key.
- **Local production UI (real Redis + genuine GPT-6 Luna):** third visitor request extracted Project Document 100×12, 125 min, due 10:45 with 11:35 alternative (3.44–5.99 s); fourth showed the quota alert with WAT retry time and manual link; “Enter this order manually instead” opened the draft with message preserved, assessed and added an order (4 jobs).
- **Hosted production (`https://powerbatch.vercel.app`, deployment of `f278fd2`):** public page remains ungated (no code field). Three live GPT-6 Luna extractions from the verifier IP succeeded (2.70 s, 2.08 s, 1.98 s; first returned 100×12, 125 min, 10:45 → 11:35 alternative). The fourth returned **429 `rate_limited`**, `scope: visitor`, `retryAfterSeconds: 3593`, `retryAt: 2026-12-20T11:37:47.312Z`, message: *“You’ve used all 3 AI extractions for this hour. Try again in about 60 minutes, at 12:38 pm WAT, or enter this order manually below — scheduling, negotiation and offline use still work without AI.”* Manual fallback opened with the message preserved and added an order; zero unexpected console/page errors. Production Redis inspection showed only `pb:ai:v1:global:2026-12-20` = 3 and one opaque hashed visitor sorted set with `ZCARD` 3; no raw IP or message.
- **Offline regression after release:** hosted manifest/service worker 200; offline page reloaded from service worker (`200`, `fromServiceWorker: true`), offline AI notice shown, Extract disabled, manual order entry opened and assessed with zero `/api/*` calls.
- **Quota usage from verification:** hosted testing consumed **3 of 30** extractions for 20 Dec 2026 (WAT); 27 remain until midnight WAT. Test keys used isolated prefixes (`pb:ai:verify:*`) and were deleted.
- **Not verified from the repository:** OpenAI dashboard project budget/usage-limit settings are an owner action; confirm them in the OpenAI platform as described above.
