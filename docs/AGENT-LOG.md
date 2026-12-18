# AI assisted build — evidence log

## Entry 01: initial working vertical slice (18 Dec 2026)
- Participant asked to begin implementation, prioritize natural/human design, meaningful tests, excellent engineering and concise persistent agent instructions.
- Agent contributed a local prototype, compact AGENTS.md, pure scheduling engine, HTML/CSS/JavaScript interface, state persistence, settings, order management, scenario controls, source export and eight domain tests.
- Agent selected dependency-free browser/Node stack for laptop/network simplicity; owner review pending.
- Verified using Node: sample comparator ₦2,700 vs conditional ₦1,200; 3/3 deadlines; failure after completion preserves history and produces ₦2,700, no difference. Additional tests cover actual/assumed grid, no power, urgent order, expensive grid, short window, invalid inputs, overdue work.
- Agent reviewed the initial engine output and revised equal-quality tie breaking to prefer prior deadlines and starts. Tests rerun after adjustment.
- Browser verification attempt failed because Chromium executable wrapper could not locate the actual binary, not because of a confirmed application defect. A real browser check is still required. No screenshot or live UI result is claimed.
- No external AI service was used inside the product. No human review of the source has yet been recorded. Record the participant's actual review when it occurs.
- Additional verification: generated initial dashboard markup contains expected sample labels and cost values; standalone build and embedded JS parse passed; local server served HTML/JS/CSS. Interactive browser test still unverified.

## Entry 02: browser verification and release fixes (18 Dec 2026)
- Release/product-quality workstream. Read `AGENTS.md`, `README.md`, product spec, session state, source, tests and styles before acting.
- Repository did not exist; ran `git init -b main`, added `dist/` to `.gitignore`, scanned for secrets, and made clean baseline commit `3e60a7f` (19 files, no generated output).
- Ran `npm test` (8/8 pass) and `npm run build` (success). Started `node server.mjs` on port 4173 and exercised the app in a real browser (Playwright-driven HeadlessChrome 158).
- Verified canonical sample workflow: ₦2,700 immediate vs ₦1,200 conditional plan, 3/3 deadlines feasible; marked Urgent documents finished (recorded at 9:30 am, clock moved); selected "Still no power" → clock 11:00, completed job retained, Project/Bulk replanned 11:00–12:00 on generator, total ₦2,700 vs ₦2,700, no cost difference, 3/3 feasible.
- Exercised add/edit/remove orders with invalid-input rejection, settings validation and grid-field toggling, refresh persistence, no-power state, grid-arrived branch, finish-all, empty queue, 8-job cap, HTML/script injection text, 90-character name wrapping, corrupted/unavailable storage fallbacks, reset, keyboard tab/focus/Escape flow, and desktop/mobile layouts (1440, 390, 320; no horizontal overflow).
- Found and fixed release defects in `2f60691`: missing favicon 404; power-strip copy contrast 4.44–4.47:1 raised to ≥5.30:1; timeline job labels clipped mid-word now ellipsized; 18px summary disclosure target raised to 24px; unworkable-plan hero showed ₦0 now "—" with explanation; empty queue showed "0/0 orders on time" now "No orders yet". Changes limited to `index.html`, `styles.css` and small copy lines in `src/app.js`.
- Re-ran `npm test` (8/8) and `npm run build` after fixes; repeated browser regression on the dev server, the built `dist/` under a `/powerbatch/` subpath, and standalone `dist/PowerBatch.html` via `file://`: all passed with 0 console errors.
- Checked GitHub/deploy access: `gh auth status` authenticated as `Success625` with repo scope; no `powerbatch` repository exists; no git remote; no static-host CLI or deploy token available. Nothing pushed or published.
- Limit: headless Chromium only; Firefox/Safari/physical mobile not run; browser checks recorded in `docs/RELEASE-READINESS.md` rather than committed as an automated UI suite. Other workstreams were not present in this tree; re-run regression after merge.
