-- Kärnschema för ekonomiappen.
-- Principer (se docs/decisions/):
--  * Belopp är bigint i öre.
--  * Bara bokförda transaktioner och bankens saldo är verkliga pengar.
--    Planerat, reserverat och prognoser ligger i egna tabeller.
--  * Row Level Security på varje tabell. Ägarskap säkras även med
--    sammansatta främmande nycklar (id, owner_id), så att en rad aldrig kan
--    peka på en annan användares konto eller kategori.

create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------------------
-- Typer
-- ---------------------------------------------------------------------------
create type public.account_kind as enum ('everyday', 'savings', 'credit', 'cash');
create type public.data_source as enum ('manual', 'csv', 'bank');
create type public.tx_status as enum ('booked', 'pending');
create type public.necessity as enum ('necessary', 'optional', 'unclassified');
create type public.flow_kind as enum ('income', 'expense', 'transfer');
create type public.cadence as enum ('weekly', 'monthly', 'quarterly', 'yearly');
create type public.planned_status as enum ('planned', 'realized', 'skipped');
create type public.goal_status as enum ('active', 'paused', 'done', 'archived');
create type public.share_resource as enum ('goal', 'budget');
create type public.share_permission as enum ('view', 'contribute');

-- ---------------------------------------------------------------------------
-- Profiler
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  time_zone text not null default 'Europe/Stockholm',
  buffer_ore bigint not null default 0 check (buffer_ore >= 0),
  created_at timestamptz not null default now()
);

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Inbjudningar hanteras bara av servern (service role). Ingen klientåtkomst.
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  token_hash text not null unique,
  invited_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Konton och transaktioner
-- ---------------------------------------------------------------------------
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  kind public.account_kind not null,
  currency char(3) not null default 'SEK',
  opening_balance_ore bigint not null default 0,
  opening_date date not null default current_date,
  source public.data_source not null default 'manual',
  archived boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);

-- Saldo rapporterat av banken (eller avstämt manuellt). Senaste raden från
-- banken är auktoritativ för kontots faktiska saldo.
create table public.balance_snapshots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  account_id uuid not null,
  as_of timestamptz not null,
  balance_ore bigint not null,
  source public.data_source not null,
  created_at timestamptz not null default now(),
  foreign key (account_id, owner_id) references public.accounts (id, owner_id) on delete cascade
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid,
  name text not null check (char_length(name) between 1 and 40),
  kind public.flow_kind not null default 'expense',
  default_necessity public.necessity not null default 'unclassified',
  archived boolean not null default false,
  unique (id, owner_id),
  foreign key (parent_id, owner_id) references public.categories (id, owner_id) on delete cascade
);

create table public.merchants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  normalized text not null,
  default_category_id uuid,
  unique (id, owner_id),
  unique (owner_id, normalized),
  foreign key (default_category_id, owner_id) references public.categories (id, owner_id) on delete set null (default_category_id)
);

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  file_name text not null,
  row_count int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind public.flow_kind not null,
  amount_ore bigint not null,
  cadence public.cadence not null,
  next_date date not null,
  account_id uuid,
  category_id uuid,
  is_subscription boolean not null default false,
  active boolean not null default true,
  unique (id, owner_id),
  foreign key (account_id, owner_id) references public.accounts (id, owner_id) on delete set null (account_id),
  foreign key (category_id, owner_id) references public.categories (id, owner_id) on delete set null (category_id)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  account_id uuid not null,
  amount_ore bigint not null check (amount_ore <> 0),
  occurred_at timestamptz not null,
  -- Svensk kalenderdag; används för saldo, månader och filtrering.
  booked_date date not null,
  status public.tx_status not null default 'booked',
  merchant_id uuid,
  merchant_raw text check (char_length(merchant_raw) <= 120),
  description text check (char_length(description) <= 200),
  notes text check (char_length(notes) <= 2000),
  category_id uuid,
  necessity public.necessity not null default 'unclassified',
  -- Två rader med samma transfer_group är en överföring mellan egna konton
  -- och räknas aldrig som inkomst eller utgift.
  transfer_group uuid,
  recurring_rule_id uuid,
  origin public.data_source not null default 'manual',
  external_id text,
  import_batch_id uuid,
  -- Satt när en importerad transaktion ersätter denna manuella.
  replaced_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  unique (account_id, external_id),
  check (origin = 'manual' or external_id is not null),
  foreign key (account_id, owner_id) references public.accounts (id, owner_id) on delete cascade,
  foreign key (merchant_id, owner_id) references public.merchants (id, owner_id) on delete set null (merchant_id),
  foreign key (category_id, owner_id) references public.categories (id, owner_id) on delete set null (category_id),
  foreign key (recurring_rule_id, owner_id) references public.recurring_rules (id, owner_id) on delete set null (recurring_rule_id),
  foreign key (import_batch_id, owner_id) references public.import_batches (id, owner_id) on delete cascade,
  foreign key (replaced_by, owner_id) references public.transactions (id, owner_id) on delete set null (replaced_by)
);

create index transactions_owner_date on public.transactions (owner_id, booked_date desc);
create index transactions_account_date on public.transactions (account_id, booked_date desc);
create index transactions_transfer on public.transactions (transfer_group) where transfer_group is not null;

create table public.categorization_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pattern text not null check (char_length(pattern) between 1 and 120),
  category_id uuid not null,
  necessity public.necessity,
  learned boolean not null default false,
  hits int not null default 0,
  foreign key (category_id, owner_id) references public.categories (id, owner_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Planering: planerade poster, sparmål, budgetar
-- ---------------------------------------------------------------------------
create table public.planned_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  due_date date not null,
  amount_ore bigint not null check (amount_ore <> 0), -- positivt = inkomst
  status public.planned_status not null default 'planned',
  recurring_rule_id uuid,
  realized_transaction_id uuid,
  foreign key (recurring_rule_id, owner_id) references public.recurring_rules (id, owner_id) on delete cascade,
  foreign key (realized_transaction_id, owner_id) references public.transactions (id, owner_id) on delete set null (realized_transaction_id)
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 1000),
  image_path text,
  target_ore bigint not null check (target_ore > 0),
  target_date date,
  priority smallint not null default 2 check (priority between 1 and 3),
  monthly_plan_ore bigint check (monthly_plan_ore >= 0),
  account_id uuid,
  status public.goal_status not null default 'active',
  created_at timestamptz not null default now(),
  foreign key (account_id, owner_id) references public.accounts (id, owner_id) on delete set null (account_id)
);

-- Liggare över avsättningar. Reserverat belopp = summan. Flyttar inga riktiga pengar.
create table public.goal_allocations (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals (id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  amount_ore bigint not null check (amount_ore <> 0),
  allocated_on date not null default current_date,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid not null,
  month date not null check (extract(day from month) = 1),
  limit_ore bigint not null check (limit_ore > 0),
  unique (owner_id, category_id, month),
  foreign key (category_id, owner_id) references public.categories (id, owner_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Delning (byggs ut i etapp 10). Delar bara uttryckligen valda sparmål och
-- budgetar, aldrig transaktioner eller saldon radvis.
-- ---------------------------------------------------------------------------
create table public.share_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60)
);

create table public.share_members (
  group_id uuid not null references public.share_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (group_id, user_id)
);

create table public.share_grants (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.share_groups (id) on delete cascade,
  granted_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  resource public.share_resource not null,
  resource_id uuid not null,
  permission public.share_permission not null default 'view',
  unique (group_id, resource, resource_id)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete cascade,
  action text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Hjälpfunktioner för RLS (security definer för att undvika rekursion)
-- ---------------------------------------------------------------------------
create function private.is_group_member(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.share_members m where m.group_id = gid and m.user_id = auth.uid()
  ) or exists (
    select 1 from public.share_groups g where g.id = gid and g.owner_id = auth.uid()
  );
$$;

create function private.goal_access(gid uuid, need public.share_permission) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.goals g where g.id = gid and g.owner_id = auth.uid())
  or exists (
    select 1 from public.share_grants s
    where s.resource = 'goal' and s.resource_id = gid
      and (need = 'view' or s.permission = 'contribute')
      and private.is_group_member(s.group_id)
  );
$$;

create function private.owns_resource(kind public.share_resource, rid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case kind
    when 'goal' then exists (select 1 from public.goals where id = rid and owner_id = auth.uid())
    when 'budget' then exists (select 1 from public.budgets where id = rid and owner_id = auth.uid())
  end;
$$;

grant usage on schema private to authenticated;
grant execute on all functions in schema private to authenticated;
revoke execute on function private.handle_new_user() from authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.invitations enable row level security;
alter table public.accounts enable row level security;
alter table public.balance_snapshots enable row level security;
alter table public.categories enable row level security;
alter table public.merchants enable row level security;
alter table public.import_batches enable row level security;
alter table public.recurring_rules enable row level security;
alter table public.transactions enable row level security;
alter table public.categorization_rules enable row level security;
alter table public.planned_items enable row level security;
alter table public.goals enable row level security;
alter table public.goal_allocations enable row level security;
alter table public.budgets enable row level security;
alter table public.share_groups enable row level security;
alter table public.share_members enable row level security;
alter table public.share_grants enable row level security;
alter table public.audit_log enable row level security;

-- Anonyma besökare får ingenting.
revoke all on all tables in schema public from anon;

create policy "egen profil" on public.profiles
  for select to authenticated using (id = auth.uid());
create policy "uppdatera egen profil" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- invitations: inga policyer = ingen klientåtkomst.

-- Enkla ägartabeller: allt bara på egna rader.
do $$
declare t text;
begin
  foreach t in array array[
    'accounts', 'balance_snapshots', 'categories', 'merchants', 'import_batches',
    'recurring_rules', 'transactions', 'categorization_rules', 'planned_items'
  ] loop
    execute format(
      'create policy "ägare" on public.%I for all to authenticated
         using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t);
  end loop;
end $$;

-- Sparmål: ägaren gör allt, gruppmedlemmar med delning kan läsa.
create policy "ägare" on public.goals
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "delade sparmål" on public.goals
  for select to authenticated using (private.goal_access(id, 'view'));

create policy "läs avsättningar" on public.goal_allocations
  for select to authenticated using (private.goal_access(goal_id, 'view'));
create policy "gör avsättning" on public.goal_allocations
  for insert to authenticated
  with check (created_by = (select auth.uid()) and private.goal_access(goal_id, 'contribute'));
create policy "ändra egen avsättning" on public.goal_allocations
  for delete to authenticated using (created_by = (select auth.uid()));

create policy "ägare" on public.budgets
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "delade budgetar" on public.budgets
  for select to authenticated using (exists (
    select 1 from public.share_grants s
    where s.resource = 'budget' and s.resource_id = budgets.id and private.is_group_member(s.group_id)));

create policy "ägare" on public.share_groups
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "medlem ser grupp" on public.share_groups
  for select to authenticated using (private.is_group_member(id));

create policy "medlem ser medlemmar" on public.share_members
  for select to authenticated using (private.is_group_member(group_id));
create policy "gruppägare hanterar medlemmar" on public.share_members
  for all to authenticated
  using (exists (select 1 from public.share_groups g where g.id = group_id and g.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.share_groups g where g.id = group_id and g.owner_id = (select auth.uid())));
create policy "lämna grupp" on public.share_members
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "medlem ser delningar" on public.share_grants
  for select to authenticated using (private.is_group_member(group_id));
create policy "ägare delar eget" on public.share_grants
  for insert to authenticated
  with check (granted_by = (select auth.uid()) and private.is_group_member(group_id)
              and private.owns_resource(resource, resource_id));
create policy "ägare tar bort delning" on public.share_grants
  for delete to authenticated using (granted_by = (select auth.uid()));

create policy "egen logg" on public.audit_log
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Vy: faktiskt saldo per konto. Bankens senaste saldo vinner, annars
-- ingående saldo + bokförda, ej ersatta transaktioner fram till idag.
-- security_invoker gör att RLS gäller för den som frågar.
-- ---------------------------------------------------------------------------
create view public.account_balances with (security_invoker = true) as
select
  a.id as account_id,
  a.owner_id,
  coalesce(
    (select s.balance_ore from public.balance_snapshots s
      where s.account_id = a.id and s.source = 'bank'
      order by s.as_of desc limit 1),
    a.opening_balance_ore + coalesce((
      select sum(t.amount_ore) from public.transactions t
      where t.account_id = a.id and t.status = 'booked' and t.replaced_by is null
        and t.booked_date >= a.opening_date
        and t.booked_date <= (now() at time zone 'Europe/Stockholm')::date), 0)
  )::bigint as balance_ore
from public.accounts a
where not a.archived;

create view public.goal_progress with (security_invoker = true) as
select g.id as goal_id, coalesce(sum(a.amount_ore), 0)::bigint as reserved_ore
from public.goals g
left join public.goal_allocations a on a.goal_id = g.id
group by g.id;

grant select on public.account_balances, public.goal_progress to authenticated;
