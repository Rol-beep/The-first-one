'use client';
import { useEffect, useRef, useState } from 'react';
import { triageResponseSchema, sortTriageCards, summarizeTriage, type TriageCard } from '@/lib/email-triage';
export default function TriageForm() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<TriageCard[]>([]);
  const [copyStatus, setCopyStatus] = useState<Record<number, string>>({});
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (active.current || !text.trim()) return;
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(''); setResults([]); setCopyStatus({});
    try {
      const response = await fetch('/api/email-triage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: controller.signal });
      if (response.status === 401) { window.location.replace('/login?next=%2Femail-triage'); return; }
      if (!response.ok) throw new Error(await response.text());
      const parsed = triageResponseSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error('Otrzymano niepełny wynik analizy. Spróbuj ponownie.');
      setResults(parsed.data.results);
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof TypeError ? 'Nie udało się połączyć z serwerem. Sprawdź połączenie i spróbuj ponownie.' : e instanceof SyntaxError ? 'Serwer zwrócił niepełny wynik. Spróbuj ponownie.' : e instanceof Error ? e.message : 'Nie udało się przeanalizować maili. Spróbuj ponownie.'); }
    finally { active.current = null; if (!controller.signal.aborted) setBusy(false); }
  }
  async function copy(index: number, draft: string) {
    try { await navigator.clipboard.writeText(draft); setCopyStatus(previous => ({ ...previous, [index]: 'Skopiowano szkic.' })); }
    catch { setCopyStatus(previous => ({ ...previous, [index]: 'Nie udało się skopiować. Zaznacz tekst szkicu i skopiuj go ręcznie.' })); }
  }
  const counts = summarizeTriage(results);
  return <section className="triage-section">
    <form onSubmit={event => void submit(event)} className="triage-form">
      <label htmlFor="triage-emails">Treść maili</label>
      <p id="triage-help" className="stan-naturalny-muted">Najwyżej 10 maili. Oddziel każdy linią zawierającą tylko --- . Jeden mail: do 16 000 znaków.</p>
      <textarea id="triage-emails" aria-describedby="triage-help" className="stan-naturalny-field" rows={14} maxLength={160000} required disabled={busy} value={text} onChange={event => setText(event.target.value)} placeholder={'Od: imię i adres\nTemat: temat wiadomości\nTreść maila\n---\nOd: kolejny nadawca\nTemat: kolejny temat\nTreść maila'} />
      <div><button type="submit" className="stan-naturalny-button stan-naturalny-primary" disabled={busy || !text.trim()}>{busy ? 'Agent sortuje…' : 'Posortuj'}</button></div>
      {busy && <p role="status">Agent sortuje… Każdy mail jest analizowany osobno.</p>}
      <p className="stan-naturalny-muted">Wyniki to szkice do przeczytania i sprawdzenia. Wiadomości nie są wysyłane.</p>
      {error && <p role="alert" className="stan-naturalny-error">{error}</p>}
    </form>
    {results.length > 0 && <div className="triage-summary" role="status" aria-label="Podsumowanie priorytetów">
      <span>Wysoki: <strong>{counts.wysoki}</strong></span><span>Średni: <strong>{counts.średni}</strong></span><span>Niski: <strong>{counts.niski}</strong></span>
      {counts.errors > 0 && <span>Nieudane analizy: <strong>{counts.errors}</strong></span>}
    </div>}
    <div className="triage-results" aria-live="polite" aria-busy={busy}>{sortTriageCards(results).map(card => {
      const item = card.status === 'ok' ? card.result : card;
      return <article key={card.index} className="triage-card">
        <p className="stan-naturalny-muted">Mail {card.index + 1}</p><h2>{item.temat}</h2><p className="triage-sender">{item.nadawca}</p>
        {card.status === 'error' ? <p role="alert" className="stan-naturalny-error">{card.error}</p> : <>
          <dl className="triage-meta"><div><dt>Kategoria</dt><dd>{card.result.kategoria}</dd></div><div><dt>Priorytet</dt><dd className={`triage-priority priority-${card.result.priorytet}`}>{card.result.priorytet}</dd></div><div><dt>Uzasadnienie</dt><dd>{card.result.uzasadnienie}</dd></div></dl>
          <h3>Szkic odpowiedzi</h3><p className="triage-draft">{card.result.szkic.split(/(\[DO UZUPEŁNIENIA:[^\]]+\])/gu).map((part, index) => part.startsWith('[DO UZUPEŁNIENIA:') ? <mark className="triage-missing" key={index}>{part}</mark> : part)}</p>
          {card.result.sources.map(source => <p className="triage-source" key={source.sourceId}>📎 Źródło: {source.title}</p>)}
          <button type="button" className="stan-naturalny-button" onClick={() => void copy(card.index, card.result.szkic)}>Kopiuj szkic</button>
          {copyStatus[card.index] && <p role="status">{copyStatus[card.index]}</p>}
        </>}
      </article>;
    })}</div>
  </section>;
}
