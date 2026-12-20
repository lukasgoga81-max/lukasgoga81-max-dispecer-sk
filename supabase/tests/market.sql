\set ON_ERROR_STOP on
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('00000000-0000-0000-0000-000000000003');
\ir ../migrations/202612170001_online_market.sql
begin;
-- Ensure API role cannot read/write raw data and guest cannot run commands.
do $$ begin
  if has_schema_privilege('authenticated','eis_market','USAGE') or has_schema_privilege('anon','eis_market','USAGE')
    or has_function_privilege('anon','public.eis_market_command(uuid,text,jsonb)','EXECUTE') then raise exception 'unexpected access'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$
declare r jsonb; lid uuid; cancel_id uuid;
begin
  if public.eis_market_dashboard()->'company'<>'null'::jsonb then raise exception 'unexpected company'; end if;
  r:=public.eis_market_command('10000000-0000-0000-0000-000000000001','register','{"name":"Firma A"}');
  if r<>public.eis_market_command('10000000-0000-0000-0000-000000000001','register','{"name":"Firma A"}') then raise exception 'idempotency'; end if;
  begin
    perform public.eis_market_command('10000000-0000-0000-0000-000000000001','register','{"name":"Firma B"}');
    raise exception 'expected request conflict';
  exception when raise_exception then if sqlerrm<>'REQUEST_CONFLICT' then raise; end if; end;
  begin
    perform public.eis_market_command('10000000-0000-0000-0000-000000000009','register','{"name":"Again"}');
    raise exception 'expected duplicate';
  exception when raise_exception then if sqlerrm<>'COMPANY_EXISTS' then raise; end if; end;
  r:=public.eis_market_command('10000000-0000-0000-0000-000000000002','list','{"material":"sand","tonnes":25,"unit_cents":2000}');
  lid:=(r->>'listing_id')::uuid;
  r:=public.eis_market_command('10000000-0000-0000-0000-000000000003','list','{"material":"sand","tonnes":5,"unit_cents":2000}');
  cancel_id:=(r->>'listing_id')::uuid;
  perform public.eis_market_command('10000000-0000-0000-0000-000000000004','cancel',jsonb_build_object('listing_id',cancel_id));
  begin
    perform public.eis_market_command('10000000-0000-0000-0000-000000000005','list','{"material":"sand","tonnes":76,"unit_cents":2000}');
    raise exception 'expected stock rejection';
  exception when raise_exception then if sqlerrm<>'INSUFFICIENT_STOCK' then raise; end if; end;
  begin
    perform public.eis_market_command('10000000-0000-0000-0000-000000000006','buy',jsonb_build_object('listing_id',lid,'total_cents',50000));
    raise exception 'expected self purchase rejection';
  exception when raise_exception then if sqlerrm<>'SELF_PURCHASE' then raise; end if; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  perform public.eis_market_command('20000000-0000-0000-0000-000000000001','register','{"name":"Firma B"}');
  if jsonb_array_length(public.eis_market_dashboard()->'listings')<>1 then raise exception 'incorrect list'; end if;
  begin
    perform public.eis_market_command('20000000-0000-0000-0000-000000000002','cancel',jsonb_build_object('listing_id',lid));
    raise exception 'expected unauthorized cancel';
  exception when raise_exception then if sqlerrm<>'NOT_OWNER' then raise; end if; end;
  begin
    perform public.eis_market_command('20000000-0000-0000-0000-000000000003','buy',jsonb_build_object('listing_id',lid,'total_cents',1));
    raise exception 'expected price rejection';
  exception when raise_exception then if sqlerrm<>'PRICE_CHANGED' then raise; end if; end;
  r:=public.eis_market_command('20000000-0000-0000-0000-000000000004','buy',jsonb_build_object('listing_id',lid,'total_cents',50000));
  if r<>public.eis_market_command('20000000-0000-0000-0000-000000000004','buy',jsonb_build_object('listing_id',lid,'total_cents',50000)) then raise exception 'buy retry'; end if;
  if (public.eis_market_dashboard()->'company'->>'balance')::bigint<>9950000 then raise exception 'buyer balance'; end if;
  if (select (x->>'tonnes')::int from jsonb_array_elements(public.eis_market_dashboard()->'stock') x where x->>'material'='sand')<>125 then raise exception 'buyer stock'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
  perform public.eis_market_command('30000000-0000-0000-0000-000000000001','register','{"name":"Firma C"}');
  begin
    perform public.eis_market_command('30000000-0000-0000-0000-000000000002','buy',jsonb_build_object('listing_id',lid,'total_cents',50000));
    raise exception 'expected closed listing';
  exception when raise_exception then if sqlerrm<>'LISTING_UNAVAILABLE' then raise; end if; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  if (public.eis_market_dashboard()->'company'->>'balance')::bigint<>10050000 then raise exception 'seller balance'; end if;
  if (select (x->>'tonnes')::int from jsonb_array_elements(public.eis_market_dashboard()->'stock') x where x->>'material'='sand')<>75 then raise exception 'seller stock'; end if;
  if jsonb_array_length(public.eis_market_dashboard()->'history')<>2 then raise exception 'history'; end if;
end $$;
reset role;
rollback;

\ir careers.sql
