# Verification & demo plan
Planning test specifications, not test implementation or results. All records below are synthetic.

## Canonical synthetic scenario: Tanke Print Studio (fictional)
Same day at 09:00 WAT, single printing workstation, all orders ready at 09:00, 5-min slots, planning horizon 13:00 (may extend if demonstrating lateness).
Generator available all planning hours at ₦1,800/h; grid unavailable before 11:00; 11:00–12:00 is an *assumed* availability window; unknown afterward. Grid cost ₦300/h. No startup, switching or maintenance costs, constant rates, sufficient machine/generator capacity. Label prominently.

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

A feasible assumed-grid plan:
- A: generator 09:00–09:30 = ₦900.
- B: assumed grid 11:00–11:40 = ₦200.
- C: assumed grid 11:40–12:00 = ₦100.
- 3/3 conditionally on time, 30 generator minutes, ₦1,200 total.
- Difference ₦1,500 (55.6% lower estimated energy cost), 60 minutes of generator operation avoided *if grid arrives*. Both plans do same work; costs are illustrative.

Confirmed-only case: without actual confirmed grid, the safe alternative is generator-only at ₦2,700 (if generator is available). Never say expected savings are achieved yet.

## Disruption demo: grid fails to return
Confirm job A completed at 09:30. Advance current time to 11:00 and explicitly update grid window to unavailable. Do not reschedule A. Execute B and C on generator 11:00–12:00, taking ₦1,800 additional estimated cost. Total including A = ₦2,700. 3/3 feasible on time. Estimated savings vs comparator with same history = zero. Show “Grid unavailable: plan updated; projected savings reduced. Existing deadlines still feasible.” This demonstrates value even when grid assumptions fail.

## Additional scenarios and invariants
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

If time limited, prioritize T01–T11, T18, T19 and T21 if AI is implemented. Property checks: every scheduled job appears once; all starts/end fit horizon; no overlap; sources permitted throughout; pending/unscheduled partition complete; costs nonnegative and consistent; on-time count independently recomputed. If possible cross-check small search cases against independent enumerated schedules. Do not claim global optimization if using a heuristic.

## Manual acceptance before submission
- [x] Fresh browser opens prototype with clear sample entry path.
- [x] Add/edit job, update rates/window, replan, verify arithmetic by hand.
- [x] Mark A completed and simulate failure; see changed action, cost and risks.
- [x] Infeasible scenario clearly warns.
- [x] AI unavailable fallback (not built in this tree; manual flow verified).
- [x] Refresh, reset, empty state; valid and invalid input.
- [x] Desktop/mobile widths, keyboard, readable color labels.
- [x] Lint/typecheck/test/build actual commands succeed or record exceptions (no lint/typecheck configured; tests/build pass).
- [ ] Verify production/preview link from fresh browser; repo access correct (no deployment/push authorized yet).
- [x] README instructions and assumptions accurate; AGENT_LOG has real evidence.
- [x] Secret scan, no real data, sample scenarios labeled.
- [ ] Capture truthful screenshots/recording of actual working prototype (QA screenshots taken; demo recording and PDF pending).

## Live result record — deployed Next.js MVP tested 18 Dec 2026
Full evidence, commands and residual limits are in `docs/RELEASE-READINESS.md`; reproducible demo values are in `docs/DEMO-SCRIPT.md`. Earlier prototype/Next-local runs are in Git history.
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
| T20/T21 (live) | Genuine GPT-6 Luna calls through actual app route (local + hosted) for complete, missing pages, multiple, informal English, noon, tomorrow, ambiguous pages/deadline, prompt-injection text; missing duration never invented; provider errors mapped safe; hosted 401 gate + manual fallback | PASS | `node /tmp/opencode/live-test.mjs`; hosted UI flow; `npm test` (extraction 33) | `d070788` |
| T22 | Customer text framed as JSON-escaped untrusted data; live injection prompt ignored instructions/costs; XSS UI escaping verified | PASS | Live API test; unit prompt/schema tests; Chromium | `d070788` |
| Build/deploy | `npm test` 65/65, typecheck, production build, Vercel project linked to GitHub, production https://powerbatch.vercel.app returns public 200, live AI + deterministic flows verified hosted, 0 console errors | PASS | See `docs/RELEASE-READINESS.md` | `996dd7b` |
| Final release readiness | Sample uses current WAT date + stale-date notice; Start fresh clears sample and opens settings; custom shop order persists; reset restores demo; hosted live extraction and 4-order replanning re-verified | PASS | Chromium hosted + local; `npm test` 65/65 | `996dd7b` |
| Public demo remediation | Access-code env removed from Vercel Production/Preview; optional gate code remains disabled and no code field is rendered; old deployments deleted (old URL 404); screenshots regenerated with no code field/text; full history text scan clean (retired invalid code only in historical screenshots); ungated hosted live extraction 3.39s, acceptance, add, 4-order replan, reset, zero console errors | PASS | `vercel env ls`, `vercel ls`, curl API no-code 200, Chromium hosted flow, history/image scans | `07ac738` |

## Live result record — v1.1 competitive enhancement (18 Dec 2026)

Production build (`npm run build && npm run start`) verified in Chromium via Playwright; hosted verification recorded in `docs/SESSION-STATE.md` after deployment.

| Requirement / test | Observed result | Status | Evidence |
|---|---|---|---|
| Alternative deadlines protect existing commitments | Rush handouts 45 min due 09:45 (puts Urgent documents late) → confirmed alternative 10:15 am, +₦1,350, +45 generator min; existing Urgent due 10:00 stays on time; engine validates candidate with `optimize` | PASS | `tests/negotiation.test.ts`, `tests/intelligence-integration.test.ts`, browser flow |
| Requested deadline not offered when it displaces existing work | Review case never offers 09:45; card states existing job would go late and offers 10:15 only; existing job form/state untouched | PASS | Negotiation + browser flow |
| Impossible order stays impossible with no false time | 600-min Massive booklet due 10:00 → “No later deadline fits today.” reason cites closing 5:00 pm; no adopt button; decline reply has no “ready by” time | PASS | `tests/negotiation.test.ts`, `tests/replies.test.ts`, browser flow |
| Conditional alternatives labelled honestly | Generator off + expected window 11–12: Display banner 20 min due 10:30 → conditional 11:20 am only, “Depends on expected grid power”; adopt reassesses to “Yes, if the expected grid window arrives.” | PASS | `tests/negotiation.test.ts`, `tests/replies.test.ts`, browser flow |
| Multiple proposed orders handled coherently | Batch deadlines settled in draft order with later drafts relaxed, then full vector revalidated; batch 30+30 min due 9:30/9:45 → 9:30/10:00 jointly feasible; conflict tests prove individually plausible times are not offered together | PASS | `tests/negotiation.test.ts` (batch cases), `tests/intelligence-integration.test.ts` |
| Adoption reassesses before acceptance; existing deadlines never silently changed | **Use suggested deadline** changes only draft `dueTime`, triggers real `assessOrder`/`negotiateOrder` again, reply updates to accept, confirm button still required; existing jobs unchanged | PASS | `tests/draft-adoption.test.ts`, browser flow |
| Editable/copyable customer replies | Accept, conditional, confirmed alternative, conditional alternative (+confirmed fallback) and decline templates generated from validated state; Copy works and clipboard equals draft; nothing auto-sent | PASS | `tests/replies.test.ts`, browser flow clipboard assertion |
| Contingency comparison agrees with scheduler | Seed recommended optimize ₦1,200 / 30 gen min / 3/3 vs fallback ₦2,700 / 90 gen min / 3/3; deltas +₦1,500 and +1 hr; same completed history/horizon/rates; jobs at risk and intervention match | PASS | `tests/contingency.test.ts`, `tests/intelligence-integration.test.ts`, browser disclosure |
| Latest safe intervention is feasible; T+5 fails | Seed 9:30 am feasible with all 3 on time; 9:35 fails Urgent at 10:05. After Urgent completed, safe time 11:50 am feasible; 11:55 fails Project handouts at 12:35. Matches `optimize` at limit | PASS | `tests/contingency.test.ts` (T and T+5 assertions) |
| Unavailable fallback / already-infeasible workloads handled honestly | Generator off + expected-only jobs → `no_fallback_power`, at-risk jobs named, no time; late/unscheduled/completed-late workload → `existing_infeasible`, no time; confirmed grid sufficient → `not_required`; plan without assumed window → `null`/`not_applicable` | PASS | `tests/contingency.test.ts`, browser generator-off scenario |
| Canonical demonstration remains correct | Seed still ₦2,700 vs ₦1,200, 3/3, ₦1,500; finish Urgent → 9:30; Still no power → 11:00, 2 pending, 3/3, ₦2,700; browser zero console errors | PASS | `verify-p0.mjs` production browser flow |
| Genuine GPT-6 Luna extraction remains operational | Tight deadline message via real app route/UI: Project Document, 100 copies × 12 pages, due 10:45, estimated 125 min, negotiation 11:35 am; 2.85–3.38 s local production; hosted verification recorded in SESSION-STATE | PASS | Browser + `/api/extract-orders` live calls |
| Offline/PWA genuine operation | Production build, network disabled: SW controls page; offline reload and fresh tab served from worker; edited order, changed rates/planning time and replanned, offline AI notice + manual fallback, assessed and added manual order, finished job, offline reload retained state; 15 shell cache entries, zero `/api/`/RSC/customer-message cache hits; installabilityErrors 0 | PASS | `verify-offline-integrated.mjs` 15-step flow, `tests/offline-ai-client.test.ts` |
| Automated checks | `npm test` 104/104 pass; `npm run typecheck` clean; `npm run build` succeeds; tests cover negotiation 13, contingency 8, replies 8, adoption 2, integration 5, offline client 2 + existing 66 | PASS | Local command output |
| Mobile layout | 390 px: no horizontal overflow for seed, expanded contingency disclosure, or negotiation dialog | PASS | Playwright mobile viewport + screenshot |
