# Ekonomi

Privat ekonomiapp. Se `CLAUDE.md` för struktur och regler och `docs/` för beslut.

## Kom igång lokalt

```bash
pnpm install
pnpm dev          # http://localhost:3000, demoläge med fiktiv data
pnpm test         # ekonomiska beräkningar
pnpm test:rls     # databasregler (kräver Postgres 15+ lokalt)
```

## Koppla Supabase (när det är dags)

1. Skapa ett gratis projekt på supabase.com i region Stockholm (eu-north-1).
2. Kör migreringarna: `pnpm exec supabase link` och `pnpm exec supabase db push`.
3. I Supabase: Authentication → stäng av "Allow new users to sign up", slå på TOTP under MFA.
4. Kopiera `.env.example` till `.env.local` och fyll i URL och anon-nyckel.
5. Bjud in användare från Supabase-panelen (Authentication → Users → Invite).

Status: etapp 1. Översikten visar fortfarande exempeldata; riktig data kopplas i etapp 2.
