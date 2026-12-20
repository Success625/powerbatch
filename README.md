# PowerBatch

**Energy-aware production planning for small printing and photocopying shops.** PowerBatch helps a shop owner decide what to print next, check whether an incoming order fits, recover a tight deadline with a validated alternative, see how long they can wait for expected grid power before starting a generator, and keep working when the internet drops.

**Live demo:** [https://powerbatch.vercel.app](https://powerbatch.vercel.app) — public, no login or access code.

**Repository:** [Success625/powerbatch](https://github.com/Success625/powerbatch) · **Hackathon submission tag:** `v1.1.0` · **Current release:** `v1.1.1` (post-hackathon AI budget protection)

![PowerBatch workspace showing the sample plan and contingency guidance](docs/screenshots/desktop-workspace.png)

*The sample workspace for the fictional Tanke Print Studio in Ilorin. All orders are synthetic; PowerBatch does not forecast electricity, control a generator, claim measured savings or use real customer data.*

## What it does

PowerBatch is built for the owner-operator of a one-workstation print/photocopy shop in Nigeria, where grid power is uncertain and generator time is expensive. It combines:

- **AI order understanding.** Paste a customer message; GPT-6 Luna extracts an editable draft with copies, pages per document and deadline. Missing details stay blank, customer text is treated as untrusted data, and no order is added without owner review. AI never estimates duration, sets costs or decides feasibility. Extraction is budgeted at **3 requests per visitor per rolling hour** and **30 requests per shared day** (enforced atomically across server instances); when the limit is reached or the quota store is unavailable, AI explains when to retry or how to continue manually, while every other feature stays unlimited.
- **Deterministic energy-aware scheduling.** A pure TypeScript optimiser plans contiguous jobs on one machine in five-minute slots, respecting release times, deadlines, working hours, confirmed/expected grid windows, generator availability and hourly energy rates. Duration is estimated from configured printer speed and setup time, with owner overrides.
- **Order acceptance and deadline negotiation.** Before adding an order, PowerBatch checks fit without harming existing commitments. If the requested deadline is impossible, it computes the earliest validated alternative on confirmed power or the expected grid, shows cost and generator trade-offs, and offers an editable customer reply. Adopting a suggested deadline updates the draft only, reassesses it, and still requires confirmation.
- **Power contingency intelligence.** When the recommended plan relies on an expected grid window, PowerBatch compares it with the fallback if that window fails and computes the latest safe time to start the generator while protecting every pending deadline. It gives no reassuring time when the workload is already infeasible or fallback power is unavailable.
- **Offline operation.** After one online visit, the installable PWA opens and works offline: orders, settings, scheduling, negotiation, manual assessment and job completion stay usable in local browser storage. AI extraction explains its connectivity requirement and falls back to manual entry; nothing is queued or cached for API replay.

## Reproducible sample result

The sample opens at **9:00 am** for three synthetic orders: Urgent documents (30 min, due 10:00 am), Project handouts (40 min, due 12:30 pm) and Bulk photocopies (20 min, due 1:00 pm).

| Plan | Estimated energy cost | Generator runtime | Deadlines |
|---|---:|---:|---|
| Do ready jobs straight away | **₦2,700** | 90 min | 3/3 on time |
| PowerBatch plan, if the expected grid window arrives | **₦1,200** | 30 min | 3/3 on time, conditional |

The **₦1,500 difference** is an estimated energy-cost reduction that depends on the expected window arriving. It is not measured profit or fuel savings. Assumptions: one machine, five-minute slots, all orders ready at 9:00 am; generator available at **₦1,800/hour**; grid cost **₦300/hour**; **11:00 am–12:00 pm** is an assumed, unconfirmed grid window; no start-up, maintenance, labour or material costs. Without that window, the confirmed-source plan costs **₦2,700**. A fresh sample or **Reset sample** uses the current West Africa Time date; the figures above are unchanged.

## Judge walkthrough (about five minutes)

Use **Reset sample** between flows. Full observed values and alternate messages are in [`docs/DEMO-SCRIPT.md`](docs/DEMO-SCRIPT.md).

1. **Open the sample and contingency plan.** No login or code is needed. The hero says: *“If the expected grid has not arrived by 9:30 am, start the generator to protect your customer deadlines.”* Open **What if the expected grid doesn’t arrive?** under Today’s schedule to compare **₦1,200 / 30 min / 3/3** with the fallback **₦2,700 / 90 min / 3/3**, and see the assumptions behind the **9:30 am** safe start.
2. **Negotiate a tight deadline with AI.** In **Incoming work**, click **Tight deadline** (“Please print 100 copies of my 12-page project document. I need them by 10:45 this morning.”) and **Extract order details**. The draft has **100 copies × 12 pages → 125 min**, due **10:45 am**. Acceptance says **Cannot meet deadline** and offers the validated confirmed alternative **11:35 am** (**+₦3,750** estimated energy, **+125 generator minutes**) while existing Project handouts and Bulk photocopies still finish on time (12:15 pm and 12:35 pm). Copy or edit the customer reply, click **Use suggested deadline · 11:35 am** to reassess to **Can accept**, then confirm. Result: 4/4 on time, plan **₦6,450** vs immediate **₦6,450**, all four jobs on generator power 9:00 am–12:35 pm. If AI is unavailable, enter the same values via **Enter manually**.
3. **Try a quick manual negotiation or an honest refusal (optional).** **Enter manually** → `Rush handouts`, 45 min, due 09:45 → confirmed alternative **10:15 am** (+₦1,350), reassessed to **Can accept** after adoption. A 600-min `Massive booklet` due 10:00 gets **No later deadline fits today** and no false completion time.
4. **Handle a power event.** **Mark job finished** for Urgent documents (9:00–9:30 am), then **Still no power**: the clock moves to 11:00 am, finished work is kept, two pending jobs replan on generator to 12:25 pm, **3/3 on time**, **₦2,700** estimated.
5. **Try offline use.** After this online visit (service worker installed), switch the browser offline and reload. The workspace still opens; edit an order, change **Power & costs**, assess/add a manual order, or mark a job finished. AI extraction shows *“You’re offline. AI extraction needs an internet connection. Enter the order manually — saved work and planning still work offline.”* and makes no API call.

## Run locally and verify

Requires Node.js 20+ (developed and verified on Node 24).

```sh
npm install
cp .env.example .env.local
# Optional: add OPENAI_API_KEY to .env.local for live AI extraction
npm run dev
```

Open `http://localhost:3000`. Without `OPENAI_API_KEY`, the full deterministic workflow, negotiation, contingency analysis, replies, offline PWA and manual order entry work; AI extraction shows a clear unavailable message with manual fallback.

```sh
npm test          # 128 behaviour tests: planner, negotiation, contingency, replies, adoption, estimator, persistence, offline client, AI route/quota
npm run typecheck
npm run build
npm run start     # production server after build
```

### Configuration

Copy `.env.example` to `.env.local` for local overrides; never commit `.env.local`. The hosted demo requires **no access code or login**.

| Variable | Required | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | For AI intake | Server-side OpenAI key. Never use a `NEXT_PUBLIC_` prefix, commit, log or expose it. |
| `OPENAI_MODEL` | No | Structured extraction model; defaults to `gpt-6-luna` (GPT-6 Luna). |
| `OPENAI_REASONING_EFFORT` | No | Low-latency reasoning setting; defaults to `low` for GPT-6 Luna. |
| `AI_RATE_LIMIT_MAX` | No | AI extractions allowed per visitor/IP inside the rolling window (default `3`). |
| `AI_RATE_LIMIT_WINDOW_SECONDS` | No | Visitor rolling window in seconds (default `3600`). |
| `AI_DAILY_REQUEST_CAP` | No | Shared global AI quota per West Africa Time calendar day (default `30`). |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | For AI in production | Upstash Redis REST credentials for the atomic distributed quota, injected by the Vercel Marketplace Free-plan integration. `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are also supported. Production AI fails closed without this store. |
| `AI_QUOTA_HASH_SALT` | Recommended | Server-side secret salt for HMAC-hashing visitor identifiers in quota records. Raw IPs and customer messages are never stored or logged. |
| `AI_DEMO_ACCESS_CODE` | No (unset) | Optional emergency-only gate. When unset (public demo), no code field is shown and no login/code is required; when set, it is checked before quota consumption. |

AI quotas are enforced in **Upstash for Redis** by a single atomic Lua script per extraction, so concurrent or scaled serverless instances share the same visitor window and daily budget. If Redis is missing, slow or returns an error, AI fails closed with a helpful manual fallback; the rest of PowerBatch is client-side and unaffected. Infrastructure, privacy, failure behaviour and **provider-level OpenAI spending safeguards** (dedicated project key, monthly budget/usage limit and alerts) are documented in [`docs/AI-QUOTA.md`](docs/AI-QUOTA.md).

## Stack and architecture

Next.js 16.5.1 App Router, React 19, strict TypeScript, Tailwind CSS v4, Zod, the official OpenAI SDK, Lucide icons, browser `localStorage`, a custom service worker and web app manifest. No database or extra runtime dependency is required.

Scheduling, costing, acceptance, negotiation, contingency timing and customer reply templates are pure TypeScript in `lib/` and shared by UI and tests. AI is confined to structured order extraction on the server. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for request/data flows, module responsibilities, trust boundaries and safeguards, and [`docs/PWA.md`](docs/PWA.md) for offline caching and update behaviour.

## Documentation map

| Document | What it covers |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Technical architecture, request and offline flows, deterministic rules, AI/PWA safeguards and module map. |
| [`docs/AI-QUOTA.md`](docs/AI-QUOTA.md) | Distributed AI quota design, Upstash free-tier setup, trusted visitor identity, failure handling and provider-level spending safeguards. |
| [`docs/PWA.md`](docs/PWA.md) | Offline caching rules, AI limitation, update behaviour and verified offline results. |
| [`docs/DEMO-SCRIPT.md`](docs/DEMO-SCRIPT.md) | Verified production walkthroughs, negotiation and contingency scenarios, extra AI examples and screenshot index. |
| [`docs/TEST-AND-DEMO.md`](docs/TEST-AND-DEMO.md) | Canonical scenario, v1.1 verification matrix and clearly labelled historical v1.0 records. |
| [`docs/RELEASE-READINESS.md`](docs/RELEASE-READINESS.md) | Current v1.1 release status plus dated historical release-readiness records. |
| [`docs/SESSION-STATE.md`](docs/SESSION-STATE.md) | Current release state, commits, verification evidence, limits and submission steps. |
| [`docs/AGENT-LOG.md`](docs/AGENT-LOG.md) | Genuine AI-assisted engineering evidence: parallel subagent workstreams, human decisions, reviews, fixes and verification. |
| [`docs/archive/README.md`](docs/archive/README.md) | Index and chronology of archived bootstrap planning documents and the v1.1 design/plan. |
| [`docs/screenshots/`](docs/screenshots/) | Current production screenshots. |

Current v1.1 screenshots: [workspace](docs/screenshots/desktop-workspace.png), [contingency comparison](docs/screenshots/desktop-contingency.png), [deadline negotiation](docs/screenshots/desktop-negotiation.png), [genuine AI negotiation](docs/screenshots/desktop-ai-negotiation.png), [offline AI notice](docs/screenshots/desktop-offline-ai-notice.png), [mobile workspace](docs/screenshots/mobile-workspace.png) and [mobile negotiation](docs/screenshots/mobile-negotiation.png). Earlier AI/acceptance captures and the historical vanilla prototype are retained under [`docs/screenshots/`](docs/screenshots/) and [`legacy/prototype/`](legacy/prototype/README.md).

## Honest limits

- **Model scope:** one workstation, one working day (up to 12 hours), contiguous five-minute jobs, constant hourly rates, one expected grid window and at most eight pending jobs. Alternative deadlines stay within today’s working hours.
- **Estimates, not forecasts or measurements:** energy costs exclude start-up, maintenance, materials and labour. The outage comparison assumes the expected window fails entirely; the safe generator time assumes generator power is available from that slot at the configured rate with no fuel-logistics, switching or staffing delay. No probabilities are invented.
- **Negotiation performance:** typical single-order checks are fast; a worst-case eight-job batch took roughly 0.9 seconds in engine benchmarks.
- **AI boundaries:** extraction needs connectivity and a configured server key; live model output can vary, so drafts are schema-validated and owner-reviewed. Customer replies are deterministic templates, are never sent automatically, and there is no WhatsApp integration.
- **Hosted AI budget:** the public demo is ungated — no login or access code. AI extraction is limited to 3 requests per visitor/IP per rolling hour and 30 requests per shared West Africa Time day, atomically in Upstash Redis (Vercel Marketplace Free plan). Quota-store outages fail closed for AI only with manual-entry guidance. Provider-side spending limits are an owner-configured backstop documented in [`docs/AI-QUOTA.md`](docs/AI-QUOTA.md), not something repository code can verify. The optional emergency access-code path remains disabled unless configured.
- **Offline/PWA:** requires one complete online visit and a secure context (HTTPS or localhost). AI extraction and queued AI requests do not work offline; browser verification is Chromium-only and a two-deploy worker update was not rehearsed.
- **Scope delivered:** negotiation, contingency intelligence and PWA/offline use are implemented and verified in v1.1. Export/sharing and automatic messaging were not built; the narrated demo video and presentation PDF are submission materials maintained outside this repository.
