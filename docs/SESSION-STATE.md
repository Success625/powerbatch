# Current state — PowerBatch

**20 Dec 2026 | Post-hackathon release v1.1.1: distributed AI quota live in production; original hackathon submission `v1.1.0` preserved**

## Current live release — v1.1.1

- **Production URL:** https://powerbatch.vercel.app — public, no login or access code.
- **Repository:** https://github.com/Success625/powerbatch, branch `main` (public).
- **Release commits:** feature branch `feat/distributed-ai-quota` merged into `main` at **`f278fd2`** (runtime code: store `82ec93b` merged `ede6167`, integration `8a639d9`, docs `582d8af`). Final documentation/evidence commit is tagged **`v1.1.1`**; hosted verification below ran on the deployment of `f278fd2`.
- **Preserved history:** hackathon submission tag **`v1.1.0`** at `42d792c` and earlier checkpoint `v1.1-stable` at `f4c307b` are untouched. No history rewrite.
- **Vercel project:** `powerbatch` (team `success-projects-f37140dc`), GitHub-connected production branch `main`, Next.js preset, Node 24.x, region `iad1`.

### AI budget infrastructure (free tier only)

- **Upstash for Redis** resource `powerbatch-ai-quota` (id `store_kGjGl1eAWiXkU8uj`) provisioned through the Vercel Marketplace on the **Free** plan (`billingPlan.id = free`; no credit card, no billable add-on), connected to **Production + Preview**.
- Injected env vars: `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `KV_REST_API_READ_ONLY_TOKEN`, `KV_URL`, `REDIS_URL`.
- Quota env (Production + Preview, Config): `AI_RATE_LIMIT_MAX=3`, `AI_RATE_LIMIT_WINDOW_SECONDS=3600`, `AI_DAILY_REQUEST_CAP=30`. Optional secret `AI_QUOTA_HASH_SALT` set on Production and Preview.
- Existing `OPENAI_API_KEY` (server-only secret), `OPENAI_MODEL=gpt-6-luna`, `OPENAI_REASONING_EFFORT=low` retained. `AI_DEMO_ACCESS_CODE` remains unset/absent (no gate, no login); optional emergency gate code/UI retained behind env.
- **Provider-level safeguards:** not configurable from repo/Vercel; owner must set a dedicated OpenAI project key, monthly budget/usage limit and alerts in the OpenAI dashboard. Steps and current app-level ceilings are documented in [`docs/AI-QUOTA.md`](AI-QUOTA.md).

### Delivered behaviour

- **Atomic distributed limiter:** one Upstash Redis Lua `EVAL` per extraction atomically prunes the visitor rolling-window sorted set, checks 3/hour per visitor and 30/day globally (West Africa Time calendar day), and only if both allow adds the visitor hit and increments the global counter with expiries. Concurrent/scaled instances cannot over-admit.
- **Trusted identity & privacy:** on Vercel, platform-controlled `x-vercel-forwarded-for` (then overwritten `x-forwarded-for`/`x-real-ip`) identifies visitors; invalid/missing values share one `unknown` bucket. Off Vercel, forwarding headers are ignored unless `AI_TRUST_PROXY_HEADERS=1` for a trusted proxy. Redis stores only HMAC-SHA256 visitor hashes (salted), request IDs, timestamps and counters — never raw IPs, messages, headers or keys; no request logging added.
- **Ordering and failure safety:** request size/JSON/Zod validation → server API key → optional emergency access code → atomic quota → OpenAI. Invalid/missing-key/access failures never consume quota. Redis absence/timeout/error fails closed: HTTP `503 quota_unavailable` with manual guidance, provider never called; client-side manual entry, scheduling, negotiation, contingency, replies and offline PWA continue unlimited.
- **Feedback:** HTTP `429 rate_limited` includes `Retry-After`, `scope` (`visitor`/`global`), `retryAfterSeconds`, `retryAt` and natural copy with WAT retry time and manual-entry link. Existing Incoming work error box shows the message and “Enter this order manually instead” action; no automatic AI retry/queue.

### Verification — 20 Dec 2026

- **Automated:** `npm test` **128/128 pass**, `npm run typecheck` clean, `npm run build` successful. No new npm dependency.
- **Real Redis concurrency** (persistent Upstash Free, isolated prefixes, keys removed after): 20 concurrent same-visitor requests → **3 allowed / 17 visitor-blocked** (`ZCARD` 3, bounded TTL); 40 concurrent distinct visitors → **30 allowed / 10 global-blocked** (daily counter 30, WAT-midnight expiry); globally blocked request left visitor `ZCARD` 0; WAT midnight reset allowed new day; real 2-second rolling-window expiry blocked 4th then allowed after expiry.
- **Local production route (real Redis, invalid provider key to avoid spend):** same-visitor requests 1–3 reached provider step (502 invalid-key) and request 4 returned **429** with `Retry-After: 3597`, `scope: visitor`, `retryAt`, natural message; second visitor still reached provider step. Unreachable Redis returned **503 `quota_unavailable`** and never called provider. Server output contained no customer message/IP/API key.
- **Local production UI (real Redis + genuine GPT-6 Luna):** third visitor request live-extracted Project Document 100×12, 125 min, due 10:45, 11:35 alternative (3.44–5.99 s); fourth showed quota alert with WAT retry time and manual link; manual fallback preserved message, assessed and added order (4 jobs).
- **Hosted production (`https://powerbatch.vercel.app`, deployment of `f278fd2`):**
  - Public page ungated; no code field/login.
  - Three genuine GPT-6 Luna extractions from verifier IP succeeded: **2.70 s**, **2.08 s**, **1.98 s**; first returned Project Document 100 copies × 12 pages, 125 min, due 10:45, negotiation 11:35 am (+₦3,750).
  - Fourth request returned **429 `rate_limited`**, `scope: visitor`, `retryAfterSeconds: 3593`, `retryAt: 2026-12-20T11:37:47.312Z`, `Retry-After` header, message: *“You’ve used all 3 AI extractions for this hour. Try again in about 60 minutes, at 12:38 pm WAT, or enter this order manually below — scheduling, negotiation and offline use still work without AI.”* UI showed the alert and manual link; manual entry preserved message, assessed and added an order (4 jobs); zero unexpected console/page errors.
  - Production Redis inspection: only `pb:ai:v1:global:2026-12-20` = **3** (TTL to next WAT midnight) and one opaque hashed visitor ZSET with `ZCARD` **3** (TTL ~59 min); no raw IP/message. Hosted verification consumed **3 of 30** daily extractions; 27 remain until midnight WAT.
  - Offline regression PASS: manifest/SW 200; offline reload `fromServiceWorker: true`; offline AI notice, Extract disabled, manual order entry/assessment worked with zero `/api/*` calls.
- **Limits/notes:** hosted test could not exhaust the global 30/day cap without spending 30 provider calls; global cap was verified against the real persistent Redis store (40-way concurrency) and handler integration tests. Upstash Free plan limits apply (250 MB, 500K commands/month, one database, no credit card). Provider dashboard budget/alerts remain an owner configuration action and are not machine-verified here.

### Next

1. Confirm the OpenAI project monthly budget/usage limit and alert thresholds in the OpenAI dashboard ([`docs/AI-QUOTA.md`](AI-QUOTA.md)).
2. Monitor Upstash usage/limits and Vercel function logs; the project is otherwise feature-frozen for portfolio use.

---

## Historical record — v1.1.0 hackathon submission (18 Dec 2026, preserved)

- **Submission tag:** `v1.1.0` at `42d792c`; earlier stable checkpoint `v1.1-stable` at `f4c307b`. Runtime code finalized in `f51e421`; docs/screenshots through `42c7ae6`, archive cleanup `475d385`, final verification record `42d792c`.
- **Delivered at v1.1.0:** AI order extraction with duration estimator; deterministic energy-aware scheduler; order acceptance and validated deadline negotiation with editable customer replies; proactive contingency comparison and latest safe generator start; installable offline PWA (network-first shell, hashed asset cache, no API/RSC caching; offline AI limitation + manual fallback); manually editable shop onboarding and stale-date notice.
- **Architecture at v1.1.0:** Next.js 16.5.1 App Router, React 19, strict TypeScript, Tailwind v4, Zod, OpenAI SDK `gpt-6-luna`, Lucide, localStorage v3, custom service worker/manifest, pure domain modules in `lib/`. No new runtime dependencies added in v1.1.
- **Historical verification:** `npm test` **104/104 pass**; typecheck/build clean; local and hosted P0 browser flows **11/11 PASS** zero errors; genuine GPT-6 Luna local 2.85–3.38 s / hosted 5.89 s; offline local + hosted **15/15 PASS** (install/control, 15 cache entries, offline edit/settings/assess/add/finish/persistence, zero API/RSC/message cache entries, zero offline API calls, installabilityErrors 0); original 65-test v1.0 and 104-test v1.1 records and screenshots preserved in `docs/TEST-AND-DEMO.md`, `docs/RELEASE-READINESS.md`, `docs/DEMO-SCRIPT.md`.
- **Screenshots:** current v1.1.0 captures `desktop-workspace.png`, `mobile-workspace.png`, `desktop-contingency.png`, `desktop-negotiation.png`, `desktop-ai-negotiation.png`, `desktop-offline-ai-notice.png`, `mobile-negotiation.png`; historical AI/acceptance captures retained.
- **Documentation:** judge README, `ARCHITECTURE.md`, `PWA.md`, `DEMO-SCRIPT.md`, `TEST-AND-DEMO.md`, `RELEASE-READINESS.md`, `AGENT-LOG.md`; superseded bootstrap plans indexed under `docs/archive/`; `legacy/prototype/` labelled reference-only.
- **Residual limits at v1.1.0:** single workstation/day, five-minute slots, ≤8 pending jobs, alternatives only within today; negotiation batch worst case ~0.9 s; generator timing assumptions exclude start-up/logistics and are not forecasts; PWA update across two deploys not rehearsed, Chromium-only verification, no background sync/offline AI queue; AI extraction requires network/key; deterministic replies are not auto-sent; export/sharing not built; demo video/PDF are external submission materials; historical commits retain a retired non-working access-code screenshot (history not rewritten).
- **Post-hackathon note:** v1.1.1 supersedes only the v1.1.0 in-memory best-effort AI limiter with the distributed quota above; all other v1.1.0 behaviour remains unchanged and verified.
