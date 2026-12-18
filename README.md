# PowerBatch
**Power your business. Protect your profits.**

PowerBatch is an energy-aware production planner for small printing and photocopying shops in Nigeria. It helps an owner arrange customer orders around deadlines, working hours, available power and estimated energy costs, check whether a new order fits before committing, estimate production time from printer settings, and replan when electricity does not behave as expected.

The demonstration uses a fictional shop, **Tanke Print Studio** in Ilorin, with synthetic orders only. PowerBatch does not forecast electricity, control a generator, claim measured savings or use real customer data.

**Live demo:** https://powerbatch.vercel.app — open to judges with no login or access code. Genuine AI extraction, manual entry, order acceptance checks and deterministic planning all work directly in the hosted app.

## Stack and architecture

- Next.js App Router + React + strict TypeScript
- Tailwind CSS v4
- Zod for request, draft and persistence validation
- Official OpenAI JavaScript SDK for server-side structured order extraction (default model: GPT-6 Luna, `gpt-6-luna`)
- Lucide icons
- Local browser storage for the single-day workspace
- Node test runner (`node --test` with `tsx`) for domain, estimator, persistence and route tests

The scheduling engine in `lib/planner.ts` and estimator in `lib/estimator.ts` are pure TypeScript and independent of React and Next.js. AI only drafts orders; duration estimation, scheduling, costing, acceptance and power events are deterministic. The original vanilla prototype is preserved under `legacy/prototype/` for reference only. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the concise technical architecture summary and data flow.

## Run locally

Requires Node.js 20+ (developed and verified on Node 24).

```sh
npm install
cp .env.example .env.local
# Add OPENAI_API_KEY to .env.local to enable AI order intake
npm run dev
```

Open `http://localhost:3000`.

Without `OPENAI_API_KEY`, the planner, manual order entry, production-time estimator, order acceptance checks, power events and persistence all work normally. AI intake shows a clear unavailable message with a manual-entry fallback.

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
6. **Other inputs.** Try **Missing pages**, **Two orders**, **Informal** and **Ambiguous** messages to see missing-field prompts, multi-order drafts, informal Nigerian English, and ambiguous page counts/vague deadlines left for owner clarification. A tomorrow deadline is preserved as tomorrow and cannot be added to today’s plan without an explicit date change.
7. **Other power events.** **Grid came on**, **Grid went off**, **Generator available**, planning time, rates and printer settings are in **Power & costs**. **Reset sample** restores the demo.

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

## AI extraction contract and safeguards

- `POST /api/extract-orders` accepts `{ message, context }` and returns Zod-validated drafts. Customer text is framed as untrusted JSON data inside delimited tags; prompt-injection attempts are ignored.
- Output schema captures name, customer, job type, copies, pages per document, explicit duration (only if stated), deadline, earliest start and notes. Missing fields are derived deterministically server-side, not trusted from the model.
- Relative dates resolve against the operational date/time in `Africa/Lagos`. “Tomorrow” resolves to tomorrow; vague periods such as “this afternoon” keep the date but leave the clock time null.
- The route uses `chat.completions.parse` + `zodResponseFormat` with `store: false`, no `temperature` (Luna only supports its default), 20s timeout, zero retries and a 1,500-token ceiling. GPT-6 Luna uses `reasoning_effort: 'low'`.
- **Optional demo access gate (retained, currently disabled):** when `AI_DEMO_ACCESS_CODE` is configured, a matching `x-demo-access-code` header is required (constant-time comparison); otherwise the route returns `401 access_denied` with manual fallback copy, and the UI shows the code field. The hosted demo has this variable removed, so no code field is displayed and AI extraction is open to judges.
- **Active public-demo safeguards:** server-side request validation (message ≤2,000 characters, validated shop context), in-memory sliding-window rate limit per client IP (default 8 requests / 10 minutes) plus a per-instance daily cap (default 120), 20-second provider timeout, zero retries, 1,500-token completion ceiling, strict structured output, `store: false`, server-only API key, and a manual-entry fallback on any AI failure. The in-memory limiter is best-effort **per server instance only**; serverless scale-out can create multiple counters and cold starts reset them, so it is not a guaranteed global cap. The current demo intentionally relies on these limits plus Vercel platform protections rather than a login or access code.

## Persistence

Workspace state (business details, printer settings, jobs, completed history, power windows and events) is stored in `localStorage` under versioned key `powerbatch-workspace-v3`. Invalid, corrupted or older-version data is rejected with a warning and the sample is restored; failed writes continue in memory with a visible warning. Reset sample restores all defaults.

## Checks

```sh
npm test        # 65 domain, acceptance, estimator, persistence, draft, AI schema/route/rate-limit/access tests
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
- `desktop-ai-review.png`, `mobile-ai-review.png`, `mobile-ai-review-assessment.png`
- `desktop-after-ai-order.png`, `desktop-after-grid-failure.png`

The reproducible demo sequence with actual observed values is in `docs/DEMO-SCRIPT.md`.

## Limits

- Single workstation, single day, non-preemptive work, constant hourly rates, one editable expected window in the UI and up to eight pending jobs.
- AI extraction requires network access and a configured key; it never adds orders automatically or makes scheduling decisions. Live model output can vary slightly; all values are schema-checked and owner-reviewed.
- The hosted demo is intentionally open for judging; its protection is limited to validation, token/time ceilings and best-effort in-memory rate limits (not a distributed quota or authenticated gate). The optional access-code mechanism remains available for future deployments but is disabled on the current demo.
- Browser-local persistence is per device/browser and is not synced.
- Costs and savings are estimates under stated assumptions; no real customer research, savings or production pilots are claimed.
