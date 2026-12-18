import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  const math=Object.create(Math);let seed=123456;
  math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:1500000,items:[['jcb-3cx'],['man-tgs-41']],staff:[['operator',['B','STROJ']],['driver',['B','C1','C']]]},'normalna','career');
  return {E,D,S};
}
test('sandbox: všetky nástroje odmietnu bežnú kariéru bez mutácie',()=>{
  const {E,S}=fixture(),before=JSON.stringify(S);
  for(const fn of [()=>E.sandboxMoney(10000000),E.sandboxUnlock,E.sandboxDeliver,E.sandboxBuild,E.sandboxStock,()=>E.sandboxFault('machine',S.machines[0].id),()=>E.sandboxHire('mechanik',1),E.sandboxOffers])assert.match(fn(),/testovacom režime/);
  assert.equal(JSON.stringify(S),before);
});
test('sandbox: kópia, peniaze, odomknutie, technika, dielňa, suroviny, nábor, porucha a ponuky',()=>{
  const {E,D,S}=fixture(),before=JSON.stringify(S),copy=E.sandboxClone(S);
  E.S=copy;assert.equal(copy.sandbox,true);assert.equal(copy.speed,0);assert.equal(copy.settings.notify.on,false);
  const cash=copy.money;assert.ok(E.sandboxMoney(Infinity));assert.ok(E.sandboxMoney(-5));assert.ok(E.sandboxMoney(1.5));
  assert.equal(E.sandboxMoney(10000000),'');assert.equal(copy.money,cash+10000000);
  assert.equal(E.sandboxUnlock(),'');assert.equal(E.level(),5);assert.equal(copy.company.euLicense,true);
  const dealer=D.DEALERS.find(d=>E.dealerModels(d.id).some(m=>m.id==='man-tgs-41'));
  assert.ok(dealer);assert.equal(E.buy('man-tgs-41',null,'cash',dealer.id),'');
  assert.equal(copy.deliveries.length,1);assert.equal(E.sandboxDeliver(),'');assert.equal(copy.deliveries.length,0);assert.equal(copy.vehicles.at(-1).city,'PO');
  assert.equal(E.buyMaterialFacility('concrete','PO'),'');const f=copy.materials.owned[0];
  assert.equal(E.campusUpgrade('dielna',false),'');assert.equal(E.sandboxBuild(),'');assert.equal(E.cLv('dielna'),1);assert.equal(f.readyAt,copy.t);
  const cap=D.FACILITY_TYPES.concrete.capacity;
  copy.materials.inbound.push({id:f.id,key:'stone32',qty:cap-20,eta:copy.t+100});
  assert.equal(E.sandboxStock(),'');assert.ok(E.siteInfo(f).total<=20+1e-6);assert.ok(E.siteInfo(f).total>0);
  assert.equal(E.sandboxHire('mechanik',2),'');assert.equal(E.officeN('mechanik'),2);
  assert.ok(E.sandboxHire('toString',1));assert.ok(E.sandboxHire('ce',11));
  const m=copy.machines[0];assert.equal(E.sandboxFault('machine',m.id),'');assert.ok(E.componentRows(m).some(r=>r.wear>=110));
  m.status='site';assert.ok(E.sandboxFault('machine',m.id));m.status='idle';
  const n=copy.market.projects.length;assert.equal(E.sandboxOffers(),'');assert.equal(copy.market.projects.length,n+3);
  assert.equal(JSON.stringify(S),before);
  E.S=E.migrate(JSON.parse(JSON.stringify(copy)));assert.equal(E.S.sandbox,true);
  E.S=S;assert.equal(JSON.stringify(S),before);
});
test('sandbox: dokončenie pobočky a doplnenie výroby pri sklade alebo termináli bez receptúry',()=>{
  const {E,S}=fixture();E.S=E.sandboxClone(S);E.sandboxUnlock();E.sandboxMoney(10000000);
  assert.equal(E.openBranch('KE','parkovisko'),'');
  assert.equal(E.branchCampusUpgrade('KE','dielna'),'');
  assert.equal(E.buyMaterialFacility('warehouse','PO'),'');
  assert.equal(E.buyMaterialFacility('concrete','PO'),'');
  assert.equal(E.sandboxBuild(),'');
  assert.equal(E.branchCampusInfo('KE').lv.dielna,1);
  assert.equal(E.sandboxStock(),'');
  const wh=E.industryInfo('PO').facilities.find(f=>f.type==='warehouse');assert.equal(wh.total,0);
  for(let i=0;i<2200;i++)E.step();
  assert.equal(E.simulationStage,null);
  assert.equal(E.S.t,2200);
});
test('sandbox: uzávierka RFQ po akvizícii všetkých konkurentov nezastaví čas ani po načítaní',()=>{
  const {E,S}=fixture();const copy=E.sandboxClone(S);copy.competitors=[];
  const q=copy.market.rfq[0];assert.ok(q);q.deadline=copy.t;
  E.S=E.migrate(JSON.parse(JSON.stringify(copy)));
  assert.equal(E.S.competitors.length,0);
  E.step();
  assert.equal(E.S.t,copy.t+1);
  assert.equal(E.simulationStage,null);
  assert.equal(E.S.competitors.length,0);
  assert.equal(E.S.market.rfq.some(x=>x.id===q.id),false);
  assert.equal(E.S.rfqResults.find(x=>x.id===q.id).winner,'Externý uchádzač');
  for(let i=0;i<1440;i++)E.step();
  assert.equal(E.S.t,copy.t+1441);
});
