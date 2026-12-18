import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=91028;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'world-test'},{name:'World test',hq:'PO',ico:'12345678'},{money:3000000,items:[['man-tgs-41'],['tatra-phoenix']],staff:[['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','career');
  S.settings.evPopup=false;S.events=[];S.market.orders=[];S.market.tenders=[];S.market.projects=[];S.competitors=[];S.speed=0;
  return {E,S,D:c.window.DATA};
}
const clear=(E,day=1)=>{E.S.t=day*1440-1;E.step();};
const item=(E,region,key)=>E.livingMarket(region).products.find(p=>p.key===key);
test('Living World: starts at first daily clearing, real capacity and demand effects, repeatable legacy migration',()=>{
  let {E,S}=fixture();assert.equal(S.career.level,1);assert.equal(E.worldOperations().active.length,0);
  const raw=JSON.stringify(S);
  S.livingWorld.nextDay=100;clear(E);const ordinary=E.siteInfo(E.materialSite(-105)).market.capacity;
  E.S=E.migrate(JSON.parse(raw));S=E.S;clear(E);
  const e=E.worldOperations().active[0];assert.equal(e.region,'PO');assert.equal(e.kind,'access');assert.equal(e.siteId,-104);
  // Compare identical production site under the incident and baseline, not a fictional stock loss.
  const cap=E.siteInfo(E.materialSite(e.siteId)).market.capacity;
  E.S=E.migrate(JSON.parse(raw));E.S.livingWorld.nextDay=100;clear(E);
  assert.ok(cap>0&&cap<=E.siteInfo(E.materialSite(e.siteId)).market.capacity*.45+2);
  assert.ok(ordinary>0);
  E.S=E.migrate(JSON.parse(raw));clear(E);S=E.S;
  const state=E.worldOperations(),op=state.active[0];assert.ok(item(E,'PO',op.key).worldDemand>0);
  assert.ok(op.orders.length>0&&op.orders.length<=3);
  assert.ok(op.orders.every(o=>o.pay>0&&o.w===18));
  const offer=S.market.orders.find(o=>o.id===op.orders[0].id);
  assert.equal(offer.transportOnly,true);assert.equal(offer.payer,'A');assert.equal(offer.materialPrice,0);
  assert.ok(E.negotiate(offer.id,offer.pay+50).err);
  assert.match(E.saveCalendar({kind:'order',offerId:offer.id,start:S.t+5,end:S.t+1500,vid:S.vehicles[0].id,did:S.vehicles[0].drv}),/regionálnej operácie/);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  assert.equal(E.worldOperations().active[0].id,op.id);
  assert.equal(E.worldOperations().active[0].orders[0].id,offer.id);
  // Date boundary: expire unfinished operation without charging money or affecting unrelated offers.
  S.t=op.until-1;E.step();assert.equal(E.worldOperations().active.length,0);
  assert.equal(E.worldOperations().events[0].status,'expired');
  assert.equal(S.market.orders.some(o=>o.worldId===op.id),false);
  assert.equal(E.worldOperations().expired,1);
  clear(E,8);assert.equal(E.worldOperations().active.length,1);assert.notEqual(E.worldOperations().active[0].region,op.region);
});
test('Living World: real dispatched loads reserve stock, actual unloading resolves operation, invoices and save persist',()=>{
  let {E,S}=fixture();clear(E);let op=E.worldOperations().active[0];
  const initial=op.id,first=S.market.orders.find(o=>o.id===op.orders[0].id),f=E.materialSite(first.materialSiteId);
  const before=E.siteInfo(f).products.find(p=>p.key===first.grade).available;
  const v=S.vehicles[0];assert.equal(E.acceptOrder(first.id,v.id,v.drv),'');
  assert.equal(E.siteInfo(f).products.find(p=>p.key===first.grade).available,before-first.w);
  assert.equal(E.worldOperations().active[0].delivered,0);
  assert.equal(E.worldOperations().active[0].inTransit,first.w);
  assert.ok(E.acceptOrder(first.id,S.vehicles[1].id,S.vehicles[1].drv));
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  let step=0;
  for(;step<5*1440&&E.worldOperations().active.length;step++){
    if(step%15===0){
      const orders=S.market.orders.filter(o=>o.worldId===initial&&o.exp>S.t);
      for(const o of orders){
        const best=E.bestAssign(o);
        if(best){const err=E.acceptOrder(o.id,best.vid,best.did);assert.equal(err,'');}
      }
    }
    E.step();
  }
  op=E.worldOperations().events.find(e=>e.id===initial);
  assert.equal(op.status,'resolved',JSON.stringify({op,step,jobs:S.jobs.length}));
  assert.equal(op.delivered,op.target);assert.equal(op.completedTrips,op.target/18);assert.ok(op.invoiced>0);
  assert.equal(S.recv.filter(i=>i.client.startsWith('Regionálne zásobovacie centrum')).length,op.completedTrips);
  assert.equal(E.worldOperations().resolved,1);assert.equal(E.worldOperations().tonnes,op.target);
  assert.equal(S.market.orders.some(o=>o.worldId===initial),false);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.worldOperations().resolved,1);
  assert.equal(E.worldOperations().events.find(e=>e.id===initial).delivered,op.target);
});
test('Living World: migration has no backdated charges; accepted late operation survives expiry and invoices only once',()=>{
  let {E,S}=fixture();const cash=S.money;delete S.livingWorld;S.t=31*1440+100;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  assert.equal(E.worldOperations().events.length,0);assert.equal(E.worldOperations().nextDay,32);assert.equal(S.money,cash);
  clear(E,32);const e=E.worldOperations().active[0],o=S.market.orders.find(o=>o.id===e.orders[0].id),v=S.vehicles[0];
  assert.equal(E.acceptOrder(o.id,v.id,v.drv),'');const j=S.jobs.find(j=>j.order?.worldId===e.id);
  // Simulate exceptional delay in the already accepted job: expiry must not delete it or its reservation.
  S.t=e.until-1;E.step();assert.equal(E.worldOperations().events[0].status,'expired');
  assert.ok(S.jobs.includes(j));assert.equal(E.worldOperations().events[0].delivered,0);
  for(let i=0;i<2200&&S.jobs.includes(j);i++)E.step();
  assert.ok(!S.jobs.includes(j));
  assert.equal(E.worldOperations().events.find(x=>x.id===e.id).delivered,0);
  assert.equal(S.recv.filter(i=>i.client===o.client).length,1);
});
