import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const js=new URL('../app/game/js/',import.meta.url);
function fixture(hq='PO',difficulty='normalna'){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL(name+'.js',js),'utf8'),c);
  const {DATA:D,ENGINE:E}=c.window;
  const S=E.newState({id:'rail-test'},{name:'Rail Test',hq,ico:'12345678'},{money:2000000,items:[['jcb-3cx']],staff:[['operator',['B','STROJ']]]},difficulty,'free');
  return {E,D,S,p:S.railway};
}

function advance(E,t){E.S.t=t-1;E.step();}

test('Letisko sa otvorí iba po odovzdaní terminálu',()=>{
  const {E,S}=fixture();S.money=12000000;S.rep=100;
  const p=E.airportOffers()[0];assert.equal(E.airportOffers().length,4);
  assert.ok(E.airBuy('jet',p.city));assert.equal(E.bid(p.id,p.budget*.9,{scenario:'mixed'}),'');
  p.rivals=[];p.bidUntil=S.t+1;E.step();assert.equal(p.status,'active');
  assert.ok(!E.airports()[p.city]);assert.ok(E.constructionStages(p,p.phases.at(-2)).length);
  for(const ph of p.phases.slice(0,-1))ph.done=ph.qty;
  const ph=p.phases.at(-1),q=E.subOffers(p.id,ph.i).find(x=>!x.error);
  assert.equal(E.subcontract(p.id,ph.i,q.id,q.price),'');
  ph.subContract.ready=0;ph.subContract.workLeft=1;S.t=65;E.step();
  assert.equal(p.status,'done');E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  assert.equal(E.airBuy('jet','PO'),'');assert.equal(E.airportOffers().length,3);
  assert.ok(E.airOffers(E.airState().planes[0].id).every(q=>q.distance>0));
});
test('Osobný let, odbavenie, odpočinok, palivo a účtovanie po obnovení',()=>{
  const {E,S}=fixture();S.money=9000000;E.airBuy('jet','KE');
  const a=E.airState(),x=a.planes[0],b=E.airBase('KE');
  E.airSettings({...a.policy,auto:true,external:false,supply:true});
  advance(E,15);assert.match(x.reason,/pilot/);
  assert.equal(E.airStaffHire('pilot','KE'),'');advance(E,30);assert.match(x.reason,/tím/);
  assert.equal(E.airStaffHire('ground','KE'),'');b.fuel=0;advance(E,45);
  assert.ok(!x.job&&b.delivery);advance(E,165);
  const j=a.jobs[0];assert.ok(j.passengers>0&&j.passengers<=104);assert.equal(j.pay,j.passengers*j.fare);
  assert.equal(b.fuel,16000-j.fuel);assert.ok(E.airStaffRelease(a.staff[0].id));
  a.policy.auto=false;advance(E,j.start+j.handling+10);assert.ok(E.airMapState(x).p.every(Number.isFinite));
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));advance(E,j.arrive);E.step();
  const r=E.airState();assert.equal(r.passengers,j.passengers);assert.equal(r.revenue,j.pay);
  assert.equal(r.staff[0].city,j.to);assert.equal(r.staff[0].ready,j.arrive+600);
});
test('Minimálna marža a automatický servis',()=>{
 const {E,S}=fixture();S.money=2000000;E.airBuy('feeder','BA');
 const a=E.airState(),x=a.planes[0];E.airSettings({...a.policy,auto:true,minimum:999999,service:true});
 advance(E,15);assert.ok(!x.job);x.minutes=3300;advance(E,30);assert.equal(x.serviceUntil,390);
 advance(E,390);assert.equal(x.minutes,0);
});
