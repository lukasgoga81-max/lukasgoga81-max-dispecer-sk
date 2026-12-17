#!/usr/bin/env bash
# Run only against the disposable CI database initialized by market.sql.
set -eu
psqlq() { psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }
for n in 1 2 3; do
  psqlq -c "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000$n',false); select public.eis_market_command('40000000-0000-0000-0000-00000000000$n','register',jsonb_build_object('name','Race $n'));" >/dev/null
done
id=$(psqlq -c "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false); select public.eis_market_command('50000000-0000-0000-0000-000000000001','list','{\"material\":\"sand\",\"tonnes\":25,\"unit_cents\":2000}')->>'listing_id';" | tail -1)
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
buy() {
  psqlq -c "set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000$1',false); select public.eis_market_command('60000000-0000-0000-0000-00000000000$1','buy',jsonb_build_object('listing_id','$id','total_cents',50000));"
}
buy 2 >"$temp/two" 2>&1 & p2=$!
buy 3 >"$temp/three" 2>&1 & p3=$!
r2=0; wait "$p2" || r2=$?
r3=0; wait "$p3" || r3=$?
if [ "$r2" = 0 ] && [ "$r3" != 0 ]; then grep -q LISTING_UNAVAILABLE "$temp/three"
elif [ "$r3" = 0 ] && [ "$r2" != 0 ]; then grep -q LISTING_UNAVAILABLE "$temp/two"
else cat "$temp/two" "$temp/three"; exit 1; fi
test "$(psqlq -c "select count(*) from eis_market.listings where id='$id' and status='sold'")" = 1
test "$(psqlq -c "select balance from eis_market.companies where owner='00000000-0000-0000-0000-000000000001'")" = 10050000
test "$(psqlq -c "select sum(balance) from eis_market.companies")" = 30000000
test "$(psqlq -c "select sum(tonnes) from eis_market.stock where material='sand'")" = 300
echo 'Concurrent purchase verified: exactly one buyer, conserved cash and stock.'
