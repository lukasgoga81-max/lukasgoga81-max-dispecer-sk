import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'living'},{name:'Living test',hq:'PO',ico:'12345678'},{money:2000000,items:[['man-tgs-41'],['tatra-phoenix']],staff:[['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','career');
  S.market.orders=[];S.market.sites=[];S.market.tenders=[];S.market.rfq=[];S.market.projects=[];S.events=[];S.settings.evPopup=false;S.speed=0;
  const rival=S.competitors[0];S.competitors=[rival];rival.hq='PO';rival.rep=90;
  const view=E.rivalCompany(rival.id);return {E,S,c:rival,l:rival.living,view};
}
const advance=(E,n)=>{for(let i=0;i<n;i++)E.step();};
const at=(E,t)=>{E.S.t=t-1;E.step();};
const offer=(E,base={})=>({id:E.S.nid++,title:'Testovacia paleta',from:'PO',to:'KE',eq:'curtain',w:10,km:E.km('PO','KE'),pay:1400,cls:'tractor',dh:18,exp:E.S.t+120,client:'Test',...base});
test('Living Competition: no immediate claiming; near-expiry real offer assigned, saved trip and invoice settled once',()=>{
  let {E,S,c,l,view}=fixture();assert.equal(S.career.level,1);assert.equal(view.fleet,c.fleet);
  const o=offer(E,{exp:S.t+200}),cash=l.cash,player=S.money;S.market.orders.push(o);
  at(E,60);assert.ok(S.market.orders.some(x=>x.id===o.id));assert.equal(l.cash,cash);
  at(E,120);const u=l.units.find(u=>u.job?.oid===o.id);assert.ok(u);assert.equal(S.market.orders.some(x=>x.id===o.id),false);
  assert.equal(l.cash,cash-u.job.cost);assert.ok(l.cash<cash);assert.equal(S.jobs.length,0);assert.ok(S.money<player+1); // only normal simulation costs, no competitor transfers
  const j={...u.job};assert.ok(E.rivalAcquisitionIssue(c));assert.ok(E.rivalMapState(c.id).some(x=>x.kind==='trip'));
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));c=E.S.competitors[0];l=c.living;
  at(E,Math.ceil(j.arrive/60)*60);assert.equal(l.completed,1);assert.ok(l.invoices.some(x=>x.amount===j.pay));assert.equal(l.units.find(x=>x.id===u.id).city,'KE');
  const before=l.cash,due=j.arrive+7*1440;
  // Skip to next hour and disable fixed charge for this targeted test of exactly-once receipt.
  l.lastDay=Math.floor((due+360+60)/1440);at(E,Math.ceil(due/60)*60);
  assert.equal(l.cash,Math.round((before+j.pay)*100)/100);assert.equal(l.invoices.length,0);assert.equal(l.completed,1);
  const after=l.cash;at(E,Math.ceil(due/60)*60+60);assert.equal(l.cash,after);
});
test('Living Competition: protected reservations and player contracts remain untouched',()=>{
  const {E,S,c,l}=fixture();const o=offer(E,{exp:110}),contract=offer(E,{exp:110,contractId:777}),material=offer(E,{exp:110,materialSiteId:-1}),small=offer(E,{exp:110,small:{won:true}});
  S.market.orders.push(o,contract,material,small);
  S.calendar=[{id:S.nid++,kind:'order',offerId:o.id,status:'running',start:0,end:500,keys:[],resources:[],jobId:99999}];
  // real calendar update may close an orphan running entry: keep reservation in a future planned block.
  S.calendar[0].status='planned';S.calendar[0].start=500;S.calendar[0].end=600;
  at(E,60);
  for(const x of [o,contract,material,small])assert.ok(S.market.orders.some(y=>y.id===x.id),'removed '+x.id);
  assert.equal(l.units.filter(u=>u.job).length,0);
});
test('Living Competition: no free money from construction, real losing tender award with capacity and invoice',()=>{
  const {E,S,c,l}=fixture();
  const p={id:S.nid++,n:'Nástupište test',no:'VO-test',city:'PO',type:'busStop',budget:100000,est:60000,days:2,minRep:0,minMachines:0,bidUntil:1,myBid:95000,deposit:1900,bidScore:{total:60,references:5,reliability:15},rivals:[{cid:c.id,name:c.n,price:85000,score:{total:90,references:12,reliability:24}}]};
  S.market.tenders.push(p);const cash=l.cash;E.step();
  assert.equal(S.tenderResults[0].won,false);assert.equal(S.tenderResults[0].refund,1900);assert.equal(l.projects.length,1);assert.equal(l.cash,cash+8500-62400);assert.equal(l.projects[0].status,'active');
  assert.ok(E.rivalMapState(c.id).some(x=>x.kind==='project'));assert.ok(E.rivalAcquisitionIssue(c));
  const end=l.projects[0].end;l.lastDay=Math.floor((end+360+60)/1440);at(E,Math.ceil(end/60)*60);
  assert.equal(l.projectsDone,1);assert.equal(l.projects[0].status,'done');assert.ok(l.invoices.some(x=>x.amount===76500));assert.equal(S.projects.some(x=>x.id===p.id),false);
});
test('Living Competition: paid investment, driver recruitment, actual depot construction and bankruptcy',()=>{
  const {E,S,c,l}=fixture();l.cash=2000000;l.lastGrowth=-8*1440;l.lastHire=-8*1440;
  const j={start:0,loadAt:40,arrive:500,origin:'PO',from:'PO',to:'KE',title:'Test',pay:1000,cost:300,km:50,oid:777};
  for(const u of l.units)u.job={...j};const n=l.units.length,old=l.investment;
  at(E,60);assert.equal(l.units.length,n+1);assert.ok(l.investment>old);assert.equal(l.units.at(-1).driver,false);
  // A candidate with the required licence is hired from the actual market.
  const type=l.units.at(-1).type,lic=type==='van'?'B':type==='tipper'?'C':'CE';
  const person={id:S.nid++,role:'driver',lic:['B','C1','C','CE']};S.market.cand=[person,...Array.from({length:7},()=>({id:S.nid++,role:'office',lic:[]}))];
  at(E,120);assert.ok(l.units.at(-1).driver);assert.ok(!S.market.cand.some(x=>x.id===person.id));assert.equal(l.hires,1);
  // Mature firm's recorded deliveries justify a paid depot.
  while(l.units.length<12)l.units.push({...l.units.at(-1),id:l.nextUnit++,job:null});
  c.fleet=l.units.length;l.destinations.KE=15;l.lastGrowth=-8*1440;
  const spent=l.investment;at(E,180);assert.equal(l.bases.length,2);assert.equal(l.bases[1].city,'KE');assert.ok(l.bases[1].readyAt>S.t);assert.equal(l.investment-spent,95000);
  // Insolvency is not random: liquidate idle assets, then exit when no obligations remain.
  l.units.forEach(u=>u.job=null);l.invoices=[];l.projects=[];l.cash=-10000000;l.lastDay=0;
  at(E,3*1440);assert.equal(l.status,'bankrupt');assert.equal(c.fleet,0);assert.ok(!E.ranking().some(x=>x.id===c.id));assert.equal(E.rivalMapState(c.id).length,0);
});
test('Living Competition: unavailable frozen competitor is excluded at VO closure, not rerolled',()=>{
  const {E,S,c,l}=fixture();
  const p=E.buildProject('busStop','PO');Object.assign(p,{no:'VO-test-unfunded',budget:100000,est:60000,days:2,minRep:0,minMachines:0,bidUntil:1,myBid:95000,deposit:1900,bidScore:{total:60,references:5,reliability:15},rivals:[{cid:c.id,name:c.n,price:85000,score:{total:98,references:15,reliability:25}}]});
  S.market.tenders.push(p);l.cash=1;
  E.step();assert.equal(S.tenderResults[0].won,true);assert.equal(S.tenderResults[0].refund,1900);assert.equal(l.projects.length,0);assert.ok(S.projects.some(x=>x.id===p.id&&x.status==='active'));
});
test('Living Competition: seven simulated days retain a healthy player market and finite independent balances',()=>{
  const {E}=fixture();
  const S=E.newState({id:'soak'},{name:'Competition soak',hq:'PO',ico:'12345678'},{money:2000000,items:[['man-tgs-41'],['tatra-phoenix']],staff:[['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','career');
  S.settings.evPopup=false;S.events=[];
  advance(E,7*1440);const rivals=E.rivalCompanies();
  assert.equal(rivals.length,7);assert.ok(rivals.reduce((n,x)=>n+x.completed,0)>10);
  assert.ok(rivals.every(x=>Number.isFinite(x.cash)&&Number.isFinite(x.profit)&&x.fleet<=80));
  assert.ok(S.market.orders.filter(x=>!x.contractId&&!x.projectId&&x.exp>S.t).length>=100);
  const jobs=rivals.flatMap(x=>x.units.filter(u=>u.job).map(u=>u.job.oid));
  assert.equal(new Set(jobs).size,jobs.length);
  assert.ok(jobs.every(id=>!S.market.orders.some(o=>o.id===id)));
});
