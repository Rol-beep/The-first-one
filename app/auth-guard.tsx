'use client';
import { useEffect, useState, useRef } from 'react';
import { flushSync } from 'react-dom';
import { usePathname } from 'next/navigation';
import { createBrowserAuthClient } from '@/lib/auth/browser';
import { authConfigured } from '@/lib/auth/config';
export const clearPrivateViewEvent = 'stan-naturalny-clear-private-view';
export const logoutBroadcastKey = 'stan-naturalny-logout';
export default function AuthGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [hidden, setHidden] = useState(false);
  const previousUser = useRef<string | null>(null);
  useEffect(() => {
    const isPrivate = pathname !== '/login' && pathname !== '/auth/callback';
    function hide() {
      if (!isPrivate) return;
      document.documentElement.dataset.privateHidden = 'true';
      flushSync(() => setHidden(true));
    }
    function signOut() { if (isPrivate) { hide(); window.location.replace('/login'); } }
    function pageShow(event: PageTransitionEvent) { if (event.persisted && isPrivate) { hide(); window.location.reload(); } }
    function storage(event: StorageEvent) { if (event.key === logoutBroadcastKey) signOut(); }
    window.addEventListener(clearPrivateViewEvent, hide);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', pageShow);
    window.addEventListener('storage', storage);
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(logoutBroadcastKey) : null;
    if (channel) channel.onmessage = signOut;
    const subscription = authConfigured() ? createBrowserAuthClient().auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') signOut();
      const id = session?.user.id;
      if (isPrivate && id && previousUser.current && previousUser.current !== id) { hide(); window.location.replace('/'); }
      previousUser.current = id ?? null;
    }).data.subscription : null;
    return () => {
      window.removeEventListener(clearPrivateViewEvent, hide);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', pageShow);
      window.removeEventListener('storage', storage);
      subscription?.unsubscribe(); channel?.close();
    };
  }, [pathname]);
  return hidden ? <p role="status">Sprawdzam sesję…</p> : children;
}
