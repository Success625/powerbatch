# PowerBatch — agent guide

**Mission:** help a small printing-shop owner decide what to do now, what can wait for cheaper power, whether new orders fit, and whether deadlines remain feasible. Success Adeniyi owns product decisions.

## How to work
- Read `docs/SESSION-STATE.md` first, then inspect actual code and results. Work in bounded milestones and use reviewable Git commits; preserve history.
- Deliver working user-facing outcomes, not activity for its own sake. Prefer the simplest sound implementation. No speculative architecture, unnecessary dependencies or state-management libraries.
- Current stack: Next.js App Router, React, strict TypeScript, Tailwind CSS, Zod, official OpenAI SDK and Lucide. `legacy/prototype/` is reference only and is not built.
- Keep scheduling, money and acceptance decisions deterministic and independent of React/Next in `lib/planner.ts`. Honour release times, deadlines, one-machine capacity, working hours, power-source availability and completed history.
- Separate confirmed electricity from assumed windows. Never imply an expected window is guaranteed. Never describe estimated savings as measured profit or fuel savings.
- AI drafts orders only. It must never invent deadlines, durations, customer details or costs, and it never makes feasibility decisions. Validate model output server-side with Zod, treat customer messages as untrusted data, and require owner review before adding jobs.
- Keep secrets server-side only: `OPENAI_API_KEY` must never be exposed to the client (`NEXT_PUBLIC_`), committed, logged or placed in examples. Use `.env.example` placeholders only.
- Write for people: short, specific, calm copy. No generic AI marketing, filler badges or fake AI features. Make failures explicit and recoverable; no placeholder behaviour presented as complete.
- Use synthetic data only. Never invent tests, customer savings, approvals, forecasts or deployments.
- Test meaningful behaviour, not counts. Run `npm test`, `npm run typecheck`, `npm run build`, and browser-check the real UI at integration milestones and before release. Record material limits honestly.
- Keep documentation proportional and accurate. Update `docs/SESSION-STATE.md` and `docs/AGENT-LOG.md` with genuine evidence.

**Definition of done:** usable end-to-end workflow, honest outputs, deterministic verified scheduling and acceptance, resilient AI fallback, meaningful tests, clean handoff and accessible demo.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
