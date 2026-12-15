import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:2000000,items:[],staff:[]},'normalna','free');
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
test('delegovanie: zmeny, zastupovanie, absencia a migrácia bez zmeny pôvodného režimu',()=>{
  const {E,S,hire}=fixture(),[a,b]=hire('dispecer',2),[g]=hire('garazmajster'),[w]=hire('skladnik');
  assert.equal(E.autoCap(),10);
  assert.equal(E.setOfficeShift(a.id,'day'),'');assert.equal(E.setOfficeShift(b.id,'night'),'');
  assert.equal(E.setOfficeShift(g.id,'late'),'');assert.equal(E.setOfficeShift(w.id,'late'),'');
  S.t=360;assert.equal(E.autoCap(),5);assert.equal(E.garageInfo().available.length,0);assert.equal(E.warehouseClerkInfo().available.length,0);
  S.t=840;assert.equal(E.autoCap(),0);assert.equal(E.garageInfo().available.length,1);assert.equal(E.warehouseClerkInfo().available.length,1);
  S.t=1320;assert.equal(E.autoCap(),5);b.absent={k:'pn',until:99999};assert.equal(E.autoCap(),0);assert.equal(E.setOfficeShift(a.id,'bogus'),'Neplatný zamestnanec alebo zmena.');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.P(a.id).officeShift,'day');assert.equal(E.autoCap(),0);
  E.S.t=360;assert.equal(E.autoCap(),5);
});
test('delegovanie: návrh nezakladá záväzok, neopakuje sa, vyžaduje aktuálnu ponuku a zachová sa v uložení',()=>{
  const {E,S,hire,project,policy}=fixture();hire('ekonom');const p=project();
  E.runManagement();assert.equal(E.managementInfo().requests.length,0);
  policy({subMode:'approval'});const cash=S.money;E.runManagement();const r=E.managementInfo().requests[0];
  assert.ok(r&&r.status==='pending');assert.equal(S.money,cash);assert.equal(E.projectSubDue(p),0);
  E.runManagement();assert.equal(E.managementInfo().requests.filter(x=>x.pid===p.id&&x.i===r.i&&x.status==='pending').length,1);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.managementInfo().requests.find(x=>x.id===r.id).price,r.price);
  assert.equal(E.managementResolve(r.id,true),'');assert.equal(E.projectSubDue(E.P_(p.id)),r.price);
  assert.notEqual(E.managementResolve(r.id,true),'');assert.equal(E.S.money,cash);
});
test('delegovanie: zmena rozsahu a zamietnutie, žiadna dvojitá objednávka',()=>{
  const {E,S,hire,project,policy}=fixture();hire('ekonom');const p=project();policy({subMode:'approval'});
  E.runManagement();const r=E.managementInfo().requests[0];p.phases[r.i].unitSub*=2;
  assert.notEqual(E.managementResolve(r.id,true),'');assert.equal(r.status,'obsolete');assert.equal(E.projectSubDue(p),0);
  E.runManagement();const next=E.managementInfo().requests.find(x=>x.status==='pending'&&x.i===r.i);
  assert.ok(next);assert.equal(E.managementResolve(next.id,false),'');E.runManagement();
  assert.ok(!E.managementInfo().requests.some(x=>x.status==='pending'&&x.i===r.i));
});
test('delegovanie: automatika rešpektuje limity, rezervu, maržu, staré projekty a zmeny',()=>{
  const {E,S,hire,project,policy}=fixture();const [a]=hire('ekonom'),p=project();
  E.setOfficeShift(a.id,'night');S.t=360;policy({subMode:'auto',maxOrder:0});E.runManagement();assert.equal(E.managementInfo().requests.length,0);
  S.t=1320;E.runManagement();const r=E.managementInfo().requests[0];assert.equal(r.status,'pending');assert.match(r.reason,/limit|marža/);
  policy({subMode:'auto',reserve:2000000});E.runManagement();assert.equal(r.status,'pending');assert.equal(E.projectSubDue(p),0);
  policy({subMode:'auto',monthLimit:0});E.runManagement();assert.equal(r.status,'pending');assert.equal(E.projectSubDue(p),0);
  p.price=1;policy({subMode:'auto'});E.runManagement();assert.equal(r.status,'pending');assert.match(r.reason,/marža/);
  p.price=350000;E.runManagement();assert.equal(r.status,'approved');assert.ok(E.managementInfo().spent>=r.cash);
  const legacy=project(null);E.runManagement();const l=E.managementInfo().requests.find(x=>x.pid===legacy.id);
  assert.equal(l.status,'pending');assert.match(l.reason,/Staršia stavba/);assert.equal(E.projectSubDue(legacy),0);
});
test('delegovanie: vlastná čata podľa zmiešaného plánu; dve stavby nesmú získať tú istú čatu',()=>{
  const {E,S,hire,project,policy}=fixture(),head=hire('stavbyveduci')[0],master=hire('stavmajster')[0],workers=hire('stavprac',3);
  assert.equal(E.saveConstructionCrew('Čata','basic',[head.id,master.id,...workers.map(x=>x.id)]),'');
  const a=project('mixed'),b=project('mixed');
  for(const p of [a,b])for(const ph of p.phases)if(ph.k!=='build')ph.done=ph.qty;
  policy({crewMode:'approval'});E.runManagement();
  const rs=E.managementInfo().requests.filter(r=>r.kind==='crew'&&r.status==='pending');assert.equal(rs.length,2);
  assert.equal(E.managementResolve(rs[0].id,true),'');assert.notEqual(E.managementResolve(rs[1].id,true),'');
  assert.equal(rs[1].status,'obsolete');assert.equal(E.constructionCrews()[0].assignment.pid,rs[0].pid);assert.equal(E.officeDuty('stavbyveduci').length,0);
});
