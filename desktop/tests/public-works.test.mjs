import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){let seed=12345678;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const x=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});for(const n of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+n+'.js',import.meta.url),'utf8'),x);
  const {ENGINE:E,DATA:D,GEO:G}=x.window,S=E.newState({id:'public'},{name:'Test',hq:'PO',ico:'12345678'},D.START_PACKS[2],'normalna','free');S.money=1000000;return {E,S,D,G};}
function project(E,S,type='obchvat'){const p=E.buildProject(type,'PO',{legacy:true});Object.assign(p,{status:'active',price:Math.ceil(p.est*1.35),client:'Test',no:'VO-test',accepted:S.t,deadline:S.t+180*1440,billed:0});p.roadPlan=E.planInfrastructure(p);S.projects.push(p);return p;}
function step(E,n){for(let i=0;i<n;i++)E.step();}
function reload(E,S){E.S=E.migrate(JSON.parse(JSON.stringify(S)));return E.S;}
function complete(E,S,p){const ph=p.phases.at(-1);for(const q of p.phases.slice(0,-1))q.done=q.qty;ph.done=0;assert.equal(E.subcontract(p.id,ph.i),'');ph.subContract.workLeft=1;S.t=60;step(E,2);assert.equal(p.status,'done');}
test('fakturácia podľa vykonaných prác, žiadna platba pri vystavení, splatnosť, migrácia a účtovanie iba raz',()=>{
 const {E,S}=fixture(),p=project(E,S),cash=S.money;
 assert.equal(E.publicProjectFinance(p).available,0);assert.notEqual(E.billPublicProject(p.id,1),'');
 p.phases[0].done=p.phases[0].qty/2;const max=E.publicProjectFinance(p).available;assert.ok(max>0);
 assert.notEqual(E.billPublicProject(p.id,max+1),'');assert.equal(E.billPublicProject(p.id,max),'');assert.equal(S.money,cash);assert.equal(p.billed,max);assert.equal(E.publicProjectFinance(p).available,0);
 const inv=S.recv.find(x=>x.projectId===p.id);assert.equal(inv.terms,undefined);assert.equal(inv.due-inv.issued,30*1440);assert.equal(E.publicProjectFinance(p).open,max);
 const next=reload(E,S),p2=E.P_(p.id),i=next.recv.find(x=>x.id===inv.id);i.payAt=next.t+60;step(E,60);assert.equal(i.status,'paid');assert.equal(E.publicProjectFinance(p2).cash,max);assert.equal(E.projectEconomy(p2).cash,max);
 const count=next.ledger.filter(x=>x.cat==='trzby-projekty'&&x.txt?.includes(i.no)).length;step(E,60);assert.equal(next.ledger.filter(x=>x.cat==='trzby-projekty'&&x.txt?.includes(i.no)).length,count);
});
test('dodatok sa schvaľuje až po dni, zmení cenu a termín a pridá reálne práce; limit, duplicita a uloženie',()=>{
 const {E,S}=fixture(),p=project(E,S),base=p.price,deadline=p.deadline,len=p.phases.length;
 assert.notEqual(E.requestPublicAmendment(p.id,'extra',30,'Naviac práce v podloží'),'');
 const q=E.publicAmendmentQuote(p,'extra',1);assert.equal(q.error,'');assert.equal(E.requestPublicAmendment(p.id,'extra',1,'Naviac práce v podloží'),'');assert.equal(p.price,base);assert.notEqual(E.requestPublicAmendment(p.id,'delay',1,'Posun termínu'),'');
 const next=reload(E,S),p2=E.P_(p.id);next.t=p2.publicContract.amendments[0].decision-1;step(E,1);
 assert.equal(p2.price,base+q.amount);assert.equal(p2.deadline,deadline+1440);assert.equal(p2.phases.length,len+1);assert.equal(p2.phases.at(-1).subPrice,q.cost);assert.equal(p2.phases.at(-1).done,0);assert.equal(p2.publicContract.amendments[0].status,'approved');
});
test('záverečné vyúčtovanie nestratí zádržné, platí subdodávateľa pri dokončení a otvára cestu; nový graf zostane aj po uložení',()=>{
 const {E,S}=fixture(),p=project(E,S),plan=p.roadPlan;assert.ok(plan.newEdge);const before=E.route('PO','SB');
 p.phases[0].done=p.phases[0].qty;const amt=E.publicProjectFinance(p).available;assert.equal(E.billPublicProject(p.id,amt),'');
 complete(E,S,p);assert.equal(p.billed,p.price);assert.equal(S.recv.filter(x=>x.projectId===p.id).reduce((n,x)=>n+x.amt,0),p.price);assert.ok(S.ledger.some(x=>x.cat==='subdodavky'));assert.equal(E.infrastructureList().length,1);const after=E.route('PO','SB');
 assert.ok(after.len<before.len);assert.ok(after.improved.length>0);assert.ok(after.boost>1);
 const next=reload(E,S);assert.equal(E.infrastructureList().length,1);assert.equal(E.route('PO','SB').len,after.len);assert.equal(E.P_(p.id).status,'done');
 E.newState({id:'other'},{name:'Iná',hq:'PO',ico:'12345678'}, {money:100000,items:[],staff:[]},'normalna','free');assert.equal(E.infrastructureList().length,0);assert.equal(E.route('PO','SB').len,before.len);
});
test('rekonštrukcia a nové typy majú platné napojenie; zrušená stavba neotvorí žiadnu cestu',()=>{
 const {E,S,G}=fixture();for(const kind of ['cesta3','most','novyMost','obchvat','dialnica','tunel']){const p=project(E,S,kind),r=p.roadPlan;assert.ok(r.pts.length>=2&&r.len>0);if(['novyMost','tunel','dialnica','obchvat'].includes(kind))assert.ok(r.newEdge);if(kind==='novyMost')assert.ok(r.len<=4);if(kind==='tunel')assert.ok(r.len<=9);assert.equal(E.cancelProject(p.id),'');}
 assert.equal(E.infrastructureList().length,0);
});
test('zdroj v zmluvnej flotile alebo rezervovaný na stavbe sa nezobrazuje',()=>{
 const {E,S}=fixture(),v=S.vehicles.find(v=>v.cat==='tipper');assert.ok(v);v.status='job';assert.equal(E.projectVehicleAvailable(v),true);
 S.contracts.push({id:9000,dedicated:true,status:'active',slots:[{vid:v.id,drivers:[]}]});assert.equal(E.projectVehicleAvailable(v),false);S.contracts=[];v.proj=99;assert.equal(E.projectVehicleAvailable(v),false);v.proj=null;assert.equal(E.projectVehicleAvailable(v),true);
});

test('Rozvoj východu: migrácia, podanie ponuky, zábezpeka a výstavba konkurencie',()=>{
 const {E,S}=fixture();delete S.east;
 let s=reload(E,S);
 assert.equal(s.east.offers.length,7);
 assert.equal(E.eastBoard().length,18);
 assert.equal(s.market.tenders.length,12);
 const p=s.east.offers.find(x=>x.eastId==='sbRoad');
 s.rep=98;p.bidUntil=s.t+2;
 assert.equal(E.bid(p.id,p.budget),'');
 p.rivals=[{name:'Firma',price:p.budget*.85,score:{total:100,references:15,reliability:25}}];
 s=reload(E,s);step(E,4);
 assert.equal(s.tenderResults[0].won,false);
 assert.equal(s.tenderResults[0].refund,p.deposit);
 assert.ok(!s.east.offers.some(x=>x.eastId==='sb'));
 s.east.rivals.sbRoad.end=s.t+1;step(E,3);
 assert.ok(s.east.offers.some(x=>x.eastId==='sb'));
 assert.equal(s.ledger.filter(x=>x.cat==='zabezpeka').length,2);
});
test('Rozvoj východu: postupné otvorenie oboch koridorov, skladov, automobilky a dodávok',()=>{
 const {E,S}=fixture();S.money=50000000;S.rep=100;
 const row=id=>E.eastBoard().find(x=>x.id===id);
 const before=E.route('PO','SK').len;
 for(const id of ['d1mi','d1so','d1ua','mi','ke','r4sk','r4pl','skWater','sk','sbRoad','heRoad','spRoad','mlRoad','sb','he','sp','ml','parts']){
   const p=row(id).offer;
   assert.ok(p,id);assert.ok(p.budget>0&&Number.isFinite(p.est));
   assert.ok(p.phases.every(ph=>ph.qty>0));
   if(id==='d1ua')assert.ok(!row('mi').offer);
   if(id==='r4pl')assert.ok(!row('sk').offer);
   S.east.offers=S.east.offers.filter(o=>o!==p);
   Object.assign(p,{status:'active',price:p.budget,accepted:S.t,deadline:S.t+200*1440});
   p.roadPlan=E.planInfrastructure(p);S.projects.push(p);
   assert.ok(!row(id).built);
   complete(E,S,p);assert.ok(row(id).built);
   if(p.type==='dialnica')assert.ok(p.roadPlan.newEdge);
 }
 assert.equal(S.east.offers.length,0);
 assert.ok(E.route('PO','SK').len<before);
 assert.ok(E.route('KE','SO').byCls[2]>50);
 assert.ok(S.market.orders.some(o=>o.eastId==='ke'&&o.cargo==='auto'&&o.to==='KE'));
 assert.ok(S.market.orders.some(o=>o.eastId==='parts'&&o.from==='HE'&&o.to==='KE'));
 const s=reload(E,S);assert.equal(s.east.offers.length,0);
 assert.equal(E.eastBoard().filter(x=>x.built).length,18);
 assert.equal(E.infrastructureList().filter(x=>x.kind==='dialnica').length,5);
 assert.equal(new Set(s.market.orders.filter(x=>x.eastId).map(x=>x.eastId)).size,8);
});
