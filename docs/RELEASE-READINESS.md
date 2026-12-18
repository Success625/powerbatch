# Release readiness report — PowerBatch

**Date:** 18 Dec 2026
**Workstream:** browser verification, interaction quality and release readiness
**Commits on `main`:** `3e60a7f` clean baseline · `2f60691` release fixes
**Environment:** Linux, Node v24.10.0, npm 11.17.0; browser: Playwright-driven HeadlessChrome 158.0.0.0 (no browser download or package install was needed).

## 1. Repository setup

- The directory was not a Git repository. Initialized with `git init -b main`.
- Added `dist/` to `.gitignore` (generated build output); existing ignores kept for `node_modules/`, `.env*`, logs and OS files.
- Baseline commit `3e60a7f` contains 19 source, test and documentation files. No credential or secret pattern was found in the tree; no `.env`, keys or real customer data exist.
- Git identity was already configured (`Adeniyi Oluwaseun`). No remote exists yet. History was preserved for subsequent commits.

## 2. Commands run and outcomes

| Command | Outcome |
|---|---|
| `npm test` | 8/8 tests passed, 0 failed (re-run after fixes: 8/8 passed) |
| `npm run build` | Exit 0; created `dist/PowerBatch.html` and copied static files (re-run after fixes: exit 0) |
| `node server.mjs` | Served `http://localhost:4173/`; HTML, CSS, `src/app.js`, `src/planner.js` returned 200 |
| `python3 -m http.server 4181 --directory <copy of dist>` | Served built app under subpath `/powerbatch/`; HTML/CSS/JS returned 200 and 304 |
| `python3 -m http.server 4180 --directory dist` | Served built app at root; verified in browser |
| `git status` / `git diff` | Clean baseline before fixes; only `index.html`, `styles.css`, `src/app.js` changed by release fixes |
| `gh auth status` | Authenticated to github.com as `Success625` with scopes including `repo` (token value not recorded or exposed) |
| `gh repo list Success625 --limit 100` | No `powerbatch` repository exists under the account |
| deploy CLI / token check | `vercel`, `netlify`, `wrangler`, `surge`, `firebase` not installed; no deployment tokens in environment |

## 3. Browser verification (executed)

All checks below were run against the live server at `http://localhost:4173/` unless noted. Re-run after commit `2f60691` on the dev server, the built `dist/` copy under `/powerbatch/`, and standalone `file://.../dist/PowerBatch.html`.

### Canonical sample workflow

| Step | Observed result | Verdict |
|---|---|---|
| Fresh sample | Legal/cost panel: **₦2,700** immediate work vs **₦1,200** PowerBatch plan; 3/3 on time both; "Both plans schedule the same pending jobs." Plan rows: Urgent 09:00–09:30 Generator, Project 11:00–11:40 Expected grid, Bulk 11:40–12:00 Expected grid. Deadlines 10:00 / 12:30 / 13:00 all met. | PASS |
| Mark urgent finished | Confirmation named job, 09:00–09:30, generator, and new clock 09:30. After confirm: clock 09:30; 2 pending / 1 finished; Finished list "Urgent documents · 9:30 am"; plan cost still includes ₦900 spent; 3/3 on time. | PASS |
| "Still no power" | Confirmation stated clock moves to 11:00 and only finished jobs count as completed. After confirm: clock 11:00; Urgent documents still in Finished; plan rows Project 11:00–11:40 Generator and Bulk 11:40–12:00 Generator; costs **₦2,700 / ₦2,700**; "No energy cost difference under these settings."; 3/3 on time; "Includes ₦900 estimated for work already finished." | PASS |
| Refresh after failure | Clock 11:00, one finished job and two replanned jobs persisted from `localStorage`. | PASS |
| Reset sample | Restored three original jobs and ₦2,700 / ₦1,200 plan; warning cleared. | PASS |

### Interaction, persistence and edge states

- **Add job:** invalid deadline (due 08:30 before ready 09:00) was rejected in-dialog with "Check each job: a name, valid duration and deadline after its ready time are required."; dialog stayed open. Valid job "Business cards" (25 min, due 10:30) saved: 4 pending, costs ₦3,450 / ₦1,950, 4/4 on time. Add was reflected in `localStorage`.
- **Edit job:** renamed to "Name cards" and changed duration to 35 min; row updated, old name gone.
- **Remove job:** edit dialog → "Remove job" → confirmation "Remove this job?" → removed; 3 pending restored.
- **Refresh persistence:** added "Persist check" job survived page reload before cleanup.
- **Power settings:** defaults matched seed (09:00–13:00, generator on, ₦1,800/h, ₦300/h, assumed 11:00–12:00). Invalid end before now showed "Choose a planning window of up to 12 hours today."; start after end showed "Grid windows must have valid, non-overlapping times."; choosing "No known window" hid and disabled grid time inputs. Settings persisted after refresh.
- **No-power state:** grid none + generator unavailable produced "There's no workable plan yet.", 0 scheduled, 3 at-risk jobs, explicit "Not scheduled: Urgent documents, Project handouts, Bulk photocopies…", 0/3 on time, and hero "Estimated plan cost — No jobs fit the current power and hours."
- **Grid came on:** after Urgent finished, "Grid came on" → clock 11:00, confirmed window, Project/Bulk on Grid power, costs ₦1,200 / ₦1,200, 3/3 on time.
- **All jobs finished:** finished all three via confirmed grid; final state showed "That's the work done for today." and three finished entries with times; costs ₦1,200 / ₦1,200; 3/3 on time.
- **Empty queue:** removing all three jobs showed "Your workday.", "A fresh day starts here.", 0 pending / 0 finished, and "No orders yet · Add a job to start planning." (no "0/0 orders on time").
- **8-job cap:** adding five more jobs reached 8; both "+ Add" buttons disabled; note "This version supports eight pending jobs. Finish one to add the next."; plan rendered all 8 without error.
- **User text safety:** job named `<img src=x onerror="window.__xss=1"> <b>bold?</b>` rendered as literal text; `window.__xss` remained undefined; zero `<img>` elements in app. A 90-character unbroken name caused 0px horizontal overflow at 390px.
- **Corrupted storage:** setting `localStorage` to `{broken` then reloading showed "The saved plan could not be read; the sample was restored." with three sample jobs and ₦2,700 / ₦1,200.
- **Storage write failure:** overriding `Storage.prototype.setItem` to throw allowed the UI to keep working in memory, showed "Changes may not be saved on this device.", and recovered after reload.
- **Keyboard:** all inputs/selects have associated labels; tab order follows visual order; Add-job dialog autofocuses the name field; Tab stayed inside the open dialog; Escape closed dialogs and returned focus to the trigger; all buttons/links have accessible names.
- **Layout:** desktop 1440×1000, mobile 390×844 and 320×700 screenshots reviewed; document scroll width equalled viewport width at all three sizes; no elements extended beyond the viewport (excluding the intentionally scrollable timeline). Mobile hides the decorative timeline and keeps the full plan list.
- **Console:** fresh dev-server load, static subpath load and standalone `file://` load ended with 0 console errors and 0 warnings.

### Static deployment build verification

- `dist/` served under `/powerbatch/` (GitHub Pages project-site shape): CSS applied, sample costs correct, full finish → grid failure flow worked, persisted after reload, 0 console errors.
- `dist/PowerBatch.html` opened directly via `file://`: CSS/JS embedded, sample costs correct, full finish → grid failure flow worked, `localStorage` available in this Chromium build (no warning), 0 console errors.

## 4. Defects discovered and fixed (commit `2f60691`)

| Defect | Evidence before | Fix | Verification after |
|---|---|---|---|
| Missing favicon caused 404 console error on first load | Console: `Failed to load resource: 404 (Not Found) @ /favicon.ico` | Inline SVG data-URI favicon in `index.html` | 0 console errors on all three launch modes |
| Power-strip secondary copy below WCAG AA contrast | `#617068` on `#ebeee4` = 4.44:1; on assumed strip `#e9eef5` = 4.47:1 at 12px | Scoped `.power-strip p` color to `#56645c` | 5.30:1 on `#ebeee4`, 5.34:1 on `#e9eef5` (computed color `rgb(86,100,92)`) |
| Timeline job labels hard-clipped mid-word ("Urgent docum", "Bulk phot") | Desktop screenshot; flex container prevented `text-overflow:ellipsis` | `.segment` display block + line-height; `.track.jobs .segment` line-height | "Urgent doc…", "Bulk p…" with ellipsis; full names remain in plan list and `title` tooltip |
| "How we calculate the costs" disclosure target 18px tall | Mobile target audit flagged `SUMMARY:250x18` | Added `padding:3px 0` to `summary` | Measured 24px; mobile small-target audit returned `[]` |
| Unworkable plan hero displayed "Estimated plan cost ₦0" | No-power state hero read ₦0 despite 3 unscheduled jobs | Hero shows "—" and "No jobs fit the current power and hours." when pending jobs exist and none scheduled (`src/app.js`, 4-line change) | No-power hero verified; canonical costs unchanged |
| Empty queue displayed "0/0 orders on time" | Empty state hero side text | Shows "No orders yet · Add a job to start planning." when total is 0 (`src/app.js`, 1-line change) | Empty state verified; normal states unchanged |

After the fixes, `npm test` (8/8), `npm run build`, and the full browser regression (dev server, static subpath, standalone) were re-run and passed.

## 5. Deployment access and readiness

- **Ready:** `npm run build` produces a self-contained `dist/` (relative asset paths) plus a single-file `dist/PowerBatch.html`. Both were verified in Chrome under subpath hosting and `file://`.
- **Available access:** GitHub CLI is authenticated as `Success625` with `repo` scope; no `powerbatch` repository exists yet and no git remote is configured.
- **Not available:** no Vercel, Netlify, Cloudflare Wrangler, Surge or Firebase CLI, and no deploy tokens in the environment.
- **Not performed:** no repository was created, nothing was pushed, and no public deployment was published. `dist/` is gitignored and generated locally. Publishing requires owner/organizer approval and an approved destination.

## 6. Residual risks and limits

- Browser verification used headless Chromium 158 on Linux only. Firefox, Safari/WebKit and physical phones were not executed; minor rendering differences remain untested.
- Browser checks were executed via Playwright against the running app and are recorded here, but are not committed as an automated UI test suite (to keep the project dependency-free). `npm test` covers planner behaviour only.
- The order intake and order acceptance assistant workstreams were not present in this tree during verification. After they merge, re-run `npm test`, `npm run build` and this regression; the release patch kept `src/app.js` edits to small existing lines to limit conflicts.
- `dist/` is not committed; an approved static host must run `npm run build` (or receive the built folder) before serving.
- In the no-power economics panel the two estimate rows still read ₦0/₦0 with "0/3 on time" and an unscheduled warning; this is the cost of scheduled work (zero), and the hero now explicitly shows "—" instead of ₦0.
- Settings and confirmation dialogs receive initial focus on the close (×) button because no autofocus target is set; they remain fully keyboard-operable and trap focus.
- The decorative brand dot (`#719448` on paper, 3.16:1) is below text contrast; the wordmark has an accessible name and the remaining logo text is high contrast.
- Product limits are unchanged: synthetic data, stated assumptions, estimates only, no real customer savings, no live power/AI integration in this tree.

## 7. Recommended next action

Ask the owner to confirm the approved repository visibility and deployment destination. Then create the repository from `main`, deploy the `dist/` build to the approved static host (or GitHub Pages from an approved workflow), and verify the live URL in a fresh browser. When the other workstreams land, merge/review them and re-run this full regression and build before recording the demo and submitting.
