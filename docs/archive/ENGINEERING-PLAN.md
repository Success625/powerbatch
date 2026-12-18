# Engineering plan — PowerBatch
**Planning only. No implementation before the authorized start.**

## Architectural decision
Default: Next.js + TypeScript, Tailwind CSS, optionally shadcn/ui, Zod, Vitest, localStorage and a single optional server-side AI route. Use the agent and versions already available; avoid unnecessary installs. If laptop/network limitations prohibit this stack, choose Vite + React + TypeScript and keep manual mode; only add AI via a safe server-side endpoint. Avoid unnecessary databases, auth, Docker, multiple services, or secret keys in the browser.

Proposed separation:
- UI: dashboard, orders, energy settings, timeline and recommendation, optional intake.
- Domain: job, energy configuration, scenario, schedule, costs, validation.
- Deterministic scheduler: pure functions, no dependence on external API or UI.
- AI adapter (optional P1): structured order draft, never financial calculation or planning truth.
- Local storage adapter: versioned state, safe load/reset, graceful fallback.
- Tests: domain, validation, integration/smoke, demo fixture.
- Delivery: reproducible repo; deployed web app where time/network allows.

## Proposed repository layout (not created)
```
AGENTS.md
docs/
  PRODUCT-SPEC.md
  UI-DESIGN.md
  ENGINEERING-PLAN.md
  BRIEFING-NOTES.md
  SESSION-STATE.md
  AGENT-LOG.md
  TEST-AND-DEMO.md
  SUBMISSION-PLAYBOOK.md
src/
  app/ or pages/
  features/planner/
  features/orders/
  domain/
  lib/persistence/
  lib/ai/         # optional
tests/
README.md
.env.example     # placeholder variable names only
```
Adapt structure to chosen framework; do not duplicate logic or create files merely to match plan.

## Domain contracts (conceptual, not executable)
Use same-day local time (WAT) as integer minutes from midnight on a selected date. No arbitrary Date parsing of ambiguous strings. Convert UI time safely. Time slots default 5 minutes; round job duration up to next slot; align allowed start/end (earliest rounded up, deadline kept exact for completion comparison). Document that this is approximate and reject overnight/multi-day plans in MVP. Bound horizon to ≤ 12 hours and pending jobs to ≤ 8 for full search. Support more only with explicit graceful limits.

| Entity | Required fields / meaning |
|---|---|
| Job | id; display label; duration minutes; earliest start minute; deadline minute; pending/completed; optional quantity and notes |
| Completed job | immutable snapshot of job id, actual/planned-confirmed start/end, source, estimated energy cost and rates used; owner confirmation required |
| Energy settings | planning time and horizon; grid windows with confirmed/assumed status; grid rate kobo/hour; generator available + rate kobo/hour |
| Plan | scenario label; scheduled blocks by job/source/start/end; late and unscheduled jobs; on-time counts; cost in kobo; generator minutes; reasons |
| Comparison | same job set and same current assumptions; immediate-work baseline vs optimizer output, clearly labeled; completed costs included consistently |
| Draft extraction | nullable label, duration, earliest start, deadline, quantity; missing fields and uncertainty; valid only after owner confirms |

Validate rates nonnegative, duration positive, deadline and earliest time valid and within supported date/horizon, grid windows ordered/non-overlapping (or normalize explicitly). Reject impossible or malformed data; if duration exceeds available time, show unscheduled/late rather than failing silently. For pending jobs already overdue, flag lateness; never silently shift deadline.

## Scheduling algorithm (recommended, time-boxed)
Core assumption: one workstation, jobs non-preemptive, source selected for whole job (grid must be valid for every occupied slot). Generator usable only if enabled and rate is known. Ignore startup/switching costs in MVP; disclose it. Confirmed-only and assumed-grid scenarios use explicit windows; no grid use outside those windows.

Prefer a bounded time-slot dynamic-programming search if time allows:
- States: (completed pending-job bitmask, current slot). One best path per state because future feasibility depends only on remaining jobs and current time under our simplified source/cost assumptions.
- Transitions: wait one slot, or schedule any remaining released job that fits horizon with either permitted energy source. A job may be late but never falsely counted as on time. Store predecessor, total tardiness, on-time count and cost. Model completed history separately; never reschedule it.
- Rank final candidates lexicographically: maximize on-time completions, then maximize jobs scheduled, then minimize total tardiness, then minimize estimated energy cost, finally earlier completion/stable ID tie-break. This protects deadlines before savings.
- Within identical state, keep path with greater on-time count, lower tardiness, lower cost, and deterministic tie-break. Because mask fixes count, this is sufficient under declared assumptions. Compare all terminal states or feasible end states, and explicitly return unscheduled IDs.
- Complexity bounded by up to 8 pending jobs × 2^8 masks × ≤ 144 slots × 2 sources. Guard limits and avoid accidental exponential work on oversized datasets.
- Use integer/rational kobo-minute amounts: accumulated sum(rate_kobo_per_hour × minutes), divide by 60 and consistently round displayed cost at the end; avoid repeated per-slot rounding. Historical snapshots freeze rates and assumptions.
- Confirmed-only scenario does not treat assumed windows as available. Assumed scenario may select those windows, labeled as conditional; display comparator and feasible contingency from review time with no assumed grid.

Fallback if exact search is too time-consuming:
Use earliest-deadline and immediate-work schedules plus a small deterministic set of wait/shift candidates, validate every schedule, choose best by same objective; call it a heuristic, not “optimal.” If P0 must ship quickly, begin with baseline and two valid candidates. Never let a heuristic fabricate guarantees. Use brute-force enumeration for only small test fixtures to cross-check if possible.

## Baseline fairness
Baseline policy: execute ready work immediately in a deterministic order (earliest deadline, stable ID), using cheapest permitted source for the entire job at its start, otherwise generator, otherwise wait until a feasible source or flag unscheduled. It does not deliberately defer work to assumed future cheaper windows. For an assumed-grid comparison, baseline sees the same windows and rates; for the failure replan, both plans use updated observed conditions and same completed history. Do not compare unlike workloads silently: show on-time/scheduled counts adjacent to costs and warn if different.
Estimated savings = baseline cost − plan cost. Label negative difference accordingly. An on-time improvement can justify higher cost; show tradeoff instead of hiding negative savings. Do not mistake energy cost reduction for revenue/profit.

## Replanning
Owner advances planning time/updates grid availability and confirms completed work. Recompute pending jobs with no scheduling in the past. In demo: complete A at 09:30 on generator; advance to 11:00; replace assumed grid window with unavailable; plan B/C on generator 11:00–12:00. Total estimated cost includes A (₦900) and remaining (₦1,800) = ₦2,700. If capacity is absent, flag unscheduled jobs. Keep previous plan as a reference only if easy; avoid stale UI. Display updated conditionality and changed cost.

## AI intake contract (optional, highest priority after core)
LLM receives only pasted synthetic request and relevant unit/date context. Return structured draft, not a command to execute. Treat message as untrusted input; no access to other tools, secrets, or settings; prompt injection instructions ignored. Validate fields strictly and cap length; if missing, unclear, invalid or provider unavailable, mark missing or allow manual entry. Human reviews draft before saving. Do not assume deadline or machine rate. Store keys server-side only, use short timeout, no sensitive logs, omit API key from client/repo. Disclose model/tool and limitations.

## Milestone gates (relative to official authorized build hours)
| Gate | Target | Done when |
|---|---|---|
| M0 — setup | 20–30 min | clean repo; stack available; local run; actual start recorded; state/log established |
| M1 — vertical slice | 60–100 min | sample orders+settings → valid plan → KPI output in basic UI; smoke tests |
| M2 — robust core | 60–90 min | validation, baseline, costs, replan/history, infeasible paths, unit tests |
| M3 — product finish | 45–75 min | responsive UI, sample reset, storage, states, meaningful visual polish |
| M4 — AI intake | 45–60 min max | structured draft and fallback; cut if blocked |
| M5 — release | ≥60–120 min before cutoff | test, build, deploy, verify fresh browser, record, PDF, submit early |

Reorder based on official time. If short, P0-only is preferable to half-working AI intake. Minimum demo gate: sample scenario, actual plan, one disruption, actual verification, truthful submission. Do not overrun submission preparation to add a feature. Keep a pre-freeze checkpoint commit.

## Verification and evidence
Run actual commands determined by package scripts (lint, type check, tests, production build), inspect output and record results with timestamp/commit. Manually verify keyboard and phone layouts, refresh storage, sample reset, failure modes and link accessibility. Write honest limitations. Use short commits with clear messages; push on each meaningful milestone. Keep a local backup if network fails.

## Operational safety
No paid services unless explicitly agreed, no production customer data, no API credentials in logs or screenshots, no unsafe generator instructions, no autonomous actions. Use synthetic names/data and do not claim validated traction. For shared lab computer, check repository access, sign out, remove secrets and avoid personal credentials where possible.
