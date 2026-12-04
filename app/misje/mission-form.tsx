'use client';
import { useEffect, useRef, useState } from 'react';
import { missions, notesInputIssue, missionResponseSchema, type MissionResult } from '@/lib/missions';
export default function MissionForm() {
  const [selected, setSelected] = useState(missions[0].id);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<MissionResult | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const mission = missions.find(item => item.id === selected)!;
  async function run(event: React.FormEvent) {
    event.preventDefault(); if (active.current) return;
    if (mission.output === 'notes') { const issue = notesInputIssue(values.notatki || ''); if (issue) { setError(issue); setResult(null); return; } }
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(''); setResult(null);
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch('/api/misje', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ missionId: selected, values }), signal: controller.signal });
      if (response.status === 401) { window.location.replace('/login?next=%2Fmisje'); return; }
      if (!response.ok) throw new Error(await response.text());
      const parsed = missionResponseSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error('Raport ma niepoprawny format. Spróbuj ponownie.');
      setResult(parsed.data);
    } catch (e) { setError(controller.signal.aborted ? 'Upłynął limit minuty. Spróbuj ponownie lub doprecyzuj temat.' : e instanceof TypeError ? 'Nie udało się połączyć z serwerem. Spróbuj ponownie.' : e instanceof SyntaxError ? 'Serwer zwrócił niepełny wynik. Spróbuj ponownie.' : e instanceof Error ? e.message : 'Misja nie powiodła się. Spróbuj ponownie.'); }
    finally { clearTimeout(timeout); active.current = null; setBusy(false); }
  }
  return <section className="missions-section">
    <div className="mission-options" role="group" aria-label="Wybór misji">{missions.map(item => <button key={item.id} type="button" className="mission-option" aria-pressed={selected === item.id} disabled={busy} onClick={() => { setSelected(item.id); setValues({}); setResult(null); setError(''); }}><strong>{item.name}</strong><span>{item.description}</span></button>)}</div>
    {mission.contract && <details className="mission-contract"><summary>Cel i zasady misji „{mission.name}”</summary><dl>{[['Cel', mission.contract.goal], ['Dostępne narzędzia', mission.contract.tools], ['Format wyniku', mission.contract.format], ['Co sprawdzić przed użyciem', mission.contract.review]].map(([label, text]) => <div key={label}><dt><strong>{label}</strong></dt><dd>{text}</dd></div>)}</dl></details>}
    <form noValidate={mission.output === 'notes'} onSubmit={event => void run(event)} className="mission-form">
      {mission.fields.map(field => <div className="auth-field" key={field.name}><label htmlFor={`mission-${field.name}`}>{field.label}</label>{field.type === 'textarea' ? <textarea id={`mission-${field.name}`} className="stan-naturalny-field" required disabled={busy} maxLength={field.maxLength} value={values[field.name] || ''} placeholder={field.placeholder} onChange={e => setValues(previous => ({ ...previous, [field.name]: e.target.value }))} /> : <input id={`mission-${field.name}`} className="stan-naturalny-field" type="text" required disabled={busy} maxLength={field.maxLength} value={values[field.name] || ''} placeholder={field.placeholder} onChange={e => setValues(previous => ({ ...previous, [field.name]: e.target.value }))} />}{field.kind === 'criteria' && <p className="stan-naturalny-muted">Wpisz od 2 do 5 różnych kryteriów, oddzielając je przecinkami.</p>}<p className="stan-naturalny-muted">{(values[field.name] || '').length} / {field.maxLength} znaków</p></div>)}
      <div><button type="submit" className="stan-naturalny-button stan-naturalny-primary" disabled={busy || mission.output !== 'notes' && mission.fields.some(field => !values[field.name]?.trim())}>{busy ? 'Agent pracuje…' : 'Uruchom misję'}</button></div>
      {busy && <p role="status">Agent pracuje… Misja może potrwać do minuty.</p>}
      {error && <p role="alert" className="stan-naturalny-error">{error}</p>}
      <p className="stan-naturalny-muted">Wynik pozostaje na ekranie. Misja nie wysyła wiadomości i nie zapisuje wyniku w bazie.</p>
    </form>
    {result && <article className="mission-report" aria-label="Wynik misji">
      {result.status === 'needs_input' ? <><h2>Uzupełnij notatki</h2><p>{result.message}</p></> : result.status === 'empty' ? <><h2>Brak wyników wyszukiwania</h2><p>{result.message}</p></> : result.status === 'notes' ? <>
        <h2>Ustalenia</h2>{result.notes.ustalenia.length ? <ul>{result.notes.ustalenia.map((text, index) => <li key={index}>{text}</li>)}</ul> : <p>Brak danych — w notatkach nie zapisano jednoznacznych ustaleń.</p>}
        <h2>Zadania</h2>{result.notes.zadania.length ? <div className="comparison-scroll"><table className="comparison-table"><thead><tr><th scope="col">Kto</th><th scope="col">Co</th><th scope="col">Do kiedy</th></tr></thead><tbody>{result.notes.zadania.map((task, index) => <tr key={index}><td>{task.kto}</td><td>{task.co}</td><td>{task.doKiedy}</td></tr>)}</tbody></table></div> : <p>Brak danych — nie wskazano jednoznacznych zadań.</p>}
        <h2>Pytania otwarte</h2>{result.notes.pytania.length ? <ul>{result.notes.pytania.map((text, index) => <li key={index}>{text}</li>)}</ul> : <p>Nie wskazano pytań otwartych.</p>}
      </> : result.status === 'comparison' ? <>
        <h2>Porównanie trzech firm</h2>
        <div className="comparison-scroll"><table className="comparison-table"><caption>Porównanie według wspólnych kryteriów</caption><thead><tr><th scope="col">Kryterium</th>{result.companies.map((company, index) => <th scope="col" key={index}>{company}</th>)}</tr></thead><tbody>{result.rows.map(row => <tr key={row.criterion}><th scope="row">{row.criterion}</th>{row.cells.map((cell, index) => <td key={index}>{cell.value}</td>)}</tr>)}</tbody></table></div>
        <h2>Rekomendacja</h2><p><strong>{result.recommendation.companyIndex === null ? 'Brak jednoznacznej rekomendacji' : `${result.companies[result.recommendation.companyIndex]} — najlepszy wybór, jeśli zależy Ci na ${result.recommendation.condition}`}</strong></p><p>{result.recommendation.justification}</p>
      </> : <>
        <h2>Podsumowanie</h2><p>{result.report.podsumowanie.join(' ')}</p>
        <h2>Fakty</h2><ul>{result.report.fakty.map((fact, index) => <li key={index}>{fact.text} {Array.from(new Set(fact.sourceNumbers)).map(number => <a key={number} href={`#mission-source-${number}`} aria-label={`Źródło ${number}`}>[{number}]</a>)}</li>)}</ul>
        <h2>Wnioski</h2><ul>{result.report.wnioski.map((text, index) => <li key={index}>{text}</li>)}</ul>
        <h2>Czego nie udało się ustalić</h2>{result.report.braki.length ? <ul>{result.report.braki.map((text, index) => <li key={index}>{text}</li>)}</ul> : <p>Nie wskazano dodatkowych braków w zebranych źródłach.</p>}
      </>}
      {result.status !== 'notes' && result.status !== 'needs_input' && <><h2>Źródła</h2>{result.sources.length ? <ol className="mission-sources">{result.sources.map((source, index) => <li id={`mission-source-${index + 1}`} key={`${index}-${source.url}`}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a></li>)}</ol> : <p>Wyszukiwanie nie zwróciło źródeł.</p>}</>}
      <p className="mission-completed">Wykonano: <time dateTime={result.completedAt}>{new Intl.DateTimeFormat('pl-PL', { dateStyle: 'long', timeStyle: 'medium', timeZone: 'Europe/Warsaw' }).format(new Date(result.completedAt))}</time> (czas polski)</p>
    </article>}
  </section>;
}
