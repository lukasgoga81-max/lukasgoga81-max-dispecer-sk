import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:5000000,items:[['cat-320'],['volvo-l120h'],['cat-938'],['man-tgs-41'],['daf-xg480'],['krone-profiliner']],staff:[['operator',['B','STROJ']],['operator',['B','STROJ']],['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C','CE']]]},'normalna','free');
  S.t=59;return {E,S};
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
function build(E,S,type){assert.equal(E.buyMaterialFacility(type,'PO'),'');const f=S.materials.owned.at(-1);f.readyAt=0;f.weekend=true;f.producing=true;return f;}
function assign(E,f,role,a){const pair=E.plantOptions(f.id,role).find(x=>x.id===a.id);assert.ok(pair,`No candidate for ${role}`);assert.equal(E.plantAssign(f.id,role,pair.id,pair.pid),'');return pair.pid;}
function hour(E){const t=E.S.t;for(let i=0;i<60-(t%60);i++)E.step();}
test('own quarry uses distinct excavator and loader, seven fractions, fuel and expandable capacity',()=>{
  let {E,S}=fixture();const f=build(E,S,'quarry'),a=S.materials.sites[f.id], [exc,loader]=S.machines;
  assert.equal(E.plantInfo(f.id).mode,'own');assert.equal(E.plantInfo(f.id).rate,0);hour(E);assert.equal(a.processed,0);
  const op=assign(E,f,'dig',exc);assert.equal(E.plantInfo(f.id).rate,0);
  assert.notEqual(E.fire(op),'');assert.notEqual(E.moveMachine(exc.id,'KE',{}),'');
  const op2=assign(E,f,'load',loader);assert.notEqual(op,op2);const q=E.plantInfo(f.id);
  assert.equal(q.base,120);assert.ok(q.rate>0&&q.rate<q.base);
  const cash=S.money,mth=exc.mth;hour(E);assert.ok(a.processed>0);assert.ok(S.money<cash);assert.ok(exc.mth>mth);
  assert.equal(E.QUARRY_GRADES.length,7);assert.ok(E.QUARRY_GRADES.every(k=>a.stock[k]>0));
  close(Object.values(a.stock).reduce((n,x)=>n+x,0),a.processed);
  assert.notEqual(E.quarryMix(f.id,{stone32:100}),'');const mix=Object.fromEntries(E.QUARRY_GRADES.map(k=>[k,k==='stone04'?100:0]));assert.equal(E.quarryMix(f.id,mix),'');
  const prev=a.stock.stone32;hour(E);close(a.stock.stone32,prev);
  const funds=S.money;assert.equal(E.quarryUpgrade(f.id),'');close(funds-S.money,180000);assert.equal(E.plantInfo(f.id).base,180);assert.equal(E.siteInfo(f).capacity,24000);
  assert.equal(E.quarryUpgrade(f.id),'');assert.equal(E.plantInfo(f.id).base,240);assert.equal(E.siteInfo(f).capacity,32000);assert.notEqual(E.quarryUpgrade(f.id),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;assert.equal(E.plantInfo(f.id).units.length,2);assert.equal(E.MA(exc.id).status,'plant');
  assert.equal(E.plantRelease(f.id,loader.id),'');assert.equal(E.MA(loader.id).status,'idle');assert.equal(E.plantInfo(f.id).rate,0);
  const s=S.materials.sites[f.id],n=s.processed;hour(E);assert.equal(s.processed,n);
  assert.equal(E.plantMode(f.id,'external'),'');hour(E);assert.ok(s.processed>n);
});
test('dedicated tipper supplies own quarry project, uses reserved stock, remains assigned after delivery',()=>{
  let {E,S}=fixture();const f=build(E,S,'quarry'),a=S.materials.sites[f.id];f.producing=false;a.stock.stone32=100;
  const v=S.vehicles.find(v=>E.V(v.id).cat==='tipper'),did=assign(E,f,'tipper',v);
  const p=E.buildProject('plocha','PO');p.status='active';S.projects.push(p);const ph=p.phases.find(ph=>ph.mat==='gravel');ph.qty=2;ph.w=18;
  assert.equal(E.setProjectSupplier(p.id,ph.i,f.id,'stone32'),'');
  assert.equal(E.materialRun(p.id,ph.i,v.id,did),'');
  assert.notEqual(E.setProjectSupplier(p.id,ph.i,-105,'stone32'),'');assert.notEqual(E.plantRelease(f.id,v.id),'');
  close(E.siteInfo(f).products.find(x=>x.key==='stone32').available,82);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;const cur=E.P_(p.id).phases[ph.i];
  for(let i=0;i<1000&&cur.done<1;i++)E.step();
  assert.equal(cur.done,1);close(S.materials.sites[f.id].stock.stone32,82);assert.equal(E.V(v.id).status,'plant');assert.equal(E.P(did).busy,'plant:'+f.id);
  assert.equal(E.plantInfo(f.id).units.length,1);assert.equal(E.materialRun(p.id,ph.i,v.id,did),'');
  assert.equal(S.ledger.filter(x=>x.cat==='materialy'&&x.txt.includes('Nákup')).length,0);
});
test('precast factory to existing concrete phase: own source, curtain unit and no second material charge',()=>{
  const {E,S}=fixture();const pre=build(E,S,'precast'),a=S.materials.sites[pre.id];pre.producing=false;a.stock.precast=100;
  const loader=S.machines.find(m=>E.plantOptions(pre.id,'handle').some(x=>x.id===m.id));assign(E,pre,'handle',loader);
  const v=S.vehicles.find(v=>v.cat==='tractor'),did=assign(E,pre,'curtain',v);
  const p=E.buildProject('mur','PO');p.status='active';S.projects.push(p);const ph=p.phases.find(x=>x.mat==='concrete');ph.qty=2;ph.w=23;
  assert.ok(E.sourceOptions(p,ph).some(x=>x.id===pre.id&&x.grade==='precast'&&x.price===0));
  assert.ok(E.plantProjectOptions(pre.id,'precast').some(x=>x.pid===p.id&&x.i===ph.i));
  assert.equal(E.setProjectSupplier(p.id,ph.i,pre.id,'precast'),'');assert.equal(E.materialRun(p.id,ph.i,v.id,did),'');
  assert.equal(E.plantProjectOptions(pre.id,'precast').some(x=>x.pid===p.id&&x.i===ph.i),true); // Further trips may use a changed source.
  for(let i=0;i<1000&&ph.done<1;i++)E.step();
  assert.equal(ph.done,1);close(a.stock.precast,77);assert.equal(v.status,'plant');assert.equal(E.P(did).busy,'plant:'+pre.id);
  assert.ok(E.plantProjectOptions(pre.id,'precast').some(x=>x.pid===p.id&&x.i===ph.i));
  assert.equal(S.ledger.filter(x=>x.cat==='materialy'&&x.txt.includes('Nákup')).length,0);
});
test('asphalt production requires own loader and consumes actual inputs; legacy plants use paid fallback',()=>{
  let {E,S}=fixture();const f=build(E,S,'asphalt'),a=S.materials.sites[f.id];Object.assign(a.stock,{stone32:100,sand:100,bitumen:100});
  assert.equal(E.advertise('vyrobar'),'');const p=S.market.cand.find(x=>x.job==='vyrobar');assert.equal(E.hire(p.id),'');assert.equal(E.industryAssign(f.id,p.id),'');
  hour(E);assert.equal(a.stock.asphalt,0);assign(E,f,'load',S.machines[1]);hour(E);
  assert.ok(a.stock.asphalt>0);close(a.stock.bitumen,100-.06*a.stock.asphalt);
  const q=build(E,S,'quarry');delete q.plantFleet;delete q.quarryMix;delete q.quarryLevel;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;assert.equal(E.plantInfo(q.id).mode,'external');assert.equal(E.plantInfo(q.id).rate,120);assert.equal(E.plantInfo(f.id).units.length,1);
});

test('assigned cement tractor and silo trailer: garage-approved STK, no release, save and resume',()=>{
  let {E,S}=fixture();const f=build(E,S,'concrete');
  const v=S.vehicles.find(a=>a.cat==='tractor'),t=S.trailers[0];
  // Reuse purchased trailer chassis as a cement silo before assignment.
  t.model='feldbinder-cement';if(v.trl!==t.id)assert.equal(E.couple(v.id,t.id),'');assert.ok(E.equipOf(v).eq.includes('cement'));
  const did=assign(E,f,'cement',v);
  E.setAuto({maint:false}); // Exercise manual review of an assigned plant unit.
  t.stk=S.t-1;assert.equal(E.advertise('garazmajster'),'');
  const g=S.market.cand.find(x=>x.job==='garazmajster');assert.equal(E.hire(g.id),'');
  S.t=480;assert.equal(E.runGarageMaster(),'');
  const r=E.garageInfo().requests.find(r=>r.resource==='t:'+t.id&&r.status==='pending');
  assert.ok(r);const d=E.garageRequestDetails(r.id),start=d.estimate.slot.start;
  assert.equal(E.approveGarageRequest(r.id,start,d.rows.map(x=>x.task)),'');
  assert.equal(v.status,'plant');assert.equal(v.plantId,f.id);
  for(let i=0;i<2000&&t.status!=='service';i++)E.step();
  assert.equal(t.status,'service');assert.equal(E.plantInfo(f.id).units[0].ready,false);
  assert.equal(v.plantId,f.id);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  for(let i=0;i<2000&&E.T(t.id).status==='service';i++)E.step();
  assert.ok(E.T(t.id).stk>S.t);assert.equal(E.V(v.id).status,'plant');
  assert.equal(E.V(v.id).plantId,f.id);assert.equal(E.P(did).busy,'plant:'+f.id);
  assert.equal(E.plantInfo(f.id).units[0].ready,true);
});
test('loader service and mixer-equivalent road vehicle service preserve assigned plant and actual downtime',()=>{
  let {E,S}=fixture();const f=build(E,S,'quarry'),exc=S.machines[0],loader=S.machines[1],v=S.vehicles.find(v=>v.cat==='tipper');
  assign(E,f,'dig',exc);const pid=assign(E,f,'load',loader),did=assign(E,f,'tipper',v);
  assert.ok(E.plantInfo(f.id).rate>0);
  assert.equal(E.service('machine',loader.id,'service','local'),'');
  assert.equal(loader.status,'service');assert.equal(E.plantInfo(f.id).rate,0);
  assert.equal(E.stk('vehicle',v.id),'');assert.equal(v.status,'service');
  assert.equal(E.plantInfo(f.id).units.find(u=>u.id===v.id).ready,false);
  assert.notEqual(E.plantRelease(f.id,loader.id),'');
  for(let i=0;i<2000&&(loader.status==='service'||v.status==='service');i++)E.step();
  assert.equal(loader.status,'plant');assert.equal(v.status,'plant');
  assert.ok(E.plantInfo(f.id).rate>0);assert.equal(E.P(pid).busy,'plant:'+f.id);assert.equal(E.P(did).busy,'plant:'+f.id);
});
