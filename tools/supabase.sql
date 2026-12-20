-- European Industry Simulator • jedna kariéra na overený účet
begin;
create table if not exists public.saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  rev integer not null default 1,
  updated_at timestamptz not null default now(),
  device text
);
alter table public.saves enable row level security;
revoke all on public.saves from public, anon, authenticated;
grant select, insert, update (data, rev, updated_at, device) on public.saves to authenticated;
drop policy if exists "vlastny postup" on public.saves;
create policy "vlastny postup" on public.saves
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create or replace function public.eis_check_save() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.data->'v') is distinct from '2'::jsonb
     or coalesce(new.data->>'sandbox','false') <> 'false'
     or coalesce(new.data->'company'->>'name','') = ''
     or (new.data->>'user') is distinct from ('c_' || new.user_id::text)
     or length(new.device) > 100 then
    raise exception 'Neplatná kariéra';
  end if;
  if tg_op = 'INSERT' then
    if new.rev <> 1 then raise exception 'Neplatná prvá revízia'; end if;
  elsif new.rev <> old.rev + 1 then
    raise exception 'Neplatná revízia';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists eis_save_revision on public.saves;
create trigger eis_save_revision before insert or update on public.saves
  for each row execute function public.eis_check_save();
commit;
