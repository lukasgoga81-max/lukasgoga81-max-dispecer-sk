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
test('bus start: six profiles, three bus models, 16 city routes; one initial purchase/licence and two drivers',()=>{
  const {D,E,S}=fixture();
  const p=E.busState();
  assert.equal(D.BUS_ROUTES.length,16);assert.equal(new Set(D.BUS_ROUTES.map(r=>r.id)).size,16);
  assert.equal(Object.keys(D.BUS_MODELS).length,3);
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
