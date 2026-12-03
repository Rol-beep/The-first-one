import { Suspense } from 'react';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { authenticated } from '@/lib/auth';
import { getSupabase } from '@/lib/supabase';
import { briefingTime } from '@/lib/morning-briefing';

async function Briefings() {
  await connection();
  if (!await authenticated()) redirect('/login?next=%2Fbriefings');
  let reports: { id: string | number; created_at: string; content: string; status: string; trigger_type: string }[] = [];
  let failed = false;
  try {
    const { data, error } = await getSupabase().from('briefings').select('id, created_at, content, status, trigger_type')
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20);
    if (error) failed = true;
    else reports = data ?? [];
  } catch { failed = true; }
  return <main className="stan-naturalny-shell">
    <header className="stan-naturalny-header travel-header">
      <div><h1>Briefingi</h1><p className="stan-naturalny-muted">20 ostatnich raportów — wspólnych dla zalogowanych osób.</p></div>
      <Link href="/" className="stan-naturalny-button">Wróć do czatu</Link>
    </header>
    {failed ? <p role="alert">Nie udało się wczytać briefingów. Odśwież stronę; jeśli problem wraca, sprawdź konfigurację Supabase.</p>
      : reports.length === 0 ? <p>Nie ma jeszcze briefingów. Uruchom briefing lub wyślij zdarzenie testowe webhooka.</p>
      : <section aria-label="Historia briefingów" style={{ display: 'grid', gap: '1.5rem' }}>{reports.map(report =>
        <details key={report.id} style={{ border: '1px solid var(--stan-border, #456052)', borderRadius: '1.5rem', padding: '1.5rem' }}>
          <summary style={{ cursor: 'pointer', lineHeight: 1.8 }}>
            <time dateTime={report.created_at}>{briefingTime(new Date(report.created_at))}</time>{' '}
            <span style={{ display: 'inline-block', border: '1px solid currentColor', borderRadius: '999px', padding: '0.1rem 0.65rem', marginInline: '0.5rem' }}>{report.trigger_type}</span>
            <span className="stan-naturalny-muted">Status: {report.status}</span>
          </summary>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{report.content}</p>
        </details>)}</section>}
  </main>;
}
export default function BriefingsPage() {
  return <Suspense fallback={<p className="p-6">Ładowanie briefingów…</p>}><Briefings /></Suspense>;
}
