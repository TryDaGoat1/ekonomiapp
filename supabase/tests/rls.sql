-- Behörighetstester. Varje test körs som en viss användare och avbryter
-- med ett fel om en regel läcker. Körs av scripts/test-rls.sh.
\set ON_ERROR_STOP on

-- Testanvändare (fiktiva)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'anna@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'bo@example.test');

create function pg_temp.login(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
  execute 'set role authenticated';
end $$;

create function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin
  if not ok then raise exception 'RLS-TEST MISSLYCKADES: %', msg; end if;
  raise notice 'ok: %', msg;
end $$;

-- Anna skapar data
select pg_temp.login('00000000-0000-0000-0000-0000000000a1');
insert into public.accounts (id, name, kind, opening_balance_ore, opening_date)
  values ('10000000-0000-0000-0000-0000000000a1', 'Lönekonto', 'everyday', 1000000, '2026-01-01');
insert into public.categories (id, name) values ('20000000-0000-0000-0000-0000000000a1', 'Mat');
insert into public.transactions (account_id, amount_ore, occurred_at, booked_date, category_id)
  values ('10000000-0000-0000-0000-0000000000a1', -7500, '2026-01-02T10:00:00Z', '2026-01-02',
          '20000000-0000-0000-0000-0000000000a1');
insert into public.goals (id, name, target_ore) values ('30000000-0000-0000-0000-0000000000a1', 'Laptop', 1500000);
insert into public.goal_allocations (goal_id, amount_ore) values ('30000000-0000-0000-0000-0000000000a1', 300000);

select pg_temp.check((select count(*) from public.profiles) = 1, 'Anna ser bara sin egen profil');
select pg_temp.check((select balance_ore from public.account_balances) = 992500, 'saldovyn räknar rätt');
select pg_temp.check((select reserved_ore from public.goal_progress) = 300000, 'reserverat räknas från liggaren');
reset role;

-- Bo ser ingenting av Annas
select pg_temp.login('00000000-0000-0000-0000-0000000000b2');
select pg_temp.check((select count(*) from public.accounts) = 0, 'Bo ser inte Annas konton');
select pg_temp.check((select count(*) from public.transactions) = 0, 'Bo ser inte Annas transaktioner');
select pg_temp.check((select count(*) from public.account_balances) = 0, 'Bo ser inte Annas saldon');
select pg_temp.check((select count(*) from public.goals) = 0, 'Bo ser inte Annas sparmål');
select pg_temp.check((select count(*) from public.goal_allocations) = 0, 'Bo ser inte Annas avsättningar');
select pg_temp.check((select count(*) from public.profiles) = 1, 'Bo ser bara sin profil');

-- Bo kan inte ändra eller radera Annas rader (påverkar 0 rader)
with u as (update public.transactions set amount_ore = 1 returning 1)
select pg_temp.check((select count(*) from u) = 0, 'Bo kan inte uppdatera Annas transaktioner');
with d as (delete from public.accounts returning 1)
select pg_temp.check((select count(*) from d) = 0, 'Bo kan inte radera Annas konton');

-- Bo kan inte lägga in en transaktion på Annas konto
do $$ begin
  insert into public.transactions (account_id, amount_ore, occurred_at, booked_date)
    values ('10000000-0000-0000-0000-0000000000a1', -100, now(), current_date);
  raise exception 'RLS-TEST MISSLYCKADES: Bo kunde skriva till Annas konto';
exception when foreign_key_violation or insufficient_privilege then
  raise notice 'ok: Bo kan inte skriva till Annas konto';
end $$;

-- Bo kan inte låtsas vara Anna som ägare
do $$ begin
  insert into public.accounts (owner_id, name, kind)
    values ('00000000-0000-0000-0000-0000000000a1', 'Falskt', 'cash');
  raise exception 'RLS-TEST MISSLYCKADES: Bo kunde skapa konto åt Anna';
exception when insufficient_privilege then
  raise notice 'ok: Bo kan inte skapa rader åt Anna';
end $$;

-- Bo kan inte göra avsättningar till Annas sparmål
do $$ begin
  insert into public.goal_allocations (goal_id, amount_ore)
    values ('30000000-0000-0000-0000-0000000000a1', 100);
  raise exception 'RLS-TEST MISSLYCKADES: Bo kunde reservera på Annas sparmål';
exception when insufficient_privilege then
  raise notice 'ok: Bo kan inte reservera på Annas sparmål';
end $$;

-- Inbjudningar är helt stängda för klienter
select pg_temp.check((select count(*) from public.invitations) = 0, 'inbjudningar syns inte');
reset role;

-- Anonym användare
set role anon;
do $$ begin
  perform 1 from public.accounts;
  raise exception 'RLS-TEST MISSLYCKADES: anonym kunde läsa konton';
exception when insufficient_privilege then
  raise notice 'ok: anonym har ingen åtkomst';
end $$;
reset role;

-- Delning: Anna delar sparmålet med Bo (endast läsning)
select pg_temp.login('00000000-0000-0000-0000-0000000000a1');
insert into public.share_groups (id, name) values ('40000000-0000-0000-0000-0000000000a1', 'Hushåll');
insert into public.share_members (group_id, user_id) values
  ('40000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2');
insert into public.share_grants (group_id, resource, resource_id) values
  ('40000000-0000-0000-0000-0000000000a1', 'goal', '30000000-0000-0000-0000-0000000000a1');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000000b2');
select pg_temp.check((select count(*) from public.goals) = 1, 'Bo ser det delade sparmålet');
select pg_temp.check((select count(*) from public.transactions) = 0, 'delning läcker inga transaktioner');
select pg_temp.check((select count(*) from public.accounts) = 0, 'delning läcker inga konton');
do $$ begin
  insert into public.goal_allocations (goal_id, amount_ore)
    values ('30000000-0000-0000-0000-0000000000a1', 100);
  raise exception 'RLS-TEST MISSLYCKADES: läsbehörighet räckte för att reservera';
exception when insufficient_privilege then
  raise notice 'ok: läsbehörighet kan inte reservera';
end $$;
with u as (update public.goals set target_ore = 1 returning 1)
select pg_temp.check((select count(*) from u) = 0, 'Bo kan inte ändra Annas delade sparmål');
do $$ begin
  insert into public.share_grants (group_id, resource, resource_id)
    values ('40000000-0000-0000-0000-0000000000a1', 'goal', gen_random_uuid());
  raise exception 'RLS-TEST MISSLYCKADES: Bo kunde dela något han inte äger';
exception when insufficient_privilege then
  raise notice 'ok: man kan bara dela det man äger';
end $$;
reset role;

-- Varje tabell i public har RLS påslaget
select pg_temp.check(
  not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
  'alla tabeller har RLS');

\echo 'Alla RLS-tester gick igenom.'
