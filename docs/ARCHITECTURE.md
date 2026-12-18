# PowerBatch — technical architecture summary

PowerBatch is a single-page Next.js App Router application. AI is confined to **reading customer messages into drafts**; every duration estimate, schedule, cost, feasibility decision and replanning event is deterministic TypeScript that runs identically in the browser and in tests. The server owns the OpenAI key, schema validation and access/rate safeguards.

## Request flow at a glance

```
Customer message (text)
        │  POST /api/extract-orders  { message, context(date, now, hours, timezone) }
        ▼
Server route  (app/api/extract-orders/route.ts)
  1. size + JSON + Zod validation
  2. in-memory per-IP / daily rate limit (best effort, per instance)
  3. optional demo access-code gate (server env, constant-time compare; currently disabled on hosted demo)
  4. GPT-6 Luna structured extraction (store:false, reasoning low, strict JSON schema)
  5. strict Zod re-validation + deterministic missing-field derivation
        │  editable OrderDraft[]
        ▼
Owner review dialog (React)
  • copies and pages per document kept separate; missing values stay blank
  • deterministic duration estimate fills editable minutes with its formula
  • owner can edit duration (override) or return to machine estimate
        │  proposed Job(s)
        ▼
Acceptance check (lib/planner.ts assessOrder, pure)
  • optimise current queue vs queue + proposed orders, with and without assumed grid
  • outcomes: accept / accept_conditional / review / cannot_meet
  • earliest completion, extra estimated energy cost, existing-job effects
        │  owner confirms
        ▼
Workspace commit (versioned localStorage v3)
  • jobs / completed history / energy windows / printer / events saved safely
  • UI recomputes plan, economics and explanations from the new state
```

Incoming messages never execute as instructions or code. The model outputs only nullable fields in a strict schema; missing fields, clarification prompts and all numbers (durations, costs, schedules, feasibility) are derived in application code.

## Module map

| Module | Responsibility |
|---|---|
| `app/page.tsx`, `app/layout.tsx` | Dynamic server shell; supplies current West Africa date sample seed and a boolean indicating whether the hosted demo access gate is enabled (never the code). |
| `components/WorkspaceApp.tsx` | Client state orchestration: persistence load/save, modal flows, power-event handlers, order acceptance commits, fresh/start-fresh transitions, stale-date notice, announcements. |
| `components/MessageExtractor.tsx`, `IncomingOrderPanel.tsx` | Example messages, demo-code field, calls `/api/extract-orders`, displays errors and manual fallback. |
| `components/OrderDialog.tsx`, `DraftFields.tsx`, `AssessmentCard.tsx` | Manual/AI draft review, estimator display and overrides, live acceptance card, edit-order impact preview. |
| `components/OrderOfWorkPanel.tsx`, `ProductionTimeline.tsx`, `JobsPanel.tsx`, `PowerStrip.tsx`, `EconomicsPanel.tsx`, `SettingsDialog.tsx` | Approved workspace UI: schedule/timeline, job queue, power events, economics, business/printer/power settings. |
| `lib/ai/extraction.ts` | Zod raw schema, prompt/context builder, OpenAI SDK call, safe error mapping, missing-field derivation, optional access gate, testable route handler. |
| `lib/ai/rate-limit.ts` | In-memory sliding window per client IP + daily cap per server instance. |
| `lib/ai-client.ts` | Browser fetch wrapper (never sees the API key). |
| `lib/estimator.ts` | Pure duration formula: `setup + copies × pagesPerDocument ÷ throughput`, rounded up to 5-minute slots (min 5). |
| `lib/planner.ts` | Pure bounded DP scheduler, immediate-work baseline, cost comparison, completion snapshots, expected-grid confirm/miss, grid-went-off, earliest completion, and cumulative `assessOrder`. |
| `lib/workspace.ts`, `lib/drafts.ts` | Seed/fresh workspace, Zod storage schema + versioned persistence, draft validation and estimate/override interaction. |
| `lib/types.ts`, `lib/format.ts`, `lib/money.ts`, `lib/story.ts` | Shared contracts, formatting/date helpers, deterministic human explanations. |
| `tests/*.test.ts` | 65 tests covering planner, acceptance, estimator, workspace/persistence, AI schema/prompt/route/rate-limit/access. |

## How the pieces cooperate

- **AI extraction → estimator:** the model extracts `quantity` (copies) and `pagesPerDocument` separately and never estimates time. `lib/estimator.ts` computes minutes only when both are present and the owner's machine assumptions are valid. Stated durations are kept as overrides; missing data stays manual.
- **Estimator → scheduler:** the accepted/edited minutes are stored on the job. `lib/planner.ts` rounds any duration up to five-minute slots and optimises one non-preemptive resource across the working day (≤12h, ≤8 pending jobs). Priority is lexicographic: on-time count → jobs scheduled → tardiness → estimated energy cost → deterministic tie-breaks.
- **Power model:** energy windows have status `assumed` or `confirmed`. The planner schedules against assumed windows only in conditional plans; a job on an assumed window cannot be marked finished until the grid is confirmed/removed. Grid rates and generator rates are integer kobo/hour; costs are converted only for display.
- **Acceptance:** `assessOrder` optimises three comparisons — current vs with proposed orders (conditional), and the same pair with confirmed power only. `accept` means confirmed power meets the new deadlines without worsening existing work; `accept_conditional` needs the expected window; `review` means an existing job becomes late/unscheduled; `cannot_meet` means the new order itself misses. Pre-existing at-risk jobs are reported separately. The model never decides feasibility.
- **Power events and replanning:** `complete` snapshots the first confirmed ready job immutably and advances the clock; `updateExpectedGrid` confirms or removes the assumed window and advances to its start; `gridWentOff` removes current confirmed availability without advancing time. Every event produces a new pure state, replans only unfinished jobs and keeps completed history untouched. Explanations in `lib/story.ts` are generated from those results.
- **Persistence and safety:** all changes commit through `validateWorkspace` into versioned `localStorage` (`powerbatch-workspace-v3`); corrupt/outdated data falls back with a visible warning and write failures continue in memory. The OpenAI key exists only in server environment variables. The public demo is ungated for judges; protection comes from request validation, strict schemas, token/timeout ceilings, an in-memory per-IP/daily limiter and manual fallback. That limiter is explicitly best-effort per server instance, not a global quota. An optional access-code gate remains in the route/UI code for future deployments when `AI_DEMO_ACCESS_CODE` is set; it is currently unset and the field is not displayed.
