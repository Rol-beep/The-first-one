-- Stan Naturalny: prywatna baza wiedzy, klient publishable + sesja.
-- Wklej i uruchom CALOSC w Supabase SQL Editor. Migracja jest transakcyjna.
-- Wspolne stare dokumenty pozostaja z user_id NULL (zachowane, niewidoczne przez RLS).
-- Nie przypisujemy ich automatycznie do osoby uruchamiajacej SQL Editor.
begin;
set local search_path = public, extensions;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.documents, public.chunks in access exclusive mode;

alter table public.documents add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.chunks add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.documents alter column user_id set default auth.uid();
alter table public.chunks alter column user_id set default auth.uid();

-- Jezeli dokument byl juz przypisany, brakujacy wlasciciel fragmentu pochodzi tylko z niego.
update public.chunks c set user_id = d.user_id from public.documents d
where c.document_id = d.id and c.user_id is null and d.user_id is not null;
do $$
begin
  if exists (select 1 from public.chunks c join public.documents d on d.id=c.document_id
    where c.user_id is distinct from d.user_id) then
    raise exception 'Przerwano: dokument i jego fragment maja roznych wlascicieli. Nie zmieniono danych.';
  end if;
end;
$$;

-- Dawny UNIQUE(title) nie moze blokowac tego samego tytulu u dwoch osob.
do $$
declare item record;
begin
  for item in
    select i.indexrelid::regclass as index_name, con.conname
    from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attname='title'
    left join pg_constraint con on con.conindid=i.indexrelid
    where i.indrelid='public.documents'::regclass and i.indisunique and not i.indisprimary
      and i.indnkeyatts=1 and i.indkey[0]=a.attnum and i.indpred is null and i.indexprs is null
  loop
    if item.conname is not null then
      execute format('alter table public.documents drop constraint %I', item.conname);
    else execute format('drop index %s',item.index_name); end if;
  end loop;
end;
$$;
create unique index if not exists documents_user_title_unique on public.documents(user_id,title);
create index if not exists chunks_user_document_index on public.chunks(user_id,document_id,chunk_index);

alter table public.documents enable row level security;
alter table public.chunks enable row level security;
-- Usun stare polityki (rowniez ewentualne polityki wspolnego dostepu).
do $$
declare item record;
begin
  for item in select tablename,policyname from pg_policies
    where schemaname='public' and tablename in ('documents','chunks') loop
    execute format('drop policy %I on public.%I', item.policyname,item.tablename);
  end loop;
end;
$$;
create policy documents_select_own on public.documents for select to authenticated using ((select auth.uid())=user_id);
create policy documents_insert_own on public.documents for insert to authenticated with check ((select auth.uid())=user_id);
create policy documents_update_own on public.documents for update to authenticated
  using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy documents_delete_own on public.documents for delete to authenticated using ((select auth.uid())=user_id);

create policy chunks_select_own on public.chunks for select to authenticated using (
  user_id=(select auth.uid()) and exists(select 1 from public.documents d where d.id=document_id and d.user_id=(select auth.uid())));
create policy chunks_insert_own on public.chunks for insert to authenticated with check (
  user_id=(select auth.uid()) and exists(select 1 from public.documents d where d.id=document_id and d.user_id=(select auth.uid())));
create policy chunks_update_own on public.chunks for update to authenticated using (
  user_id=(select auth.uid()) and exists(select 1 from public.documents d where d.id=document_id and d.user_id=(select auth.uid()))) with check (
  user_id=(select auth.uid()) and exists(select 1 from public.documents d where d.id=document_id and d.user_id=(select auth.uid())));
create policy chunks_delete_own on public.chunks for delete to authenticated using (
  user_id=(select auth.uid()) and exists(select 1 from public.documents d where d.id=document_id and d.user_id=(select auth.uid())));

-- Usun wszystkie stare warianty match_chunks. Bez CASCADE: zaleznosci przerwa migracje.
do $$
declare item record;
begin
  for item in select p.oid::regprocedure as signature from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='match_chunks'
  loop execute format('drop function %s',item.signature); end loop;
end;
$$;
create function public.match_chunks(query_embedding vector, match_count integer default 3)
returns table(id text,document_id text,title text,content text,similarity double precision)
language sql stable security invoker set search_path=public,extensions
as $$
  select c.id::text,c.document_id::text,d.title,c.content,1-(c.embedding <=> query_embedding)
  from public.chunks c join public.documents d on d.id=c.document_id
  where c.user_id=(select auth.uid()) and d.user_id=(select auth.uid()) and c.embedding is not null
  order by c.embedding <=> query_embedding,c.id
  limit least(greatest(coalesce(match_count,3),1),3);
$$;

create or replace function public.commit_knowledge_import(p_title text,p_chunks jsonb,p_backfill jsonb,p_expected jsonb)
returns void language plpgsql security invoker set search_path=public,extensions
as $$
declare v_document public.documents%rowtype; v_item jsonb; v_embedding public.chunks.embedding%type; v_count integer;
begin
  if auth.uid() is null then raise exception 'Zaloguj sie ponownie' using errcode='28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('knowledge:'||auth.uid()::text,0));
  if nullif(btrim(p_title),'') is null or jsonb_typeof(p_chunks) is distinct from 'array'
    or jsonb_array_length(p_chunks)=0 or jsonb_typeof(p_backfill) is distinct from 'array'
    or jsonb_typeof(p_expected) is distinct from 'array' then raise exception 'INVALID_IMPORT'; end if;
  select count(*) into v_count from public.documents where user_id=auth.uid() and btrim(title)=btrim(p_title);
  if v_count<>jsonb_array_length(p_expected) or exists(
    select 1 from public.documents d where d.user_id=auth.uid() and btrim(d.title)=btrim(p_title)
    and not exists(select 1 from jsonb_array_elements(p_expected) e
      where e->>'id'=d.id::text and (e->>'createdAt')::timestamptz=d.created_at)
  ) then raise exception 'KNOWLEDGE_VERSION_CONFLICT'; end if;
  for v_item in select value from jsonb_array_elements(p_backfill) loop
    v_embedding := (v_item->'embedding')::text::vector;
    update public.chunks set embedding=v_embedding where user_id=auth.uid()
      and document_id::text=v_item->>'documentId' and chunk_index=(v_item->>'chunkIndex')::integer
      and content=v_item->>'content' and embedding is null;
    if not found and not exists(select 1 from public.chunks where user_id=auth.uid()
      and document_id::text=v_item->>'documentId' and chunk_index=(v_item->>'chunkIndex')::integer
      and content=v_item->>'content' and embedding is not null) then raise exception 'KNOWLEDGE_BACKFILL_CONFLICT'; end if;
  end loop;
  delete from public.chunks where user_id=auth.uid() and document_id in(
    select id from public.documents where user_id=auth.uid() and btrim(title)=btrim(p_title));
  delete from public.documents where user_id=auth.uid() and btrim(title)=btrim(p_title);
  insert into public.documents(title) values(btrim(p_title)) returning * into v_document;
  insert into public.chunks(document_id,chunk_index,content,embedding)
    select v_document.id,(e.ordinality-1)::integer,e.value->>'content',(e.value->'embedding')::text::vector
    from jsonb_array_elements(p_chunks) with ordinality e(value,ordinality);
end;
$$;
create or replace function public.delete_knowledge_document(p_id text)
returns void language plpgsql security invoker set search_path=public,extensions
as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj sie ponownie' using errcode='28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('knowledge:'||auth.uid()::text,0));
  if not exists(select 1 from public.documents where id::text=p_id and user_id=auth.uid()) then
    raise exception 'Nie znaleziono' using errcode='P0002'; end if;
  delete from public.chunks where document_id::text=p_id and user_id=auth.uid();
  delete from public.documents where id::text=p_id and user_id=auth.uid();
end;
$$;

-- Stara wersja aplikacji z Secret Key nie moze omijac izolacji w czasie przelaczenia.
revoke all on public.documents,public.chunks from public,anon,service_role;
grant usage on schema public to authenticated;
grant select,insert,update,delete on public.documents,public.chunks to authenticated;
revoke all on function public.match_chunks(vector,integer) from public,anon,service_role;
revoke all on function public.commit_knowledge_import(text,jsonb,jsonb,jsonb) from public,anon,service_role;
revoke all on function public.delete_knowledge_document(text) from public,anon,service_role;
grant execute on function public.match_chunks(vector,integer) to authenticated;
grant execute on function public.commit_knowledge_import(text,jsonb,jsonb,jsonb) to authenticated;
grant execute on function public.delete_knowledge_document(text) to authenticated;
do $$
declare seq text; tab text;
begin
  foreach tab in array array['documents','chunks'] loop
    seq:=pg_get_serial_sequence('public.'||tab,'id');
    if seq is not null then execute format('grant usage on sequence %s to authenticated',seq); end if;
  end loop;
end;
$$;
notify pgrst,'reload schema';
commit;
