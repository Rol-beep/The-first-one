import { Suspense } from 'react';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { authenticated } from '@/lib/auth';
import MissionForm from './mission-form';
async function Missions() {
  await connection();
  if (!await authenticated()) redirect('/login?next=%2Fmisje');
  return <main className="stan-naturalny-shell"><header className="stan-naturalny-header travel-header"><div><h1>Misje</h1><p className="stan-naturalny-muted">Wybierz zadanie, podaj temat i przeczytaj gotowy wynik.</p></div><Link href="/" className="stan-naturalny-button">Wróć do czatu</Link></header><MissionForm /></main>;
}
export default function MissionsPage() { return <Suspense fallback={<p>Ładowanie…</p>}><Missions /></Suspense>; }
