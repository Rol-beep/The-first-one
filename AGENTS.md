<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Świadome wyjątki dla automatyzacji
- Wspólna tabela `briefings` jest czytana i zapisywana wyłącznie na serwerze klientem secret (`getSupabase`). Nie stosuj tego wyjątku do rozmów, wiadomości, profili ani prywatnej bazy wiedzy.
- Endpointy automatyzacji sprawdzają sekret w nagłówku Authorization zamiast sesji użytkownika, zawsze przed źródłami, bazą i modelem; odmowa to 401. Obecny wyjątek proxy obejmuje wyłącznie `/api/cron/morning` i `/api/webhook`.
