'use client';
import { useRef, useState } from 'react';
import { clearPrivateViewEvent, logoutBroadcastKey } from './auth-guard';
import { createBrowserAuthClient } from '@/lib/auth/browser';
export default function LogoutButton() {
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  async function logout() {
    if (sending.current) return;
    sending.current = true; setBusy(true);
    window.dispatchEvent(new Event(clearPrivateViewEvent));
    try {
      const result = await fetch('/api/logout', { method: 'POST', redirect: 'manual' });
      // fetch exposes manual redirects as opaqueredirect/status 0 in browsers.
      if (!result.ok && result.type !== 'opaqueredirect' && result.status !== 303 && result.status !== 401) {
        throw new Error();
      }
    } catch {
      // Also clear this browser's Supabase session if the server request was interrupted.
      try { await createBrowserAuthClient().auth.signOut({ scope: 'local' }); } catch { /* Login page re-verifies server session. */ }
    }
    try { localStorage.setItem(logoutBroadcastKey, String(Date.now())); } catch { /* Storage can be blocked. */ }
    if (typeof BroadcastChannel !== 'undefined') { const channel = new BroadcastChannel(logoutBroadcastKey); channel.postMessage('logout'); channel.close(); }
    window.location.replace('/login');
  }
  return <button type="button" className="stan-naturalny-button" disabled={busy} onClick={() => void logout()}>{busy ? 'Chwileczkę…' : 'Wyloguj'}</button>;
}
