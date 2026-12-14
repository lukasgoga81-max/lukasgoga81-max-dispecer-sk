import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
function fixture(volume=30.5, distance=1) {
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const ctx=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const file of ['geo.js','data.js','engine.js']) vm.runInContext(readFileSync(new URL('../app/game/js/'+file,import.meta.url),'utf8'),ctx);
  const E=ctx.window.ENGINE;
  const S=E.newState({id:'test'},{name:'Stavby Test',hq:'PO',ico:'12345678'},{money:300000,items:[['jcb-3cx'],['jcb-3cx'],['man-tgs-41'],['tatra-phoenix']],staff:[['operator',['B','STROJ']],['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','free');
  const p=E.buildProject('plocha','PO');
  p.status='active';p.price=100000;p.client='Test';S.projects.push(p);
  const [dig,haul,...rest]=p.phases;
  assert.equal(dig.unit,'m3'); assert.equal(haul.unit,'m3');assert.equal(dig.qty,haul.qty);
  dig.qty=haul.qty=volume;for(const ph of rest)ph.done=ph.qty;
  assert.equal(E.setProjectDistance(p.id,distance),'');
  S.t=59;
  return {E,S,p,dig,haul};
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
const digWith=(E,S,p,n=1)=> S.machines.slice(0,n).forEach(m=>assert.equal(E.ownDig(p.id,0,{mid:m.id,opId:m.op,transport:{method:'external'}}),''));
const haulWith=(E,S,p,n=1)=>assert.equal(E.ownHaul(p.id,1,S.vehicles.slice(0,n).map(v=>({vid:v.id,did:v.drv}))), '');
function balance(E,p) {
  const x=E.projectLogistics(p);
  close(x.dug,x.stock+x.onTruck+x.hauled);
  for(const t of x.trucks) assert.ok(t.load<=t.capacity+1e-7);
  assert.ok(x.trucks.filter(t=>t.stage==='loading').length<=1);
  return x;
}
test('odvoz čerpá len vykopanú zeminu, posledná jazda je čiastočná a technika sa vráti',()=>{
  const {E,S,p,dig,haul}=fixture();
  const cap=E.tipperCapacity(S.vehicles[0]); assert.equal(cap,11.8);
  assert.equal(E.tipperCapacity(S.vehicles[1]),12.7);
  haulWith(E,S,p);assert.notEqual(E.setProjectDistance(p.id,2),'');
  for(let i=0;i<30;i++){E.step();const x=balance(E,p);assert.equal(x.hauled,0);assert.equal(x.onTruck,0);}
  assert.ok(haul.haulStats.waiting>0);digWith(E,S,p);
  let sawReturn=false;
  for(let i=0;i<1600&&p.status==='active';i++){
    E.step();const x=balance(E,p);
    if(x.returning){sawReturn=true;assert.equal(S.vehicles[0].status,'site');assert.equal(p.status,'active');}
  }
  assert.equal(p.status,'done');assert.ok(sawReturn);
  close(dig.done,dig.qty);close(haul.done,haul.qty);
  assert.equal(haul.haulStats.trips,Math.ceil(dig.qty/cap));
  close(haul.haulStats.km,2*haul.haulStats.trips);
  assert.ok(haul.haulStats.litres>0);assert.equal(S.vehicles[0].status,'idle');
  assert.equal(E.P(S.vehicles[0].drv).busy,null);
});
test('dve rýpadlá aj sklápače zrýchľujú cyklus, pri jednej nakládke a zachovaní bilancie',()=>{
  function run(n){
    const {E,S,p}=fixture(200,20);digWith(E,S,p,2);haulWith(E,S,p,n);
    for(let i=0;i<9000&&p.status==='active';i++){E.step();balance(E,p);}
    assert.equal(p.status,'done');return S.t;
  }
  assert.ok(run(2)<run(1));
  const {E,S,p,dig}=fixture(1000);
  digWith(E,S,p,2);for(let i=0;i<60;i++)E.step();
  close(dig.done,S.machines.reduce((x,m)=>x+E.machineOutput(m),0));
});
test('uloženie uprostred jazdy zachová náklad, polohu v cykle a záväzky',()=>{
  let {E,S,p}=fixture(30.5,12);digWith(E,S,p);haulWith(E,S,p);
  for(let i=0;i<200;i++){E.step();if(E.projectLogistics(p).trucks[0]?.stage==='out')break;}
  let x=balance(E,p);assert.equal(x.trucks[0].stage,'out');assert.ok(x.onTruck>0);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(p.id);
  const y=balance(E,p);close(x.onTruck,y.onTruck);close(x.trucks[0].remaining,y.trucks[0].remaining);
  for(let i=0;i<4000&&p.status==='active';i++){E.step();balance(E,p);}
  assert.equal(p.status,'done');close(p.phases[1].haulStats.km,72);
});
test('objemové subdodávky nevytvoria zeminu a platia sa až po ukončení',()=>{
  const {E,S,p,dig,haul}=fixture(50);
  const price=E.subcontractQuote(dig)+E.subcontractQuote(haul);
  assert.equal(E.subcontract(p.id,1),'');
  for(let i=0;i<60;i++){E.step();balance(E,p);}
  assert.equal(haul.done,0);assert.equal(E.subcontract(p.id,0),'');
  for(let i=0;i<1500&&p.status==='active';i++){E.step();balance(E,p);if(p.status==='active')assert.equal(S.ledger.filter(x=>x.cat==='subdodavky').length,0);}
  assert.equal(p.status,'done');close(p.subPaid,price);assert.equal(S.ledger.filter(x=>x.cat==='subdodavky').length,2);
});
test('nové pracovné režimy a víkend sú voliteľné; staré aktívne projekty sa neprepočítajú',()=>{
  const {E,S,p,dig}=fixture(1000);
  assert.notEqual(E.setProjectShift(p.id,'x'),'');assert.notEqual(E.setProjectDistance(p.id,0),'');
  assert.equal(E.setProjectShift(p.id,'early'),'');
  assert.equal(E.projectWorkNow(p,0),true);assert.equal(E.projectShiftMinutes(p),570);
  assert.equal(E.setProjectShift(p.id,'extended'),'');assert.equal(E.projectShiftMinutes(p),690);
  S.t=5*1440+59;digWith(E,S,p);for(let i=0;i<60;i++)E.step();assert.equal(dig.done,0);
  assert.equal(E.setProjectWeekend(p.id,true),'');for(let i=0;i<60;i++)E.step();assert.ok(dig.done>0);
  const old=E.buildProject('plocha','PO',{legacy:true});old.status='active';old.phases[0].done=3;S.projects.push(old);
  const offer=E.buildProject('plocha','PO',{legacy:true}),price=offer.price;S.market.projects.push(offer);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  assert.equal(E.P_(old.id).phases[0].done,3);assert.equal(E.P_(old.id).earthwork,undefined);
  const newOffer=E.S.market.projects.find(q=>q.id===offer.id);assert.equal(newOffer.earthwork.version,1);assert.equal(newOffer.price,price);
});
