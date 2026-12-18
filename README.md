# PowerBatch
**Power your business. Protect your profits.**

PowerBatch is an energy-aware production planner for small printing and photocopying shops in Nigeria. It helps an owner arrange customer orders around deadlines, working hours, available power and estimated energy costs, check whether a new order fits before committing, negotiate a validated later deadline when the requested one is too tight, estimate production time from printer settings, plan for an expected electricity window failing, and replan when electricity does not behave as expected.

The demonstration uses a fictional shop, **Tanke Print Studio** in Ilorin, with synthetic orders only. PowerBatch does not forecast electricity, control a generator, claim measured savings or use real customer data.

**Live demo:** https://powerbatch.vercel.app — open to judges with no login or access code. Genuine AI extraction, manual entry, order acceptance and negotiation, power-contingency analysis, deterministic planning and installable offline use all work directly in the hosted app after one online visit.

## Stack and architecture

- Next.js App Router + React + strict TypeScript
- Tailwind CSS v4
- Zod for request, draft and persistence validation
- Official OpenAI JavaScript SDK for server-side structured order extraction (default model: GPT-6 Luna, `gpt-6-luna`)
- Lucide icons
- Local browser storage for the single-day workspace
- Custom service worker + web app manifest for installable offline use (no extra runtime dependency)
- Node test runner (`node --test` with `tsx`) for domain, estimator, negotiation, contingency, persistence, offline-client and route tests

The scheduling engine in `lib/planner.ts`, negotiation search in `lib/negotiation.ts`, contingency timing in `lib/contingency.ts`, reply templates in `lib/replies.ts` and estimator in `lib/estimator.ts` are pure TypeScript and independent of React and Next.js. AI only drafts orders; duration estimation, scheduling, costing, acceptance, negotiation, contingency analysis, customer reply drafts and power events are deterministic. The original vanilla prototype is preserved under `legacy/prototype/` for reference only. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the concise technical architecture summary and data flow, and [`docs/PWA.md`](docs/PWA.md) for offline behaviour.

## Run locally

Requires Node.js 20+ (developed and verified on Node 24).

```sh
npm install
cp .env.example .env.local
# Add OPENAI_API_KEY to .env.local to enable AI order intake
npm run dev
```

Open `http://localhost:3000`.

Without `OPENAI_API_KEY`, the planner, manual order entry, production-time estimator, order acceptance checks, deadline negotiation, contingency analysis, customer reply drafts, power events and persistence all work normally. AI intake shows a clear unavailable message with a manual-entry fallback. Offline PWA use is also available without any key; AI extraction itself requires connectivity.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | For AI intake | Server-side OpenAI key. Never prefix with `NEXT_PUBLIC_`; never commit or log it. |
| `OPENAI_MODEL` | No | Model for structured extraction. Defaults to `gpt-6-luna` (GPT-6 Luna). |
| `OPENAI_REASONING_EFFORT` | No | Low-latency reasoning setting. Defaults to `low` for GPT-6 Luna; supported: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. Not sent to non-Luna models unless explicitly set. |
| `AI_DEMO_ACCESS_CODE` | No (unset on hosted demo) | Optional future-use gate. When set, the Incoming work panel shows a code field and AI requests must include that code; when unset, the field is not displayed and the gate is disabled (current hosted demo). Manual entry, acceptance checks and planning are never gated. Never commit a real code value. |
| `AI_RATE_LIMIT_MAX` | No | Best-effort requests allowed per client per window (default `8`). |
| `AI_RATE_LIMIT_WINDOW_SECONDS` | No | Rate-limit window in seconds (default `600`). |
| `AI_DAILY_REQUEST_CAP` | No | Best-effort daily cap per server instance (default `120`). |

On Vercel these are configured in Project Settings → Environment Variables. Do not create any `NEXT_PUBLIC_` copy of any server variable.

## Starting with your own shop

The sample uses the current operational date (West Africa Time) when opened fresh or after **Reset sample**. If a saved workspace is still planning for an earlier date, a notice offers **Reset sample** or **Power & costs** instead of silently reinterpreting old orders.

To transition from the demo to your own shop: click **Start fresh for my shop** in the footer → confirm. Sample orders and finished history are cleared, the Sample label is removed, and **Power & costs** opens immediately for business name, planning date, working hours, printer speed/setup, power and rates. Your settings are kept; add your own orders with **Add order**. **Reset sample** always brings the demo back.

## Demo flow

Start from a clean sample with **Reset sample** (restores the shop, settings, current planning date and three sample orders).

1. **Initial plan.** Urgent documents (30 min, due 10:00 am), Project handouts (40 min, due 12:30 pm) and Bulk photocopies (20 min, due 1:00 pm). Generator ₦1,800/hour, grid ₦300/hour, expected (not confirmed) grid 11:00 am–12:00 pm. The planner calculates **₦2,700** for doing jobs straight away versus **₦1,200** conditionally, **₦1,500** potential saving and **3/3** deadlines protected.
2. **Complete urgent work.** **Mark job finished** → confirm 9:00–9:30 am on generator. The record is kept and the clock moves to 9:30 am.
3. **Expected power fails.** **Still no power** → clock moves to 11:00 am, finished work is retained, Project/Bulk replan to generator 11:00–12:00, estimate becomes **₦2,700** with no cost difference, **3/3** deadlines still met. Reset sample before the next demo.
4. **Genuine AI order intake with duration estimation.** In **Incoming work**, click the **Complete order** example message:
   > “Good morning. Please print 50 copies of my 4-page project document. I need them by 12:30 this afternoon.”

   Click **Extract order details**. GPT-6 Luna returns an editable draft with 50 copies, 4 pages per document, due today 12:30 pm, and no invented duration. With the default machine assumptions (600 pages/hour, 5 min setup), PowerBatch estimates **25 min** — `5 + 50 × 4 ÷ 10 pages/min` — and shows the derivation. The owner can edit the duration (shown as an override) or click **Use 25 min estimate** to return to the machine estimate. The live acceptance card shows whether the order fits, earliest completion, extra estimated cost and effect on existing jobs. Adding the order updates the plan and recalculates every figure for the new workload (4/4 on time; immediate ₦3,450 vs plan ₦1,950; potential saving remains ₦1,500 for that changed workload).
5. **Order acceptance.** Every manual or AI draft is checked against a copy of today’s queue before adding: **Can accept**, **Can accept if the grid arrives**, **Needs review**, or **Cannot meet deadline**. Multiple extracted orders are assessed cumulatively; pre-existing late/unscheduled work is reported separately.
6. **Deadline negotiation.** Try **Enter manually** with job “Rush handouts”, production time `45` min and deadline `09:45`. The order fits only by pushing Urgent documents late, so PowerBatch does not promise 09:45. It offers the validated confirmed-power alternative **10:15 am** (+₦1,350 estimated energy, +45 generator minutes), keeps existing deadlines protected, and shows an editable customer reply. **Use suggested deadline · 10:15 am** changes only the draft and reassesses it to **Can accept**; the existing Urgent documents deadline stays 10:00 am. You still confirm with **Add 1 order & update plan**.
7. **Tight-deadline AI example.** Use the **Tight deadline** example message (“Please print 100 copies of my 12-page project document. I need them by 10:45 this morning.”). The estimator gives **125 min** and the requested deadline is impossible alongside existing work; the validated alternative is **11:35 am**, with existing Project handouts and Bulk photocopies finishing later (12:15 pm and 12:35 pm) but still on time. The reply is ready to edit or copy. If no later deadline fits today (for example a 600-min job), PowerBatch says so and offers no false completion time.
8. **Power contingency intelligence.** With the sample workspace, the hero states: “If the expected grid has not arrived by 9:30 am, start the generator to protect your customer deadlines.” Expand **What if the expected grid doesn’t arrive?** under Today’s schedule to compare the recommended plan (₦1,200, 30 min generator, 3/3 on time) with the fallback if the expected 11:00 am–12:00 pm window fails (₦2,700, 90 min generator, 3/3 on time), plus the assumptions behind the latest safe start time. After Urgent documents is finished, the safe start moves to **11:50 am**. With the generator unavailable, the fallback names orders at risk and gives no reassuring time.
9. **Offline use.** After one online visit, reload or reopen while offline: the app shell, local orders, settings, scheduling, new-order assessment, negotiation and job completion continue to work. AI extraction explains that it needs a connection and promotes manual entry; no AI requests are queued or cached.
10. **Other inputs.** Try **Missing pages**, **Two orders**, **Informal** and **Ambiguous** messages to see missing-field prompts, multi-order drafts, informal Nigerian English, and ambiguous page counts/vague deadlines left for owner clarification. A tomorrow deadline is preserved as tomorrow and cannot be added to today’s plan without an explicit date change.
11. **Other power events.** **Grid came on**, **Grid went off**, **Generator available**, planning time, rates and printer settings are in **Power & costs**. **Reset sample** restores the demo.

## Production-duration estimation

The estimator is deterministic and lives in `lib/estimator.ts`.

- The owner configures a single printer/photocopier **speed in pages per hour** (default 600) and **setup time per job in minutes** (default 5) in **Power & costs**.
- Requests capture **copies** and **pages per document** separately. `total pages = copies × pages per document`. Copies are never treated as pages; if the customer says only “200 pages” or omits pages, the AI leaves the ambiguous fields empty and the owner clarifies.
- `raw minutes = setup + total pages ÷ (pages per hour ÷ 60)`, rounded up to the next five-minute scheduler slot (minimum 5 minutes). Example: 50 copies × 4 pages = 200 pages; 5 min setup + 200 ÷ 10 pages/min = 25 minutes.
- The estimate populates the editable **Production time** field with its formula shown. Any manual edit is kept as an override (visible with the machine estimate and a one-click **Use … min estimate** reset). Changing copies/pages recalculates only when the duration is not overridden.
- If copies/pages are insufficient, duration stays missing and the owner can supply it manually or add the missing page count. Explicitly stated customer durations are preserved as overrides.
- The model covers one machine and constant throughput only; finishing/binding work uses the same configured page rate unless the owner edits it.

## Deterministic planning assumptions

- One production resource; jobs are contiguous and non-preemptive, so no overlaps.
- Single working day up to 12 hours; five-minute slots; durations rounded up to the next slot for capacity and cost.
- At most eight pending jobs; the interface and validator enforce this so the exact planner stays near-instant.
- Optimisation priority: (1) maximise on-time jobs, (2) maximise jobs scheduled, (3) minimise lateness, (4) minimise estimated energy cost, (5) earlier finish and deterministic tie-breaks.
- Energy costs use rates stored as integer kobo/hour. Cost numerator = rate × minutes; naira = numerator ÷ 6000. Estimates exclude generator startup, maintenance, materials, labour and other costs.
- Generator is available for working hours when enabled. Grid is usable only inside confirmed windows, or an explicitly assumed window for a conditional plan. Assumed windows never allow marking a job completed until confirmed or removed.
- **Immediate-work baseline:** do ready jobs in earliest-deadline order using the cheapest source available at that moment, without waiting for a later window. Savings are shown only when both plans schedule the same pending jobs; otherwise the difference is stated explicitly.
- **Order acceptance:** adds proposed jobs to a copy of the queue and compares optimised plans. `accept` means confirmed power meets the proposed deadlines without worsening existing work; `accept_conditional` depends on the expected grid window; `review` means the new order fits only at the expense of existing commitments; `cannot_meet` means the requested deadline fails. Pre-existing late/unscheduled jobs are listed separately.

## Intelligent order negotiation

`negotiateOrder(state, proposed)` in `lib/negotiation.ts` extends acceptance when the requested deadline cannot be met while protecting existing commitments:

- Existing jobs that were on time in the existing recommended plan are a hard constraint (`preserveOnTime` in the real optimiser), and no existing job may become late or unscheduled.
- The earliest defensible alternative deadlines are searched on five-minute slots in draft order and the complete deadline vector is revalidated by rerunning the actual scheduler. Multiple proposed orders are relaxed coherently, so individually plausible times that conflict together are never offered.
- Confirmed-power alternatives (`allowAssumed: false`) and expected-grid alternatives (`allowAssumed: true`) are computed separately. A conditional alternative is only labelled conditional when confirmed power cannot validate the same deadlines; ties prefer confirmed power. A later confirmed alternative is shown when it exists.
- The result reports extra estimated energy cost, extra generator minutes, any existing jobs that finish later while staying on time, assumed-grid jobs, and deterministic reasons. When no time up to closing works, no alternative is offered and the reason distinguishes an order that cannot fit even alone from one that would displace existing work.
- **Customer replies** in `lib/replies.ts` are deterministic editable drafts generated from the validated assessment/negotiation state: accept, conditional, alternative, conditional alternative (with optional confirmed fallback) and an honest decline. Nothing is sent automatically; the owner edits or copies the reply.
- In the review dialog, **Use suggested deadline(s)** edits draft fields only, triggers reassessment, and the normal confirm button is still required to add the order. Existing job deadlines are never changed silently.
- Search is bounded (binary search per draft plus final validation). Typical single-order scenarios take tens to a few hundred milliseconds; a worst-case eight-job batch can take longer, which is documented as a limit.

## Power contingency intelligence

`lib/contingency.ts` evaluates the expected electricity window before it fails:

- `analyzeContingency(state)` returns `null` when the recommended plan does not rely on an assumed grid window. Otherwise it compares the recommended plan (expected window occurs) with the fallback plan (`allowAssumed: false`) using the same workload, completed history, working horizon and rates: estimated energy cost, generator runtime, on-time counts, expected-window jobs, fallback jobs at risk and deterministic comparison/summary copy. Fallback risk is stated explicitly; no probabilities or forecasts are invented.
- `latestSafeIntervention(state)` returns the latest five-minute slot where generator power may start if the expected window fails, computed by binary-searching actual scheduler feasibility (`optimize(..., { allowAssumed: false, generatorFrom: T })`) for keeping every pending job on time. At the reported time all deadlines are feasible; five minutes later the protected objective fails.
- It reports `not_applicable` when the plan does not rely on an expected window, `existing_infeasible` when the current workload (including completed history) already misses a deadline, `not_required` when confirmed grid alone suffices, `no_fallback_power` when the generator is unavailable and fallback cannot protect deadlines, and `fallback_cannot_protect` defensively otherwise. None of those cases reports a reassuring start time.
- The reported time assumes: the expected window fails entirely while confirmed grid windows remain; the generator is available from that time onward at the configured rate and is not used for pending jobs before it; all pending jobs must finish on time within working hours on five-minute slots; completed work stays recorded; one machine; constant rates; no start-up/maintenance costs. The UI shows these assumptions in progressive disclosure.
- The next-move hero shows the intervention sentence in plain business language; the schedule panel’s **What if the expected grid doesn’t arrive?** disclosure holds the comparison and assumptions.

## Offline use and installable PWA

- `app/manifest.ts`, `public/icons/*` and `public/sw.js` provide an installable app using the existing brand. The worker precaches the shell, manifest, icons and hashed `/_next/static/...` assets during install, serves navigation network-first with a cached fallback, and serves hashed assets cache-first.
- `/api/*` and RSC payload requests are never cached, queued or replayed. Customer messages typed into the form are never cached. Online navigations refresh the cached HTML and any new hashed assets so deploys do not leave stale HTML with missing assets; old `powerbatch-shell-*` caches are removed on activation.
- `MessageExtractor` and `lib/ai-client.ts` detect offline state, explain that AI extraction needs an internet connection, disable the Extract button and promote manual entry. AI requests are never queued for replay. See [`docs/PWA.md`](docs/PWA.md).
- Offline support requires one complete online visit and a secure context (HTTPS or localhost). Verified in a production build with network disabled: opening/reloading, editing orders, changing power settings and replanning, assessing and adding a manual order, finishing a job, retaining state after offline reload, and the AI limitation message.

## AI extraction contract and safeguards

- `POST /api/extract-orders` accepts `{ message, context }` and returns Zod-validated drafts. Customer text is framed as untrusted JSON data inside delimited tags; prompt-injection attempts are ignored.
- Output schema captures name, customer, job type, copies, pages per document, explicit duration (only if stated), deadline, earliest start and notes. Missing fields are derived deterministically server-side, not trusted from the model.
- Relative dates resolve against the operational date/time in `Africa/Lagos`. “Tomorrow” resolves to tomorrow; vague periods such as “this afternoon” keep the date but leave the clock time null.
- The route uses `chat.completions.parse` + `zodResponseFormat` with `store: false`, no `temperature` (Luna only supports its default), 20s timeout, zero retries and a 1,500-token ceiling. GPT-6 Luna uses `reasoning_effort: 'low'`.
- **Optional demo access gate (retained, currently disabled):** when `AI_DEMO_ACCESS_CODE` is configured, a matching `x-demo-access-code` header is required (constant-time comparison); otherwise the route returns `401 access_denied` with manual fallback copy, and the UI shows the code field. The hosted demo has this variable removed, so no code field is displayed and AI extraction is open to judges.
- **Active public-demo safeguards:** server-side request validation (message ≤2,000 characters, validated shop context), in-memory sliding-window rate limit per client IP (default 8 requests / 10 minutes) plus a per-instance daily cap (default 120), 20-second provider timeout, zero retries, 1,500-token completion ceiling, strict structured output, `store: false`, server-only API key, and a manual-entry fallback on any AI failure. The in-memory limiter is best-effort **per server instance only**; serverless scale-out can create multiple counters and cold starts reset them, so it is not a guaranteed global cap. The current demo intentionally relies on these limits plus Vercel platform protections rather than a login or access code.

## Persistence

Workspace state (business details, printer settings, jobs, completed history, power windows and events) is stored in `localStorage` under versioned key `powerbatch-workspace-v3`, so the same saved state is available online and offline. Invalid, corrupted or older-version data is rejected with a warning and the sample is restored; failed writes continue in memory with a visible warning. Reset sample restores all defaults. The service worker caches only the static app shell, never workspace data or API traffic.

## Checks

```sh
npm test        # 104 domain, acceptance, negotiation, contingency, replies, adoption, estimator, persistence, offline-client, AI schema/route/rate-limit/access tests
npm run typecheck
npm run build
npm run start   # production server after build
```

## Deployment

- Repository: https://github.com/Success625/powerbatch (private)
- Vercel project `powerbatch` under `success-projects-f37140dc`, linked to GitHub `Success625/powerbatch` production branch `main`.
- Production URL: https://powerbatch.vercel.app
- Environment variables are stored in Vercel (Production and Preview) and mirrored locally in `.env.local` (ignored by Git).

## Screenshots

Current production captures for review are in `docs/screenshots/`:
- `desktop-workspace.png`, `mobile-workspace.png`
- `desktop-contingency.png` — recommendation vs fallback and latest safe generator start
- `desktop-negotiation.png` — enforced alternative deadline and customer reply
- `desktop-ai-negotiation.png` — genuine AI extraction into the negotiation flow
- `desktop-offline-ai-notice.png` — offline workflow with AI limitation and manual entry
- `mobile-negotiation.png`
- Earlier AI/acceptance captures: `desktop-ai-review.png`, `mobile-ai-review.png`, `mobile-ai-review-assessment.png`, `desktop-after-ai-order.png`, `desktop-after-grid-failure.png`

The reproducible demo sequence with actual observed values is in `docs/DEMO-SCRIPT.md`.

## Limits

- Single workstation, single day, non-preemptive work, constant hourly rates, one editable expected window in the UI and up to eight pending jobs.
- Alternative deadlines are only offered within today’s working hours; a later day requires a new planning day. Deadline search is deterministic and bounded; typical single-order checks are fast, while a worst-case eight-job batch can take close to a second in the browser.
- The latest safe generator time models generator power as available from that slot onward at the configured rate and ignores generator start-up/switching delays, fuel logistics, maintenance, staffing and real grid forecasts. It is only reported when the current workload is feasible and fallback power protects every pending deadline.
- AI extraction requires network access and a configured key; it never adds orders automatically or makes scheduling decisions, and customer replies use deterministic templates from validated state. Live model output can vary slightly; all values are schema-checked and owner-reviewed.
- The hosted demo is intentionally open for judging; its protection is limited to validation, token/time ceilings and best-effort in-memory rate limits (not a distributed quota or authenticated gate). The optional access-code mechanism remains available for future deployments but is disabled on the current demo.
- Browser-local persistence is per device/browser and is not synced. Offline support requires one complete online visit, a secure context and a supported browser; AI extraction and queued AI replay do not work offline.
- Costs and savings are estimates under stated assumptions; no real customer research, savings or production pilots are claimed.
