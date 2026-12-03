import { Suspense } from 'react';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { authenticated } from '@/lib/auth';
import TriageForm from './triage-form';
async function EmailTriage() {
  await connection();
  if (!await authenticated()) redirect('/login?next=%2Femail-triage');
  return <main className="stan-naturalny-shell">
    <header className="stan-naturalny-header travel-header"><div><h1>Triage maili</h1><p className="stan-naturalny-muted">Posortuj wiadomości i przygotuj szkice odpowiedzi do sprawdzenia.</p></div><Link href="/" className="stan-naturalny-button">Wróć do czatu</Link></header>
    <TriageForm />
  </main>;
}
export default function EmailTriagePage() { return <Suspense fallback={<p>Ładowanie…</p>}><EmailTriage /></Suspense>; }
