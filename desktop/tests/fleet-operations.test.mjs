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

const snapshot=E=>JSON.parse(JSON.stringify(E.S));
const getOffers=E=>E.worldOperations().active[0].orders.map(o=>o.id);
const ids=S=>S.vehicles.map(v=>v.id);
test('Fleet Operations: two actual jobs, unique resources, history and invoices survive migration',()=>{
  let {E,S}=fixture();clear(E);const offers=getOffers(E),vs=ids(S);
  let q=E.fleetQuote(offers,vs,{maxEmpty:500});
  assert.equal(q.error,'',JSON.stringify(q));assert.equal(q.rows.length,2,JSON.stringify(q));
  assert.equal(new Set(q.rows.map(r=>r.did)).size,2);assert.equal(new Set(q.rows.map(r=>r.vid)).size,2);
  assert.ok(q.profit>=0);assert.equal(q.tonnes,36);
  const started=S.stats.started||0, cash=S.money;
  assert.equal(E.fleetDispatch(offers,vs,{maxEmpty:500},q.signature),'');
  assert.equal(S.jobs.filter(j=>j.fleetGroup).length,2);assert.equal(S.stats.started,started+2);
  assert.equal(S.money,cash);assert.equal(E.fleetGroups().length,1);
  assert.equal(S.market.orders.filter(o=>offers.includes(o.id)).length,offers.length-2);
  assert.ok(E.fleetDispatch(offers,vs,{maxEmpty:500},q.signature));
  E.S=E.migrate(snapshot(E));S=E.S;
  for(let i=0;i<5*1440&&E.fleetGroups()[0].end==null;i++)E.step();
  const g=E.fleetGroups()[0];assert.ok(g.end!=null,JSON.stringify(g));
  assert.ok(g.rows.every(r=>r.status==='done'&&r.invoice&&r.revenue>0&&r.cost>0));
  assert.equal(S.recv.filter(i=>g.rows.some(r=>r.invoice===i.id)).length,2);
  assert.equal(E.worldOperations().events[0].delivered,36);
  E.S=E.migrate(snapshot(E));assert.equal(E.fleetGroups()[0].end,g.end);
});
test('Fleet Operations: shared stock, stale signature, and single driver cannot be double assigned',()=>{
  const {E,S}=fixture();clear(E);const offers=getOffers(E),vs=ids(S);
  let q=E.fleetQuote(offers,vs,{maxEmpty:500});assert.equal(q.rows.length,2,JSON.stringify(q));
  const o=S.market.orders.find(o=>o.id===offers[0]),f=E.materialSite(o.materialSiteId);
  assert.ok(offers.every(id=>S.market.orders.find(o=>o.id===id).materialSiteId===f.id));
  const stock=S.materials.sites[f.id].stock,original=stock[o.grade];
  stock[o.grade]=20;
  const smaller=E.fleetQuote(offers,vs,{maxEmpty:500});assert.equal(smaller.rows.length,1,JSON.stringify(smaller));
  assert.ok(E.fleetDispatch(offers,vs,{maxEmpty:500},q.signature));
  assert.equal(S.jobs.length,0);assert.equal(E.fleetGroups().length,0);assert.equal(stock[o.grade],20);
  stock[o.grade]=original;
  // A concurrent dispatch consumes one offer, invalidating the entire preview.
  const before=E.fleetGroups().length;
  S.market.orders.find(o=>o.id===q.rows[0].oid).pay+=50;
  assert.ok(E.fleetDispatch(offers,vs,{maxEmpty:500},q.signature));
  assert.equal(E.fleetGroups().length,before);assert.equal(S.jobs.length,0);
  S.vehicles.forEach(v=>v.drv=null);S.staff.splice(1);
  q=E.fleetQuote(offers,vs,{maxEmpty:500});
  assert.equal(q.rows.length,1,JSON.stringify(q));assert.ok(q.unassigned.length>=1);
  assert.ok(E.fleetQuote(offers,vs,{minProfit:100000}).error);
  assert.ok(E.fleetQuote([offers[0],offers[0]],vs).error);
});

test('Fleet Operations: normal domestic freight, reserved vehicle and stale market offer',()=>{
  const {E,S}=fixture();const vs=ids(S);
  S.market.orders=[1,2,3].map((n)=>({id:99000+n,title:'Skúšobný náklad '+n,cargo:'bulk',eq:'tipper',cls:'tipper',w:18,from:'PO',to:'KE',km:40,pay:2000,dh:48,exp:S.t+720,client:'Zákazník',payer:'A',terms:7}));
  S.market.orders[2].intl=true;
  const offers=E.fleetOrders().map(o=>o.id);assert.equal(offers.length,2);
  const old=E.fleetQuote(offers,vs);assert.equal(old.rows.length,2,JSON.stringify(old));
  S.vehicles[1].status='service';const q=E.fleetQuote(offers,vs);
  assert.equal(q.rows.length,1);assert.equal(q.rows[0].vid,vs[0]);
  assert.ok(E.fleetDispatch(offers,vs,{},old.signature));assert.equal(S.jobs.length,0);
  assert.equal(E.fleetDispatch(offers,vs,{},q.signature),'');
  assert.equal(S.jobs.length,1);assert.equal(S.market.orders.length,2);
  assert.equal(S.vehicles[1].status,'service');
});
