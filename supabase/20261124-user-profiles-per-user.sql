-- Stan Naturalny: usuniecie starej blokady jednego wspolnego profilu.
-- Uruchom calosc w Supabase -> SQL Editor jako postgres.
-- Wymaganie: istnieja user_id UUID oraz polityki RLS "tylko wlasne wiersze".
-- Nie usuwa ani nie scala danych. Nie przypisuje dawnych profili do zadnego konta.
-- Nie zmienia conversations, messages ani wspolnej bazy wiedzy.
-- Nie uruchamiaj ponownie archiwalnego supabase/user-profile.sql: odtwarza stary singleton.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.user_profiles in access exclusive mode;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_profiles'
      and column_name = 'user_id' and udt_name = 'uuid'
  ) then
    raise exception 'Przerwano: user_profiles.user_id musi juz istniec i miec typ UUID. Nie zmieniono danych.';
  end if;
  if exists (
    select user_id from public.user_profiles where user_id is not null
    group by user_id having count(*) > 1
  ) then
    raise exception 'Przerwano: jedno konto ma kilka profili. Nie usunieto ani nie scalono zadnych danych.';
  end if;
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'user_profiles'
      and ('authenticated' = any(roles) or 'public' = any(roles))
      and cmd in ('SELECT', 'ALL')
  ) or not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'user_profiles'
      and ('authenticated' = any(roles) or 'public' = any(roles))
      and cmd in ('INSERT', 'ALL')
  ) or not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'user_profiles'
      and ('authenticated' = any(roles) or 'public' = any(roles))
      and cmd in ('UPDATE', 'ALL')
  ) then
    raise exception 'Przerwano: brakuje przygotowanych polityk RLS dla authenticated. Ta migracja nie zastapi ich szerokim dostepem.';
  end if;
end;
$$;

-- Najpierw ewentualny UNIQUE constraint, potem samodzielny indeks.
-- Bez CASCADE: zaleznosci innych obiektow spowoduja bezpieczne wycofanie migracji.
alter table public.user_profiles drop constraint if exists user_profiles_singleton_unique;
drop index if exists public.user_profiles_singleton_unique;
alter table public.user_profiles drop constraint if exists user_profiles_single_owner;

-- Stara funkcja operuje na wspolnym profilu. Nowy kod jej nie uzywa.
drop function if exists public.save_owner_profile(text, jsonb);

-- Wlasciciela INSERT ustala PostgreSQL, nigdy formularz ani model.
alter table public.user_profiles alter column user_id set default auth.uid();
alter table public.user_profiles enable row level security;

-- Zachowaj istniejacy UNIQUE(user_id). Dodaj tylko wtedy, gdy go brakuje.
do $$
begin
  if not exists (
    select 1 from pg_index i
    join pg_attribute a on a.attrelid = i.indrelid and a.attname = 'user_id'
    where i.indrelid = 'public.user_profiles'::regclass
      and i.indisunique and i.indisvalid and i.indisready
      and i.indnkeyatts = 1 and i.indkey[0] = a.attnum
      and i.indpred is null and i.indexprs is null
  ) then
    create unique index user_profiles_user_id_unique on public.user_profiles(user_id);
  end if;
end;
$$;

-- Polityki RLS pozostaja BEZ ZMIAN. Klucz publishable + sesja korzysta z authenticated.
revoke all on public.user_profiles from public, anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.user_profiles to authenticated;
do $$
declare profile_sequence text;
begin
  profile_sequence := pg_get_serial_sequence('public.user_profiles', 'id');
  if profile_sequence is not null then
    execute format('grant usage on sequence %s to authenticated', profile_sequence);
  end if;
end;
$$;

-- Dawny profil z user_id NULL zostaje zachowany. Polityka auth.uid() = user_id
-- nie udostepnia go zalogowanym osobom; przypisanie wymaga osobnej decyzji wlasciciela.
notify pgrst, 'reload schema';
commit;

-- Wynik kontrolny: RLS wlaczony, stary indeks usuniety, nowy domyslny wlasciciel.
select c.relrowsecurity as rls_enabled,
  to_regclass('public.user_profiles_singleton_unique') is null as old_singleton_index_removed,
  (select column_default from information_schema.columns
    where table_schema = 'public' and table_name = 'user_profiles' and column_name = 'user_id') as user_id_default
from pg_class c where c.oid = 'public.user_profiles'::regclass;
