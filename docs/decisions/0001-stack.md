# 0001 Stack: Next.js, Supabase, Vercel

**Beslut (2026-12-01):** Next.js (App Router) + TypeScript + Tailwind v4 + Supabase + Vercel Hobby.

**Varför:** Gratis i vår skala, serverkomponenter gör att data hämtas på servern, Supabase ger
Postgres, inloggning och RLS i en tjänst. Övervägt: SvelteKit/Remix (likvärdigt, mindre
ekosystem), egen Postgres + Auth.js (mer drift och kostnad), lokal-först (försvårar delning,
push och bankimport).

**Beroenden:** `@supabase/ssr`, `@supabase/supabase-js`, `zod`, `lucide-react` (ikoner),
`recharts` (diagram; byts mot visx om det begränsar designen), `geist` (typsnitt lokalt,
inget anrop till Google vid bygge), `server-only`. Dev: `vitest`, `supabase` CLI.

**Konsekvenser:** Supabase gratisnivå saknar automatisk backup och pausar inaktiva projekt;
löses med nattlig krypterad `pg_dump` via GitHub Actions (kommer när databasen är i drift).
