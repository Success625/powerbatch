# Release readiness report — PowerBatch (Next.js MVP)

**Date:** 18 Dec 2026
**Repository:** private `Success625/powerbatch`, branch `main`
**Commits:** `3e60a7f` prototype baseline · `4591c51` baseline pushed · `d434cef` Next.js migration · `2becdd1` focus/empty-state/headers fixes
**Browser:** Playwright-driven HeadlessChrome 158 on Linux, dev server and production `next start`
**Note:** the earlier prototype release report is superseded by this document (history is in Git).

## 1. Stack and architecture

- Next.js 16.5.1 App Router, React 19.1.10, strict TypeScript 7.0.2, Tailwind CSS 4.3.5, Zod 4.6.7, OpenAI SDK 7.72.0, Lucide 1.89.0. Versions were chosen as current stable releases allowed by the environment's 7-day `min-release-age` policy.
- Pure domain in `lib/planner.ts` (no React/Next/network), shared types in `lib/types.ts`, formatting in `lib/format.ts` / `lib/money.ts`, versioned workspace/drafts in `lib/workspace.ts` / `lib/drafts.ts`, deterministic copy in `lib/story.ts`.
- AI route in `app/api/extract-orders/route.ts` + `lib/ai/extraction.ts` + `lib/ai/rate-limit.ts`; browser client in `lib/ai-client.ts`.
- React components in `components/` for workspace orchestration, timeline, plan, jobs, power strip, economics, incoming order extraction, draft review/acceptance, settings and confirmations.
- Old vanilla prototype preserved under `legacy/prototype/` as reference; excluded from build/typecheck.

## 2. Actual commands and outcomes

| Command | Result |
|---|---|
| `npm install` | Installed locked dependencies; no vulnerabilities check run; esbuild postinstall warning only (tooling works) |
| `npm test` | **54 tests passed, 0 failed** (planner 18, workspace/drafts 6, AI extraction/route/rate-limit 30) |
| `npm run typecheck` | Exit 0 (`tsc --noEmit`) |
| `npm run build` | Exit 0; compiled and type-checked; routes `/` dynamic, `/api/extract-orders` dynamic, `/icon.svg` static |
| `npm run dev` + Playwright browser | Full UI verification described below |
| `npm start` (production build) + Playwright + `curl` | Canonical flow, persistence, responsive check and API guards verified; no dev overlay; normal page load had 0 console errors |
| `curl` API guards | Malformed JSON → 400; body >16KB → 413; valid message without key → 503 `not_configured` |
| Security headers check | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, no `X-Powered-By` |
| `gh repo view/list` | Private repo exists; baseline and migration commits pushed to `origin/main` |

## 3. Browser verification (executed)

### Canonical workflow (dev and production)
- Fresh sample: economics **₦2,700 immediate / ₦1,200 PowerBatch plan**; potential savings **₦1,500**; **3/3** on time; rows Urgent 09:00–09:30 Generator, Project 11:00–11:40 Expected grid, Bulk 11:40–12:00 Expected grid.
- Mark Urgent finished (confirmation shows 9:00–9:30 generator, clock to 9:30): Finished list keeps “Urgent documents · 9:30 am · Generator”, 2 pending / 1 finished, plan still conditional ₦1,200 with ₦900 history included.
- “Still no power” confirmation moves clock to 11:00; Urgent stays finished; Project/Bulk replan 11:00–11:40 and 11:40–12:00 on generator; hero “Power didn’t return. Start with project handouts.”; total **₦2,700 vs ₦2,700**, no cost difference, **3/3** on time; planning history cost ₦900 noted.
- Reload after hydration restores clock 11:00, completed record, two replanned rows and ₦2,700/₦2,700 from version 2 `localStorage`.
- Reset sample restores three jobs and ₦2,700/₦1,200.

### Order management and acceptance
- Manual add with missing fields highlighted; live assessment before adding. Invalid duration/quantity/reversed times rejected; tomorrow deadline blocked with explicit “outside today’s plan” message (not reinterpreted).
- Add Business cards (25 min, 100 qty, Ada, due 10:30) showed **Can accept — works on confirmed power**, existing plan still uses expected grid, extra estimated cost **+₦750**, earliest feasible 9:00–9:25 generator, existing deadlines unaffected. Added → 4/4 on time, costs updated; edit to 35 min/10:20 saved; reversed edit showed alert and disabled Save; remove via confirmation restored 3 jobs and ₦2,700/₦1,200.
- Conditional outcome verified with generator unavailable and only an assumed 11:00–12:00 window: **If grid arrives**, depends on expected grid, extra +₦75, existing deadlines unaffected.
- Review outcome verified in a 09:00–10:00 generator-only day: new 20-min order due 09:30 stayed on time while existing 45-min job became unscheduled; card listed existing job worse off and warned the cost change is not like-for-like; button “Accept anyway & update plan”.
- Cannot-meet outcome verified: 30-min order due 09:20 → earliest finish 09:30, not scheduled, button “Add anyway — deadline at risk”.
- Cumulative AI review UI verified with a mocked 200 extraction response: two drafts reviewed together; missing production time flagged on draft 1; tomorrow deadline blocked on draft 2; after fixing date both assessed together (5/5 on time, +₦1,500 estimate) and added with `origin: 'ai'`, quantity and duration persisted. This was a mocked network response, not a live OpenAI call.
- AI route failure path verified live without a key: 503 message displayed in Incoming work with “Enter this order manually instead”; manual fallback opened with the original customer message preserved in Notes.

### Power settings, events and edge states
- Settings defaults and validation verified: closing before opening, grid window end before start rejected; grid-on-now, expected window, rates, generator and planning date editable.
- No-power state (no window, generator off): “There’s no workable plan yet.”, hero cost “—”, 0/3 on time, all three explicitly unscheduled, both cost figures “—”, explicit “no energy estimate to compare” note; persisted across reload.
- Generator unavailable with assumed window: Urgent unscheduled with warning, Project/Bulk conditional on expected grid, 2/3 on time; economics states plans schedule different jobs and shows no false savings.
- Grid came on after Urgent finished: clock 11:00, hero uses confirmed grid 11:00–11:40 for Project and 11:40–12:00 for Bulk, costs ₦1,200/₦1,200, 3/3; power strip offers “Grid went off”.
- Grid went off: clock stays 11:00, grid window removed, remaining jobs replan on generator, hero “Grid power went off…”, costs ₦2,700/₦2,700, 3/3, completed history retained.
- All finished state: 0 pending / 3 finished with sources and times, “That’s the work done for today.”, ₦1,200/₦1,200, 3/3.
- Empty queue: “A fresh day starts here.”, “No orders yet…”, cost figures “—” with no estimate note, no 0/0 copy.
- 8-job cap: both Add buttons disabled and note shown; mocked AI draft at cap shows limit alert and disabled Add.
- XSS text in job name rendered as literal text (`window.__xss` undefined, zero `<img>` tags); 8-job mobile view had 0 horizontal overflow at 390px.

### Accessibility, layout and resilience
- No horizontal overflow at 1440×1000, 390×844, 320×700; mobile timeline hidden with full accessible plan list retained; long name wrapping verified.
- Modal audit: initial focus on first form field (order manual, settings) or Cancel (confirmations); Tab stays trapped; Escape closes; focus returns to triggering control; all visible buttons/inputs have accessible names; reset control 25px height.
- Contrast audit over visible text returned no failures; palette uses darker muted text (`#5d6b63`, power strip `#56645c`) and passes AA on reviewed backgrounds.
- Corrupt JSON and outdated version storage restore sample with warning; reset clears warning and writes version 2; simulated `localStorage.setItem` failure warns “Changes may not be saved on this device.”, continues in memory, recovers on reload.
- No console errors or warnings on normal load in dev or production; the only console error observed was the browser logging the intentional 503 HTTP response when testing AI without a key.

## 4. Defects found and fixed during migration

- Fixed duplicated grammar in acceptance explanation (“would make … would go from…”).
- Added non-like-for-like warning when a review outcome drops existing work; avoided presenting lower cost as savings.
- Fixed timeline readability: short jobs were <40px wide across the full 09:00–17:00 workday; timeline now focuses on the active part of the day in whole hours (09:00–13:00 for sample), preserving axis clarity and label ellipsis.
- Fixed dialog initial focus and focus return on close/Escape; settings and order dialogs now focus first field, confirmations focus Cancel.
- Fixed reset link tap target (21px → 25px).
- Replaced ₦0 estimate rows with “—” when no pending work can be scheduled and there is no history; clarified empty-queue cost copy.
- Added production security headers and disabled `X-Powered-By`.

## 5. Deployment and environment status

- **Local production build verified.** Ready for Vercel as a standard Next.js app (no `vercel.json` needed).
- **Required/optional env vars:** see `.env.example` — `OPENAI_API_KEY` (required for AI intake, server-side only), `OPENAI_MODEL` (default `gpt-4o-mini`), `AI_RATE_LIMIT_MAX` (8), `AI_RATE_LIMIT_WINDOW_SECONDS` (600), `AI_DAILY_REQUEST_CAP` (120).
- **GitHub:** private repo `Success625/powerbatch` created/pushed using authenticated `gh` CLI. No secrets in repo; `.env*` ignored except `.env.example`.
- **Not verified / blocked:**
  - No live OpenAI call has been executed: no `OPENAI_API_KEY` is configured locally. Live extraction behavior (including model schema compatibility) remains to be confirmed after the key is supplied.
  - No Vercel deployment has been performed: no Vercel CLI session, token or environment credentials exist here.

## 6. Residual risks

- AI rate limits are in-memory per server instance; serverless scale-out weakens the cap. Acceptable for a demo safeguard, not billing-grade protection.
- Browser verification is Chromium-only; Firefox/Safari and physical mobile devices are untested.
- The OpenAI default model should be checked against the owner's account access once the key is provided; override with `OPENAI_MODEL` if needed.
- Single-day planner boundary: orders for another day are deliberately blocked in review rather than dropped or silently moved.
- Optional PWA/offline shell, throughput-based duration estimation and plan export were not built; the planner already works offline once loaded except AI calls.
