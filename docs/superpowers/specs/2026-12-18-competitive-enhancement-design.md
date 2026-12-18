# PowerBatch v1.1 Competitive Enhancement — Design

**Date:** 18 Dec 2026  
**Baseline checkpoint:** tag `v1.1-stable` (`f4c307b`)  
**Status:** Approved for autonomous execution by the product owner's sprint brief.

## Intent

Turn the stable planner into a more useful business assistant without weakening deterministic scheduling or the calm workspace:

1. Recover lost sales by negotiating an achievable later deadline that still protects existing customer commitments.
2. Surface electricity contingency risk before it happens, including a deterministic latest-safe generator switch time.
3. Make the installed app usable offline after one successful online visit, without caching AI requests or messages.

## Non-goals

- No automatic customer messaging or WhatsApp integration; replies are editable, copyable drafts.
- No electricity forecasts, probabilities, measured savings or invented profit.
- No AI-generated feasibility decisions or extra model calls for responses.
- No PWA work merged until both P0 workstreams are integrated and passing.

## Approaches chosen

- **Planner extension:** keep scheduling in `lib/planner.ts`. Add optional generator-availability and commitment-preservation controls to the existing bounded DP optimizer (no new scheduling algorithm). Put negotiation and contingency decisions in focused pure modules (`lib/negotiation.ts`, `lib/contingency.ts`, `lib/replies.ts`) that call the real engine.
- **Alternative deadline search:** lexicographic deadline relaxation over five-minute slots, binary-searching each proposed order in draft order and validating the whole batch with the actual scheduler; existing on-time commitments are a hard constraint. Separately compute confirmed-power and expected-window alternatives; label an alternative conditional only when confirmed power cannot validate it.
- **Contingency:** recommended plan = current optimizer; fallback = optimizer with assumed windows ignored. Latest safe switch time binary-searches the latest five-minute slot where the generator is available from that slot onward, with the expected window removed, while all pending jobs remain on time. No reassuring time when the workload is already infeasible, fallback power is absent, or fallback cannot protect commitments.
- **Customer replies:** deterministic editable templates built from validated assessment and negotiation objects.
- **PWA:** custom App Router-compatible service worker and manifest, no new runtime dependency. Network-first HTML, cache-first hashed assets, explicit exclusion of `/api/*` and RSC payloads, versioned caches populated during install.

## Product integration

- Extend the existing `AssessmentCard` inside manual and AI review dialogs with negotiation outcomes, a one-click "Use suggested deadline(s)" action that only edits the draft and forces reassessment, and copyable customer replies.
- Add a calm intervention sentence to the existing next-move hero and a progressive-disclosure comparison in the existing power/schedule area.
- No new dashboard or navigation section.

## Honest limits

- One working day (up to 12 hours), one machine, up to eight pending jobs, five-minute slots; alternative deadlines beyond today's closing are not offered.
- Generator is the confirmed alternative power source; it is modelled as available from the computed intervention slot onward at the configured rate.
- Offline mode supports the local workspace workflow; AI extraction requires connectivity and falls back to manual entry.
