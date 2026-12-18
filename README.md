# PowerBatch
**Power your business. Protect your profits.**

A focused, offline-capable planning prototype for a fictional printing shop in Ilorin. It helps an owner arrange customer jobs around deadlines, available power and estimated energy costs. The prototype does not control a generator, forecast electricity, or claim actual savings.

## Run it
Requires Node.js 20+ for local serving and tests. No installation or third-party runtime dependencies.
```sh
npm test
npm start
```
Open the URL printed by the server (default http://localhost:4173).

You can also run `npm run build` and open `dist/PowerBatch.html` in a modern browser. The standalone version contains the entire app and requires no network for planning. Browser-local storage may be restricted for file URLs; if so, the UI warns and continues in memory. For static hosting, deploy the contents of `dist/` to an approved static host. No API keys or backend are needed. Do not upload until organizer instructions permit.

## Demonstrate
1. Open the sample: three pending printing orders. The model estimates ₦2,700 for immediate work and ₦1,200 for the conditional plan, preserving 3/3 deadlines.
2. Mark the urgent documents finished (confirm the planned time/source).
3. Select “Still no power” and confirm. The planner advances to the expected grid start and replans unfinished jobs. Total estimate becomes ₦2,700 with no energy cost difference, while all three deadlines remain feasible.
4. Edit or add a job, change rates, or use the power settings to demonstrate an infeasible case.
5. Reset the sample when ready to start again.

## Design and implementation
- Human-first flow: next move → power check → order of work → job queue → cost comparison.
- Native browser ES modules, CSS, Node test runner and minimal static server; deliberately no package downloads. 
- Pure deterministic, bounded dynamic-programming planner with 5-minute slots and at most eight pending jobs.
- Immediate-work baseline uses the cheapest permitted source for ready jobs ordered by earliest deadline, without deliberately waiting for a future window.
- Source availability is user-entered; assumed and confirmed power are differentiated. Completion records are immutable during replanning.
- Local browser persistence. No account, external service, AI API or real customer data. AI-assisted implementation is recorded in docs.
- Product code is in src/, styling in styles.css, baseline acceptance tests in tests/.
- The older planning docs in docs/ are reference material. The current implementation and decision record in docs/SESSION-STATE.md take precedence.

## Limitations
Single workstation and same-day horizon of up to 12 hours, non-preemptive work, one grid window editable in the interface, constant per-hour rates and no switching/startup cost, durations rounded up to five-minute slots. Costs are estimates; "on time" is feasibility under the stated assumptions. No measured customer traction or real savings. No natural-language AI intake yet, and no live power or external integration. No public deployment has been performed.

This is a hackathon prototype rather than a production service. Test the real browser UI and revise the pitch to describe only what was actually demonstrated.
