import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(pack='autobusy',city='PO',difficulty='normalna'){
  const math=Object.create(Math);let seed=123456;
  math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const {DATA:D,ENGINE:E}=c.window;
  const S=E.newState({id:'bus-test'},{name:'Bus test',hq:city,ico:'12345678'},D.START_PACKS.find(p=>p.id===pack),difficulty,'free');
  return {E,S,D};
}
function nstep(E,n){for(let i=0;i<n;i++)E.step();}
function sign(x,pm=true){
  const p=x.E.busState(),b=p.fleet[0],a=p.drivers[0],d=p.drivers[1];
  assert.equal(x.E.busSign('PO-1',b.id,a.id,pm?d.id:null),'');
  return p.lines[0];
}
test('bus start: six profiles, eighteen bus models, 16 original city routes; one initial purchase/licence and two drivers',()=>{
  const {D,E,S}=fixture();
  const p=E.busState();
  assert.equal(D.BUS_ROUTES.length,16);assert.equal(new Set(D.BUS_ROUTES.map(r=>r.id)).size,16);
  assert.equal(Object.keys(D.BUS_MODELS).length,18);
  assert.equal(S.company.sector,'passenger');
  assert.equal(S.money,225000);assert.equal(p.licensed,true);
  assert.equal(p.fleet.length,1);assert.equal(p.drivers.length,2);
  assert.equal(S.vehicles.length,0);assert.equal(S.staff.length,0);
  assert.equal(E.busLicense(),'Licencia MHD už bola získaná.');
  assert.equal(S.money,225000);
});
test('existing freight company can expand without grants; invalid purchases, no double assignment',()=>{
  const {E,S,D}=fixture('naklad');
  const balance=S.money;
  assert.equal(S.passenger,undefined);
  assert.match(E.busBuy('city12','PO'),/licenciu/);
  assert.equal(S.money,balance);
  assert.equal(E.busLicense(),'');
  assert.notEqual(E.busBuy('constructor','PO'),'');
  assert.notEqual(E.busBuy('city12','KE'),'');
  S.money=500000;
  assert.equal(E.busBuy('city12','PO'),'');
  assert.equal(E.busHire('PO'),'');assert.equal(E.busHire('PO'),'');
  const p=E.busState(),b=p.fleet[0],a=p.drivers[0],d=p.drivers[1];
  assert.match(E.busSign('KE-1',b.id,a.id,d.id),/základňu/);
  assert.match(E.busSign('PO-1',b.id,a.id,a.id),/druhého/);
  assert.equal(E.busSign('PO-1',b.id,a.id,d.id),'');
  assert.notEqual(E.busSign('PO-2',b.id,a.id,d.id),'');
  assert.notEqual(E.busSell(b.id),'');assert.notEqual(E.busFire(a.id),'');
});
test('hourly timetable, capacity-limited trips, persistence during trip, exact once revenue',()=>{
  const x=fixture();let {E,S}=x;let l=sign(x);
  assert.equal(E.busNext(l),60);
  nstep(E,60);assert.equal(l.trip.depart,60);assert.equal(l.trip.arrive,100);
  assert.equal(l.runs,0);assert.match(E.busCancel(l.id),/dokončiť/);
  const ticket=l.trip.tickets,subsidy=l.trip.subsidy,fuel=l.trip.fuel;
  assert.ok(l.trip.passengers<=x.D.BUS_MODELS.city12.capacity);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;l=S.passenger.lines[0];
  nstep(E,40);
  assert.equal(l.trip,null);assert.equal(l.runs,1);assert.equal(S.passenger.stats.runs,1);
  assert.equal(S.passenger.stats.tickets,ticket);assert.equal(S.passenger.stats.subsidy,subsidy);assert.equal(S.passenger.stats.fuel,fuel);
  assert.equal(S.passenger.history.length,1);
  assert.equal(S.ledger.filter(v=>v.cat==='trzby-autobusy').length,1);
  assert.equal(S.ledger.filter(v=>v.cat==='trzby-mhd').length,1);
  nstep(E,1);assert.equal(l.runs,1);
  assert.equal(E.busCancel(l.id),'');
  assert.equal(E.busState().lines.length,0);
});
test('morning only, no departures at night or in afternoon; second shift uses different driver',()=>{
  const x=fixture(),{E,S}=x,l=sign(x,false);
  // 14:00 on first day is not a departure without a second driver.
  S.t=8*60-1;E.step();assert.equal(l.trip,null);
  S.t=16*60-1;E.step();assert.equal(l.trip,null);
  S.t=24*60-1;E.step();assert.equal(l.trip.depart,1440);
  assert.equal(l.trip.driver,l.am);
  const y=fixture(),two=sign(y);
  y.S.t=8*60-1;y.E.step();assert.equal(two.trip.driver,two.pm);
});
test('maintenance is paid once, takes four hours, unmet departures fined, no new run while serviced',()=>{
  const x=fixture(),{E,S,D}=x,l=sign(x);const b=S.passenger.fleet[0];
  b.serviceKm=D.BUS_MODELS.city12.serviceKm;
  nstep(E,60);assert.equal(l.trip,null);assert.equal(l.missed,1);assert.equal(S.ledger.filter(v=>v.cat==='pokuty'&&v.txt.includes('MHD')).length,1);
  assert.equal(E.busService(b.id),'');assert.equal(b.serviceUntil,S.t+240);
  assert.notEqual(E.busService(b.id),'');
  nstep(E,239);assert.ok(b.serviceUntil);assert.equal(l.runs,0);
  nstep(E,1);assert.equal(b.serviceUntil,null);assert.equal(b.serviceKm,0);
  assert.equal(l.trip.depart,300);
  assert.equal(S.ledger.filter(v=>v.cat==='servis'&&v.txt.includes('autobusu')).length,1);
});
test('legacy save is not granted any licence, money or bus; sandbox clone is independent',()=>{
  const {E,S}=fixture('naklad');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  const old=E.S.money;
  assert.equal(E.busState().licensed,false);assert.equal(E.busState().fleet.length,0);assert.equal(E.S.money,old);
  const p=fixture();const cloned=JSON.parse(JSON.stringify(p.S));
  p.E.S=p.E.migrate(cloned);p.E.S.sandbox=true;
  assert.equal(p.E.busBuy('mini','PO'),'');assert.equal(p.S.passenger.fleet.length,1);
  assert.equal(p.E.S.passenger.fleet.length,2);
});
test('daily accounting retains full 30-day revenue despite the detailed ledger cap',()=>{
  const {E,S}=fixture();const initial=E.playerRev30();
  for(let i=0;i<650;i++)E.post('trzby-autobusy','Test',10);
  assert.equal(S.ledger.length,600);
  assert.equal(E.playerRev30(),initial+6500);
  assert.equal(E.monthResult(E.monthKey(S.t)).rev,initial+6500);
  assert.equal(E.ledgerWindow(30).by['trzby-autobusy'],6500);
  assert.ok(E.bankInfo().fleetValue>=125000);
  const old=E.migrate(JSON.parse(JSON.stringify(S)));E.S=old;
  assert.equal(E.playerRev30(),initial+6500);
});
test('cancel and reassign cannot give a driver both shifts on the same day',()=>{
  const x=fixture(),{E,S}=x,l=sign(x,false);
  nstep(E,100);
  const a=l.am,b=l.bus,second=S.passenger.drivers[1].id;
  assert.equal(E.busCancel(l.id),'');
  assert.match(E.busSign('PO-1',b,second,a),/inej zmene/);
  assert.equal(E.busSign('PO-1',b,a,second),'');
});

test('0.60: regional, school, intercity, international and charter corridors; city loops remain identical',()=>{
  const {E,D}=fixture('autobusy','BA'),routes=E.busRoutes();
  assert.equal(routes.length,126);
  assert.equal(new Set(routes.map(r=>r.id)).size,routes.length);
  assert.deepEqual([...new Set(routes.map(E.busKind))].sort(),['charter','intercity','international','regional','school','urban']);
  for(const r of routes.filter(r=>r.kind)){
    assert.ok(r.duration>0&&r.km>0&&r.length>=r.km-.1);
    assert.ok(Math.abs(r.length-2*E.route(r.city,r.to).len)<.11);
    for(const slot of E.busSlots(r,true))if(!E.busLong(r))assert.ok(slot.minute+r.duration<=(slot.shift==='am'?840:1320));
    if(E.busLong(r)){assert.equal(E.busSlots(r,true).length,1);assert.ok(r.duration<=5*1440);}
  }
  assert.equal(D.BUS_ROUTES.length,16);
});
test('regional tender has validated model, bid, 90-day term and snapshot; one payment on completed run',()=>{
  const {E,S}=fixture();const p=E.busState();
  S.money=500000;
  const r=E.busRoute('regional:PO:SB');
  assert.ok(r);assert.match(E.busSign(r.id,p.fleet[0].id,p.drivers[0].id),/typ autobusu/);
  assert.equal(E.busBuy('regional','PO'), '');const b=p.fleet.at(-1),d=p.drivers[0];
  const before=S.money;assert.notEqual(E.busSign(r.id,b.id,d.id,null,1.1),'');assert.equal(S.money,before);
  assert.equal(E.busSign(r.id,b.id,d.id,null,.88),'');let l=p.lines[0];assert.equal(l.until,S.t+90*1440);assert.equal(l.plan.id,r.id);
  const next=E.busNext(l);S.t=next-1;E.step();assert.ok(l.trip);
  const expected=l.trip.subsidy;assert.ok(Math.abs(expected-r.km*r.subsidy*.88)<.011);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));l=E.busState().lines[0];
  E.S.t=l.trip.arrive-1;E.step();assert.equal(l.runs,1);assert.equal(l.subsidy,expected);
  assert.equal(E.busState().history.length,1);E.step();assert.equal(l.runs,1);
  assert.equal(E.busCancel(l.id),'');assert.equal(E.busState().archived[0].status,'cancelled');
  assert.ok(E.S.ledger.some(x=>x.cat==='pokuty'&&x.txt.includes('výpoveď')));
});
test('international needs separate licence, multi-day trip reserves assets and driver, map follows model route',()=>{
  const {E,S}=fixture('autobusy','BA'),p=E.busState();S.money=1000000;
  assert.equal(E.busBuy('coach','BA'),'');const b=p.fleet.at(-1),driver=p.drivers[0],r=E.busRoute('international:BA:PRG');
  assert.ok(E.busLong(r));assert.match(E.busSign(r.id,b.id,driver.id),/medzinárodnú/);
  assert.equal(E.busIntlLicense(),'');assert.notEqual(E.busSign(r.id,b.id,driver.id,p.drivers[1].id),'');
  assert.equal(E.busSign(r.id,b.id,driver.id),'');
  const l=p.lines[0],next=E.busNext(l);S.t=next-1;E.step();assert.ok(l.trip);assert.notEqual(E.busSell(b.id),'');assert.notEqual(E.busFire(driver.id),'');
  S.t=l.trip.depart+Math.floor(r.duration/2);
  assert.ok(Math.abs(E.busPosition(b)[0]-E.CITY.PRG.lon)<.08);
  S.t=l.trip.arrive-1;E.step();assert.equal(l.runs,1);assert.ok(driver.restUntil>S.t);assert.equal(b.km,r.km);
  assert.equal(E.busCancel(l.id),'');assert.match(E.busSign(r.id,b.id,driver.id),/odpočíva/);
  assert.equal(E.openBranch('VIE','parkovisko'),'');assert.ok(E.busBaseCities().includes('VIE'));
});
test('one-off charter, lease fees and lease renewal/return never produce vehicle sale proceeds',()=>{
  const {E,S}=fixture('autobusy','BA'),p=E.busState();S.money=500000;
  const price=E.busLeasePrice('coach'),before=S.money;assert.equal(E.busBuy('coach','BA',true),'');assert.equal(S.money,before-price);
  const b=p.fleet.at(-1),driver=p.drivers[0];assert.equal(E.busValue(b),0);assert.notEqual(E.busRenew(b.id),'');
  assert.equal(E.busIntlLicense(),'');assert.equal(E.busSign('charter:BA:VIE',b.id,driver.id),'');
  const l=p.lines[0];S.t=E.busNext(l)-1;E.step();assert.ok(l.trip);assert.equal(l.trip.tickets,l.plan.charterPay);
  S.t=l.trip.arrive-1;E.step();assert.equal(p.lines.length,0);assert.equal(p.archived[0].status,'done');
  S.t=b.leaseUntil-7*1440;const renewal=S.money;assert.equal(E.busRenew(b.id),'');assert.equal(S.money,renewal-price);assert.notEqual(E.busRenew(b.id),'');
  const balance=S.money;assert.equal(E.busSell(b.id),'');assert.equal(S.money,balance);
});
test('custom timetable rejects unsafe interval, no subsidy and can be signed/removed, station/depot persist and affect service',()=>{
  const {E,S}=fixture('autobusy','PO'),p=E.busState();S.money=1000000;
  const badStart=S.nid;assert.notEqual(E.busCustom('PO','KE',6,60,7,true),'');assert.equal(S.nid,badStart);
  assert.equal(E.busCustom('PO','KE',6,240,7,true),'');const route=p.custom[0];assert.ok(route.custom);assert.equal(route.subsidy,0);assert.equal(route.fare,7);
  assert.equal(E.busBuild('PO','depot'),'');assert.equal(E.busBuild('PO','terminal'),'');assert.notEqual(E.busBuild('PO','depot'),'');
  assert.equal(E.busFacilityReady('PO','depot'),false);
  S.t=5*1440;assert.equal(E.busFacilityReady('PO','depot'),true);assert.equal(E.busFacilityReady('PO','terminal'),true);
  const b=p.fleet[0];b.serviceKm=100;const balance=S.money;assert.equal(E.busService(b.id),'');assert.equal(S.money,balance-1280);assert.equal(b.serviceUntil,S.t+120);
  S.t+=119;E.step();assert.equal(b.serviceUntil,null);
  assert.equal(E.busBuy('intercity','PO'),'');assert.equal(E.busSign(route.id,p.fleet.at(-1).id,p.drivers[0].id),'');assert.notEqual(E.busDeleteCustom(route.id),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.busState().custom.length,1);assert.equal(E.busState().facilities.length,2);
  assert.ok(E.busInfraValue()>=210000);assert.equal(E.busCancel(E.busState().lines[0].id),'');assert.equal(E.busDeleteCustom(route.id),'');
});

test('0.61: urban buses move along a complete closed model loop, refresh position on reload, and show service status',()=>{
  const x=fixture(),{E,S}=x,l=sign(x),b=S.passenger.fleet[0];
  const initial=E.busPosition(b),path=E.busMapPath(E.busLineRoute(l));
  assert.ok(path.loop);assert.ok(path.pts.length>4);assert.deepEqual(path.pts[0],path.pts.at(-1));
  assert.ok(Math.abs(path.len-E.busLineRoute(l).km)<.001);
  nstep(E,60);assert.ok(l.trip);assert.equal(E.busMapState(b).cls,'job');
  nstep(E,15);const q=E.busMapState(b);assert.ok(q.progress>0);assert.ok(Number.isFinite(q.dir));
  assert.notDeepEqual(q.p,initial);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));const bb=E.S.passenger.fleet[0];
  assert.deepEqual(E.busPosition(bb),q.p);
  nstep(E,25);assert.deepEqual(E.busPosition(bb),initial);assert.equal(E.busMapState(bb).cls,'idle');
  assert.equal(E.busService(bb.id),'');assert.equal(E.busMapState(bb).cls,'service');
});
