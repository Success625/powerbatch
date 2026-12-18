# Verification & demo record — PowerBatch

All orders, rates and results below are synthetic. The **v1.1 verification record** is current for the submitted application; the earlier v1.0 planning checklist and v1.0 live results are retained with date/commit labels for chronology and are not current instructions.

## Canonical synthetic scenario: Tanke Print Studio (fictional)

Same day at 09:00 WAT, single printing workstation, all orders ready at 09:00, five-minute slots, planning horizon 13:00 (extendable if demonstrating lateness). Generator available all planning hours at ₦1,800/h; grid unavailable before 11:00; 11:00–12:00 is an *assumed* availability window; unknown afterward. Grid cost ₦300/h. No start-up, switching or maintenance costs; constant rates; sufficient machine/generator capacity. Label prominently.

| Synthetic job | Duration | Release | Deadline |
|---|---:|---|---|
| A — Urgent documents | 30 min | 09:00 | 10:00 |
| B — Project handouts | 40 min | 09:00 | 12:30 |
| C — Bulk photocopies | 20 min | 09:00 | 13:00 |

Immediate-work comparator (earliest deadline, no deliberate waiting):
- A: generator 09:00–09:30 = ₦900.
- B: generator 09:30–10:10 = ₦1,200.
- C: generator 10:10–10:30 = ₦600.
- 3/3 on time, 90 generator minutes, ₦2,700 estimated total.

Feasible assumed-grid plan:
- A: generator 09:00–09:30 = ₦900.
- B: assumed grid 11:00–11:40 = ₦200.
- C: assumed grid 11:40–12:00 = ₦100.
- 3/3 conditionally on time, 30 generator minutes, ₦1,200 total.
- Difference ₦1,500 (55.6% lower estimated energy cost), 60 minutes of generator operation avoided *if the grid window arrives*. Both plans do the same work; costs are illustrative estimates, not measured savings.

Confirmed-only fallback: without the expected window, the confirmed-source plan is generator-only at ₦2,700 (generator available). The hero states the intervention: *“If the expected grid has not arrived by 9:30 am, start the generator to protect your customer deadlines.”*

## Disruption demo: grid fails to return

Confirm job A completed at 09:30. Report **Still no power** at the expected window: current time advances to 11:00 and the assumed window is removed. Job A stays recorded. Execute B and C on generator 11:00–12:00, taking ₦1,800 additional estimated cost. Total including A = ₦2,700. 3/3 feasible on time. Estimated savings vs the comparator with the same history = zero. This demonstrates honest replanning when the grid assumption fails.

## Current verification record — v1.1 (18 Dec 2026)

Final release tag `v1.1.0`; runtime code finalized in `f51e421`; docs/screenshots through `42c7ae6` plus the final documentation-readiness commit. Production build (`npm run build && npm run start`) and hosted https://powerbatch.vercel.app verified in Chromium via Playwright.

| Requirement / test | Observed result | Status | Evidence |
|---|---|---|---|
| Canonical sample result | 3 jobs; immediate ₦2,700 / 90 gen min vs conditional ₦1,200 / 30 gen min; ₦1,500 difference; 3/3 on time; same workload | PASS | `tests/planner.test.ts`, `tests/workspace.test.ts`, browser flow |
| Grid failure / replan | After Urgent finished and **Still no power**: history kept, clock 11:00, 2 pending on generator 11:00–12:25, 3/3 on time including completed history, ₦2,700 / ₦2,700, saving none | PASS | Browser flow; planner tests |
| Alternative deadlines protect existing commitments | Rush handouts 45 min due 09:45 (would push Urgent documents late) → confirmed alternative 10:15 am, +₦1,350, +45 generator min; existing Urgent due 10:00 stays on time; candidate validated with `optimize` | PASS | `tests/negotiation.test.ts`, `tests/intelligence-integration.test.ts`, browser flow |
| Requested deadline not offered when it displaces existing work | Review case never offers 09:45; card explains existing job would go late and offers 10:15 only; existing job state unchanged | PASS | Negotiation tests + browser flow |
| Impossible order stays impossible | 600-min Massive booklet due 10:00 → “No later deadline fits today.” reason cites closing 5:00 pm; no adopt button; decline reply has no “ready by” time | PASS | `tests/negotiation.test.ts`, `tests/replies.test.ts`, browser flow |
| Conditional alternatives labelled honestly | Generator off + expected window 11–12: Display banner 20 min due 10:30 → conditional 11:20 am only, “Depends on expected grid power”; adopt reassesses to “Yes, if the expected grid window arrives.” | PASS | `tests/negotiation.test.ts`, `tests/replies.test.ts`, browser flow |
| Multiple proposed orders coherent | Deadlines settled in draft order with later drafts relaxed, then full vector revalidated; batch 30+30 min due 9:30/9:45 → 9:30/10:00 jointly feasible; conflict cases do not offer individually plausible times together | PASS | `tests/negotiation.test.ts`, `tests/intelligence-integration.test.ts` |
| Adoption reassesses before acceptance | **Use suggested deadline** edits draft `dueTime` only, reruns `assessOrder`/`negotiateOrder`, updates reply, and keeps the normal confirm button; existing job deadlines unchanged | PASS | `tests/draft-adoption.test.ts`, browser flow |
| Editable/copyable replies | Accept, conditional, confirmed alternative, conditional alternative (+confirmed fallback) and decline drafts from validated state; Copy writes exact draft to clipboard; nothing auto-sent | PASS | `tests/replies.test.ts`, browser flow |
| Contingency comparison agrees with scheduler | Seed recommended optimize ₦1,200 / 30 gen min / 3/3 vs fallback ₦2,700 / 90 gen min / 3/3; deltas +₦1,500 and +1 hr; same completed history/horizon/rates; risk/intervention fields match | PASS | `tests/contingency.test.ts`, `tests/intelligence-integration.test.ts`, browser disclosure |
| Latest safe intervention feasible; T+5 fails | Seed **9:30 am** feasible (3/3); 9:35 fails Urgent at 10:05. After Urgent completed: **11:50 am** feasible; 11:55 fails Project handouts at 12:35. Matches `optimize` at limit | PASS | `tests/contingency.test.ts` |
| Unavailable fallback / already-infeasible honest | Generator off + expected-only jobs → `no_fallback_power`, at-risk names, no time; late/unscheduled/completed-late → `existing_infeasible`, no time; confirmed grid sufficient → `not_required`; no assumed dependency → `null`/`not_applicable` | PASS | `tests/contingency.test.ts`, browser generator-off scenario |
| Genuine GPT-6 Luna extraction | Tight deadline message via live route/UI: Project Document, 100 copies × 12 pages, due 10:45, estimated 125 min, negotiation 11:35 am. Local production UI **2.85–3.38 s**; hosted production UI **5.89 s**; final hosted API smoke returned 10 copies × 2 pages due 12:30 in HTTP 200 | PASS | Local + hosted browser flows; `/api/extract-orders` smoke |
| Offline / PWA genuine operation | Production + hosted build, network disabled: SW controls page; offline reload and fresh tab served from worker; edited order 40→45 min; rates/planning time changed and replanned; AI notice + Extract disabled; manual Offline flyer 10×2 → 10 min assessed Can accept and added; job finished; offline reload retained state; 15 shell cache entries; zero `/api/`/RSC/customer-message entries; installabilityErrors 0; reconnect recovers | PASS | `tests/offline-ai-client.test.ts`, local + hosted 15-step Playwright flow; `docs/PWA.md` |
| Automated checks | `npm test` **104/104 pass** (66 existing + 13 negotiation + 8 contingency + 8 replies + 2 adoption + 5 integration + 2 offline client); `npm run typecheck` clean; `npm run build` succeeds | PASS | Final commands recorded in `docs/AGENT-LOG.md` Entry 08 |
| Mobile layout | 390 px: no horizontal overflow for seed, expanded contingency disclosure or negotiation dialog | PASS | Playwright mobile viewport + `docs/screenshots/mobile-*.png` |
| Documentation/release checks | README links and screenshot references resolve; bootstrap docs archived with index; sensitive tracked files scan clean; public repo and hosted app verified; final tag `v1.1.0` | PASS | [`docs/AGENT-LOG.md`](AGENT-LOG.md) Entry 08, [`docs/RELEASE-READINESS.md`](RELEASE-READINESS.md) |

## Additional scenarios and invariants (planning matrix)

| ID | Scenario | Acceptance criterion |
|---|---|---|
| T01 | Canonical scenario | No overlaps; 3 jobs; conditional ₦1,200; comparator ₦2,700; difference ₦1,500; equivalent work |
| T02 | Confirmed-only grid | Assumed window not treated as confirmed; valid generator plan or explicit infeasibility |
| T03 | Grid fails after A completion | A history preserved, B/C not before 11:00, total ₦2,700; on-time labels valid |
| T04 | Add urgent new job | Replan same remaining work, protect count of on-time jobs; mark risks, compare identical job sets |
| T05 | Too many orders/time | Explicit unscheduled or late orders with reasons; no false all-on-time |
| T06 | No grid and generator unavailable | No powered jobs scheduled; clear unmet commitments |
| T07 | Grid more expensive than generator | Select lower-cost feasible alternative for equivalent on-time results; no fake savings |
| T08 | Grid window shorter than job | Cannot schedule that non-preemptive job using that grid window |
| T09 | Earliest release after current time | Job cannot start before release |
| T10 | Completed job edited by replan | Historic record not changed or double-counted |
| T11 | Invalid negative rate, zero duration, malformed time | Clear validation; no NaN / crash |
| T12 | Invalid or overlapping windows | Rejected or explicitly normalized according to declared rule |
| T13 | Already overdue pending job | Clearly late, never displayed as on time |
| T14 | Equal-cost ties | Stable deterministic output |
| T15 | Slot rounding | 17 min rounds to 20 for capacity/cost estimate; deadline comparison exact; disclose rounding |
| T16 | Oversized horizon or >8 pending jobs | Guard and explain limit; no browser hang |
| T17 | Empty queue | Helpful empty state, 0 counts, no divide-by-zero |
| T18 | Baseline mismatch on workload | Costs labeled noncomparable / tradeoff; don't claim reduction by dropping work |
| T19 | Refresh / corrupted storage | Restore valid state or graceful fallback; reset sample works |
| T20 | AI extraction returns missing/invalid fields | Human confirms valid draft; no fabricated deadlines |
| T21 | Provider timeout/error | Manual input and scheduler continue; no secret exposed |
| T22 | Prompt-injection text in customer message | Treated as data, not instructions; no external actions or secret access |

## Historical planning checklist — prototype phase (18 Dec 2026, pre-deployment; retained)

This checklist was written while the vanilla prototype was being verified. The annotations record how each item was later resolved; it is not a current test plan.

- [x] Fresh browser opens prototype with clear sample entry path.
- [x] Add/edit job, update rates/window, replan, verify arithmetic by hand.
- [x] Mark A completed and simulate failure; see changed action, cost and risks.
- [x] Infeasible scenario clearly warns.
- [x] Manual fallback verified at prototype stage. *(AI extraction and graceful AI-unavailable fallback were implemented in the Next.js application in v1.0 and retained in v1.1; PWA/offline was later delivered in v1.1.)*
- [x] Refresh, reset, empty state; valid and invalid input.
- [x] Desktop/mobile widths, keyboard, readable color labels.
- [x] Test/build commands succeed. *(Typecheck was added later and is clean in v1.1.)*
- [ ] Verify production/preview link and repository access. *(Completed later: public repo and https://powerbatch.vercel.app verified in v1.0 and v1.1; no access code required.)*
- [x] README instructions and assumptions accurate; `AGENT-LOG.md` has real evidence.
- [x] Secret scan, no real data, sample scenarios labelled.
- [ ] Capture truthful screenshots/recording. *(Screenshots were captured from production in v1.0 and refreshed for v1.1; the narrated demo video and presentation PDF are prepared separately as submission materials.)*

## Historical live result record — deployed Next.js MVP, v1.0 (18 Dec 2026)

> **Historical record:** these results were observed at the v1.0 commits listed below (`d070788` through `07ac738`). At that time the test count was 65, the hosted demo had just been made ungated in `07ac738`, and PWA/offline, negotiation and contingency intelligence were not yet built. Current v1.1 results are above.

| Test | Observed result | Pass/fail/unrun | Command/evidence | Commit |
|---|---|---|---|---|
| T01 | 3 jobs, no overlaps, immediate ₦2,700 vs conditional ₦1,200, ₦1,500 potential saving, 3/3 on time, same workload | PASS | `npm test`; hosted Chromium flow | `d070788` |
| T03 | After Urgent finished at 09:30 and grid marked unavailable: record retained, Project/Bulk 11:00–12:00 generator, total ₦2,700, saving 0, 3/3 | PASS | `npm test`; hosted Chromium flow | `d070788` |
| T04/T18 | Proposed 25-min/50-copy/4-page order: accept confirmed power, extra +₦750, existing unaffected; generator-unavailable assumed-window case returns accept_conditional; different workloads no false savings | PASS | `npm test`; hosted live-AI UI flow | `d070788` |
| T05/T12 | Review case flags existing job pushed out; cannot-meet shows earliest finish; batch cumulatively assessed; invalid windows rejected; edit preview warns on impact | PASS | `npm test`; Chromium browser | `d070788` |
| T06 | No grid and generator unavailable: 0 scheduled, 3 unscheduled warning, 0/3 on time, estimate rows show "—" | PASS | Chromium browser; `npm test` | `d070788` |
| T15 (estimator) | 50 copies × 4 pages at 600 pages/hr + 5 min setup = 25 min; 120 pages → 17 exact → 20 min slot; override preserved; reset to estimate; missing pages stay manual | PASS | `npm test` (estimator 5 + workspace 7); hosted UI | `d070788` |
| T17 | Empty queue: "No jobs yet.", "No orders yet", no 0/0 copy, no estimate shown | PASS | Chromium browser | `d070788` |
| T19 | Versioned v3 persistence after reload; corrupt/older storage restores sample with warning; `setItem` failure warns and continues in memory | PASS | Chromium browser; `npm test` (workspace 7) | `d070788` |
| T20/T21 (live) | Genuine GPT-6 Luna calls through actual app route (local + hosted) for complete, missing pages, multiple, informal English, noon, tomorrow, ambiguous pages/deadline, prompt-injection text; missing duration never invented; provider errors mapped safe. *(Earlier hosted gate test was superseded by the ungated remediation in `07ac738`.)* | PASS | `npm test` (extraction 33); hosted UI flow | `d070788` |
| T22 | Customer text framed as JSON-escaped untrusted data; live injection prompt ignored instructions/costs; XSS UI escaping verified | PASS | Live API test; unit prompt/schema tests; Chromium | `d070788` |
| Build/deploy | `npm test` 65/65, typecheck, production build, Vercel project linked to GitHub, production https://powerbatch.vercel.app returns public 200, live AI + deterministic flows verified hosted, 0 console errors | PASS | See `docs/RELEASE-READINESS.md` historical record | `996dd7b` |
| Final release readiness | Sample uses current WAT date + stale-date notice; Start fresh clears sample and opens settings; custom shop order persists; reset restores demo; hosted live extraction and 4-order replanning re-verified | PASS | Chromium hosted + local; `npm test` 65/65 | `996dd7b` |
| Public demo remediation | Access-code env removed from Vercel Production/Preview; optional gate code remains disabled and no code field is rendered; old deployments deleted (old URL 404); screenshots regenerated with no code field/text; full history text scan clean (retired invalid code only in historical screenshots); ungated hosted live extraction 3.39s, acceptance, add, 4-order replan, reset, zero console errors | PASS | `vercel env ls`, `vercel ls`, curl API no-code 200, Chromium hosted flow, history/image scans | `07ac738` |
