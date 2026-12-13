-- Dispečer SK – online uloženie postupu (spustiť raz v Supabase → SQL Editor)
create table if not exists public.saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  rev integer not null default 1,
  updated_at timestamptz not null default now(),
  device text
);
alter table public.saves enable row level security;
drop policy if exists "vlastny postup" on public.saves;
create policy "vlastny postup" on public.saves
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
