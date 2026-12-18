# PowerBatch — technical architecture summary

PowerBatch is a single-page Next.js App Router application with an installable offline shell. AI is confined to **reading customer messages into drafts**; every duration estimate, schedule, cost, feasibility, negotiation, contingency and replanning decision is deterministic TypeScript that runs identically in the browser and in tests. The server owns the OpenAI key, schema validation and access/rate safeguards. After one online visit, a versioned service worker caches only the static app shell; workspace state stays in browser `localStorage` and API traffic is never cached.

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
        │  when requested deadlines fail or displace existing work
        ▼
Negotiation (lib/negotiation.ts negotiateOrder, pure)
  • preserve baseline on-time existing commitments via optimizer preserveOnTime
  • search earliest later deadlines on 5-min slots (confirmed and expected-grid separately)
  • revalidate full batch deadline vector with optimize; report cost/gen trade-offs or no alternative
  • lib/replies.ts builds editable copyable customer reply drafts from validated results
        │  owner may adopt draft deadlines (forms only) → reassess → confirm
        ▼
Workspace commit (versioned localStorage v3)
  • jobs / completed history / energy windows / printer / events saved safely
  • UI recomputes plan, economics, contingency and explanations from the new state
        │
        ▼
Power contingency (lib/contingency.ts, pure)
  • recommended plan (expected window) vs fallback (confirmed sources only)
  • comparison: cost, generator runtime, deadlines, jobs at risk
  • latest safe generator start by binary-searching optimize(allowAssumed:false, generatorFrom:T)
```

## Offline flow

```
Online first visit
  app/layout → ServiceWorkerRegistration → /sw.js install
  precache `/`, manifest, icons, HTML-discovered /_next/static/* CSS/JS
Later online navigation
  network-first HTML → refresh cached shell + new hashed assets
Offline
  navigation → cached `/` shell; hashed assets from cache
  localStorage workspace → edit orders, settings, plans, negotiation, completion
  MessageExtractor/lib/ai-client → natural offline message, manual entry; no API call/queue
  /api/* and RSC requests → never intercepted or cached
```

Incoming messages never execute as instructions or code. The model outputs only nullable fields in a strict schema; missing fields, clarification prompts and all numbers (durations, costs, schedules, feasibility) are derived in application code.

## Module map

| Module | Responsibility |
|---|---|
| `app/page.tsx`, `app/layout.tsx`, `app/manifest.ts` | Dynamic server shell with current West Africa date seed; manifest, icons and service-worker registration metadata. |
| `components/ServiceWorkerRegistration.tsx`, `public/sw.js`, `public/icons/*` | Offline shell precache/update, network-first navigation, cache-first hashed assets, API/RSC exclusion; installable web app manifest and icons. |
| `components/WorkspaceApp.tsx` | Client state orchestration: persistence load/save, modal flows, power-event handlers, order acceptance commits, contingency next-action line, fresh/start-fresh transitions, stale-date notice, announcements. |
| `components/MessageExtractor.tsx`, `IncomingOrderPanel.tsx` | Example messages (including Tight deadline), offline notice/guard, calls `/api/extract-orders`, displays errors and manual fallback. |
| `components/OrderDialog.tsx`, `DraftFields.tsx`, `AssessmentCard.tsx` | Manual/AI draft review, estimator display/overrides, live acceptance, deadline negotiation adoption (draft-only + reassessment), editable/copyable customer replies, edit-order impact preview. |
| `components/NegotiationCard.tsx`, `CustomerReplyAssistant.tsx`, `ContingencyDetails.tsx` | Negotiation options/buttons, reply tabs/editor/copy, progressive-disclosure contingency comparison and assumptions. |
| `components/OrderOfWorkPanel.tsx`, `ProductionTimeline.tsx`, `JobsPanel.tsx`, `PowerStrip.tsx`, `EconomicsPanel.tsx`, `SettingsDialog.tsx` | Approved workspace UI: schedule/timeline, contingency disclosure, job queue, power events, economics, business/printer/power settings. |
| `lib/ai/extraction.ts` | Zod raw schema, prompt/context builder, OpenAI SDK call, safe error mapping, missing-field derivation, optional access gate, testable route handler. |
| `lib/ai/rate-limit.ts` | In-memory sliding window per client IP + daily cap per server instance. |
| `lib/ai-client.ts` | Browser fetch wrapper (never sees the API key), offline guard and service-worker connectivity probe; never queues AI requests. |
| `lib/estimator.ts` | Pure duration formula: `setup + copies × pagesPerDocument ÷ throughput`, rounded up to 5-minute slots (min 5). |
| `lib/planner.ts` | Pure bounded DP scheduler with options (`allowAssumed`, `allowGenerator`, `generatorFrom`, `preserveOnTime`), immediate-work baseline, cost comparison, completion snapshots, expected-grid confirm/miss, grid-went-off, earliest completion, cumulative `assessOrder`. |
| `lib/negotiation.ts` | Pure `negotiateOrder`: preserved-commitment deadline search, confirmed vs conditional alternatives, full-vector engine validation, cost/trade-off reasons, no-alternative honesty. |
| `lib/contingency.ts` | Pure `analyzeContingency` and `latestSafeIntervention`: scenario comparison, at-risk jobs, bounded binary-search safe generator slot, explicit assumptions and statuses. |
| `lib/replies.ts` | Deterministic customer reply templates from validated assessment/negotiation; editable and copyable only. |
| `lib/workspace.ts`, `lib/drafts.ts` | Seed/fresh workspace, Zod storage schema + versioned persistence, draft validation, estimate/override interaction, `adoptDeadlines` draft-only helper. |
| `lib/types.ts`, `lib/format.ts`, `lib/money.ts`, `lib/story.ts` | Shared contracts (acceptance, negotiation, contingency), formatting/date helpers, deterministic human explanations. |
| `tests/*.test.ts` | 104 tests covering planner, acceptance, negotiation, contingency, replies, draft adoption, estimator, workspace/persistence, offline client, AI schema/prompt/route/rate-limit/access. |

## How the pieces cooperate

- **AI extraction → estimator:** the model extracts `quantity` (copies) and `pagesPerDocument` separately and never estimates time. `lib/estimator.ts` computes minutes only when both are present and the owner's machine assumptions are valid. Stated durations are kept as overrides; missing data stays manual.
- **Estimator → scheduler:** the accepted/edited minutes are stored on the job. `lib/planner.ts` rounds any duration up to five-minute slots and optimises one non-preemptive resource across the working day (≤12h, ≤8 pending jobs). Priority is lexicographic: on-time count → jobs scheduled → tardiness → estimated energy cost → deterministic tie-breaks.
- **Power model:** energy windows have status `assumed` or `confirmed`. The planner schedules against assumed windows only in conditional plans; a job on an assumed window cannot be marked finished until the grid is confirmed/removed. Grid rates and generator rates are integer kobo/hour; costs are converted only for display.
- **Acceptance:** `assessOrder` optimises three comparisons — current vs with proposed orders (conditional), and the same pair with confirmed power only. `accept` means confirmed power meets the new deadlines without worsening existing work; `accept_conditional` needs the expected window; `review` means an existing job becomes late/unscheduled; `cannot_meet` means the new order itself misses. Pre-existing at-risk jobs are reported separately. The model never decides feasibility.
- **Power events and replanning:** `complete` snapshots the first confirmed ready job immutably and advances the clock; `updateExpectedGrid` confirms or removes the assumed window and advances to its start; `gridWentOff` removes current confirmed availability without advancing time. Every event produces a new pure state, replans only unfinished jobs and keeps completed history untouched. Explanations in `lib/story.ts` are generated from those results.
- **Negotiation:** `assessOrder` and `negotiateOrder` share the same real optimiser. Negotiation never changes existing job deadlines; it edits draft forms only, then `useDraftCheck` calls `assessOrder`/`negotiateOrder` again before the owner confirms. Existing baseline on-time jobs are protected with `preserveOnTime` and a strict risk-rank check. Deadline search is sequential per draft, validated as a full vector, and confirms feasibility separately on confirmed power and with assumed windows. Conditional labels are retained only when confirmed power cannot validate the same deadlines. Customer replies are deterministic templates over these validated results; there is no extra model call and no automatic sending.
- **Contingency:** `analyzeContingency` returns `null` unless the recommended plan uses an assumed window. It compares `optimize(state)` with `optimize(state, { allowAssumed: false })` and computes jobs at risk. `latestSafeIntervention` first rejects not-applicable, already-infeasible, no-generator and no-generator-needed cases, then binary-searches five-minute `generatorFrom` slots where `optimize(..., { allowAssumed: false, generatorFrom: T })` still schedules every pending job on time. Reported assumptions are explicit; no LLM, forecast or probability is involved.
- **Offline/PWA:** `public/sw.js` precaches the fresh shell and HTML-discovered hashed assets during install before `skipWaiting`; activation removes older `powerbatch-shell-*` caches. Online navigation is network-first and refreshes the cached shell plus new hashed assets; hashed assets/manifest/icons are cache-first. `/api/*`, RSC payloads, non-GET and cross-origin requests are never cached. `lib/ai-client.ts` checks connectivity before posting and returns offline guidance without calling the API or queueing a request; `MessageExtractor` disables extraction offline and makes manual entry primary.
- **Persistence and safety:** all changes commit through `validateWorkspace` into versioned `localStorage` (`powerbatch-workspace-v3`); corrupt/outdated data falls back with a visible warning and write failures continue in memory. The OpenAI key exists only in server environment variables. The public demo is ungated for judges; protection comes from request validation, strict schemas, token/timeout ceilings, an in-memory per-IP/daily limiter and manual fallback. That limiter is explicitly best-effort per server instance, not a global quota. An optional access-code gate remains in the route/UI code for future deployments when `AI_DEMO_ACCESS_CODE` is set; it is currently unset and the field is not displayed.
