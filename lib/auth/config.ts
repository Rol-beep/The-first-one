export function authConfigured() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key?.startsWith('sb_publishable_')) return false;
  try { return new URL(url).protocol === 'https:'; } catch { return false; }
}
export function authConfig() {
  if (!authConfigured()) throw new Error('Brak konfiguracji logowania. Wymagany jest adres HTTPS i publiczny Publishable Key, nigdy Secret Key.');
  return { url: process.env.NEXT_PUBLIC_SUPABASE_URL!, key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! };
}
