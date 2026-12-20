import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:10000000,items:[['scania-s500'],['eis-jetfuel'],['daf-xb','plachta']],staff:[['driver',['B','C1','C','CE','ADR']],['driver',['B','C1','C','CE','ADR']]]},'normalna','free');
  S.market.orders=[];S.market.sites=[];S.events=[];
  return {E,S,v:S.vehicles[0],w:S.vehicles[1]};
}
const steps=(E,n)=>{for(let i=0;i<n;i++)E.step();};


function buy(E,city='BA',model='bulk'){
 assert.equal(E.shipBuy(model,city),'');
 const x=E.shipState().fleet.at(-1);
 assert.equal(E.shipManage(x.id,'hire'),'');return x;
}
function advance(E,t){E.S.t=t-1;E.step();}
test('Lode na oboch koridoroch, kapacita a smer plavby',()=>{
 const {E,S}=fixture();S.money=50000000;
 for(const city of E.SHIP_PORTS){
   const x=buy(E,city,'tow'),offers=E.shipOffers(x.id);
   assert.ok(offers.length>=9);
   for(const q of offers){
     assert.ok(q.path.km>0&&q.tonnes<=1400&&q.pay>0);
     assert.equal(q.path.sea,q.to.includes('-')&&q.to!=='RO-CON');
   }
 }
 assert.ok(E.shipBuy('bulk','PO'));assert.ok(E.shipBuy('constructor','BA'));
});
test('Bez posádky nevypláva, ponuka sa nerezervuje dvakrát, mólo má časové okná',()=>{
 const {E,S}=fixture();const x=buy(E),y=buy(E);
 const q=E.shipOffers(x.id)[0];E.shipManage(x.id,'release');
 assert.match(E.shipDispatch(x.id,q.code,q.cost),/kapitán/);
 E.shipManage(x.id,'hire');const before=S.money;
 assert.ok(E.shipDispatch(x.id,q.code,q.cost+1));assert.equal(S.money,before);
 assert.equal(E.shipDispatch(x.id,q.code,q.cost),'');assert.equal(S.money,before-q.cost);
 assert.ok(E.shipDispatch(y.id,q.code,q.cost));assert.ok(E.shipManage(x.id,'sell'));
 assert.ok(E.shipOffers(y.id).every(r=>r.load.start>=x.job.load.end));
 advance(E,x.job.load.end+Math.floor(x.job.sail/2));
 const z=E.shipMap(x);assert.ok(z.p.every(Number.isFinite)&&z.progress>.48&&z.progress<.51);
 const end=x.job.unload.end;E.S=E.migrate(JSON.parse(JSON.stringify(S)));advance(E,end);E.step();
 const a=E.shipState();assert.equal(a.history.length,1);assert.equal(a.revenue,q.pay);
 assert.equal(E.S.recv.filter(i=>i.no===a.history[0].invoice).length,1);
 assert.equal(a.fleet[0].city,q.to);assert.match(E.shipOffers(x.id)[0].reason,/Odpočinok/);
});
test('Vybavenie prístavu zníži cenu a čas, automatika rešpektuje minimum a servis',()=>{
 const {E,S}=fixture(),x=buy(E,'BA','box');
 const offer=()=>E.shipOffers(x.id).find(q=>q.to==='KN'&&q.goods==='boxes');
 assert.ok(E.shipBuild('BA','crane'));assert.equal(E.shipBuild('BA','berth'),'');assert.ok(E.shipBuild('BA','berth'));
 advance(E,E.shipPort('BA').works.berth.end);assert.equal(E.shipBuild('BA','crane'),'');assert.equal(E.shipBuild('BA','terminal'),'');
 const end=E.shipPort('BA').works.terminal.end;S.t=end-1;const first=offer();E.step();const next=offer();
 assert.ok(next.cost<first.cost&&next.duration<first.duration);
 x.wear=10000;E.shipPolicy(true,true,999999);advance(E,end+15);assert.ok(x.service>S.t);
 advance(E,x.service);assert.equal(x.wear,0);assert.ok(!x.job);
 E.shipPolicy(true,true,0);advance(E,S.t+15);assert.ok(x.job);
});
test('Kontajnerový rozvoz do vlastného centra má vlastný kamión a jedno vyúčtovanie',()=>{
 const {E,S}=fixture(),x=buy(E,'KN','box');E.logBuild('PO');advance(E,14400);
 const q=E.shipOffers(x.id).find(q=>q.to==='BA'&&q.goods==='boxes');
 assert.equal(E.shipDispatch(x.id,q.code,q.cost),'');advance(E,x.job.unload.end);
 const r=E.shipState().transfers[0];assert.ok(E.shipForward(r.id,'KE'));
 assert.equal(E.shipForward(r.id,'PO'),'');assert.ok(E.shipForward(r.id,'PO'));
 steps(E,2000);assert.equal(E.shipState().transfers.length,0);
 assert.equal(S.recv.filter(i=>i.client==='Port Express').length,1);
});
test('Presun naprázdno bez faktúry a odpredaj',()=>{
 const {E,S}=fixture(),x=buy(E,'BA','oil'),q=E.shipOffers(x.id,true)[0];
 assert.equal(E.shipDispatch(x.id,q.code,q.cost),'');advance(E,x.job.unload.end);
 assert.equal(E.shipState().revenue,0);assert.equal(E.shipState().transfers.length,0);
 advance(E,x.ready);assert.equal(E.shipManage(x.id,'release'),'');assert.equal(E.shipManage(x.id,'sell'),'');
 assert.equal(E.shipState().fleet.length,0);
});
