\ir ../../tools/supabase.sql
begin;
grant usage on schema auth to authenticated;
do $$ begin
  if has_table_privilege('anon','public.saves','SELECT') then raise exception 'anonymous save access'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
insert into public.saves(user_id,data,device) values
  (auth.uid(),jsonb_build_object('v',2,'company',jsonb_build_object('name','Firma A'),'user','c_'||auth.uid()::text),'mobil');
do $$ begin
  update public.saves set rev=2,device='tablet' where user_id=auth.uid() and rev=1;
  if not found then raise exception 'missing own career'; end if;
  update public.saves set rev=2,device='web' where user_id=auth.uid() and rev=1;
  if found then raise exception 'stale client overwrote tablet'; end if;
  begin
    update public.saves set rev=3,data=data||'{"sandbox":true}'::jsonb;
    raise exception 'sandbox accepted';
  exception when raise_exception then
    if sqlerrm <> 'Neplatná kariéra' then raise; end if;
  end;
  if (select count(*) from public.saves where rev=2 and device='tablet')<>1 then raise exception 'save mismatch'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$ begin
  if exists(select from public.saves) then raise exception 'cross-account read'; end if;
  update public.saves set rev=3;
  if found then raise exception 'cross-account write'; end if;
end $$;
rollback;
