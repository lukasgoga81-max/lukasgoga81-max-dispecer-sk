import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:2000000,items:[['man-tgs-41']],staff:[['driver',['B','C1','C']]]},'normalna','free');
  const hire=(role,n=1)=>{
    assert.equal(E.advertise(role),'');
    const people=S.market.cand.filter(x=>x.job===role).slice(0,n);
    assert.equal(people.length,n);
    people.forEach(p=>assert.equal(E.hire(p.id),''));
    return people.map(p=>E.P(p.id));
  };
  const project=(scenario='sub',price=350000)=>{
    const p=E.buildProject('plocha','PO',{legacy:true});p.status='active';p.price=price;p.client='Test';p.days=30;S.projects.push(p);
    if(scenario)p.costPlan=E.projectPlan(p,price,{scenario,margin:15,reserve:10});
    return p;
  };
  const policy=(opts={})=>assert.equal(E.setManagement({subMode:'manual',crewMode:'manual',maxOrder:1000000,monthLimit:1000000,reserve:20000,...opts}),'');
  return {E,S,hire,project,policy};
}
test('Stavbyvedúci rešpektuje zmenu, výlučné poverenie, limit, výmenu a uloženie',()=>{
  const {E,S,hire,project,policy}=fixture(),[a,b]=hire('stavbyveduci',2),p=project(),other=project();
  policy();S.t=480;p.weekend=true;
  const set=(id,limit)=>E.setForeman(p.id,id,'auto',limit);
  assert.ok(set(a.id,-1));assert.equal(set(a.id,0),'');
  assert.ok(E.setForeman(other.id,a.id,'approval',0));
  a.absent={k:'pn',until:9999};E.runManagement();assert.equal(E.managementInfo().requests.length,0);
  a.absent=null;E.runManagement();const r=E.managementInfo().requests[0];
  assert.match(r.reason,/limit stavby/);assert.equal(E.projectSubDue(p),0);
  assert.equal(set(a.id,r.cash),'');assert.equal(r.status,'obsolete');E.runManagement();
  assert.equal(p.foremanSpent,r.cash);assert.equal(E.projectSubDue(p),r.cash);
  assert.equal(set(b.id,r.cash),'');E.runManagement();assert.equal(p.foremanSpent,r.cash);
  assert.equal(E.managementInfo().requests[0].status,'pending');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.P_(p.id).foremanSpent,r.cash);
  assert.equal(E.P_(p.id).foreman.id,b.id);
});
test('Stavbyvedúci vedie svoju čatu len na pridelenej stavbe',()=>{
  const {E,S,hire,project,policy}=fixture(),[a]=hire('stavbyveduci'),[b]=hire('stavmajster'),w=hire('stavprac',3);
  assert.equal(E.saveConstructionCrew('Čata','basic',[a.id,b.id,...w.map(x=>x.id)]),'');
  const other=project('mixed'),p=project('mixed');S.t=480;policy();
  for(const x of [other,p]){x.weekend=true;for(const ph of x.phases)if(ph.k!=='build')ph.done=ph.qty;}
  assert.equal(E.setForeman(p.id,a.id,'approval',0),'');
  assert.ok(E.assignConstruction(other.id,other.phases.find(x=>x.k==='build').i,E.constructionCrews()[0].id));
  E.runManagement();const r=E.managementInfo().requests[0];assert.equal(r.kind,'crew');
  assert.equal(E.managementResolve(r.id,true),'');assert.equal(E.foremanStatus(p),'');
  assert.equal(E.constructionCrews()[0].assignment.pid,p.id);
});
test('Vlastný dovoz prepočíta ponuku, nepridelí obsadený sklápač a rešpektuje pauzu',()=>{
  const {E,S,hire,project,policy}=fixture(),[a]=hire('stavbyveduci'),p=project('own'),ph=p.phases.find(x=>x.k==='material');
  S.t=480;p.weekend=true;policy();ph.w=10;
  assert.equal(E.setForeman(p.id,a.id,'approval',0),'');E.runManagement();
  const r=E.managementInfo().requests[0];assert.equal(r.kind,'delivery');
  ph.w=9;assert.ok(E.managementResolve(r.id,true));assert.equal(ph.transit,0);
  assert.equal(E.setForeman(p.id,a.id,'paused',100000),'');E.runManagement();assert.equal(ph.transit,0);
  assert.equal(E.setForeman(p.id,a.id,'auto',100000),'');E.runManagement();
  assert.equal(ph.transit,1);assert.ok(p.foremanSpent>0);E.runManagement();assert.equal(ph.transit,1);
});
test('Hodinová kontrola funguje aj pri manuálnom vedení firmy a ukončenie uvoľní vedúceho',()=>{
  const {E,S,hire,project,policy}=fixture(),[a]=hire('stavbyveduci'),p=project(),other=project();
  S.t=479;p.weekend=true;policy();p.deadline=30000;other.deadline=30000;
  assert.equal(E.setForeman(p.id,a.id,'approval',0),'');
  E.step();E.step();assert.equal(E.managementInfo().requests[0].employeeId,a.id);
  p.status='done';assert.equal(E.setForeman(other.id,a.id,'approval',0),'');
  E.runManagement();assert.equal(E.managementInfo().requests.find(x=>x.pid===p.id).status,'obsolete');
});
