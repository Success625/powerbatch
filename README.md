# PowerBatch
**Power your business. Protect your profits.**

PowerBatch is an energy-aware production planner for small printing and photocopying shops in Nigeria. It helps an owner arrange customer orders around deadlines, working hours, available power and estimated energy costs, check whether a new order fits before committing, and replan when electricity does not behave as expected.

The demonstration uses a fictional shop, **Tanke Print Studio** in Ilorin, with synthetic orders only. PowerBatch does not forecast electricity, control a generator, claim measured savings or use real customer data.

## Stack

- Next.js App Router + React + strict TypeScript
- Tailwind CSS v4
- Zod for request, draft and persistence validation
- Official OpenAI JavaScript SDK for server-side structured order extraction
- Lucide icons
- Local browser storage for the single-day workspace
- Node test runner (`node --test` with `tsx`) for domain and route tests

The scheduling engine in `lib/planner.ts` is pure TypeScript and independent of React and Next.js. The original vanilla prototype is preserved under `legacy/prototype/` for reference only.

## Run locally

Requires Node.js 20+ (developed and verified on Node 24).

```sh
npm install
cp .env.example .env.local
# Add OPENAI_API_KEY to .env.local to enable AI order intake
npm run dev
```

Open `http://localhost:3000`.

Without `OPENAI_API_KEY`, the planner, manual order entry, order acceptance checks, power events and persistence all work normally. The AI intake button shows a clear "not configured" message with a manual-entry fallback.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | For AI intake | Server-side OpenAI key. Never prefix with `NEXT_PUBLIC_`; never commit or log it. |
| `OPENAI_MODEL` | No | Model for structured extraction. Defaults to `gpt-4o-mini`. Must support structured outputs / JSON schema. |
| `AI_RATE_LIMIT_MAX` | No | Requests allowed per client per window (default `8`). |
| `AI_RATE_LIMIT_WINDOW_SECONDS` | No | Rate-limit window in seconds (default `600`). |
| `AI_DAILY_REQUEST_CAP` | No | In-memory daily cap across clients per server instance (default `120`). |

On Vercel, add these in Project Settings → Environment Variables (Production/Preview as needed). Do not create any `NEXT_PUBLIC_` copy of the key. The demo safeguards are intentionally lightweight in-memory limits, not a user account system.

## Demo flow

1. **Initial plan.** The sample has three pending orders: Urgent documents (30 min, due 10:00 am), Project handouts (40 min, due 12:30 pm) and Bulk photocopies (20 min, due 1:00 pm). Generator is ₦1,800/hour, grid is ₦300/hour, and grid is expected (not confirmed) from 11:00 am to 12:00 pm. The planner calculates **₦2,700** for doing ready jobs straight away versus **₦1,200** conditionally, protecting **3/3** deadlines. Figures come from the planner, not hard-coded UI text.
2. **Complete urgent work.** Click **Mark job finished**, confirm the planned generator slot 9:00–9:30 am. The record is kept and the clock moves to 9:30 am.
3. **Expected power fails.** Click **Still no power** and confirm. The clock moves to 11:00 am, the finished job stays recorded, the remaining two jobs are replanned onto the generator 11:00–12:00, the estimate becomes **₦2,700** with no cost difference, and all 3 deadlines remain met.
4. **AI order intake.** Paste into **Incoming work**:  
   *“Good morning, please print 50 copies of my project document. I need them by 12:30 this afternoon.”*  
   Click **Extract order details**. The AI returns an editable draft; because the customer did not state a production time, that field stays blank and is flagged rather than guessed. Fill in production time (for example 30 minutes), review the live acceptance check, then add the order.
5. **Order acceptance.** The review dialog shows the deterministic outcome — can accept, can accept if expected grid arrives, needs review, or cannot meet deadline — plus earliest feasible completion, effect on existing jobs, extra estimated energy cost and any dependence on assumed power. Multiple extracted orders are assessed cumulatively before they are added.
6. **Other power events.** Use **Grid came on**, **Grid went off**, **Generator available**, planning time and rates in **Power & costs**. **Reset sample** restores the demo.

## Deterministic planning assumptions

- One production resource; jobs are contiguous and non-preemptive, so no overlaps.
- Planning is for a single working day of up to 12 hours; time uses five-minute slots. Durations are rounded up to the next five minutes for capacity and cost. Deadline feasibility uses the rounded end time.
- At most eight pending jobs; the interface and validator enforce this bound so the exact planner stays near-instant.
- Optimisation priority is explicit and lexicographic: (1) maximise on-time jobs, (2) maximise jobs scheduled, (3) minimise lateness, (4) minimise estimated energy cost, (5) finish earlier and deterministic tie-breaks.
- Energy costs use rates entered in naira/hour, stored as integer kobo/hour. Cost numerator = rate × minutes; naira = numerator ÷ 6000. Estimates exclude generator startup, maintenance, materials, labour and other costs.
- Power sources: generator if available (all working hours in this model), and grid only inside confirmed windows or an explicitly assumed window when producing a conditional plan. An assumed window never permits marking a job completed until the grid is confirmed or the window is removed.
- **Immediate-work baseline:** do ready jobs in earliest-deadline order using the cheapest source available at that moment, without deliberately waiting for a future window. Savings are only shown when both plans schedule the same pending jobs. If workloads differ, the difference is stated instead.
- **Order acceptance:** adds proposed jobs to a copy of the queue and compares optimised plans with and without them. Pre-existing late/unscheduled jobs are reported separately and not blamed on the new order. Confirmed-only plans determine whether the answer depends on an assumed window.

## Persistence

Workspace state (business settings, jobs, completed history, power windows, events) is stored in `localStorage` under a versioned key (`powerbatch-workspace-v2`). Invalid, corrupted or outdated stored data is rejected with a clear warning and the sample is restored; writes that fail continue in memory with a visible warning. Reset restores the sample workspace.

## Checks

```sh
npm test        # domain planner, acceptance, persistence, draft validation and AI route/schema tests
npm run typecheck
npm run build
npm run start   # production server after build
```

## Deployment

The app is a standard Next.js application ready for Vercel. Build locally with `npm run build`; deploy by importing the repository into Vercel and setting the environment variables above. No database, backend service or API keys are needed for the deterministic planner. Actual hosted deployment requires the owner's Vercel access/credentials and has not yet been published.

## Limits

- Single workstation, single day, non-preemptive work, constant hourly rates, one editable expected window in the UI and up to eight pending jobs.
- AI extraction requires network access and a configured key; it never adds orders automatically or makes scheduling decisions.
- Browser-local persistence is per device/browser and is not synced across devices.
- Costs and savings are estimates under stated assumptions; no real customer research, savings or production pilots are claimed.
