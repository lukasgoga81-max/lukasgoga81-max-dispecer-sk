import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(type='plocha'){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const ctx={window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity};
  vm.createContext(ctx);
  for(const f of ['geo.js','data.js','engine.js']) vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),ctx);
  const E=ctx.window.ENGINE,S=E.newState({id:'test'},{name:'Stavby',hq:'PO',ico:'12345678'},{money:300000,items:[],staff:[]},'normalna','free');
  const p=E.buildProject(type,'PO',{legacy:true});p.status='active';p.price=350000;p.client='Test';S.projects.push(p);
  const ph=p.phases.find(x=>x.k==='build');
  const ids=[];
  for(const [role,count] of [['stavbyveduci',1],['stavmajster',1],['stavprac',3]]){
    assert.equal(E.advertise(role),'');
    for(const c of S.market.cand.filter(x=>x.job===role).slice(0,count)){assert.equal(E.hire(c.id),'');ids.push(c.id);}
  }
  return {E,S,p,ph,ids};
}
test('čata: nábor, nákup iba raz, kontrola profesií a dvojitého členstva',()=>{
  const {E,S,ids}=fixture();const cash=S.money;
  assert.notEqual(E.saveConstructionCrew('A','road',ids),'');
  assert.equal(S.money,cash);
  assert.equal(E.saveConstructionCrew('A','basic',ids),'');
  const c=E.constructionCrews()[0];
  assert.equal(cash-S.money,14000);
  assert.notEqual(E.saveConstructionCrew('B','basic',ids),'');
  assert.notEqual(E.fire(ids[0]),'');
  assert.equal(E.saveConstructionCrew('A2','basic',ids,c.id),'');
  assert.equal(cash-S.money,14000);
  assert.equal(E.clearConstructionCrew(c.id),'');
  assert.equal(E.fire(ids[0]),'');
});
test('čata: rezervácia, príprava, náklady, uvoľnenie a migrácia',()=>{
  const {E,S,p,ph,ids}=fixture();assert.equal(E.saveConstructionCrew('A','basic',ids),'');
  const c=E.constructionCrews()[0];ph.qty=1;ph.subPrice=ph.unitSub;
  assert.equal(E.assignConstruction(p.id,ph.i,c.id),'');
  assert.notEqual(E.subCanOrder(p,ph),'');
  assert.notEqual(E.assignConstruction(p.id,ph.i,c.id),'');
  S.t=59;for(let i=0;i<60;i++)E.step();assert.equal(ph.done,0);
  for(const x of p.phases)if(x!==ph)x.done=x.qty;
  assert.ok(E.calendarActual().some(x=>x.keys.includes('p:'+ids[0])));
  const before=E.projectEconomy(p).forecast;
  for(let i=0;i<60;i++)E.step();assert.ok(ph.done>0);assert.ok(p.cost>0);
  assert.ok(Math.abs(E.projectEconomy(p).forecast-before)<.01);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  const saved=E.P_(p.id),phase=saved.phases[ph.i];
  assert.equal(phase.crewId,c.id);assert.equal(E.P(ids[0]).busy,'proj:'+p.id);
  for(let i=0;i<1800&&saved.status==='active';i++)E.step();
  assert.equal(saved.status,'done');assert.equal(phase.done,phase.qty);
  assert.equal(E.constructionCrew(c.id).assignment,null);
  assert.equal(E.P(ids[0]).busy,null);assert.equal(E.projectSubDue(saved),0);
  assert.ok(E.projectEconomy(saved).detail.wage>0);assert.ok(E.projectEconomy(saved).detail.capital>0);
});
test('čata: hotovosť, zrušenie, zachovanie vykonanej práce a požiadavka ťažkej výbavy',()=>{
  const {E,S,p,ph,ids}=fixture();E.saveConstructionCrew('A','basic',ids);
  const c=E.constructionCrews()[0];
  for(const x of p.phases)if(x!==ph)x.done=x.qty;
  assert.equal(E.assignConstruction(p.id,ph.i,c.id),'');S.t=59;S.money=0;E.step();
  assert.equal(ph.done,0);assert.ok(ph.constructionPause);
  S.money=200000;for(let i=0;i<10;i++)E.step();const done=ph.done,cost=p.cost;assert.ok(done>0);
  assert.equal(E.stopConstruction(p.id,ph.i),'');assert.equal(ph.done,done);assert.equal(p.cost,cost);
  assert.equal(E.subCanOrder(p,ph),'');
  const heavy=E.buildProject('tunel','PO');heavy.status='active';S.projects.push(heavy);
  assert.notEqual(E.assignConstruction(heavy.id,heavy.phases.find(x=>x.k==='build').i,c.id),'');
  assert.equal(E.assignConstruction(p.id,ph.i,c.id),'');assert.equal(E.cancelProject(p.id),'');
  assert.equal(c.assignment,null);assert.equal(E.P(ids[0]).busy,null);
});
test('porovnanie: náklady na každú fázu, rezerva na výbavu a žiadny zásah do ponuky',()=>{
  const {E,p,ph}=fixture();const before=JSON.stringify(p);
  const q=E.projectComparison(p,350000);assert.equal(JSON.stringify(p),before);assert.equal(q.price,350000);
  assert.equal(q.sub,p.phases.reduce((n,x)=>n+x.subPrice,0));
  assert.ok(q.own<q.mixed&&q.mixed<q.sub);assert.equal(q.investment,14000);assert.equal(q.crewReady,false);
  assert.ok(q.details.find(x=>x.name===ph.n).mixed>0);
});
