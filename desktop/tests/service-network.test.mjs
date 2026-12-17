import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const {ENGINE:E,DATA:D}=c.window;
  const S=E.newState({id:'network-test'},{name:'Test',hq:'PO',ico:'12345678'},{money:2000000,items:[['man-tgs-41'],['tatra-phoenix'],['scania-r450'],['krone-profiliner'],['jcb-3cx']],staff:[['driver',['B','C1','C']],['driver',['B','C1','C']],['driver',['B','C1','C','CE']],['operator',['B','STROJ']]]},'normalna','free');
  S.market.orders=[];S.market.sites=[];S.events=[];S.settings.evPopup=false;
  for(const a of [...S.vehicles,...S.trailers,...S.machines]){a.svcAt=a.cat==='machine'?a.mth:a.odo;for(const x of Object.values(a.components)){x.used=0;x.at=a.cat==='machine'?a.mth:a.odo;}if(a.tyres){a.tyres.km=0;a.tyres.wearKm=0;a.tyres.type='celorocne';a.stk=S.t+365*1440;}}
  return {E,D,S,v:S.vehicles[0],w:S.vehicles[1],tr:S.trailers[0],tractor:S.vehicles[2],m:S.machines[0]};
}
const steps=(E,n)=>{for(let i=0;i<n;i++)E.step();};
const near=(v,w)=>assert.ok(Math.abs(v-w)<.011,v+' vs '+w);
test('overdue missing-stock plan releases roadworthy vehicle without cancelling original work order',()=>{
  let {E,S,v}=fixture();
  const id=v.id;
  assert.equal(E.saveWorkshopBundle('vehicle',id,[{task:'service',source:'stock'}],30),'');
  let plan=E.calendarPlans()[0];steps(E,plan.end+1);
  assert.equal(plan.status,'waiting');assert.equal(E.deferredStockPlan(plan),true);
  assert.equal(E.calendarGuard(['v:'+id,'p:'+v.drv],S.t+1000),'');assert.equal(E.homeReturnStatus(v),null);
  assert.equal(E.stockReserved('part:tipper:service'),1);
  // Same state survives reload, doesn't block another assignment, but still honors technical limits.
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;v=E.V(id);plan=E.calendarPlans()[0];
  assert.equal(E.deferredStockPlan(plan),true);
  assert.equal(E.calendarGuard(['v:'+id],S.t+1000),'');
  v.svcAt=v.odo-1.11*60000; // use explicit critical component as technical condition regardless of model interval
  const k=E.componentRows(v)[0].key;v.components[k].used=E.componentRows(v).find(x=>x.key===k).interval*1.12;
  assert.equal(E.deferredStockPlan(plan),false);assert.match(E.calendarGuard(['v:'+id],S.t+1000),/Rezervované/);
});
test('missing stock after appointment no longer stops material or haul assignment; explicit block remains protected',()=>{
  const {E,S,v}=fixture();
  assert.equal(E.saveWorkshopBundle('vehicle',v.id,[{task:'service',source:'stock'}],30),'');
  const plan=E.calendarPlans()[0];steps(E,plan.end+1);
  const p=E.buildProject('plocha','PO',{legacy:true});p.status='active';S.projects.push(p);const ph=p.phases.find(f=>f.k==='haul');
  assert.equal(E.projectHaulConflicts(p,ph,v,E.P(v.drv)).length,0);
  assert.equal(E.saveCalendar({kind:'block',resource:'v:'+v.id,start:S.t+5,end:S.t+60,note:'Rezerva'}),'');
  assert.equal(E.projectHaulConflicts(p,ph,v,E.P(v.drv)).length,1);
});
test('network contracts and quote are explicit, nearest available provider selected, no stale charge',()=>{
  const {E,S,v}=fixture();v.city='SV';
  assert.ok(E.networkQuote('vehicle',v.id).error);
  assert.equal(E.networkContract('sk-road',true),'');assert.equal(E.networkContract('sk-road',true),'');
  assert.equal(E.networkState().contracts.length,1);
  for(const p of E.SERVICE_NETWORKS)for(const city of p.cities)assert.ok(E.CITY[city],city);
  const q=E.networkQuote('vehicle',v.id);assert.ok(!q.error,q.error);
  assert.equal(q.city,E.networkCandidates('SV')[0].city);assert.equal(q.road,true);assert.ok(q.distance>0);
  const before=S.money;assert.notEqual(E.networkBook('vehicle',v.id,'old quote'),'');assert.equal(S.money,before);
  assert.equal(E.networkBook('vehicle',v.id,E.networkSignature(q)),'');near(before-S.money,q.total);
  assert.equal(v.status,'transport');assert.equal(v.city,null);assert.ok(E.posOf('vehicle',v).every(Number.isFinite));
  assert.notEqual(E.networkContract('sk-road',false),'');assert.notEqual(E.networkBook('vehicle',v.id,E.networkSignature(q)),'');
  const x=E.networkState().visits[0];assert.equal(x.stage,'out');
  E.S.t=x.stageEnd-1;E.step();assert.equal(v.status,'service');assert.equal(v.city,q.city);
  const old=v.svcAt;E.S.t=x.stageEnd-1;E.step();assert.equal(v.status,'idle');assert.equal(v.svcAt,v.odo);assert.ok(v.svcAt>=old);
  assert.equal(E.networkState().visits.length,0);assert.equal(E.networkState().history.length,1);
  assert.equal(E.networkContract('sk-road',false),'');
});
test('coupled vehicle and trailer plans are moved atomically, migration and accounting are idempotent',()=>{
  let {E,S,tractor:v,tr}=fixture();const vid=v.id,tid=tr.id;v.city=tr.city='HE';
  assert.equal(E.networkContract('sk-road',true),'');
  assert.equal(E.saveWorkshopBundle('vehicle',vid,[{task:'service',source:'stock'}],30),'');
  const a=E.calendarPlans()[0];
  assert.equal(E.saveWorkshopBundle('trailer',tid,[{task:'service',source:'stock'}],a.end+30),'');
  const b=E.calendarPlans()[1],q=E.networkQuote('vehicle',vid);
  assert.ok(!q.error,q.error);assert.deepEqual(Array.from(q.plans).sort((a,b)=>a-b),[a.id,b.id].sort((a,b)=>a-b));
  const balance=S.money;
  assert.equal(E.networkBook('vehicle',vid,E.networkSignature(q)),'');near(balance-S.money,q.total);
  assert.equal(E.stockReserved('part:tractor:service'),0);assert.equal(v.status,'service');assert.equal(tr.status,'service');
  assert.ok(a.networkVisit&&b.networkVisit===a.networkVisit);assert.equal(E.calendarPlans()[0].status,'running');
  assert.notEqual(E.uncouple(vid),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;v=E.V(vid);tr=E.T(tid);
  const x=E.networkState().visits[0];E.S.t=x.stageEnd-1;E.step();E.step();
  assert.equal(v.status,'idle');assert.equal(tr.status,'idle');assert.equal(v.trl,tr.id);assert.equal(tr.on,v.id);
  assert.equal(E.calendarPlans().filter(p=>p.status==='done').length,2);assert.equal(E.networkState().history.length,1);
  assert.equal(S.ledger.filter(x=>x.txt.startsWith('Zmluvný servis –')).length,1);
});
test('active construction transport pauses, returns to same active phase, does not double-assign driver',()=>{
  let {E,D,S,v}=fixture();const id=v.id;
  const p=E.buildProject('plocha','SV',{legacy:true});p.status='active';S.projects.push(p);const ph=p.phases.find(f=>f.k==='haul');ph.qty=10000;
  v.city='SV';const d=E.P(v.drv);
  assert.equal(E.ownHaul(p.id,ph.i,[{vid:id,did:d.id}]),'');assert.equal(v.status,'site');assert.equal(d.busy,'proj:'+p.id);
  v.svcAt=v.odo-D.CATS[v.cat].svc*.88;
  assert.equal(E.networkContract('sk-road',true),'');
  const q=E.networkQuote('vehicle',id);assert.ok(!q.error,q.error);assert.equal(q.site.id,p.id);assert.ok(q.distance>0);assert.ok(q.duration>=24*60);
  assert.equal(E.networkBook('vehicle',id,E.networkSignature(q)),'');
  assert.equal(v.status,'transport');const done=ph.done;const x=E.networkState().visits[0];
  E.S.t=x.stageEnd-1;E.step();assert.equal(v.status,'service');assert.equal(ph.done,done);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;v=E.V(id);const pr=E.P_(p.id),phase=pr.phases[ph.i],visit=E.networkState().visits[0];
  E.S.t=visit.stageEnd-1;E.step();assert.equal(v.status,'transport');assert.equal(visit.stage,'back');assert.equal(phase.done,done);
  E.S.t=visit.stageEnd-1;E.step();assert.equal(v.status,'site');assert.equal(v.city,'SV');assert.equal(v.proj,pr.id);assert.ok(phase.res.tippers.includes(id));assert.equal(E.P(v.drv).busy,'proj:'+pr.id);
  assert.equal(E.networkState().history.length,1);assert.ok(v.svcAt<=v.odo);
});
test('critical vehicle goes by external recovery, machine by external transporter; site cancellation not resurrected',()=>{
  const {E,D,S,v,m}=fixture();
  v.city='SV';v.stk=S.t-1;assert.equal(E.networkContract('sk-road',true),'');
  const q=E.networkQuote('vehicle',v.id);assert.ok(!q.error,q.error);assert.equal(q.road,false);const odo=v.odo;
  assert.equal(E.networkBook('vehicle',v.id,E.networkSignature(q)),'');let x=E.networkState().visits[0];E.S.t=x.stageEnd-1;E.step();assert.equal(v.odo,odo);
  E.S.t=x.stageEnd-1;E.step();assert.ok(E.stkOk(v));assert.equal(v.status,'idle');
  const p=E.buildProject('plocha','SV',{legacy:true});p.status='active';p.price=100000;S.projects.push(p);const ph=p.phases[0];ph.qty=100000;
  m.city='SV';assert.equal(E.ownDig(p.id,0,{mid:m.id,opId:m.op,transport:{method:'external'}}),'');assert.equal(m.status,'site');
  m.svcAt=m.mth-D.CATS.machine.svc*.9;
  const a=E.networkQuote('machine',m.id);assert.ok(!a.error,a.error);assert.equal(a.road,false);assert.equal(E.networkBook('machine',m.id,E.networkSignature(a)),'');
  x=E.networkState().visits.find(x=>x.asset===m.id);E.S.t=x.stageEnd-1;E.step();
  assert.equal(E.cancelProject(p.id),'');E.S.t=x.stageEnd-1;E.step();
  assert.equal(m.status,'idle');assert.equal(m.proj,null);assert.equal(m.city,a.city);assert.ok(x.refund>0);assert.equal(E.networkState().visits.length,0);
});
test('dispatcher auto-books preventive service at current location and respects opt-in and reserve',()=>{
  const {E,D,S,v}=fixture();v.city='HE';v.svcAt=v.odo-D.CATS[v.cat].svc*.86;
  assert.equal(E.networkContract('sk-road',true),'');
  S.sandbox=true;assert.equal(E.sandboxHire('dispecer',1),'');
  steps(E,15);assert.equal(E.networkState().visits.length,0);
  assert.equal(E.setNetworkPolicy(true,3000000,20000),'');steps(E,15);assert.equal(E.networkState().visits.length,0);
  assert.equal(E.setNetworkPolicy(true,0,20000),'');steps(E,15);
  assert.ok(E.networkState().visits.some(x=>x.asset===v.id));assert.equal(v.status,'service');
  const count=E.networkState().visits.length;steps(E,15);assert.equal(E.networkState().visits.length,count);
});
