import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../app/game/js/',import.meta.url);
function fixture(items=[['jcb-3cx'],['man-tgs-41'],['man-tgs-mixer']],hq='PO'){
  let seed=81234;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL(f,root),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA;
  const S=E.newState({id:'sme-test'},{name:'Test',hq,ico:'12345678'},{money:600000,items,staff:[['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','career');
  return {E,D,S};
}
const run=(E,fn,limit=8000)=>{for(let i=0;i<limit&&!fn();i++)E.step();assert.ok(fn(),'simulation did not finish');};
const offer=(E,key)=>{const a=E.smallOffers().find(o=>o.small.key===key);if(!a)return;const o=E.S.market[{site:'sites',project:'projects',supply:'orders',rent:'rentals'}[a.marketKind]].find(o=>o.id===a.id);Object.defineProperty(o,'marketKind',{value:a.marketKind,configurable:true});return o;};
function win(E,o){const q=E.smallQuote(o.marketKind,o.id);assert.equal(q.error,undefined);assert.equal(E.smallBid(o.marketKind,o.id,q.minimum),'');assert.equal(o.small.won,true);}
const keys=['localDrive','localFence','localDrain','localSlab','localGarden','localDemo'];
function project(E,key){
  assert.equal(E.smallRequest(key),'');const p=offer(E,key);p.small.competitors=[];assert.notEqual(E.acceptProject(p.id),'');
  const q=E.smallQuote('project',p.id);assert.equal(E.smallBid('project',p.id,q.minimum,{scenario:'sub',margin:12,reserve:6}),'');
  assert.equal(E.acceptProject(p.id),'');return p;
}
test('0.84 – all complete regional projects accessible at career level 1; line items and real stages',()=>{
  const {E,S}=fixture();assert.equal(S.career.level,1);
  for(const key of keys){
    assert.equal(E.smallRequest(key),'');const p=offer(E,key);assert.ok(p.localBuild);
    assert.ok(p.phases.some(ph=>ph.k==='build'));
    assert.ok(p.phases.filter(ph=>ph.k==='material').every(ph=>ph.w===1));
    assert.ok(p.phases.find(ph=>ph.k==='dig').qty<=25);
    for(const mode of ['sub','mixed','own']){
      const q=E.localBuildQuote(p.id,mode,12,6);assert.equal(q.error,undefined);
      assert.equal(q.rows.length,p.phases.length);assert.ok(Number.isFinite(q.price)&&q.price>0);
      assert.ok(Math.abs(q.rows.reduce((n,r)=>n+r.cost,0)-q.plan.cost)<.1);
    }
    assert.ok(E.constructionStages(p,p.phases.find(ph=>ph.k==='build')).length>=2);
  }
  assert.ok(E.localBuildQuote(0).error);
});
test('0.84 – light vehicles, compatible trailer and payload limits',()=>{
  const {E,S}=fixture([['eis-daily-tip','sklapac'],['eis-transit-tow','furgon'],['eis-light-flat'],['eis-mini18'],['eis-miniroller'],['eis-dumper'],['jcb-3cx']]);
  const tip=S.vehicles[0],van=S.vehicles[1],t=S.trailers[0];
  assert.ok(E.isTipper(tip));assert.ok(E.tipperCapacity(tip)>0&&E.tipperCapacity(tip)*1.6<=1.1);
  assert.notEqual(E.couple(tip.id,t.id),'');assert.equal(E.couple(van.id,t.id),'');
  assert.equal(E.equipOf(van).pay,2.7);assert.ok(E.equipOf(van).eq.includes('lowbed'));
  for(const m of S.machines){const own=E.machineTransportOptions(m).some(q=>q.method==='own'&&q.vid===van.id);assert.equal(own,E.model(m).w<=2.7);}
});
test('0.84 – additional works once, deadline, accepted quote persisted and whole project completed',()=>{
  const {E,S}=fixture();const p=project(E,'localFence');assert.equal(p.costPlan.margin,12);
  const old=p.price,deadline=p.deadline,paid=p.billed,q=E.localExtraQuote(p.id);
  assert.equal(q.error,undefined);assert.notEqual(E.localExtraAccept(p.id,15,q.price+1),'');
  assert.equal(E.localExtraAccept(p.id,15,q.price),'');assert.equal(p.price,Math.round((old+q.price)*100)/100);assert.equal(p.deadline,deadline+3*1440);assert.equal(p.billed,paid);
  assert.ok(E.localExtraQuote(p.id).error);
  for(const ph of p.phases.filter(ph=>ph.k!=='build'))assert.equal(E.subcontract(p.id,ph.i),'');
  run(E,()=>p.phases.filter(ph=>ph.k!=='build').every(ph=>E.projectPhaseFinished(ph)),20000);
  const build=p.phases.find(ph=>ph.k==='build');assert.equal(E.subcontract(p.id,build.i),'');
  run(E,()=>p.status==='done',20000);assert.ok(p.cost>0);
  assert.ok(p.billed>=p.price-.11);
});
test('0.84 – prepaid personnel, compact crew, time worklog and contract expiry releases assignment',()=>{
  let {E,S}=fixture();const balance=S.money;
  assert.equal(E.tempConstructionHire('stavmajster',7,1),'');assert.equal(E.tempConstructionHire('stavprac',7,1),'');
  assert.equal(S.money,balance-(135+94)*7);assert.equal(E.tempConstructionList().length,2);
  const ids=E.tempConstructionList().map(p=>p.id);assert.equal(E.saveConstructionCrew('Lokálna čata','compact',ids),'');
  const p=project(E,'localGarden'),ph=p.phases.find(ph=>ph.k==='build'),c=E.constructionCrews()[0];
  assert.equal(E.assignConstruction(p.id,ph.i,c.id),'');
  for(const pre of p.phases.filter(x=>x.i<ph.i)){pre.done=pre.qty;}
  // Work the current daytime shift.
  for(let i=0;i<1800&&!Object.keys(ph.workLog||{}).length;i++)E.step();
  assert.ok(Object.keys(ph.workLog||{}).length>=2);
  const progress=ph.done;E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  const pr=E.P_(p.id),phase=pr.phases[ph.i],t=E.tempConstructionList()[0].tempConstruction.until;
  S.t=t-1;E.step();assert.equal(E.tempConstructionList().length,0);assert.equal(phase.crewId,null);assert.equal(phase.done,progress);
  assert.equal(E.constructionCrews()[0].assignment,null);
});
test('0.84 – tools depot only at own base, persistent and charged once',()=>{
  let {E,S}=fixture();const before=S.money;
  assert.notEqual(E.constructionDepotBuild('BA'),'');assert.equal(E.constructionDepotBuild('PO'),'');assert.equal(S.money,before-6500);
  assert.equal(E.constructionDepot('PO').ready,false);assert.notEqual(E.constructionDepotBuild('PO'),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;S.t=E.constructionDepot('PO').readyAt;
  assert.equal(E.constructionDepot('PO').ready,true);assert.equal(E.constructionDepot('BA').ready,false);
});
test('0.84 – UI provides itemised quotes, agency contracts, changes, and tool depot',()=>{
  const js=readFileSync(new URL('ui.js',root),'utf8'),s3=readFileSync(new URL('site3d.js',root),'utf8'),m3=readFileSync(new URL('models3d.js',root),'utf8');
  for(const token of ['localBuildBidModal','localExtraPanel','tempConstructionPanel','toolDepotPanel','local-submit','crew-temp-extend'])assert.ok(js.includes(token),token);
  assert.ok(s3.includes('SKLAD NÁRADIA'));assert.ok(m3.includes('function dumper('));
});
test('0.84 – own van delivery pays local pallet supplier exactly once after reload',()=>{
  let {E,S}=fixture([['eis-transit-tow','furgon'],['eis-daily-tip','sklapac']]);
  const p=project(E,'localFence'),ph=p.phases.find(ph=>ph.k==='material'),v=S.vehicles[0],driver=S.staff.find(x=>x.id===v.drv);
  assert.ok(ph.localPurchase>0);const initial=S.ledger.filter(x=>x.cat==='materialy').length;
  assert.equal(E.materialRun(p.id,ph.i,v.id,driver.id),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  run(E,()=>E.P_(p.id).phases[ph.i].done===1,5000);
  assert.equal(S.ledger.filter(x=>x.cat==='materialy').length,initial+1);
  assert.equal(E.P_(p.id).phases[ph.i].transit,0);
});
