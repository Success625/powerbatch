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

## Verification

Results from the post-hackathon release are recorded in [`docs/TEST-AND-DEMO.md`](TEST-AND-DEMO.md), [`docs/RELEASE-READINESS.md`](RELEASE-READINESS.md), and [`docs/AGENT-LOG.md`](AGENT-LOG.md).
