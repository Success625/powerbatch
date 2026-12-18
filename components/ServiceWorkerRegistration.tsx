'use client';

import { useEffect } from 'react';

/**
 * Registers the offline app-shell service worker. Registration is treated as
 * progressive enhancement: if it is unavailable or fails, the app still works
 * normally online.
 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    let cancelled = false;
    const register = () => {
      // An offline reload is already served by the active worker; avoid a
      // pointless update check until the next online visit.
      if (cancelled || navigator.onLine === false) return;
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .catch(() => {
          // No service worker means no offline shell; online behaviour is unchanged.
        });
    };

    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });

    return () => {
      cancelled = true;
      window.removeEventListener('load', register);
    };
  }, []);

  return null;
}
