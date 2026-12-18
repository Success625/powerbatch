# PowerBatch v1.1 Competitive Enhancement — Implementation Plan

> **For agentic workers:** execute task-by-task with TDD. Steps use checkbox syntax for tracking. The product owner directed autonomous execution, so no plan-approval pause.

**Goal:** Deliver intelligent order negotiation, proactive power contingency intelligence and verified offline/PWA support on top of stable release `f4c307b`.

**Architecture:** Extend `lib/planner.ts` optimizer options (no new scheduler), add pure `lib/negotiation.ts`, `lib/contingency.ts`, `lib/replies.ts`, integrate into existing dialogs/hero/power UI, then merge an isolated PWA worktree and run production browser verification.

**Tech Stack:** Next.js 16.5.1 App Router, React 19, strict TypeScript, Tailwind v4, Zod, node:test + tsx, Playwright/Chromium for production browser checks.

**Spec:** `docs/archive/superpowers/specs/2026-12-18-competitive-enhancement-design.md` (archived after delivery)

## Global Constraints

- Never silently change an existing job's deadline.
- All feasibility, deadlines, costs and safe intervention times come from `lib/planner.ts`; AI remains extraction-only.
- Do not promise conditional times as certain; never invent forecasts, probabilities or measured savings.
- Keep primary workspace calm; use progressive disclosure.
- Do not deploy until P0 integration, tests, typecheck, build and production browser workflows pass.
- Never cache `/api/*`, AI responses or customer messages in the service worker.

## Review Focus

- Alternative search must protect existing on-time commitments even when the optimizer would otherwise trade one customer for another.
- Batches must be validated jointly; individually feasible alternatives that conflict when accepted together are bugs.
- Latest-safe time must be feasible at its slot and fail at slot + 5 minutes; disabled generator or already-late work must not receive a reassuring time.
- Adopting an alternative must edit only draft forms, trigger reassessment, and require the normal confirm button before adding.
- Offline test must disable network in a real production build after one online visit and exercise edits, settings, planning, assessment and completion.

---

### Task 1: Planner core controls and shared contracts

**Files:** `lib/types.ts`, `lib/planner.ts`, `tests/planner.test.ts`

- [x] Add `OptimizeOptions { allowAssumed?, allowGenerator?, generatorFrom?, preserveOnTime? }`.
- [x] Test and implement `allowGenerator:false`, `generatorFrom`, and `preserveOnTime` priority in `optimize`.
- [x] Add negotiation, contingency and intervention contracts to `lib/types.ts`.
- [x] Run existing planner tests + typecheck; commit.

### Task 2: Negotiation engine (Workstream A, isolated worktree)

**Files:** create `lib/negotiation.ts`, `tests/negotiation.test.ts`

- [x] TDD single-order alternative that protects existing commitments; confirmed vs conditional; no alternative within horizon; existing-displaced review case; batch joint validity; costs/tradeoffs.
- [x] Export `negotiateOrder(state, proposed): OrderNegotiation`.
- [x] Run tests/typecheck; commit on branch, report hash.

### Task 3: Contingency engine (Workstream B, isolated worktree)

**Files:** create `lib/contingency.ts`, `tests/contingency.test.ts`

- [x] TDD scenario comparison (cost, generator minutes, feasibility, jobs at risk, intervention), agreement with `optimize`.
- [x] TDD latest safe time feasible at T and failing at T+5; disabled generator, existing infeasible, not-required, fallback-cannot-protect.
- [x] Export `latestSafeIntervention(state): LatestSafeIntervention` and `analyzeContingency(state): ContingencyAnalysis | null`.
- [x] Run tests/typecheck; commit on branch, report hash.

### Task 4: Reply templates and UI integration (Workstream C/E)

**Files:** create `lib/replies.ts`, `tests/replies.test.ts`, `components/NegotiationCard.tsx`, `components/ContingencyDetails.tsx`; modify `components/AssessmentCard.tsx`, `components/OrderDialog.tsx`, `components/WorkspaceApp.tsx`, `lib/story.ts`.

- [x] TDD `customerReplies(assessment, negotiation, context)` for accept, conditional, alternative, conditional alternative, no alternative; no unsupported promises.
- [x] Add draft adoption helper for deadlines and verify reassessment before confirm.
- [x] Show negotiation section with adopt action and editable/copyable reply in review dialogs.
- [x] Add intervention line in hero and progressive-disclosure contingency comparison in power/schedule area.
- [x] Integrate Workstream A/B, run full suite/typecheck/build; commit.

### Task 5: Offline/PWA (Workstream D, isolated worktree; merge only after Task 4 stable)

**Files:** create `public/sw.js`, `public/icons/*`, `app/manifest.ts`, `components/ServiceWorkerRegistrar.tsx`; modify `app/layout.tsx`, `components/MessageExtractor.tsx`, `next.config.ts`.

- [x] Implement versioned cache install/update, network-first navigation, cache-first `_next/static`, no caching of `/api/*` or RSC, natural offline AI notice + manual fallback.
- [x] Production build + Playwright offline workflow after one online visit; verify with network disabled: open, edit order, settings, schedule, assess, finish, retain state, AI limitation; confirm API not cached.
- [x] Run tests/typecheck/build; commit on branch, report evidence and hash.

### Task 6: Integration, verification, release

**Files:** docs (`README.md`, `docs/ARCHITECTURE.md`, `docs/SESSION-STATE.md`, `docs/AGENT-LOG.md`, `docs/DEMO-SCRIPT.md`, `docs/TEST-AND-DEMO.md`), screenshots in `docs/screenshots/`.

- [x] Merge PWA only after P0 green; resolve conflicts; full `npm test`, `npm run typecheck`, `npm run build`.
- [x] Production server Playwright workflows: negotiation (AI + manual/batch), alternative adoption reassessment, contingency comparison + intervention, offline, canonical demo, zero console errors.
- [x] Verify genuine GPT-6 Luna extraction still works (local route/UI, then hosted).
- [x] Capture clean production screenshots; update docs with actual observed values.
- [x] Commit, push main, verify Vercel production deployment, smoke test hosted URL, report honestly.
