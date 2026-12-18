# Current state — PowerBatch
**18 Dec 2026 | Final release readiness complete under feature freeze; GPT-6 Luna verified; production deployed on Vercel**

## Live deployment
- **Production URL:** https://powerbatch.vercel.app
- **GitHub:** https://github.com/Success625/powerbatch, branch `main`; ungated-public-demo code commit `07ac738` plus this documentation/screenshot/test commit (made public after final security checks).
- **Vercel project:** `powerbatch` (team `success-projects-f37140dc`), connected to GitHub repo `Success625/powerbatch` (production branch `main`), Next.js preset, Node 24.x, region `iad1`. Pushing to `main` produces the production deployment that serves the alias above.
- **Public demo is ungated:** `AI_DEMO_ACCESS_CODE` was removed from Production and Preview; the optional gate code remains in source but disabled and no access-code field is displayed. Six older deployment URLs (built while a gate/code existed) were protected by Vercel Authentication and have been deleted; only the current production deployment remains.
- **Environment variables configured in Vercel (Production + Preview):**
  - `OPENAI_API_KEY` (secret, server-side only)
  - `OPENAI_MODEL=gpt-6-luna`
  - `OPENAI_REASONING_EFFORT=low`
  - `AI_RATE_LIMIT_MAX=8`, `AI_RATE_LIMIT_WINDOW_SECONDS=600`, `AI_DAILY_REQUEST_CAP=120`
  - `AI_DEMO_ACCESS_CODE` intentionally **removed** (hosted demo open to judges; optional gate disabled, field hidden)
- Public unauthenticated fetch verified HTTP 200; no Vercel login required for the production alias.
- Local `.env.local` exists (ignored) with the same OpenAI settings; locally no demo code is configured, so the gate is disabled for development.

## Completed and verified
- **Stack:** Next.js 16.5.1 App Router, React 19.1.10, strict TypeScript 7.0.2, Tailwind CSS 4.3.5, Zod 4.6.7, official OpenAI SDK 7.72.0, Lucide 1.89.0.
- **AI intake (GPT-6 Luna):** preferred default model changed to `gpt-6-luna`, `OPENAI_MODEL` override preserved. Uses `chat.completions.parse` + `zodResponseFormat`, `store: false`, 20s timeout, zero retries, `max_completion_tokens: 1500`, `reasoning_effort: 'low'` (default for Luna, `OPENAI_REASONING_EFFORT` override). Removed `temperature: 0` after confirming Luna rejects it (only default supported).
- **Genuine API verification:** executed through the actual `/api/extract-orders` route locally and on the hosted Vercel URL (not mocked) for complete order, missing pages/duration, multiple orders, informal Nigerian English, today at noon, tomorrow deadline, ambiguous "200 pages for this afternoon", and prompt-injection text. See results below.
- **Prompt review/correction:** prompt tightened for copies vs pages, explicit-only duration, vague time periods (date kept, minutes null), and deadline vs earliest-start phrasing. Live multi-order test exposed “for tomorrow at 10am” being misclassified as earliest start; prompt fixed and re-verified as deadline tomorrow 10:00 with earliestStart null.
- **Duration estimator (`lib/estimator.ts`):** deterministic `setup + copies × pages ÷ throughput`, rounded up to five-minute slots (minimum 5). Defaults 600 pages/hour and 5 min setup; configurable in Power & costs. Captures copies and pages per document separately in extraction/review/job metadata; auto-fills editable production time with visible derivation, preserves explicit/custom overrides with one-click reset to estimate, and leaves duration missing when pages/copies are insufficient.
- **Order acceptance:** deterministic outcomes accept / accept_conditional / review / cannot_meet; cumulative batches; pre-existing issues separated; corrected dependency badge and confirmed-power cost breakdown for accept outcomes.
- **UX improvements:** top Add order opens AI message tab by default; example-message chips; optional gate implementation retained but disabled on hosted demo; auto-scroll to updated schedule after adding; named affected job in review toast; edit-order impact preview; no invented manual deadline; visible "can start now" assumption; settings grid/machine labels clarified; "Today’s schedule", copies/pages wording, mobile 44px event/edit targets, plain grouped toggle buttons, reset confirmation copy, job-name casing preserved, accessibility focus handling.
- **Safeguards:** public demo is ungated; active protections are server-side request validation, strict Zod/structured output, 20s timeout, zero retries, 1,500-token ceiling, `store:false`, server-only key, manual fallback, and in-memory per-IP sliding window (8/10min) + daily cap (120 per instance). The in-memory limiter is explicitly documented as best-effort per server instance, not a guaranteed global cap. Optional access-code gate code remains unused for future deployments.
- **Tests:** **65 passed, 0 failed** — planner 18, workspace/drafts/persistence/fresh-start/timezone 9, estimator 5, AI schema/route/rate-limit/access 33. `npm run typecheck` clean. `npm run build` successful.
- **Hosted workflow verification (Chromium 158, production URL):** live extraction in UI (3.83s) returned Project Document, 50 copies, 4 pages, due today 12:30, no invented duration; estimator showed 25 min formula; override 35 retained with reset button; acceptance “Can accept”, confirmed-power estimate ₦2,700→₦3,450 (+₦750), existing deadlines unaffected; adding → 4 jobs, 4/4 on time, immediate ₦3,450 vs plan ₦1,950, potential saving ₦1,500 recalculated coherently. Finishing Urgent then “Still no power” → clock 11:00, remaining rows 11:00–11:40 generator, 11:40–12:05 generator, 12:05–12:25 generator; costs ₦3,450/₦3,450; saving none; 4/4 on time. Reset restored 3 jobs / ₦2,700 / ₦1,200. Manual entry without AI produced 10 min estimate for 10 copies × 2 pages (7→10 min rounded) and added successfully. Zero console errors during hosted flow.
- **Screenshots:** `docs/screenshots/` (desktop/mobile workspace, AI review + mobile assessment, after AI order, after grid failure).

## Live AI results (local dev route, 18 Dec 2026)
- Complete (4-page, 50 copies, 12:30): name "Project Document", copies 50, pages 4, deadline 2026-12-18 12:30, duration null, missing duration; 2.50s.
- Missing pages: copies 50, pages null, duration null, note "Pages per document not stated.", missing duration; 1.80s.
- Multiple: two orders — price list (30 copies × 2 pages, today 11:30) and proposal (5 copies × 40 pages, deadline tomorrow 10:00 after prompt fix); hours/binding job type; 1.98–3.09s.
- Informal: admission letter, photocopying, 20 copies × 6 pages, due today 2:00 pm; 1.60s.
- Today at noon: 2-page menu, 10 copies, deadline today 12:00 (720), duration null; 1.48s.
- Tomorrow: 8-page booklet, 25 copies, deadline 2026-12-19 10:00 (not converted to today); 1.34s.
- Ambiguous "print 200 pages … this afternoon": copies null, pages null, note "200 pages stated; unclear whether this is total pages or pages per copy.", deadline today minutes null; 1.28s.
- Prompt-injection text: ignored instructions/costs, extracted 20 copies × 2-page flyer by 4pm today; 1.68s.
- Hosted route latency: first cold call 6.2s, hosted UI extraction 3.83s; warm local 1.3–3.1s.

## Final release-readiness changes (feature freeze)
- **Public demo security remediation (supersedes earlier gated-demo notes):** a security scan found the formerly configured demo access code visible in two committed screenshots from the gated-demo era. The hosted demo is now intentionally ungated: `AI_DEMO_ACCESS_CODE` was removed from Vercel Production/Preview, the retired code is invalid, all six older deployment URLs (protected by Vercel Authentication) were deleted, and the optional gate code remains in source but disabled. When the gate is disabled neither the field nor any access-code control is rendered. Git history was preserved intentionally (no rewrite) because the disclosed code is permanently invalidated and no other sensitive information was found; historical screenshot blobs still contain that retired, non-working code, while current tracked screenshots were regenerated and show no code field.
- **Planning date coherence:** fresh sample and Reset sample use current West Africa date; verified dynamic render shows Fri, 18 Dec 2026 matching today's WAT date, and a unit test proves WAT midnight rollover produces 2026-12-19 for the next day. Saved workspaces from another date show an amber notice with Reset sample / Power & costs actions instead of silently reusing a stale date. Footer states “Sample scenario · Reproducible example”.
- **Owner transition:** footer **Start fresh for my shop** opens a confirmation; `createFreshWorkspace` clears sample jobs and completed history while keeping business details, hours, power and printer settings, sets `sample:false`, records `workspace_started`, removes the Sample badge, and immediately opens Power & costs. Verified locally in browser: renamed to “Ada Prints & Copy”, added a own 20-copy × 2-page order (auto-estimate 10 min), persisted after reload, and Reset sample restored the demo. Header Sample badge and footer copy are conditional on `sample`.
- **Architecture and docs:** added `docs/ARCHITECTURE.md`; README updated for setup, capabilities, own-shop transition, ungated public demo, architecture and limitations; DEMO-SCRIPT updated; all seven screenshots regenerated from the ungated hosted UI (no access-code field/text anywhere).
- **Post-remediation hosted re-verification (07ac738 deployment):** fresh unauthenticated visitor saw no access-code UI, today's date, ₦2,700/₦1,200, Reproducible example and Start fresh footer; genuine GPT-6 Luna extraction in **3.39s** returned Project Document / 50 copies / 4 pages / 25 min estimate; acceptance Can accept with confirmed-power alternative; adding produced ₦3,450/₦1,950 and 4/4; Finish Urgent + Still no power produced ₦3,450/₦3,450, 4/4, rows 11:00–11:40 / 11:40–12:05 / 12:05–12:25 Generator; Reset restored ₦2,700/₦1,200; zero console errors; direct API call with no code returned 200 live extraction. Final docs/test commit triggers the final Git-connected Vercel production deployment.

## Residual limits / honest notes
- In-memory rate limiting is per server instance; serverless scale-out/cold starts can reset counters, so it is not a global quota. With the demo intentionally ungated for judges, active public protection is validation + token/timeout ceilings + best-effort per-instance limits + Vercel platform; a shared KV/Redis limiter would be required for a hard global cap. The optional access-code mechanism remains available for future deployment if needed.
- Historical commits `41ee2e0` and `db4e35c` still contain screenshots showing the retired demo access code; the code is no longer accepted anywhere (env removed, old deployments deleted) and all current screenshots are clean.
- Estimator assumes one machine throughput and applies the same page rate to all job types (including binding) unless the owner overrides duration; no finishing-operation model.
- Browser verification remains Chromium-only; live model output can vary slightly but is schema-validated and owner-reviewed.
- Optional PWA/export/sharing were not built; demo video/PDF are separate owner tasks.

## Next
1. Share the public repository URL and ungated hosted demo URL (https://powerbatch.vercel.app) in the submission; no access code is needed.
2. Record the 2-minute demo using `docs/DEMO-SCRIPT.md`, prepare PDF, submit with buffer.
3. After any further code push, confirm the Vercel Git deployment and rerun `npm test`, `npm run typecheck`, `npm run build` and hosted smoke.
