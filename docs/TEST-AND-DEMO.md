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
- [ ] Fresh browser opens prototype with clear sample entry path.
- [ ] Add/edit job, update rates/window, replan, verify arithmetic by hand.
- [ ] Mark A completed and simulate failure; see changed action, cost and risks.
- [ ] Infeasible scenario clearly warns.
- [ ] AI unavailable fallback (if built).
- [ ] Refresh, reset, empty state; valid and invalid input.
- [ ] Desktop/mobile widths, keyboard, readable color labels.
- [ ] Lint/typecheck/test/build actual commands succeed or record exceptions.
- [ ] Verify production/preview link from fresh browser; repo access correct.
- [ ] README instructions and assumptions accurate; AGENT_LOG has real evidence.
- [ ] Secret scan, no real data, sample scenarios labeled.
- [ ] Capture truthful screenshots/recording of actual working prototype.

## Live result record — leave blank until tested
| Test | Observed result | Pass/fail/unrun | Command/evidence | Commit |
|---|---|---|---|---|
| T01 | | UNRUN | | |
| T03 | | UNRUN | | |
| Others | | UNRUN | | |
