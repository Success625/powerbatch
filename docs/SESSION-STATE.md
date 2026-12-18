# Current state — PowerBatch
**18 Dec 2026 | Next.js MVP implemented and locally verified; live OpenAI and Vercel access pending owner credentials**

## Repository
- Private GitHub repository: **https://github.com/Success625/powerbatch** (account `Success625`), default branch `main`.
- History preserved from the vanilla prototype (`3e60a7f` baseline, `2f60691`, `4591c51`); baseline was pushed before migration (`4591c51`).
- Next.js migration commit `d434cef`; release/polish commit `2becdd1`. The old vanilla prototype is preserved read-only under `legacy/prototype/` and is not built.
- No secrets or `.env.local` committed. `.env.example` contains placeholders only.

## Completed and verified
- **Stack:** Next.js 16.5.1 App Router, React 19.1.10, strict TypeScript 7.0.2, Tailwind CSS 4.3.5, Zod 4.6.7, official OpenAI SDK 7.72.0, Lucide icons, Node test runner via `tsx`. Dependency versions satisfy the environment's 7-day minimum release age.
- **Workspace:** Tanke Print Studio sample; editable business name, planning date, working hours, planning time, grid-on-now with confirmed-until, expected/confirmed grid window, generator availability, generator and grid costs in ₦/hour. Sample figures are computed by the planner (₦2,700 immediate vs ₦1,200 conditional, ₦1,500 potential saving, 3/3 on time).
- **Deterministic domain (`lib/planner.ts`):** bounded exact DP (5-minute slots, single resource, non-preemptive, one working day ≤12 h, ≤8 pending jobs), completed history preservation, confirmed vs assumed power, immediate-work baseline, cost comparison, `complete`, `updateExpectedGrid` (arrived/missed), `gridWentOff`, `earliestCompletion`, and `assessOrder` with outcomes `accept`, `accept_conditional`, `review`, `cannot_meet`, cumulative batches, pre-existing issue separation, and deterministic human copy.
- **AI order intake:** `POST /api/extract-orders` with Zod request/response validation, strict structured output via `chat.completions.parse` + `zodResponseFormat`, prompt-injection-resistant framing of customer text as data, relative-date resolution against operational date/time, deterministic missing-field derivation (no invented duration/deadline/customer), provider timeout/error/refusal handling, manual fallback, and in-memory per-IP/daily limits (env-configurable). No API key is read at module import or exposed to the client.
- **Order intake & acceptance UI:** manual entry and AI message extraction, editable draft review, missing-field clarifications, tomorrow/other-day deadline blocked rather than reinterpreted, cumulative acceptance card with earliest completion, existing-job effects, extra estimated cost and conditional dependency, owner confirmation before adding. Multi-draft review was verified in the browser with a mocked `/api/extract-orders` response (not a live OpenAI call).
- **Dynamic replanning:** finish next confirmed job, grid came on, still no power / expected window missed, grid went off, generator availability changes via settings, new orders accepted, reset sample. Explanations are generated deterministically from actual plan state.
- **Persistence:** versioned `powerbatch-workspace-v2` in `localStorage`; reload persistence, corrupt/outdated-state fallback with warning, write-failure in-memory continuation with warning, and reset verified in browser.
- **Tests:** `npm test` → **54 passed, 0 failed** (18 planner/acceptance, 6 workspace/drafts/persistence, 30 AI schema/route/rate-limit). `npm run typecheck` → clean. `npm run build` → success. Detailed evidence in `docs/RELEASE-READINESS.md`.
- **Browser verification (Playwright-driven HeadlessChrome 158, dev and production `next start`):** canonical workflow (₦2,700 vs ₦1,200, 3/3; finish Urgent; Still no power → clock 11:00, completed retained, generator replan 11:00–12:00, ₦2,700, 3/3), reload persistence, reset, manual add/edit/remove and validation, all four acceptance outcomes, mocked multi-draft AI review with missing duration and tomorrow deadline block, settings validation/no-power/Grid came on/Grid went off, empty queue, all finished, 8-job cap, XSS text escaping, keyboard focus/Escape/focus-return, dialog focus trap, 1440/390/320 responsive overflow and contrast audit.
- **Production readiness:** production server serves app with security headers (`nosniff`, `DENY`, referrer policy, permissions policy, no `x-powered-by`). API guards verified live on production server: malformed JSON → 400, oversized body → 413, missing key → 503 with safe message. No deployment has been performed.

## Outstanding blockers (require owner)
1. **Live OpenAI verification:** `OPENAI_API_KEY` is not set in the environment and no `.env.local` exists. Required variables: `OPENAI_API_KEY` (server-side only, never `NEXT_PUBLIC_`), optional `OPENAI_MODEL` (default `gpt-4o-mini`), optional `AI_RATE_LIMIT_MAX` (8), `AI_RATE_LIMIT_WINDOW_SECONDS` (600), `AI_DAILY_REQUEST_CAP` (120). Set in `.env.local`, restart dev server, then run the sample message from README. Real model output has not yet been observed.
2. **Vercel deployment:** no Vercel CLI, token or authenticated session exists in this environment. Once access is supplied, configure the same environment variables in Vercel, deploy, and verify the live URL in a fresh browser.

## Not built / limits
- Single workstation, single day, one UI editable expected window, constant hourly rates, ≤8 pending jobs, non-preemptive jobs. Costs are estimates; no real customer savings or fuel claims.
- Rate limiting is in-memory per server instance (not distributed across serverless instances); no account system by design.
- Browser verification is Chromium-only (headless); Firefox/Safari and physical devices untested.
- Optional deferred items: deterministic throughput-based duration estimation, PWA install, plan export/sharing. Demo recording and ≤5-slide PDF are not produced by this engineering workstream.

## Next
1. Owner adds `OPENAI_API_KEY` to `.env.local` (or confirms a model via `OPENAI_MODEL`); verify one real extraction and error/fallback behavior.
2. Owner provides Vercel access/credentials or runs deployment; set environment variables; verify hosted app end-to-end.
3. Record the 2-minute demo, prepare the PDF, confirm submission requirements and submit with buffer.
