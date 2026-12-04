import Link from 'next/link';
export default function NotFoundPage() {
  return <main className="stan-naturalny-shell"><h1>Nie znaleziono</h1><p>Ta rozmowa nie jest dostępna.</p><Link href="/" className="stan-naturalny-button">Wróć do czatu</Link></main>;
}
