create table public.eis_partners (
 id bigint generated always as identity primary key,
 name text not null check(length(name) between 2 and 60),
 message text not null check(length(message) between 1 and 170),
 website text not null check(website ~ '^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$'),
 starts_at timestamptz not null default now(), ends_at timestamptz not null,
 enabled boolean not null default false, check(ends_at>starts_at)
);
alter table public.eis_partners enable row level security;
revoke all on public.eis_partners from public,anon,authenticated;
grant select on public.eis_partners to anon,authenticated;
create policy active_partners on public.eis_partners for select to anon,authenticated using(enabled and now()>=starts_at and now()<ends_at);
create table public.eis_metrics(day date not null,event text not null, campaign bigint not null, total bigint not null,primary key(day,event,campaign));
alter table public.eis_metrics enable row level security;
revoke all on public.eis_metrics from public,anon,authenticated;
create function public.eis_count_event(kind text,partner bigint default 0) returns void language plpgsql security definer set search_path='' as $$
begin
 if partner=0 and kind in ('play','android','windows','company') then null;
 elsif kind in ('view','click') and exists(select from public.eis_partners where id=partner and enabled and now()>=starts_at and now()<ends_at) then null;
 else return; end if;
 insert into public.eis_metrics values(current_date,kind,partner,1) on conflict(day,event,campaign) do update set total=public.eis_metrics.total+1;
end $$;
revoke all on function public.eis_count_event(text,bigint) from public;
grant execute on function public.eis_count_event(text,bigint) to anon,authenticated;
create table public.eis_history(user_id uuid references auth.users(id) on delete cascade,rev int not null, saved_at timestamptz not null, data jsonb not null,primary key(user_id,rev));
alter table public.eis_history enable row level security;
revoke all on public.eis_history from public,anon,authenticated;
grant select on public.eis_history to authenticated;
create policy own_history on public.eis_history for select to authenticated using(user_id=(select auth.uid()));
create function public.eis_version_save() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.eis_history where user_id=old.user_id and saved_at>now()-interval '1 hour') or old.device is distinct from new.device then
 insert into public.eis_history values(old.user_id,old.rev,old.updated_at,old.data) on conflict do nothing;
 delete from public.eis_history where user_id=old.user_id and rev in (select rev from public.eis_history where user_id=old.user_id order by rev desc offset 10);
 end if;
 return new;
end $$;
revoke all on function public.eis_version_save() from public,anon,authenticated;
create trigger eis_history_trigger after update on public.saves for each row execute function public.eis_version_save();
