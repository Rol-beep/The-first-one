import { Suspense } from 'react';
import Image from 'next/image';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import { getVerifiedUser } from '@/lib/auth';
import { authConfigured } from '@/lib/auth/config';
import { safeReturnTo } from '@/lib/auth/return-to';
import LoginForm from './login-form';
async function Login({ searchParams }: { searchParams: Promise<{ confirmation?: string; next?: string; oauth?: string }> }) {
  await connection();
  const { confirmation, next, oauth } = await searchParams;
  if (await getVerifiedUser()) redirect(safeReturnTo(next));
  return <main className="login-screen"><div className="login-card">
    <header className="auth-intro"><div className="auth-brand"><Image src="/stan-naturalny-logo.svg" alt="Stan Naturalny" width={250} height={75} loading="eager" className="auth-logo" /></div>
    <h1 className="auth-title">Twój asystent</h1><p className="stan-naturalny-muted">Zaloguj się lub załóż konto, aby rozpocząć rozmowę.</p></header>
    <LoginForm configured={authConfigured()} confirmationFailed={confirmation === 'failed'} returnTo={safeReturnTo(next)} oauthError={oauth} />
  </div></main>;
}
export default function LoginPage({ searchParams }: { searchParams: Promise<{ confirmation?: string; next?: string; oauth?: string }> }) { return <Suspense fallback={<p>Ładowanie…</p>}><Login searchParams={searchParams} /></Suspense>; }
