'use client';
import { useState, useRef } from 'react';
import { createBrowserAuthClient } from '@/lib/auth/browser';
import { safeReturnTo } from '@/lib/auth/return-to';
import { authErrorMessage } from '@/lib/auth-errors';
export default function LoginForm({ configured, confirmationFailed, returnTo, oauthError }: { configured: boolean; confirmationFailed: boolean; returnTo: string; oauthError?: string }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(oauthError === 'cancelled' ? 'Logowanie przez Google zostało anulowane. Możesz spróbować ponownie.' : oauthError === 'failed' ? 'Nie udało się zalogować przez Google. Spróbuj ponownie lub użyj e-maila i hasła.' : confirmationFailed ? 'Link potwierdzający wygasł lub jest nieprawidłowy. Spróbuj zalogować się albo poproś o nową wiadomość potwierdzającą.' : '');
  const [notice, setNotice] = useState('');
  const sending = useRef(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    setError(''); setNotice('');
    if (password.length < 8) { setError('Hasło musi mieć co najmniej 8 znaków.'); return; }
    sending.current = true; setBusy(true);
    let navigating = false;
    try {
      const supabase = createBrowserAuthClient();
      const result = mode === 'login'
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeReturnTo(returnTo))}` } });
      if (result.error) { setError(authErrorMessage(result.error.code)); return; }
      if (mode === 'signup' && result.data.user?.identities?.length === 0) { setError(authErrorMessage('user_already_exists')); return; }
      if (!result.data.session) {
        setNotice('Sprawdź pocztę i potwierdź adres e-mail. Po potwierdzeniu przejdziesz do czatu.'); return;
      }
      window.location.replace(safeReturnTo(returnTo));
      navigating = true;
    } catch { setError(authErrorMessage()); }
    finally { if (!navigating) { sending.current = false; setBusy(false); } }
  }
  return <>
    <form action="/auth/google" method="post" className="auth-google-form" onSubmit={event => {
      if (sending.current) { event.preventDefault(); return; }
      sending.current = true; setBusy(true);
    }}>
      <input type="hidden" name="next" value={safeReturnTo(returnTo)} />
      <button type="submit" disabled={busy || !configured} className="stan-naturalny-button auth-google-button">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M21.6 12.2c0-.7-.1-1.4-.2-2.1H12v4h5.4a4.6 4.6 0 0 1-2 3v2.6h3.3c1.9-1.8 2.9-4.3 2.9-7.5ZM12 22c2.7 0 5-.9 6.7-2.4l-3.3-2.6a6.1 6.1 0 0 1-9.1-3.2H2.9v2.7A10 10 0 0 0 12 22ZM6.3 13.8a6 6 0 0 1 0-3.6V7.5H2.9a10 10 0 0 0 0 9l3.4-2.7ZM12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 2.9 7.5l3.4 2.7A6 6 0 0 1 12 6Z" /></svg>
        {busy ? 'Chwileczkę…' : 'Zaloguj przez Google'}
      </button>
    </form>
    <p className="auth-divider">lub użyj e-maila</p>
    <div className="auth-tabs" role="tablist" aria-label="Logowanie lub rejestracja">{(['login', 'signup'] as const).map(tab =>
      <button key={tab} type="button" role="tab" aria-selected={mode === tab} disabled={busy} className={`stan-naturalny-button ${mode === tab ? 'stan-naturalny-primary' : ''}`}
        onClick={() => { setMode(tab); setError(''); setNotice(''); }}>{tab === 'login' ? 'Zaloguj się' : 'Załóż konto'}</button>)}</div>
    {!configured && <p role="alert" className="stan-naturalny-error">Logowanie wymaga ustawienia NEXT_PUBLIC_SUPABASE_URL i NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.</p>}
    <form className="auth-form" onSubmit={event => void submit(event)}>
      <div className="auth-field"><label htmlFor="email">E-mail</label><input id="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} disabled={busy} className="stan-naturalny-field" /></div>
      <div className="auth-field"><label htmlFor="password">Hasło</label><input id="password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required maxLength={1024} value={password} onChange={e => setPassword(e.target.value)} disabled={busy} className="stan-naturalny-field" aria-describedby="auth-password-help" />
      <p id="auth-password-help" className="stan-naturalny-muted">Co najmniej 8 znaków.</p></div>
      {error && <p role="alert" className="stan-naturalny-error">{error}</p>}{notice && <p role="status">{notice}</p>}
      <button type="submit" disabled={busy || !configured} className="stan-naturalny-button stan-naturalny-primary">{busy ? 'Chwileczkę…' : mode === 'login' ? 'Zaloguj się' : 'Załóż konto'}</button>
    </form>
  </>;
}
