# Product and Frozen MVP — PowerBatch
**Status:** proposed planning freeze, pending organizer briefing.

## Product promise
“Power your business. Protect your profits.”
Energy-aware production planning for electricity-dependent small businesses. Start with a one-workstation printing shop in Ilorin. PowerBatch converts customer requests into jobs, schedules them around electricity constraints and costs, recommends a fallback when conditions change, and makes trade-offs transparent.

## User and problem
Primary user: owner/operator of a small printing/photocopy shop with one production workstation, grid power and an optionally available generator.
Jobs-to-be-done: know what to print next, know whether waiting is worthwhile, fulfill promised times, and understand estimated operating cost. Existing manual batching is the real comparator; do not imply all shops blindly run generators. Actual local willingness to pay and savings remain hypotheses.

## User story and single demo flow
1. Load a clearly labelled synthetic shop scenario or configure a shop.
2. View three pending jobs and their deadlines; add/edit a job manually.
3. Optionally paste a customer message; AI extracts a draft, asks for missing details or leaves them unknown. Owner confirms.
4. Configure current time, grid availability (unavailable/confirmed/assumed/unknown), generator availability and per-hour operating costs.
5. Generate or recalculate a plan. Show the recommended next action, schedule, on-time count, energy cost, and comparator.
6. Confirm a completed job; simulate a grid window failing to materialize. Replan only unfinished jobs, update total cost and compare like-for-like workloads.
7. If a schedule cannot fulfill all commitments, show which orders will be late or unscheduled, reasons, and feasible choices.

## P0: mandatory for an honest, demonstrable MVP
| ID | Capability | Acceptance |
|---|---|---|
| P0.1 | Synthetic demo seed + reset | Repeatable scenario; explicit sample-data banner; no real identities |
| P0.2 | Orders | Add/edit/delete pending orders, validate duration/earliest start/deadline; mark completed; empty states |
| P0.3 | Energy configuration | Rates in naira/hour, status windows, generator availability, current time; invalid values rejected |
| P0.4 | Planning engine | Non-overlapping jobs, no use before release or in past, no grid use outside valid scenario windows, no generator use if unavailable |
| P0.5 | Economic comparison | Compare same jobs, same input costs and time assumptions; display baseline, planned and actual-to-date estimates plus limitations |
| P0.6 | Replanning and risks | Complete past jobs remain immutable; change energy or jobs and replan remaining; late/unallocated jobs visible |
| P0.7 | UI + persistence | Usable desktop and mobile; plan states, errors, reset; local persistence gracefully degrades if unavailable |
| P0.8 | AI build evidence | Agent tasks, human decisions, actual tests and genuine corrections recorded, repository reproducible |

## P1 (only after P0 vertical slice)
- AI natural-language intake with strict schema validation, confirmation, no fabricated missing values, manual fallback; prefer if time and API access allow.
- “What happens if grid doesn't return?” one-click contingency (explicit scenario, no live prediction). The P0 power update already demonstrates the behavior.
- A short plain-language explanation generated deterministically from facts; AI phrasing is optional.
- A “Can I accept this order?” comparison for a new draft order, with added energy cost and deadline change; never call it guaranteed profit.
- Accessible timeline, captions, demo controls, mobile improvements.

If AI intake is dropped, say so in final pitch and description. AI-assisted development still satisfies the published build-with-agent requirement. Do not advertise unbuilt features.

## Explicitly out of scope
Authentication, subscriptions/payments, WhatsApp integration, live electricity prediction, smart meters, native app, multi-tenant infrastructure, inventory, full accounting, machine learning training, autonomous generator control, live customer contact, production deployment of sensitive data.

## Business logic / safeguards
- Single workstation, contiguous non-preemptive jobs in MVP; no overlaps.
- Grid is cheap only if a user-configured scenario allows it; do not claim prediction or live network data.
- An assumed grid window must be distinct from actual availability; owner sees conditional plan and generator alternative where feasible.
- Schedule completion by deadline is evaluated under scenario assumptions, not a guarantee.
- Rate estimates exclude startup costs, variable load, switching downtime, maintenance, materials, labor and other costs unless explicitly modeled.
- Never call energy savings “profit” or “fuel saved” unless data supports that claim. Report energy cost difference and generator runtime avoided; the commercial claim is potential.
- Compare same remaining jobs, historical completed-job cost, prices and conditions. Immediate-work baseline uses available cheaper source when applicable and generator when available; label the strategy.
- Never silently discard unscheduled/late work, invent missing deadlines, or change completed job history.
- Do not give advice about generator installation, fuel handling or electrical wiring. No physical equipment control.

## Success metrics
Demo: all three planned on time; example estimated cost ₦1,200 vs ₦2,700 comparator; 60 minutes generator runtime avoided conditionally; no missed deadlines in the sample. When grid fails, replan remaining work and explain loss of prospective savings. Production validation: compare actual energy expense and on-time fulfillment against shop's existing process over pilot days. No measured results exist yet.

## Commercial hypothesis
Start with 3–5 local shop interviews; then opt-in pilot with 5 shops, benchmark real operations and costs and test willingness to pay. Test transparent pricing only when value is evidenced. Expansion to tailoring/laundry remains future work. PowerBatch stands alone; possible later integration with NaijaLight is not part of the hackathon and must not rely on reused prebuilt code.
