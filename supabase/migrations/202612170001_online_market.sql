-- EIS online economy: independent from public.saves and local career.
begin;
create schema eis_market;
revoke all on schema eis_market from public, anon, authenticated;
create table eis_market.companies (
  owner uuid primary key references auth.users(id),
  name text not null check (char_length(name) between 3 and 48),
  balance bigint not null check (balance between 0 and 9000000000000),
  created_at timestamptz not null default now()
);
create unique index market_company_name on eis_market.companies(lower(name));
create table eis_market.materials (
  code text primary key, label text not null
);
insert into eis_market.materials values
 ('aggregate','Kamenivo'),('sand','Piesok'),('cement','Cement'),('steel','Oceľ');
create table eis_market.stock (
  owner uuid not null references eis_market.companies(owner),
  material text not null references eis_market.materials(code),
  tonnes integer not null check (tonnes between 0 and 1000000000),
  primary key(owner,material)
);
create table eis_market.listings (
  id uuid primary key default gen_random_uuid(),
  seller uuid not null references eis_market.companies(owner),
  material text not null references eis_market.materials(code),
  tonnes integer not null check (tonnes between 1 and 10000),
  unit_cents integer not null check (unit_cents between 100 and 1000000),
  status text not null default 'open' check (status in ('open','sold','cancelled')),
  buyer uuid references eis_market.companies(owner),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  check (buyer is null or buyer <> seller),
  check ((status='sold')=(buyer is not null)),
  check ((status='open')=(closed_at is null))
);
create index market_open on eis_market.listings(created_at desc,id) where status='open';
create index market_seller on eis_market.listings(seller,created_at desc);
create index market_buyer on eis_market.listings(buyer,closed_at desc);
create table eis_market.requests (
  owner uuid not null references auth.users(id),
  request_id uuid not null,
  operation text not null,
  payload jsonb not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  primary key(owner,request_id)
);
create index market_request_rate on eis_market.requests(owner,created_at desc);
alter table eis_market.companies enable row level security;
alter table eis_market.materials enable row level security;
alter table eis_market.stock enable row level security;
alter table eis_market.listings enable row level security;
alter table eis_market.requests enable row level security;
revoke all on all tables in schema eis_market from public, anon, authenticated;

-- One RPC read snapshot; own offers always included independently of market pagination.
create function public.eis_market_dashboard(p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, eis_market as $$
declare u uuid := auth.uid(); c eis_market.companies%rowtype;
begin
  if u is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'INVALID_OFFSET'; end if;
  select * into c from eis_market.companies where owner=u;
  if not found then return jsonb_build_object('version',1,'company',null); end if;
  return jsonb_build_object(
    'version',1,'company',jsonb_build_object('name',c.name,'balance',c.balance),
    'stock',coalesce((select jsonb_agg(jsonb_build_object('material',m.code,'label',m.label,'tonnes',coalesce(s.tonnes,0)) order by m.code) from eis_market.materials m left join eis_market.stock s on s.material=m.code and s.owner=u),'[]'::jsonb),
    'listings',coalesce((select jsonb_agg(to_jsonb(t)) from (
      select l.id,l.material,l.tonnes,l.unit_cents,l.created_at,c2.name as seller_name
      from eis_market.listings l join eis_market.companies c2 on c2.owner=l.seller
      where l.status='open' and l.seller<>u order by l.created_at desc,l.id limit 50 offset p_offset
    ) t),'[]'::jsonb),
    'mine',coalesce((select jsonb_agg(to_jsonb(t)) from (
      select id,material,tonnes,unit_cents,created_at from eis_market.listings
      where seller=u and status='open' order by created_at desc,id
    ) t),'[]'::jsonb),
    'history',coalesce((select jsonb_agg(to_jsonb(t)) from (
      select l.id,l.material,l.tonnes,l.unit_cents,l.closed_at,l.status,
        case when l.seller=u then 'sale' else 'purchase' end as direction,
        case when l.seller=u then b.name else s.name end as partner
      from eis_market.listings l join eis_market.companies s on s.owner=l.seller
      left join eis_market.companies b on b.owner=l.buyer
      where (l.seller=u or l.buyer=u) and l.status<>'open' order by l.closed_at desc,l.id limit 50
    ) t),'[]'::jsonb)
  );
end $$;

-- Atomic commands. Lock serializes writes for the first, modest-size market.
-- Only verified auth UID can spend; caller never supplies an owner or balance.
create function public.eis_market_command(p_request_id uuid,p_operation text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, eis_market as $$
declare
  u uuid := auth.uid(); c eis_market.companies%rowtype; l eis_market.listings%rowtype;
  prior eis_market.requests%rowtype; result jsonb;
  n text; m text; q integer; price integer; lid uuid; total bigint;
begin
  if u is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_request_id is null or p_payload is null or jsonb_typeof(p_payload)<>'object'
    or octet_length(p_payload::text)>512 or p_operation is null
    or p_operation not in ('register','list','buy','cancel') then raise exception 'INVALID_REQUEST'; end if;
  perform pg_advisory_xact_lock(174142,1);
  select * into prior from eis_market.requests where owner=u and request_id=p_request_id;
  if found then
    if prior.operation<>p_operation or prior.payload<>p_payload then raise exception 'REQUEST_CONFLICT'; end if;
    return prior.response;
  end if;
  if (select count(*) from eis_market.requests where owner=u and created_at>now()-interval '1 minute')>=30 then raise exception 'RATE_LIMIT'; end if;
  select * into c from eis_market.companies where owner=u;
  if p_operation='register' then
    if found then raise exception 'COMPANY_EXISTS'; end if;
    n:=btrim(p_payload->>'name');
    if n is null or char_length(n) not between 3 and 48 or n ~ '[[:cntrl:]]' then raise exception 'INVALID_NAME'; end if;
    if exists(select 1 from eis_market.companies where lower(name)=lower(n)) then raise exception 'NAME_TAKEN'; end if;
    insert into eis_market.companies(owner,name,balance) values(u,n,10000000);
    insert into eis_market.stock(owner,material,tonnes) select u,code,100 from eis_market.materials;
    result:=jsonb_build_object('ok',true);
  else
    if not found then raise exception 'COMPANY_REQUIRED'; end if;
    if p_operation='list' then
      m:=p_payload->>'material';
      if not exists(select 1 from eis_market.materials where code=m) then raise exception 'INVALID_MATERIAL'; end if;
      if coalesce(p_payload->>'tonnes','') !~ '^[0-9]{1,5}$' or coalesce(p_payload->>'unit_cents','') !~ '^[0-9]{1,7}$' then raise exception 'INVALID_AMOUNT'; end if;
      q:=(p_payload->>'tonnes')::integer; price:=(p_payload->>'unit_cents')::integer;
      if q not between 1 and 10000 or price not between 100 and 1000000 then raise exception 'INVALID_AMOUNT'; end if;
      if (select count(*) from eis_market.listings where seller=u and status='open')>=20 then raise exception 'LISTING_LIMIT'; end if;
      update eis_market.stock set tonnes=tonnes-q where owner=u and material=m and tonnes>=q;
      if not found then raise exception 'INSUFFICIENT_STOCK'; end if;
      insert into eis_market.listings(seller,material,tonnes,unit_cents) values(u,m,q,price) returning id into lid;
      result:=jsonb_build_object('ok',true,'listing_id',lid);
    else
      if coalesce(p_payload->>'listing_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'INVALID_LISTING'; end if;
      lid:=(p_payload->>'listing_id')::uuid;
      select * into l from eis_market.listings where id=lid;
      if not found or l.status<>'open' then raise exception 'LISTING_UNAVAILABLE'; end if;
      if p_operation='cancel' then
        if l.seller<>u then raise exception 'NOT_OWNER'; end if;
        update eis_market.stock set tonnes=tonnes+l.tonnes where owner=u and material=l.material;
        update eis_market.listings set status='cancelled',closed_at=now() where id=lid;
      else
        if l.seller=u then raise exception 'SELF_PURCHASE'; end if;
        total:=l.tonnes::bigint*l.unit_cents;
        -- Buyer must confirm the immutable quoted amount, not a modified UI price.
        if coalesce(p_payload->>'total_cents','')<>total::text then raise exception 'PRICE_CHANGED'; end if;
        update eis_market.companies set balance=balance-total where owner=u and balance>=total;
        if not found then raise exception 'INSUFFICIENT_FUNDS'; end if;
        update eis_market.companies set balance=balance+total where owner=l.seller;
        update eis_market.stock set tonnes=tonnes+l.tonnes where owner=u and material=l.material;
        update eis_market.listings set status='sold',buyer=u,closed_at=now() where id=lid;
      end if;
      result:=jsonb_build_object('ok',true,'listing_id',lid);
    end if;
  end if;
  insert into eis_market.requests(owner,request_id,operation,payload,response) values(u,p_request_id,p_operation,p_payload,result);
  return result;
end $$;
revoke all on function public.eis_market_dashboard(integer) from public, anon, authenticated;
revoke all on function public.eis_market_command(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.eis_market_dashboard(integer) to authenticated;
grant execute on function public.eis_market_command(uuid,text,jsonb) to authenticated;
commit;
