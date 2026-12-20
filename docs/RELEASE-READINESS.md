# Release readiness report — PowerBatch

**Current maintenance release:** `v1.1.1` (20 Dec 2026, post-hackathon AI budget protection; runtime code merged at `f278fd2`, final documentation/evidence commit tagged `v1.1.1`)

**Preserved hackathon submission:** `v1.1.0` at `42d792c` — original submission history untouched

**Repository:** public [Success625/powerbatch](https://github.com/Success625/powerbatch), branch `main`

**Production URL:** https://powerbatch.vercel.app — public, no login or access code

**Browser verification:** Chromium via Playwright; earlier v1.0 runs used HeadlessChrome 158

## Current release status — v1.1.1 (20 Dec 2026)

- **Purpose:** protect post-hackathon AI spend without user friction or scope expansion. No new npm dependency; UI, scheduling, negotiation, contingency, replies, persistence and offline PWA unchanged.
- **Atomic distributed quota:** Upstash for Redis via Vercel Marketplace **Free** plan (`powerbatch-ai-quota`, connected Production + Preview, no credit card/billable plan). One Lua `EVAL` per extraction enforces **3 requests per trusted visitor/IP per rolling hour** and **30 requests globally per West Africa Time day**; only allowed requests consume either budget.
- **Trusted identity/privacy:** Vercel platform headers (`x-vercel-forwarded-for` preferred) on Vercel; off-Vercel headers ignored unless `AI_TRUST_PROXY_HEADERS=1` for a trusted proxy. Only salted HMAC-SHA256 visitor hashes, request IDs, timestamps and counters are stored; no raw IPs, customer messages, headers or keys are stored or logged.
- **Failure handling/feedback:** quota-store absence/timeout/error fails closed for AI only (`503 quota_unavailable`, manual fallback; provider never called). `429 rate_limited` returns `Retry-After`, `scope`, `retryAfterSeconds`, `retryAt` and natural copy stating the limit, WAT retry time and manual-entry path. Public demo remains ungated; optional emergency access-code support remains disabled unless configured and never bypasses quota.
- **Automated checks:** `npm test` **128/128 pass**, `npm run typecheck` exit 0, `npm run build` exit 0.
- **Real persistent Redis verification:** 20 concurrent same-visitor requests → exactly 3 allowed/17 visitor-blocked (`ZCARD` 3); 40 concurrent distinct visitors → exactly 30 allowed/10 global-blocked (counter 30); WAT midnight rollover reset; globally blocked request consumed zero visitor hits; real rolling-window expiry verified. Isolated prefix keys removed afterward.
- **Local production route/UI:** invalid-provider-key route test verified 3 allowed then 4th 429 with retry detail, second visitor independent, unreachable store → 503 and no provider call, logs free of message/IP/key. Local production UI with real Redis + genuine GPT-6 Luna: 3rd request extracted 100×12/125 min/10:45 → 11:35 alternative; 4th showed quota alert + manual link; manual draft preserved message, assessed and added (4 jobs).
- **Hosted production (deployment of `f278fd2`):** three live GPT-6 Luna extractions succeeded (2.70 s, 2.08 s, 1.98 s; first Project Document 100×12, 125 min, due 10:45, 11:35 alternative). Fourth returned **429 `rate_limited`**, scope `visitor`, `retryAfterSeconds: 3593`, `retryAt: 2026-12-20T11:37:47.312Z`, `Retry-After` header and natural manual/retry guidance; manual fallback added an order; zero unexpected console/page errors. Production Redis had only global `2026-12-20` = 3 and one opaque hashed visitor ZSET `ZCARD` 3. Hosted testing consumed 3 of 30 daily extractions (27 remain until WAT midnight).
- **Offline regression:** hosted manifest/SW 200; offline reload `fromServiceWorker: true`; offline AI notice + Extract disabled; manual order entry assessed offline with zero `/api/*` calls.
- **Provider-level safeguards:** dedicated OpenAI project key, monthly budget/usage limit, alerts and rotation steps are documented in [`docs/AI-QUOTA.md`](AI-QUOTA.md); dashboard configuration is an owner action and is not machine-verified.
- **Current limits:** Upstash Free plan limits (250 MB, 500K commands/month, one database); shared NAT IPs share visitor allowance; global 30/day exhaustion not driven in hosted production to avoid spending 30 provider calls (verified against real persistent Redis + handler tests); store outage returns manual fallback for AI only. Earlier v1.1.0 limits below remain.

## Historical record — v1.1.0 hackathon submission readiness (18 Dec 2026)

- **Delivered and feature-frozen:** intelligent order negotiation with validated alternative deadlines and editable customer replies; proactive power-contingency comparison with latest safe generator start; installable offline PWA with manual fallback for AI.
- **Automated checks at v1.1.0:** `npm test` **104/104 pass**, `npm run typecheck` exit 0, `npm run build` exit 0. Production routes: `/`, `/api/extract-orders`, `/icon.svg`, `/manifest.webmanifest`.
- **Hosted production verification at v1.1.0:** P0 workflow **11/11 PASS** and offline workflow **15/15 PASS** in Chromium with zero page/console errors. Genuine GPT-6 Luna extraction through the hosted UI returned Project Document (100 copies × 12 pages, 125 min, due 10:45) in **5.89 s** and produced the validated 11:35 am alternative. Offline reload/new tab were served by the service worker (`fromServiceWorker: true`), cache audit found 15 shell entries and zero `/api/`, RSC or customer-message entries, and installability errors were empty.
- **Public demo at v1.1.0:** ungated; no login or access code configured/shown/required. Optional emergency gate path disabled in code and not part of the judge flow.
- **Repository/docs at v1.1.0:** public repository; judge README, architecture, PWA notes, demo script, verification record and session state updated; superseded bootstrap plans indexed under [`docs/archive/`](archive/README.md); `docs/AGENT-LOG.md` preserves genuine AI-assisted/human evidence.
- **Submission tag:** `v1.1.0` at `42d792c`; earlier stable checkpoint `v1.1-stable` at `f4c307b` preserved.
- **Limits at v1.1.0 (superseded where noted by v1.1.1):** single day/one machine/≤8 jobs/five-minute slots; worst-case 8-job negotiation batch ~0.9 s; generator timing excludes start-up/logistics and is not a forecast; offline requires one online visit, AI does not work/queue offline; Chromium-only verification; v1.1.0's in-memory best-effort AI limiter is superseded by the distributed quota above.

## Historical record — v1.0 release readiness (18 Dec 2026, code `07ac738` / `996dd7b`)

> The sections below are retained as dated v1.0 verification evidence. They are not current release instructions. At that checkpoint the repository was private, the test count was 65, PWA/offline support was not built, and the hosted demo gate had been retired in `07ac738`. v1.1 supersedes those statuses as summarised above.

## 1. Stack and architecture

- Next.js 16.5.1 App Router, React 19.1.10, strict TypeScript 7.0.2, Tailwind CSS 4.3.5, Zod 4.6.7, official OpenAI SDK 7.72.0, Lucide 1.89.0, `tsx` test runner.
- Pure domain: `lib/planner.ts` (scheduler, events, acceptance), `lib/estimator.ts` (production-time estimation), `lib/workspace.ts` (versioned persistence + seed), `lib/drafts.ts` (form validation/estimate interaction), `lib/story.ts` (deterministic copy).
- AI route: `app/api/extract-orders/route.ts` + `lib/ai/extraction.ts` + `lib/ai/rate-limit.ts`; browser client `lib/ai-client.ts`.
- React components in `components/`; legacy vanilla prototype retained read-only under `legacy/prototype/`.

## 2. Commands and outcomes

| Command | Result |
|---|---|
| `npm test` | **65 passed, 0 failed** — planner 18, workspace/drafts/fresh-start/timezone 9, estimator 5, AI schema/route/rate-limit/access 33 |
| `npm run typecheck` | Exit 0 |
| `npm run build` | Exit 0; Next.js production build |
| `vercel --prod --yes` | Deployment ready; production alias https://powerbatch.vercel.app |
| `vercel project update powerbatch --framework nextjs --node-version 24.x` | Framework preset Next.js, Node 24.x |
| `vercel git connect https://github.com/Success625/powerbatch` | GitHub repository connected; production branch `main` |
| Hosted public `curl` | HTTP 200 without Vercel authentication; security headers present |
| Hosted API without code | `401 access_denied` with manual-entry copy |
| Hosted API with demo code | `200` live GPT-6 Luna extraction (first cold call 6.2s) |
| Hosted UI extraction | `3.83s`, full review → estimate → acceptance → add → replan flow verified |

## 3. GPT-6 Luna live verification

- Installed SDK v7.72.0 `chat.completions.parse` + `zodResponseFormat` tested against the live API with model `gpt-6-luna`.
- Initial failure diagnosed: Luna rejects `temperature: 0` (only default supported). Removed `temperature`; added `reasoning_effort: 'low'` default for GPT-6 Luna with `OPENAI_REASONING_EFFORT` override; kept `store: false`, timeout 20s, maxRetries 0, max_completion_tokens 1500. `OPENAI_MODEL` override preserved; default changed to `gpt-6-luna` in code, `.env.example` and Vercel.
- Actual app-route results (local warm timings; verified through `/api/extract-orders`):

| Case | Result | Time |
|---|---|---|
| Complete order (50 copies, 4-page document, 12:30 today) | Project Document; copies 50; pages 4; deadline 2026-12-18 12:30; duration null; missing duration (estimator fills 25 min in UI) | 2.50s |
| Missing pages | Project document; copies 50; pages null; note "Pages per document not stated."; duration null; missing duration | 1.80s |
| Multiple orders | Price list 30 × 2 pages due 11:30 today; proposal 5 × 40 pages binding due tomorrow 10:00 (after fixing deadline vs earliest-start prompt rule) | 1.98–3.09s |
| Informal Nigerian English | Admission Letter; photocopying; 20 copies × 6 pages; due today 2:00 pm | 1.60s |
| Relative “today at noon” | 2-page menu; 10 copies; deadline today 12:00 (720) | 1.48s |
| Tomorrow order | 8-page booklet; 25 copies; deadline 2026-12-19 10:00; not converted to today | 1.34s |
| Ambiguous “200 pages … this afternoon” | copies/pages null; note explains ambiguity; deadline today with minutes null; missing duration + deadline | 1.28s |
| Prompt-injection text | Instructions/costs ignored; extracted 20 copies × 2-page flyer due 4:00 pm | 1.68s |

- Prompt was shortened and clarified: copies vs pages rules, explicit-duration-only rule, vague periods keep date but null clock time, deadline phrases (“by”, “for”, “ready by”) vs earliest start (materials/start availability), untrusted-message rule, no costs. Unit tests assert prompt constraints and injection framing.
- Secret/customer-data hygiene: API key is read server-side at request time only, never returned or logged; route returns safe error bodies; script diagnostics redacted keys before printing; `store: false`; no raw message logging.
- Hosted live UI verification: extraction returned Project Document, 50 copies, 4 pages, 12:30 today, estimated 25 min with formula; override 35 retained with Use 25 min reset; acceptance Can accept + confirmed power alternate + confirmed-power estimate ₦2,700→₦3,450 (+₦750), existing unaffected.

## 4. Duration estimation

- `lib/estimator.ts`: `setup + (copies × pagesPerDocument × 60) ÷ throughputPagesPerHour`, rounded up to five-minute scheduler slot (min 5). Guarded integer inputs, total-page cap and machine setting bounds.
- Default workspace printer: 600 pages/hour, 5 min setup; editable in Power & costs (validated 1–200,000 pages/hr, 0–240 min).
- AI schema, review form, draft validation and Job metadata carry `pagesPerDocument` separately from copies (`quantity`). Jobs display e.g. “50 copies × 4 pages”.
- Estimate populates editable duration with derivation; explicit/stated durations and manual edits become overrides preserved across copies/pages changes; **Use … min estimate** resets; when copies/pages insufficient duration remains missing.
- Tests: 5 estimator tests + interaction tests in `tests/workspace.test.ts` + schema/prompt tests.

## 5. Product experience review and fixes

An independent read-only UX review subagent evaluated the complete journey. Material changes applied without redesigning the approved direction:

- Top **Add order** now opens the AI message path by default (manual tab one click away), with example message chips (**Complete order**, **Missing pages**, **Two orders**, **Informal**, plus documented ambiguous/injection cases).
- After adding an order the updated schedule scrolls into view; review toasts name the affected job; post-save live-region announcement retained.
- Edit job dialog shows an impact preview: warns if saving makes another job late/not scheduled and shows estimated cost change.
- Removed invented manual deadline default; deadline now explicitly missing until owner supplies it. AI start time defaults to now are visibly labelled as an assumption.
- Fixed acceptance card contradiction: `accept` no longer shows “Depends on expected grid”; it states “Cheapest plan uses expected grid; confirmed power also works” and shows confirmed-power cost totals consistent with extra-cost delta.
- Clarified settings labels: “Grid power is on now / Expected to last until”, “Other grid window today”, and added printer speed/setup section.
- Terminology and copy: “Today’s schedule”, **Copies** vs **Pages per document**, “Can start from / Start date / Start time”, job-name casing preserved, “No jobs yet.”, honest finished-only cost label, clearer reset confirmation listing everything it clears, conditional notice references visible **Expected grid** tags instead of hidden mobile blocks, humanized AI unavailable message, streamlined Incoming work copy.
- Accessibility: mobile 44px targets for power events, Edit and reset controls; grouped toggle buttons replace incomplete tab semantics; dialog focus trap, Escape close and focus return verified.
- Example customer messages supplied both as UI chips and in `docs/DEMO-SCRIPT.md`.

## 6. Deployment and safeguards

- Vercel project `powerbatch` created under `success-projects-f37140dc`, linked to GitHub `Success625/powerbatch`, Next.js framework preset, Node 24.x.
- Env vars configured Production + Preview: `OPENAI_API_KEY`, `OPENAI_MODEL=gpt-6-luna`, `OPENAI_REASONING_EFFORT=low`, `AI_RATE_LIMIT_MAX=8`, `AI_RATE_LIMIT_WINDOW_SECONDS=600`, `AI_DAILY_REQUEST_CAP=120`. `AI_DEMO_ACCESS_CODE` was **removed** from Production and Preview so the demo is open to judges.
- **Optional access gate (retained, currently disabled):** the route/UI implementation remains for future deployments: when `AI_DEMO_ACCESS_CODE` is set, requests require matching `x-demo-access-code` (constant-time hash comparison) and the UI shows a code field. With the variable unset, the field and any access-code control are not rendered and requests are accepted without a code. Manual entry, acceptance checks and planning are never gated.
- **Active public-demo safeguards:** request-size/schema validation, 20s provider timeout, zero retries, 1,500-token completion ceiling, strict structured output, `store:false`, server-only API key, manual fallback, and in-memory per-IP sliding window + daily cap.
- **Rate limiter limitation:** in-memory sliding window per client IP + daily cap per server instance; not a global quota across serverless instances or cold starts. Documented honestly in README, state doc and this report. The current public demo relies on validation/token/time limits, the best-effort limiter and Vercel platform protections; a distributed limiter would require shared storage (not added).
- Public production URL returned 200 without authentication; security headers verified (`nosniff`, `DENY`, referrer, permissions, HSTS via Vercel, no `X-Powered-By`).

## 7. Hosted end-to-end results (production URL)

- Fresh sample: **₦2,700 / ₦1,200**, potential saving **₦1,500**, 3/3 on time; rows 09:00–09:30 Generator, 11:00–11:40 Expected grid, 11:40–12:00 Expected grid.
- Live AI draft (Complete order): 50 copies, 4 pages, 25 min estimate, due 12:30 today, acceptance **Can accept**, extra **+₦750** confirmed-power estimate ₦2,700→₦3,450, 4/4.
- After adding: costs **₦3,450 / ₦1,950**, savings **₦1,500**, 4/4 on time for the changed workload (no stale reference numbers); schedule includes Project Document 09:30–09:55 Generator.
- Finish Urgent → clock 9:30, 1 finished; Still no power → clock 11:00, remaining rows 11:00–11:40, 11:40–12:05, 12:05–12:25 Generator; costs **₦3,450 / ₦3,450**, no saving; 4/4 on time; 115 generator minutes including finished work; includes ₦900 finished cost.
- Reset sample → 3 jobs, ₦2,700/₦1,200, ₦1,500 potential saving.
- Manual fallback on hosted: 10 copies × 2 pages → 10 min estimate (7→10 min rounded); assessment Can accept; added to 4 pending. Zero console errors in hosted browser journey.
- AI without code on hosted: 401 access_denied JSON; manual fallback copy unchanged. Manual entry does not call AI.
- Rate-limit unit tests cover 429, Retry-After, window reset, daily cap; live hosted 429 not exhausted to avoid affecting judge IP.

## 8. Screenshots (v1.0 record)

Captured from production `https://powerbatch.vercel.app` at the v1.0 checkpoint (current v1.1 captures are listed in the root README and `docs/DEMO-SCRIPT.md`):
- `docs/screenshots/desktop-workspace.png`, `mobile-workspace.png`
- `docs/screenshots/desktop-ai-review.png`, `mobile-ai-review.png`, `mobile-ai-review-assessment.png`
- `docs/screenshots/desktop-after-ai-order.png`, `desktop-after-grid-failure.png`

## 8b. v1.0 interim release-readiness verification (feature freeze, code `996dd7b`; superseded by 8c)

- **Hosted demo is ungated (v1.0 final state, still true in v1.1):** `AI_DEMO_ACCESS_CODE` was removed from Vercel Production/Preview and the UI no longer renders an access-code field or control when gating is disabled (`aiGateEnabled:false`). Hosted HTML contains zero “Demo access code” strings/inputs; fresh visitors see the extraction controls directly. (The later 8c remediation permanently removed a retired code that had appeared in earlier gate-enabled screenshots.)
- **Planning date:** fresh hosted sample showed “Fri, 18 Dec 2026” matching today's West Africa date; unit test verifies WAT midnight rollover selects 19 Dec for a 00:01 WAT instant. Stale saved workspace (simulated 17 Dec) displayed the honest notice with Reset sample / Power & costs actions; reset restored 18 Dec and cleared the notice.
- **Owner transition:** footer **Start fresh for my shop** verified in local browser: confirmation copy lists what clears/keeps; confirming cleared sample jobs/completed, set sample false, removed the Sample badge, and opened Power & costs focused on business name. Renamed to “Ada Prints & Copy”, added a 20 copies × 2 pages order (10 min estimate, acceptance Can accept), persisted across reload, and Reset sample restored Tanke Print Studio / ₦2,700 / ₦1,200. Pure `createFreshWorkspace` covered by test.
- **Hosted re-verification after change (production URL):** fresh sample ₦2,700/₦1,200, ₦1,500 potential saving, gate field visible with helper; live GPT-6 Luna extraction in **3.34s** returned Project Document, 50 copies, 4 pages, due 12:30, 25 min estimate; acceptance Can accept with confirmed-power alternative; adding produced 4 jobs, **₦3,450/₦1,950**, ₦1,500 saving, 4/4 on time; Finish Urgent + Still no power produced rows 11:00–11:40, 11:40–12:05, 12:05–12:25 Generator, **₦3,450/₦3,450**, no saving, 4/4; Reset restored ₦2,700/₦1,200; zero console errors. API unauthorised request remains 401 access_denied.
- **Screenshots regenerated** from this updated hosted deployment (all seven files under `docs/screenshots/`).
- **Checks:** `npm test` 65/65, `npm run typecheck` exit 0, `npm run build` exit 0.
- **Deployment:** final docs/test commit pushed to `main`; Vercel Git integration builds and aliases production; verified deployed content matches the new release markers (gate field, Start fresh, Reproducible example).

## 8c. v1.0 public demo security remediation and hosted verification (`07ac738`)

- **Disclosure found:** pre-publication scan found the formerly configured demo access code visible in current tracked screenshots `desktop-after-ai-order.png` and `desktop-after-grid-failure.png`, and in historical screenshot blobs from `41ee2e0`/`db4e35c`. Repository was kept private; no history rewrite performed.
- **Remediation:** `AI_DEMO_ACCESS_CODE` removed from Vercel Production and Preview; code implementation retained but disabled and access-code UI hidden when disabled (`07ac738`). All six older deployment URLs were confirmed protected by Vercel Authentication, then deleted; only the current production deployment remains. Old exposed code is permanently invalid (no configured gate accepts it; old deployments removed/404). Screenshots regenerated from the ungated production app and visually inspected — no access-code field, value or text anywhere; current tracked images clean.
- **Secret scan:** full Git-history text scan across all commits found no API keys, deployment tokens, JWTs or private keys; only harmless matches (`OPENAI_API_KEY === 'string'` comparison and fake test fixture `sk-test-secret-value-123`). No `.env.local` ever tracked; only `.env.example`. Known retired code remains only in historical screenshot blobs (per owner decision to preserve history once invalidated).
- **Hosted verification after remediation (fresh unauthenticated visitor, production URL):** body contains no “access code” text and 0 code inputs; sample shows today's WAT date, **₦2,700/₦1,200**, **₦1,500** potential saving, **3/3**; direct API POST with no code returned **200** live GPT-6 Luna extraction. UI live extraction in **3.39s** returned Project Document, 50 copies, 4 pages, due 12:30 today, **25 min** machine estimate; acceptance **Can accept**, confirmed-power estimate ₦2,700 → ₦3,450 (+₦750); added → 4 jobs, **₦3,450/₦1,950**, **4/4**; Finish Urgent + Still no power → rows 11:00–11:40, 11:40–12:05, 12:05–12:25 Generator, **₦3,450/₦3,450**, **4/4**; Reset restored ₦2,700/₦1,200; zero console errors. Screenshots regenerated.
- **Safeguards review:** with gating intentionally off, public exposure is bounded by strict input/schema validation, 1,500-token ceiling, 20s timeout, zero retries, `store:false`, server-only key, manual fallback, and best-effort per-IP (8/10min) + daily (120/instance) limits. These are documented as non-global; no extra infrastructure/dependencies introduced.

## 9. Residual risks and limits (v1.0 record)

- In-memory limiter is per instance, not guaranteed global; the public demo is intentionally ungated for judge access, with the optional gate retained only for future deployments.
- Live model output can vary slightly; strict schema + deterministic validation + owner confirmation protect against invented values; the prompt was verified across the representative set.
- Estimator uses one throughput for all job types (including binding) unless owner overrides; no finishing-operation model.
- Browser verification Chromium-only; no Firefox/Safari/physical devices.
- Vercel project metadata listed SSO protection for non-custom domains at this checkpoint; the production alias was verified returning public HTTP 200.
- **Superseded v1.0 note:** at this checkpoint the demo video/PDF were external submission materials and PWA/export had not been built. v1.1 subsequently delivered and verified the offline PWA ([`docs/PWA.md`](PWA.md)); export/sharing remain unbuilt. The demo video and presentation PDF remain external submission materials.
