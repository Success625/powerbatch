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

## Verified locally

Production build (`npm run build && npm run start -- -p 3117`) checked with Playwright Chromium and `context.setOffline(true)`:

- Service worker activates and claims the page; reload, offline reload and new-tab offline navigation of `/` are served by the worker (`fromServiceWorker: true`, HTTP 200).
- Offline reload: edited a locally saved order, changed generator/grid rates and planning time (replanned), saw the AI offline notice, entered a manual order with 10-copy × 2-page estimate (10 min) and assessed it as "Can accept", recorded a finished job, reloaded offline and confirmed all state and settings persisted.
- Cache audit: only `powerbatch-shell-v1`; 15 entries (HTML, manifest, icons, CSS/JS chunks); zero `/api/` keys, zero RSC keys, zero occurrences of a synthetic typed customer message.
- Chrome CDP reported no manifest errors and `installabilityErrors: []`.
- Offline console: zero app errors on the offline new-tab load; the only failed request/console error was the intentional `/__offline_probe__` fetch used to confirm network was truly disabled. Zero AI API requests were made while offline.

Limits: offline support requires a secure context (HTTPS or localhost) and one complete online visit so the worker can install. AI extraction, live server HTML and anything not precached stay unavailable offline; there is no background sync or offline queued AI requests. Chromium-only browser verification.
