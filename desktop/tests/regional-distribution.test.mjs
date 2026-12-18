import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../app/game/js/',import.meta.url);
function fixture(items=[['renault-trafic','furgon'],['vw-caddy-cargo','furgon'],['eis-daily-tip','sklapac']],hq='PO'){
  let seed=81234;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL(f,root),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA;
  const S=E.newState({id:'sme-test'},{name:'Test',hq,ico:'12345678'},{money:600000,items,staff:[['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','career');
  return {E,D,S};
}
const run=(E,fn,limit=8000)=>{for(let i=0;i<limit&&!fn();i++)E.step();assert.ok(fn(),'simulation did not finish');};
const ids=(E,city='PO')=>E.regionalList(city).shipments.filter(s=>s.status==='offer').map(s=>s.id);
const setup=(E,S,types)=>{for(const t of types)assert.equal(E.regionalRequest('PO',t),'');return ids(E);};
const driver=(E,v)=>E.S.staff.find(p=>!E.driverFit(p,v));
test('five categories at level 1, regional isolation, vehicle and duplicate guards',()=>{
 const {E,S}=fixture();assert.equal(S.career.level,1);
 assert.equal(setup(E,S,Object.keys(E.REGIONAL_TYPES)).length,5);
 assert.notEqual(E.regionalRequest('PO','parcel'),'');assert.notEqual(E.regionalRequest('KE','parcel'),'');
 const v=S.vehicles[0],p=driver(E,v),all=ids(E);
 assert.ok(E.regionalQuote('PO',[all[0],all[0]],v.id,p.id).error);
 assert.ok(E.regionalQuote('PO',all,S.vehicles[2].id,p.id).error);
 assert.ok(E.regionalQuote('PO',all,S.vehicles[1].id,driver(E,S.vehicles[1]).id).error);
 assert.equal(E.regionalList('PO').runs.length,0);
 const selected=E.regionalRecommend('PO',v.id,p.id);assert.ok(selected.length>1);assert.equal(ids(E).length,5);
 const q=E.regionalQuote('PO',selected,v.id,p.id);assert.equal(q.error,undefined);
 assert.ok(q.order.stops[0].node==='PO'&&q.order.stops.at(-1).node==='PO');
 assert.ok(q.order.legs.every(l=>l.kg<=q.cap.kg&&l.litres<=q.cap.litres));
 assert.equal(q.order.stops.at(-1).kg,0);
 for(const mode of Object.keys(E.REGIONAL_BILLING)){const x=E.regionalQuote('PO',selected,v.id,p.id,mode);assert.equal(x.error,undefined);assert.equal(Math.round(Object.values(x.prices).reduce((a,b)=>a+b,0)*100),Math.round(x.pay*100));}
 assert.ok(E.regionalQuote('PO',selected,v.id,p.id,'circuit',.01).error);
});
test('multi-stop delivery, pickup, pallets, actual job, reload and exactly-once invoices and economics',()=>{
 const {E,S}=fixture();const all=setup(E,S,['parcel','building','collection']);
 const v=S.vehicles[0],p=driver(E,v),q=E.regionalQuote('PO',all,v.id,p.id);assert.equal(q.error,undefined,q.error);
 assert.equal(E.regionalDispatch('PO',all,v.id,p.id,'circuit',q.recommended),'');
 const job=S.jobs.find(j=>j.order?.regionalRun);assert.ok(job);assert.equal(v.status,'job');assert.equal(p.busy,'job:'+job.id);
 assert.notEqual(E.regionalDispatch('PO',all,v.id,p.id,'circuit',q.recommended),'');
 run(E,()=>E.regionalList('PO').shipments.some(s=>s.status==='delivered'));
 E.S=JSON.parse(JSON.stringify(E.S));
 run(E,()=>!E.J(job.id));
 const r=E.regionalList('PO').runs[0];assert.equal(r.status,'done');assert.equal(r.returned,2);
 assert.ok(E.regionalList('PO').shipments.every(s=>s.status==='delivered'&&s.invoice));
 assert.equal(new Set(r.invoiceIds).size,3);
 assert.equal(E.S.recv.filter(x=>r.invoiceIds.includes(x.id)).length,3);
 assert.equal(E.V(v.id).city,'PO');assert.equal(E.V(v.id).status,'idle');assert.equal(E.P(p.id).busy,null);
 const row=E.economyRows().find(x=>x.key==='j:'+job.id);assert.equal(row.revenue,r.earned);assert.ok(row.cost>0);assert.equal(row.regionalInvoices.length,3);
 for(const id of r.invoiceIds)assert.equal(E.factor(id),'');
 const paid=E.economyRows().find(x=>x.key==='j:'+job.id);assert.equal(Math.round(paid.cash*100),Math.round(r.earned*100));assert.ok(paid.finance>0);
});
test('regional depot construction, reservation, return stock, separate branches',()=>{
 const {E,S}=fixture();assert.equal(E.regionalDepotBuild('PO'),'');assert.notEqual(E.regionalDepotBuild('PO'),'');assert.equal(E.regionalDepot('PO').ready,false);
 assert.equal(E.regionalDepot('KE'),null);S.company.depots=['KE'];assert.equal(E.regionalDepotBuild('KE'),'');
 run(E,()=>E.regionalDepot('PO').ready,1500);
 const all=setup(E,S,['collection','building']),v=S.vehicles[0],p=driver(E,v);
 const q=E.regionalQuote('PO',all,v.id,p.id);assert.equal(q.error,undefined,q.error);assert.equal(q.depot,true);
 assert.equal(E.regionalDispatch('PO',all,v.id,p.id,'circuit',q.recommended),'');assert.equal(E.regionalDepot('PO').reservedKg,q.reserve.kg);assert.equal(E.regionalDepot('KE').reservedKg,0);
 run(E,()=>E.regionalList('PO').runs[0].status==='done');const d=E.regionalDepot('PO');assert.equal(d.reservedKg,0);assert.equal(d.stockKg,270);assert.equal(d.stockLitres,1150);
 run(E,()=>E.regionalDepot('PO').stockKg===0,150);
});
test('daily recurring agreement and missed shipment penalty without duplicate recurring demand',()=>{
 const {E,S}=fixture();const v=S.vehicles[0],p=driver(E,v);
 for(let i=0;i<2;i++){
   assert.equal(E.regionalRequest('PO','parcel'),'');const q=E.regionalQuote('PO',ids(E),v.id,p.id);assert.equal(q.error,undefined,q.error);
   assert.equal(E.regionalDispatch('PO',ids(E),v.id,p.id),'');
   run(E,()=>!v.job);run(E,()=>E.regionalContacts('PO').find(c=>c.type==='parcel').canRequest,500);
 }
 S.rep=80;const c=E.regionalContacts('PO').find(c=>c.type==='parcel');assert.equal(c.canSign,true);
 assert.equal(E.regionalSign('PO','parcel',c.market),'');assert.equal(ids(E).length,1);assert.notEqual(E.regionalRequest('PO','parcel'),'');
 const contract=E.regionalList('PO').contracts[0],q=E.regionalQuote('PO',ids(E),v.id,p.id,'parcel',.01);assert.equal(q.error,undefined,q.error);assert.equal(q.pay,contract.price);
 run(E,()=>contract.missed===1,1500);assert.equal(ids(E).length,0);
 run(E,()=>contract.issued===2,1600);assert.equal(ids(E).length,1);
});
test('calendar reservations are atomic, and unavailable vehicle cannot be dispatched',()=>{
 const {E,S}=fixture(),v=S.vehicles[0],p=driver(E,v),all=setup(E,S,['parcel']);
 assert.equal(E.saveCalendar({kind:'block',resource:'v:'+v.id,start:S.t+5,end:S.t+180,note:'Servis'}),'');
 assert.ok(E.regionalQuote('PO',all,v.id,p.id).error);
 assert.notEqual(E.regionalDispatch('PO',all,v.id,p.id),'');assert.equal(E.regionalList('PO').runs.length,0);assert.equal(ids(E).length,1);assert.equal(v.status,'idle');
 assert.equal(E.cancelCalendar(E.calendarPlans()[0].id),'');
 assert.equal(E.regionalQuote('PO',all,v.id,p.id).error,undefined);
});
