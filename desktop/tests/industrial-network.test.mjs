import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'network'},{name:'Industrial test',hq:'PO',ico:'12345678'},{money:3000000,items:[['man-tgs-41'],['tatra-phoenix']],staff:[['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','career');
  S.market.orders=[];S.market.sites=[];S.events=[];S.settings.evPopup=false;
  assert.equal(E.buyMaterialFacility('warehouse','PO'),'');
  const wh=S.materials.owned.at(-1);wh.readyAt=0;
  const quarry=city=>{assert.equal(E.buyMaterialFacility('quarry',city,'stone32'),'');const f=S.materials.owned.at(-1);f.producing=false;S.materials.sites[f.id].stock.stone32=200;return f;};
  return {E,S,wh,quarry,stock:(f,k='stone32')=>E.S.materials.sites[f.id].stock[k]||0};
}
const config=(sid,dest,extra={})=>({sid,dest,kind:'facility',key:'stone32',phase:null,target:100,reserve:60,batch:20,daily:100,priority:2,mode:'external',vids:[],...extra});
const advance=(E,n)=>{for(let i=0;i<n;i++)E.step();};
test('Industrial Network: level one, internal transfer, quota, reserve, migration, no duplicate order',()=>{
  const {E,S,wh,quarry,stock}=fixture(),src=quarry('PO');assert.equal(S.career.level,1);
  assert.ok(E.industrialSave(config(src.id,wh.id,{target:-1})));
  assert.ok(E.industrialSave(config(src.id,wh.id,{key:'bitumen'})));
  assert.equal(E.industrialSave(config(src.id,wh.id,{target:170,reserve:130,daily:60})), '');
  const l=E.industrialLinks()[0];assert.equal(l.mode,'internal');
  assert.ok(E.industrialSave(config(src.id,wh.id)));
  assert.equal(E.industryRule(wh.id,'stone32',src.id,100,20,'external'),'');
  advance(E,45);assert.equal(stock(wh),60);assert.equal(stock(src),140);assert.equal(l.today,60);assert.equal(l.sent,60);assert.equal(l.delivered,60);assert.equal(l.cost,0);assert.equal(S.materials.inbound.length,0);
  advance(E,15);assert.equal(stock(wh),60);assert.equal(S.materials.rules[0].status,'Riadené priemyselnou sieťou.');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.industrialLinks()[0].sent,60);
  assert.equal(E.industrialToggle(l.id,false),'');assert.equal(E.industrialRemove(l.id),'');
  assert.equal(E.industrialLinks().length,0);
});
test('Industrial Network: external road order, in-flight accounting, pause and delivery exactly once',()=>{
  const {E,S,wh,quarry,stock}=fixture(),src=quarry('KE');
  const c=config(src.id,wh.id,{target:30,batch:20,daily:100});
  assert.equal(E.industrialSave(c),'');const l=E.industrialLinks()[0];
  advance(E,30);assert.equal(l.sent,30);assert.equal(E.industrialInfo(l).inTransit,30);assert.equal(stock(src),170);assert.equal(stock(wh),0);
  assert.equal(E.industrialToggle(l.id,false),'');assert.ok(E.industrialRemove(l.id));
  const jobs=S.materials.inbound.filter(o=>o.networkLinkId===l.id),total=jobs.reduce((n,x)=>n+x.networkCost,0);
  assert.ok(total>0);S.t=Math.max(...jobs.map(x=>x.eta))-1;E.step();
  assert.equal(stock(wh),30);assert.equal(l.delivered,30);assert.equal(l.cost,total);assert.equal(E.industrialInfo(l).inTransit,0);
  advance(E,15);assert.equal(l.delivered,30);assert.equal(l.cost,total);assert.equal(E.industrialRemove(l.id),'');
});
test('Industrial Network: real assigned vehicle, reservations, target, save during trip and fleet release',()=>{
  const {E,S,wh,quarry,stock}=fixture(),src=quarry('KE'),v=S.vehicles[0],w=S.vehicles[1];
  assert.ok(E.industrialSave(config(src.id,wh.id,{mode:'own',vids:[]})));
  assert.equal(E.industrialSave(config(src.id,wh.id,{mode:'own',vids:[v.id,w.id],target:30,reserve:170,daily:50})), '');
  const l=E.industrialLinks()[0];assert.ok(E.industrialVehicleReserved(v));assert.ok(!E.autoList().includes(v));
  advance(E,30);assert.ok(l.sent>0,l.status);assert.ok(l.sent<=30);assert.equal(S.jobs.filter(j=>j.networkLinkId===l.id).length,2);
  assert.equal(new Set(S.jobs.filter(j=>j.networkLinkId===l.id).map(j=>j.did)).size,2);
  assert.equal(E.industrialToggle(l.id,false),'');assert.ok(!E.industrialVehicleReserved(v));
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));advance(E,900);
  let stored=E.industrialLinks()[0];assert.equal(stored.sent,30);assert.equal(stored.delivered,30);assert.equal(stock(wh),30);assert.equal(stock(src),170);assert.ok(stored.cost>0);assert.equal(E.industrialInfo(stored).inTransit,0);
});
test('Industrial Network: project phase uses real material trips and cost; completion releases vehicle',()=>{
  const {E,S,quarry,stock}=fixture(),src=quarry('KE'),v=S.vehicles[0];
  const p=E.buildProject('plocha','PO');p.status='active';p.price=100000;p.client='Test';S.projects.push(p);
  const o=E.industrialOptions(src.id,'project',p.id)[0];assert.ok(o);
  const ph=p.phases[o.phase];ph.qty=1;
  assert.equal(E.industrialSave(config(src.id,p.id,{kind:'project',phase:o.phase,key:o.key,mode:'own',vids:[v.id],daily:100,reserve:30})), '');
  assert.equal(ph.sourceId,src.id);const l=E.industrialLinks()[0];advance(E,30);
  assert.equal(ph.transit,1,l.status);assert.equal(l.sent,ph.w);assert.equal(S.jobs.filter(j=>j.networkLinkId===l.id).length,1);
  advance(E,900);assert.equal(ph.done,1);assert.equal(l.delivered,ph.w);assert.equal(stock(src),200-ph.w);assert.equal(l.enabled,false);assert.equal(E.industrialVehicleReserved(v),false);assert.ok(l.cost>0);
});
test('Industrial Network: higher priority wins scarce stock; lower link protects source reserve',()=>{
  const {E,S,wh,quarry,stock}=fixture(),src=quarry('PO');
  assert.equal(E.buyMaterialFacility('concrete','PO'),'');const plant=S.materials.owned.at(-1);plant.readyAt=0;plant.producing=true;
  assert.equal(E.industrialSave(config(src.id,wh.id,{reserve:180,priority:1})), '');
  assert.equal(E.industrialSave(config(src.id,plant.id,{reserve:180,priority:3})), '');
  advance(E,15);assert.equal(stock(plant),20);assert.equal(stock(wh),0);assert.equal(stock(src),180);
  assert.equal(E.industrialLinks()[0].status,'Rezerva zdroja chránená.');
});
