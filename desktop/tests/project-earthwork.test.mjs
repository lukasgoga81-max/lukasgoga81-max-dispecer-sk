import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
function fixture(volume=30.5, distance=1, trailer=null) {
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const ctx=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const file of ['geo.js','data.js','engine.js']) vm.runInContext(readFileSync(new URL('../app/game/js/'+file,import.meta.url),'utf8'),ctx);
  const E=ctx.window.ENGINE;
  const S=E.newState({id:'test'},{name:'Stavby Test',hq:'PO',ico:'12345678'},{money:300000,items:[['jcb-3cx'],['jcb-3cx'],['man-tgs-41'],['tatra-phoenix'],...(trailer?[[trailer]]:[])],staff:[['operator',['B','STROJ']],['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','free');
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
  assert.ok(x.trucks.filter(t=>t.stage==='loading'&&t.bay).length<=x.loadingBays);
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
test('odobratie rýpadla zachová postup a zvyšné rýpadlo pokračuje; možno ho znovu nasadiť',()=>{
  const {E,S,p,dig}=fixture(1000);digWith(E,S,p,2);
  for(let i=0;i<60;i++)E.step();
  const [a,b]=S.machines,done=dig.done,cost=p.cost,mth=a.mth;
  assert.equal(E.releaseProjectResource(p.id,0,a.id),'');
  close(dig.done,done);close(p.cost,cost);assert.equal(a.status,'idle');
  assert.equal(E.P(a.op).busy,null);assert.equal(a.proj,null);
  assert.equal(E.projectMachines(dig).length,1);
  for(let i=0;i<60;i++)E.step();
  close(a.mth,mth);close(dig.done,done+E.machineOutput(b));
  assert.equal(E.releaseProjectResource(p.id,0,b.id),'');
  assert.equal(dig.mode,null);assert.equal(dig.res,null);
  assert.equal(E.subCanOrder(p,dig),'');
  assert.equal(E.ownDig(p.id,0,{mid:a.id,opId:a.op,transport:{method:'external'}}),'');
  assert.equal(E.projectMachines(dig).length,1);
});
test('naložený sklápač dokončí jediný cyklus, aj po načítaní hry; bilancia a náklady zostanú',()=>{
  let {E,S,p,haul}=fixture(1000,12);digWith(E,S,p);haulWith(E,S,p);
  for(let i=0;i<220&&E.projectLogistics(p).trucks[0]?.stage!=='out';i++)E.step();
  const id=S.vehicles[0].id,x=balance(E,p);
  assert.equal(x.trucks[0].stage,'out');assert.ok(x.onTruck>0);
  assert.equal(E.releaseProjectResource(p.id,1,id),'');
  assert.ok(E.projectReleasePending(haul,id));assert.equal(E.projectLogistics(p).haulRate,0);
  assert.equal(E.retainProjectResource(p.id,1,id),'');
  assert.equal(E.projectReleasePending(haul,id),false);
  assert.equal(E.releaseProjectResource(p.id,1,id),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(p.id);haul=p.phases[1];
  assert.ok(E.projectReleasePending(haul,id));
  for(let i=0;i<2000&&E.V(id).proj;i++){E.step();balance(E,p);}
  const v=E.V(id);assert.equal(v.proj,null);assert.equal(v.status,'idle');assert.equal(E.P(v.drv).busy,null);
  close(haul.done,x.onTruck);assert.equal(haul.haulStats.trips,1);close(haul.haulStats.km,24);
  assert.equal(haul.res,null);assert.equal(haul.mode,null);
  assert.equal(E.ownHaul(p.id,1,[{vid:S.vehicles[1].id,did:S.vehicles[1].drv}]),'');
  assert.equal(haul.res.tippers.length,1);
});
test('čakajúci sklápač sa uvoľní hneď a rezervované vozidlo možno zrušiť bez prerušenia prepravy',()=>{
  const {E,S,p,haul}=fixture(1000);
  haulWith(E,S,p);for(let i=0;i<10;i++)E.step();
  const [v,w]=S.vehicles;
  assert.equal(E.projectReleaseWhen(p,haul,v.id),'now');
  assert.equal(E.releaseProjectResource(p.id,1,v.id),'');assert.equal(haul.mode,null);
  assert.equal(E.relocate(w.id,w.drv,'KE'),'');
  assert.equal(E.ownHaul(p.id,1,[{vid:w.id,did:w.drv}]),'');
  assert.ok(S.pend.some(q=>q.vid===w.id));
  const job=S.jobs.find(j=>j.vid===w.id);assert.ok(job);
  assert.equal(E.releaseProjectResource(p.id,1,w.id),'');
  assert.equal(haul.mode,null);assert.equal(haul.res,null);assert.ok(!S.pend.some(q=>q.vid===w.id));
  assert.equal(S.jobs.find(j=>j.vid===w.id),job);assert.equal(w.status,'job');
});
test('technika na presune sa uvoľní až po príchode a nezačne pracovať',()=>{
  const {E,S,p,dig,haul}=fixture(1000);p.city='KE';
  const m=S.machines[0],v=S.vehicles[0];
  assert.equal(E.ownDig(p.id,0,{mid:m.id,opId:m.op,transport:{method:'self'}}),'');
  haulWith(E,S,p);
  for(const [i,a] of [[0,m],[1,v]]){
    assert.equal(E.projectReleaseWhen(p,p.phases[i],a.id),'arrival');
    assert.equal(E.releaseProjectResource(p.id,i,a.id),'');
    assert.ok(E.projectReleasePending(p.phases[i],a.id));
  }
  for(let i=0;i<2000&&(m.proj||v.proj);i++)E.step();
  for(const a of [m,v]){assert.equal(a.status,'idle');assert.equal(a.proj,null);assert.equal(a.city,'KE');}
  assert.equal(E.P(m.op).busy,null);assert.equal(E.P(v.drv).busy,null);
  assert.equal(dig.done,0);assert.equal(haul.done,0);assert.equal(dig.mode,null);assert.equal(haul.mode,null);
});

test('Hotový výkop: dve paralelné nakládky, uloženie, odobratie a návrat oboch strojov',()=>{
  let {E,S,p,dig}=fixture(19540);
  digWith(E,S,p,2);haulWith(E,S,p,2);
  dig.done=dig.qty-.01;p.phases[1].done=15318.4;
  for(let i=0;i<6;i++)E.step();
  const x=balance(E,p);
  assert.equal(x.loadingBays,2);assert.equal(x.digRate,0);
  assert.equal(new Set(x.trucks.filter(t=>t.stage==='loading').map(t=>t.bay)).size,2);
  assert.ok(S.machines.every(m=>m.proj===p.id));
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(p.id);
  assert.equal(balance(E,p).loadingBays,2);
  const m=S.machines[0];
  assert.equal(E.releaseProjectResource(p.id,0,m.id),'');
  assert.equal(E.projectMachines(p.phases[0]).length,1);
  E.step();balance(E,p);
  digWith(E,S,p);assert.equal(balance(E,p).loadingBays,2);
});
test('Dokončený výkop zo starej hry umožní vrátiť techniku na nakládku',()=>{
  const {E,S,p,dig}=fixture(65);
  dig.done=dig.qty;dig.mode='own';haulWith(E,S,p,2);digWith(E,S,p,2);
  const before=S.machines.map(m=>m.mth);
  for(let i=0;i<500&&p.status==='active';i++){E.step();balance(E,p);}
  assert.equal(p.status,'done');
  S.machines.forEach((m,i)=>{assert.equal(m.status,'idle');assert.ok(m.mth>before[i]);assert.equal(E.P(m.op).busy,null);});
});
for(const trailer of ['wielton-drawbar-tipper','bodex-drawbar-tipper'])test('Odvoz s vlekom '+trailer,()=>{
  const {E,S,p,dig,haul}=fixture(33,1,trailer),v=S.vehicles[0],t=S.trailers[0],d=E.P(v.drv);
  assert.equal(E.couple(v.id,t.id),'');assert.equal(E.haulTipper(v),true);
  assert.ok(E.ownHaul(p.id,1,[{vid:v.id,did:d.id}]));
  d.lic.push('CE');dig.done=dig.qty;
  assert.equal(E.tipperCapacity(v),16.9);
  const odo=t.odo;
  haulWith(E,S,p);digWith(E,S,p);
  for(let i=0;i<500&&p.status==='active';i++){E.step();balance(E,p);}
  assert.equal(p.status,'done');assert.equal(haul.haulStats.trips,2);close(t.odo-odo,4);assert.equal(t.on,v.id);
});

test('zimná pohotovosť blokuje aj hromadný vývoz až do uvoľnenia',()=>{
  const {E,S,p,haul}=fixture();
  const v=S.vehicles[1];
  v.winter=true;
  S.winter=[{id:17,status:'active',vids:[null]}];
  assert.equal(E.assignWinter(17,0,v.id),'');
  assert.equal(E.projectVehicleAvailable(v),false);
  const units=S.vehicles.map(t=>({vid:t.id,did:t.drv}));
  assert.match(E.ownHaul(p.id,1,units),/zimnej/);
  assert.ok(!haul.res && !S.vehicles[0].proj);
  v.status='job';
  assert.match(E.ownHaul(p.id,1,[units[1]]),/zimnej/);
  assert.ok(!E.pendOf(v.id));
  v.status='idle';
  assert.equal(E.assignWinter(17,0,null),'');
  assert.equal(E.projectVehicleAvailable(v),true);
  haulWith(E,S,p,2);
  assert.match(E.assignWinter(17,0,v.id),/stavbu/);
});

test('staršia uložená hra s dvojitou rezerváciou zruší čakajúci vývoz',()=>{
  const {E,S,p}=fixture();
  const v=S.vehicles[0], unit={vid:v.id,did:v.drv};
  v.status='job';
  haulWith(E,S,p);
  assert.ok(E.pendOf(v.id));
  v.status='idle';
  S.winter=[{id:17,status:'active',vids:[v.id],until:5000}];
  S.market.sites.push({id:91,need:'tipper',units:1,exp:500,startBy:500});
  assert.match(E.acceptSite(91,{tippers:[unit]}),/zimnej/);
  E.step();
  assert.ok(!E.pendOf(v.id)&&!v.proj&&!v.siteId);
  assert.equal(E.winterBound(v),true);
});

test('Voľný sklápač z inej cestárskej zostavy má uvedenú stavbu',()=>{
  const {E,S,p}=fixture(),v=S.vehicles[0];
  const road={id:999,n:'D1 Prešov',status:'active',paving:{machines:[],trucks:[v.id]}};
  S.projects.push(road);
  assert.match(E.haulBlockReason(v,p),/D1 Prešov/);
  assert.match(E.ownHaul(p.id,1,[{vid:v.id,did:v.drv}]),/D1 Prešov/);
  road.status='done';
  haulWith(E,S,p);
});

test('Hodinová stavba prijme sklápač s vlekom iba s CE',()=>{
  const {E,S}=fixture(33,1,'wielton-drawbar-tipper'),v=S.vehicles[0];
  assert.equal(E.couple(v.id,S.trailers[0].id),'');
  S.market.sites.push({id:91,need:'tipper',units:1,exp:500,startBy:500,city:'PO',days:1,hours:8,rate:80});
  const plan={tippers:[{vid:v.id,did:v.drv}]};
  assert.match(E.acceptSite(91,plan),/CE/);
  E.P(v.drv).lic.push('CE');
  assert.equal(E.acceptSite(91,plan),'');
});
