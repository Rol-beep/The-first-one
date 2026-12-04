// Display-only active_conversation cookie settings. Authorization always uses Supabase Auth.
export const lifetime = 8 * 60 * 60;
export const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', path: '/' };
