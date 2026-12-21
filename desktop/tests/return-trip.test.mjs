import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'network'},{name:'Industrial test',hq:'PO',ico:'12345678'},{money:3000000,items:[['scania-r450'],['schwarzmueller-kipper']],staff:[['driver',['B','C1','C','CE']],['driver',['B','C1','C','CE']]]},'normalna','career');
  S.market.orders=[];S.market.sites=[];S.events=[];S.settings.evPopup=false;
  assert.equal(E.buyMaterialFacility('warehouse','PO'),'');
  const wh=S.materials.owned.at(-1);wh.readyAt=0;
  const quarry=city=>{assert.equal(E.buyMaterialFacility('quarry',city,'stone32'),'');const f=S.materials.owned.at(-1);f.producing=false;S.materials.sites[f.id].stock.stone32=200;return f;};
  return {E,S,wh,quarry,stock:(f,k='stone32')=>E.S.materials.sites[f.id].stock[k]||0};
}
function setup(){
  const {E,S}=fixture(),v=S.vehicles[0];
  S.staff.push({id:90001,role:'office',job:'dispecer'});
  E.setAuto({on:true,minProfit:10,backhaul:true,factorySales:true,productionIds:[v.id]});
  const offer=(id,from,to)=>({id,from,to,title:'Kamenivo',client:'Test',eq:'tipper',w:18,pay:3500,dh:96,exp:S.t+4000});
  const run=n=>{for(let i=0;i<n;i++)E.step()};
  return {E,S,v,offer,run};
}
test('Planned load becomes a single confirmed return trip after delivery',()=>{
  const {E,S,v,offer,run}=setup();
  S.market.orders=[offer(90002,'PO','KE'),offer(90003,'KE','PO')];
  assert.equal(E.acceptOrder(90002,v.id,v.drv),'');
  run(15);
  assert.equal(v.nextLoad?.oid,90003);
  assert.equal(S.market.orders.some(o=>o.id===90003),true);
  for(let i=0;i<1000&&!S.jobs.some(j=>j.backhaul);i++)run(1);
  assert.equal(S.jobs.find(j=>j.backhaul)?.order.id,90003);
  assert.equal(S.market.orders.some(o=>o.id===90003),false);
});
test('Production tractor skips unrelated work, respects expired return and returns to source',()=>{
  const {S,v,offer,run}=setup();
  S.market.orders=[offer(90002,'PO','KE')];
  run(30);
  assert.equal(S.jobs.length,0);
  v.city='KE';v.returnTrip={base:'PO',since:S.t};
  S.market.orders=[{...offer(90003,'KE','PO'),exp:S.t+1}];
  run(15);
  assert.equal(S.jobs.length,0);
  S.market.orders=[];
  S.auto.minProfit=1e9;
  run(105);
  assert.equal(S.jobs[0]?.kind,'move');
});
test('Own project receives the tractor before a full quarry sells stock',()=>{
  const {E,S,quarry}=fixture(),f=quarry('PO'),v=S.vehicles[0];
  S.staff.push({id:90001,role:'office',job:'dispecer'});
  E.setAuto({on:true,minProfit:0,backhaul:true,factorySales:true,productionIds:[v.id],projectFirst:true});
  const p=E.buildProject('plocha','KE');p.status='active';p.price=100000;p.client='Test';S.projects.push(p);
  const x=E.industrialOptions(f.id,'project',p.id).find(x=>x.key==='stone32');
  const ph=p.phases[x.phase];
  Object.assign(ph,{qty:1,sourceId:f.id,grade:x.key,from:f.node});
  S.materials.sites[f.id].stock.stone32=16000;
  for(let i=0;i<30;i++)E.step();
  assert.equal(S.jobs[0]?.order.projectId,p.id);
  assert.equal(ph.transit,1);
});
