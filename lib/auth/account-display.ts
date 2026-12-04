import type { User } from '@supabase/supabase-js';

// Fields verified on an actual Google-linked user in this Supabase project.
// Display data only; never use metadata to authorize access or choose a user_id.
export function accountDisplay(user: Pick<User, 'email' | 'app_metadata' | 'user_metadata'>) {
  const google = user.app_metadata.providers?.includes('google') || user.app_metadata.provider === 'google';
  const rawName = google && typeof user.user_metadata.name === 'string' ? user.user_metadata.name.trim() : '';
  const name = rawName.slice(0, 120);
  const firstName = name.split(/\s+/u)[0] || null;
  let avatar: string | null = null;
  if (google && typeof user.user_metadata.avatar_url === 'string') {
    try {
      const url = new URL(user.user_metadata.avatar_url);
      if (url.protocol === 'https:' && !url.username && !url.password) avatar = url.toString();
    } catch { /* Missing or invalid photos use initials. */ }
  }
  return { name: name || null, firstName, avatar, initial: Array.from(firstName || user.email || '?')[0].toLocaleUpperCase('pl') };
}
