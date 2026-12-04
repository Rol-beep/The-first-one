const protectedPages = new Set(['/', '/upload', '/history', '/profile', '/dashboard', '/email-triage', '/misje']);
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020]/u.test(value)) return '/';
  try {
    const url = new URL(value, 'https://app.invalid');
    if (url.origin !== 'https://app.invalid' || !protectedPages.has(url.pathname)) return '/';
    return url.pathname + url.search + url.hash;
  } catch { return '/'; }
}
export function loginDestination(path: string) { return '/login?next=' + encodeURIComponent(safeReturnTo(path)); }
