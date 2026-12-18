# Offline use and installable PWA

PowerBatch can be installed from supported browsers and keeps working offline after one successful online visit. All workspace data stays in this browser's `localStorage`; nothing is sent to a server except the AI extraction request when you explicitly ask for it online.

## What is cached

- `public/sw.js` installs a versioned cache (`powerbatch-shell-v1`) containing `/`, the web manifest, icons and every `/_next/static/...` CSS/JS asset referenced by the served HTML.
- Pages use network-first loading, so an online visit always gets fresh HTML. The cached shell is used only when the network request fails.
- Hashed `_next/static` assets and the manifest/icons are cache-first.
- `/api/*` requests and responses are never intercepted, cached, queued or replayed. RSC payload requests (`RSC` header / `?_rsc=`) are network-only. Non-GET and cross-origin requests are ignored.
- The `/__connectivity` probe is a service-worker-handled HEAD check to `/manifest.webmanifest`; it returns JSON and is never cached.

## Offline AI behaviour

AI extraction needs an internet connection. When offline, the customer-message form explains this, disables AI extraction and makes manual entry primary. `requestOrderExtraction` checks connectivity before posting and returns the offline guidance without calling `/api/extract-orders`; failed AI requests are never queued.

## Updates

`next.config.ts` serves `/sw.js` with `Cache-Control: no-cache, no-store, must-revalidate` and `Service-Worker-Allowed: /`, alongside the existing security headers. API routes explicitly send `Cache-Control: no-store, max-age=0`.

The worker precaches a fresh shell in a new versioned cache before `skipWaiting()`, then removes older `powerbatch-shell-*` caches on activate and claims clients. Online navigations also cache newly deployed hashed assets so the latest HTML stays self-contained offline. If the worker logic changes in a breaking way, bump `CACHE_VERSION` in `public/sw.js`.

## Files

- `app/manifest.ts`, `app/layout.tsx` — manifest link, icons and metadata
- `public/icons/*.png` — 192/512 app icons, 512 maskable icon, 180 apple-touch icon (evergreen `#203c32`, lime `#d7e8a0` bolt)
- `public/sw.js` — service worker
- `components/ServiceWorkerRegistration.tsx` — client registration from the root layout
- `components/MessageExtractor.tsx`, `lib/ai-client.ts` — offline AI notice and guard

## Verified in the integrated production build

Production build (`npm run build && npm run start`, Chromium via Playwright) with all P0 negotiation and contingency features integrated and the network intentionally disabled with `context.setOffline(true)`:

- Install: service worker activates and controls the page; cache `powerbatch-shell-v1` contains 15 entries (root HTML, manifest, `icon.svg`, four icons, CSS, eight JS chunks). Manifest/icons load 200; Chrome CDP reported no manifest errors and `installabilityErrors: []`.
- Network disabled: `navigator.onLine === false` and an offline probe fetch rejected. Offline reload and fresh-tab navigation of `/` both returned HTTP 200 with `fromServiceWorker: true`.
- Offline workflow: edited `Project handouts` from 40 to 45 minutes; changed generator rate ₦1,800 → ₦2,000/hour and planning time 09:00 → 09:10 am and replanned; saw the natural offline AI notice with Extract disabled and manual entry primary; entered a synthetic customer message and manual order (`Offline flyer`, 10 copies × 2 pages → 10 min estimate), assessed it as “Can accept”, added it, recorded `Urgent documents` finished, then reloaded offline and confirmed the clock, rates, edited duration, added order and completed history persisted.
- Cache audit after the workflow: only `powerbatch-shell-v1`, 15 entries, zero `/api/` keys, zero RSC keys, zero occurrences of the synthetic customer message `CONFIDENTIAL-CUSTOMER-MSG-92841`, root HTML present.
- Offline AI calls: zero `/api/*` requests. Reconnecting cleared the offline notice and re-enabled `Extract order details`.
- Console: zero page errors; the only failed network request was the intentional `/__offline_probe__` used to prove connectivity was disabled.
- Headers: `/sw.js` returns `Cache-Control: no-cache, no-store, must-revalidate`, `Service-Worker-Allowed: /` plus existing security headers; `/api/extract-orders` returns `Cache-Control: no-store, max-age=0`.

Limits: offline support requires a secure context (HTTPS or localhost) and one complete online visit so the worker can install. AI extraction, live server HTML and anything not precached stay unavailable offline; there is no background sync or offline queued AI requests. A two-deploy update cycle was not rehearsed; bump `CACHE_VERSION` in `public/sw.js` for breaking worker-logic changes. Browser verification is Chromium-only.
