'use client';

import { useEffect } from 'react';

/** Registers the service worker in production so pass-the-phone mode keeps working offline. */
export function SWRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return null;
}
