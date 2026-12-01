# 0004 Säkerhet och behörigheter

- Ingen öppen registrering. Inloggning med e-postkod (`shouldCreateUser: false`), TOTP som tvåfaktor.
- RLS på varje tabell; anonyma har ingen åtkomst. Ägarskap säkras även med sammansatta
  främmande nycklar `(id, owner_id)` så att en rad inte kan peka på någon annans konto.
- Delning (etapp 10) gäller bara uttryckligen delade sparmål och budgetar, aldrig
  transaktioner eller saldon radvis.
- `invitations` har RLS utan policyer: bara servern (tjänstenyckel) når den.
- Behörighetstester i `supabase/tests/rls.sql` körs i CI mot en vanlig Postgres med en
  minimal Supabase-shim (`supabase/tests/shim.sql`). Ny tabell kräver nya tester.
- BankID-inloggning byggs inte; bankkoppling (senare) endast med läsbehörighet via licensierad leverantör.
