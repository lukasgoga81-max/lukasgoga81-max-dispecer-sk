import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:1500000,items:[['jcb-3cx'],['man-tgs-41'],['tatra-phoenix']],staff:[['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','free');
  const p=E.buildProject('plocha','PO');p.status='active';p.price=100000;p.client='Test';S.projects.push(p);
  S.t=59;return {E,S,p,ph:p.phases[2]};
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
const stock=(E,f,k)=>E.siteInfo(f).products.find(x=>x.key===k);
test('katalóg, napojenie na cestnú sieť a rezervácie dvoch sklápačov pri spoločnej váhe',()=>{
  let {E,S,p,ph}=fixture();
  const sites=E.materialSites();assert.equal(sites.length,45);assert.equal(new Set(sites.map(f=>f.id)).size,45);assert.equal(sites.filter(f=>f.type==="concrete").length,12);
  for(const f of sites){assert.ok(E.CITY[f.city]);close(E.km(f.node,f.city),f.local);close(E.km(f.city,f.node),f.local);}
  assert.ok(ph.sourceId);ph.qty=2;ph.w=10;assert.equal(E.setProjectSupplier(p.id,2,-105,'stone32'),'');
  const f=E.materialSite(-105),before=stock(E,f,'stone32').stock,price=stock(E,f,'stone32').price;
  for(const v of S.vehicles)assert.equal(E.materialRun(p.id,2,v.id,v.drv),'');
  close(stock(E,f,'stone32').stock,before);close(stock(E,f,'stone32').available,before-20);assert.notEqual(E.setProjectSupplier(p.id,2,-101,'stone32'),'');
  for(let i=0;i<100&&E.siteInfo(f).queue<2;i++)E.step();
  assert.equal(E.siteInfo(f).queue,2);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(p.id);ph=p.phases[2];
  const loaded=[];
  for(let i=0;i<300&&ph.done<2;i++){
    const n=S.ledger.filter(x=>x.cat==='materialy'&&x.txt.includes('Nákup')).length;
    E.step();if(S.ledger.filter(x=>x.cat==='materialy'&&x.txt.includes('Nákup')).length>n)loaded.push(S.t);
  }
  assert.equal(ph.done,2);assert.equal(loaded.length,2);assert.ok(loaded[1]-loaded[0]>=12);
  close(stock(E,f,'stone32').stock,before-20);close(stock(E,f,'stone32').available,before-20);
  close(S.ledger.filter(x=>x.cat==='materialy'&&x.txt.includes('Nákup')).reduce((n,x)=>n-x.amt,0),20*price);
});
test('subdodávka rezervuje zásobu a platí sa až po ukončení projektu',()=>{
  const {E,S,p,ph}=fixture();ph.qty=2;ph.w=10;assert.equal(E.setProjectSupplier(p.id,2,-105,'stone32'),'');
  const f=E.materialSite(-105),before=stock(E,f,'stone32').stock,price=E.subcontractQuote(ph);
  assert.equal(E.subcontract(p.id,2),'');close(stock(E,f,'stone32').available,before-20);
  // Living Economy may trade unreserved external stock at the daily clearing. The contracted 20 t must survive until consumed.
  let prior;for(let i=0;i<4000&&ph.done<ph.qty;i++){prior=stock(E,f,'stone32').stock;assert.ok(prior>=20);E.step();}
  assert.equal(ph.done,ph.qty);assert.equal(p.status,'active');close(stock(E,f,'stone32').stock,prior-20);
  assert.ok(S.materials.entries.some(x=>x.id===f.id&&x.txt.includes('Výdaj subdodávke')&&x.tonnes===20));
  assert.equal(S.ledger.filter(x=>x.cat==='subdodavky').length,0);close(E.projectSubDue(p),price);
  assert.equal(E.cancelProject(p.id),'');close(p.subPaid,price);
});
test('vlastné úložisko rešpektuje kapacitu, bilanciu a umožní odvoz po uvoľnení kapacity',()=>{
  const {E,S,p}=fixture(),[dig,haul,...rest]=p.phases;dig.qty=haul.qty=30.5;rest.forEach(ph=>ph.done=ph.qty);
  assert.equal(E.buyMaterialFacility('soil','PO'),'');const f=S.materials.owned[0],a=S.materials.sites[f.id],cap=E.siteInfo(f).capacity;
  a.stock.soil=cap-5;assert.equal(E.setProjectDestination(p.id,f.id),'');
  const m=S.machines[0];assert.equal(E.ownDig(p.id,0,{mid:m.id,opId:m.op,transport:{method:'external'}}),'');
  assert.equal(E.ownHaul(p.id,1,S.vehicles.map(v=>({vid:v.id,did:v.drv}))), '');
  for(let i=0;i<700;i++){E.step();assert.ok(E.siteInfo(f).total<=cap+1e-6);}
  assert.equal(p.status,'active');assert.ok(haul.done>0);assert.ok(haul.done<haul.qty);
  assert.equal(E.sellMaterial(f.id,'soil',100),'');
  for(let i=0;i<2000&&p.status==='active';i++){E.step();assert.ok(E.siteInfo(f).total<=cap+1e-6);}
  assert.equal(p.status,'done');close(a.received,30.5*1.65);close(haul.haulStats.disposal,a.received*1.2);
});
test('výroba, predaj a recyklácia v samostatných vlastných areáloch',()=>{
  const {E,S}=fixture();assert.equal(E.buyMaterialFacility('quarry','PO','stone32'),'');assert.equal(E.buyMaterialFacility('recycle','PO'),'');
  const [q,r]=S.materials.owned;
  assert.equal(E.plantMode(q.id,'external'),'');assert.equal(E.plantMode(r.id,'external'),'');
  assert.equal(E.buyRubble(r.id,100),'');E.step();
  close(stock(E,q,'stone32').stock,36);close(E.siteInfo(r).raw,65);close(stock(E,r,'recycled').stock,31.5);close(E.siteInfo(r).waste,3.5);
  assert.equal(E.sellMaterial(q.id,'stone32',20),'');close(stock(E,q,'stone32').stock,16);
  assert.equal(E.setMaterialFacility(q.id,'producing',false),'');for(let i=0;i<60;i++)E.step();close(stock(E,q,'stone32').stock,16);
  assert.ok(E.siteInfo(r).processed>35);assert.ok(S.materials.entries.length>4);
  const old=E.buildProject('plocha','PO',{legacy:true});old.status='active';const orig=old.phases[2].from;S.projects.push(old);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.P_(old.id).phases[2].from,orig);assert.equal(E.P_(old.id).phases[2].sourceId,undefined);
});

test('areály pobočiek: investícia, rámcový kontrakt, cenové vyjednávanie a rezervovaná dodávka',()=>{
  let {E,S}=fixture();
  assert.notEqual(E.buyMaterialFacility('concrete','KE'),'');
  assert.equal(E.openBranch('KE','pobocka'),'');
  const branch=S.company.branches[0],cash=S.money;
  assert.equal(E.buyMaterialFacility('concrete','KE'),'');
  const f=S.materials.owned[0];
  assert.equal(cash-S.money,185000);
  assert.notEqual(E.buyMaterialFacility('concrete','KE'),'');
  assert.notEqual(E.closeBranch(branch.id),'');
  assert.ok(E.industryCampuses().includes('KE'));
  assert.equal(E.industryInfo('PO').facilities.length,0);
  assert.equal(E.industryInfo('KE').facilities[0].status,'Vo výstavbe');
  assert.notEqual(E.setMaterialFacility(f.id,'producing',true),'');
  const q=E.industryQuote('KE',-103,'stone32',1000,90,null);
  assert.ok(q.min<q.list);assert.notEqual(E.industrySign('KE',-103,'stone32',1000,90,q.min-.01),'');
  const before=S.money;
  assert.equal(E.industrySign('KE',-103,'stone32',1000,90,q.min),'');
  assert.equal(before,S.money);
  assert.notEqual(E.industrySign('KE',-103,'stone32',1000,90,q.min),'');
  assert.equal(E.industryContracts('PO').length,0);
  assert.notEqual(E.industryOrder(f.id,'stone32',-103,100),'');
  S.t=f.readyAt+1;f.weekend=true;
  const supplier=E.materialSite(-103),stock0=stock(E,supplier,'stone32').available;
  const order=E.industryOrderQuote(f.id,'stone32',-103,100);
  assert.equal(order.error,'');assert.equal(order.material,100*q.min);
  const oldCash=S.money;assert.equal(E.industryOrder(f.id,'stone32',-103,100),'');
  close(S.money,oldCash-order.total);
  close(stock(E,supplier,'stone32').available,stock0-100);
  assert.equal(E.industryContracts('KE')[0].remaining,900);
  assert.equal(E.industryInfo('KE').facilities[0].stock.stone32??0,0);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  assert.equal(E.industryInfo('KE').facilities[0].incoming.length,1);
  while(S.t<order.eta)E.step();
  assert.equal(E.industryInfo('KE').facilities[0].incoming.length,0);
  assert.equal(E.industryInfo('KE').facilities[0].stock.stone32,100);
  const amount=S.money;assert.notEqual(E.industryOrder(f.id,'stone32',-103,501),'');assert.equal(S.money,amount);
  assert.equal(E.industryCancel(E.industryContracts('KE')[0].id),'');
  assert.equal(E.industryOrderQuote(f.id,'stone32',-103,100).src.price,q.list);
});
test('výroba: spoločná materiálová bilancia, personál, servis, interná dodávka a zdroj prefabrikátov',()=>{
  const {E,S}=fixture();
  assert.equal(E.buyMaterialFacility('concrete','PO'),'');
  assert.equal(E.buyMaterialFacility('precast','PO'),'');
  assert.equal(E.buyMaterialFacility('asphalt','PO'),'');
  const [mix,pre,asp]=S.materials.owned;
  for(const f of [mix,pre,asp])assert.equal(E.plantMode(f.id,'external'),'');
  const a=S.materials.sites[mix.id],b=S.materials.sites[pre.id],c=S.materials.sites[asp.id];
  assert.equal(E.advertise('vyrobar'),'');const people=S.market.cand.filter(x=>x.job==='vyrobar');
  for(const p of people)assert.equal(E.hire(p.id),'');
  assert.equal(E.industryAssign(mix.id,people[0].id),'');
  assert.notEqual(E.industryAssign(pre.id,people[0].id),'');
  assert.equal(E.industryAssign(pre.id,people[1].id),'');
  assert.equal(E.industryAssign(asp.id,people[2].id),'');
  assert.notEqual(E.fire(people[0].id),'');
  S.t=17*1440+59;mix.weekend=pre.weekend=asp.weekend=true;
  for(const f of [mix,pre,asp])assert.equal(E.setMaterialFacility(f.id,'producing',true),'');
  Object.assign(a.stock,{stone32:100,sand:100,cement:100,water:100});
  Object.assign(c.stock,{stone32:100,sand:100,bitumen:100});
  E.step();
  assert.equal(a.stock.readymix,32);close(a.stock.stone32,100-32*.55);
  assert.equal(c.stock.asphalt,45);close(c.stock.bitumen,100-45*.06);
  assert.equal(b.stock.precast,0);
  const cash=S.money;
  assert.equal(E.industryOrder(pre.id,'readymix',mix.id,20),'');
  assert.equal(S.money,cash);assert.equal(a.stock.readymix,12);assert.equal(b.stock.readymix,20);
  b.stock.rebar=100;for(let i=0;i<60;i++)E.step();
  assert.equal(b.stock.precast,12);close(b.stock.readymix,20-12*.96);
  const project=E.buildProject('mur','PO');project.status='active';S.projects.push(project);
  const phase=project.phases.find(x=>x.mat==='concrete');
  assert.ok(E.sourceOptions(project,phase).some(x=>x.id===pre.id&&x.grade==='precast'));
  assert.equal(E.setProjectSupplier(project.id,phase.i,pre.id,'precast'),'');
  assert.equal(E.sellMaterial(pre.id,'precast',5),'');assert.equal(b.stock.precast,7);
  const old= a.stock.readymix;assert.equal(E.industryRepair(mix.id),'');
  assert.equal(E.industryStatus(mix),'V servise');
  for(let i=0;i<60;i++)E.step();assert.equal(a.stock.readymix,old);
  assert.equal(E.industryAssign(mix.id,null),'');assert.equal(E.fire(people[0].id),'');
});

test('vlastné zásobovanie: rezervácia vozidla, kontraktu a skladu; jedna vykládka po obnove hry',()=>{
  let {E,S}=fixture();assert.equal(E.buyMaterialFacility('concrete','PO'),'');
  const id=S.materials.owned[0].id,f=E.materialSite(id);S.t=f.readyAt+59;
  while(!E.siteInfo(E.materialSite(-105)).open)S.t+=60;
  const v=S.vehicles[0],sid=-105,key='stone32',n=18;
  const q=E.industryQuote('PO',sid,key,1000,90,null);assert.equal(E.industrySign('PO',sid,key,1000,90,q.min),'');
  assert.equal(E.saveCalendar({kind:'block',resource:'v:'+v.id,start:S.t+5,end:S.t+300,note:'Servis'}),'');
  assert.match(E.industryOrder(id,key,sid,n,'own',v.id,v.drv),/Rezervované/);
  assert.equal(E.cancelCalendar(E.calendarPlans()[0].id),'');
  const before=stock(E,E.materialSite(sid),key).stock,cash=S.money,recv=S.recv.length;
  assert.equal(E.industryOrder(id,key,sid,n,'own',v.id,v.drv),'');
  assert.equal(v.status,'job');assert.equal(S.jobs[0].kind,'industry');assert.equal(E.P(v.drv).busy,'job:'+S.jobs[0].id);
  close(S.money,cash-n*q.min);close(stock(E,E.materialSite(sid),key).stock,before);close(stock(E,E.materialSite(sid),key).available,before-n);
  assert.equal(E.industryContracts('PO')[0].remaining,1000-n);
  assert.notEqual(E.industryOrder(id,key,sid,n,'own',v.id,v.drv),'');
  assert.equal(E.industryInfo('PO').facilities[0].incoming.length,1);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  for(let i=0;i<1000&&S.jobs.some(j=>j.kind==='industry');i++)E.step();
  assert.equal(S.jobs.filter(j=>j.kind==='industry').length,0);
  assert.equal(E.industryInfo('PO').facilities[0].incoming.length,0);
  close(S.materials.sites[id].stock.stone32,n);close(stock(E,E.materialSite(sid),key).stock,before-n);
  assert.equal(S.recv.length,recv);assert.equal(E.V(v.id).status,'idle');assert.equal(E.P(v.drv).busy,null);
  assert.ok(E.V(v.id).odo>v.odo);
});

test('vlastná prevádzka mimo mesta: presun nie je okamžitý a predaj s dopravou zarába až po vykládke',()=>{
  const {E,S}=fixture();assert.equal(E.buyMaterialFacility('concrete','PO'),'');assert.equal(E.buyMaterialFacility('quarry','KE'),'');
  const [f,q]=S.materials.owned;S.t=f.readyAt+59;
  while(!E.siteInfo(q).open)S.t+=60;
  q.producing=false;S.materials.sites[q.id].stock.stone32=200;
  assert.ok(E.industrySources(f.id,'stone32').some(x=>x.id===q.id));
  const v=S.vehicles[0],cash=S.money;
  assert.equal(E.industryOrder(f.id,'stone32',q.id,18,'own',v.id,v.drv),'');
  assert.equal(S.money,cash);assert.equal(S.materials.sites[f.id].stock.stone32||0,0);
  for(let i=0;i<1000&&S.jobs.length;i++)E.step();
  assert.equal(S.materials.sites[f.id].stock.stone32,18);
  const old=S.materials.sites[q.id].income,quote=E.industrySaleQuote(q.id,'stone32','PO',15,v.id,v.drv);
  assert.equal(quote.error,'');assert.equal(E.industrySale(q.id,'stone32','PO',15,v.id,v.drv),'');
  assert.equal(S.materials.sites[q.id].income,old);
  for(let i=0;i<1000&&S.jobs.length;i++)E.step();
  close(S.materials.sites[q.id].income,old+quote.revenue);close(S.materials.sites[q.id].stock.stone32,167);
  assert.equal(S.ledger.filter(x=>x.txt.includes('Predaj s vlastnou dopravou')).length,1);
});

test('automatické zásobovanie vyžaduje dispečera, nezdvojuje zásobu na ceste ani nepoužije nesprávny typ',()=>{
  const {E,S}=fixture();assert.equal(E.buyMaterialFacility('concrete','PO'),'');
  const f=S.materials.owned[0];S.t=f.readyAt+59;while(!E.siteInfo(E.materialSite(-105)).open)S.t+=60;f.producing=true;
  assert.equal(E.industryRule(f.id,'stone32',-105,10,19,'own'),'');
  assert.equal(E.industryRule(f.id,'cement',-131,10,10,'own'),'');
  for(let i=0;i<30;i++)E.step();assert.equal(S.jobs.length,0);
  assert.equal(E.advertise('zasobovac'),'');const p=S.market.cand.find(x=>x.job==='zasobovac');assert.ok(p);assert.equal(E.hire(p.id),'');
  for(let i=0;i<30;i++)E.step();assert.equal(S.jobs.filter(j=>j.kind==='industry').length,1);
  assert.equal(E.industryTransportOptions(f.id,'cement',-131,10).length,0);
  for(let i=0;i<800&&S.jobs.length;i++)E.step();
  assert.equal(S.materials.sites[f.id].stock.stone32,19);assert.equal(S.materials.sites[f.id].stock.cement||0,0);
  assert.equal(E.industryRule(f.id,'stone32',-105,10,19,'off'),'');
  assert.equal(E.industryRules(f.id).length,1);
});

test('0.81: sklad pobočky automaticky rešpektuje zmluvu, rozpočet, čas dodania a migráciu',()=>{
  let {E,S}=fixture();assert.equal(E.openBranch('KE','parkovisko'),'');
  assert.equal(E.buyMaterialFacility('warehouse','KE'),'');
  const f=S.materials.owned[0],fid=f.id,sid=-105;
  S.t=f.readyAt+59;while(!E.siteInfo(f).open)S.t+=60;
  assert.equal(E.industryRule(fid,'stone32',sid,40,20,'external',{limit:1,contractOnly:true}),'');
  const tick=()=>{for(let i=0;i<15;i++)E.step();};
  tick();assert.match(E.industryRules(fid)[0].status,/zásobovača/);
  assert.equal(E.advertise('zasobovac'),'');assert.equal(E.hire(S.market.cand.find(x=>x.job==='zasobovac').id),'');
  tick();assert.match(E.industryRules(fid)[0].status,/zmluva/);assert.equal(S.materials.inbound.length,0);
  const c=E.industryQuote('KE',sid,'stone32',100,90);assert.equal(c.error,'');
  assert.equal(E.industrySign('KE',sid,'stone32',100,90,c.min),'');
  tick();assert.match(E.industryRules(fid)[0].status,/prekračuje limit/);assert.equal(S.materials.inbound.length,0);
  const q=E.industryOrderQuote(fid,'stone32',sid,20,'external');
  assert.equal(q.error,'');assert.equal(E.industryRule(fid,'stone32',sid,40,20,'external',{limit:q.total,contractOnly:true}),'');
  tick();assert.equal(S.materials.inbound.length,1);assert.equal(E.industryRules(fid)[0].last.cost,q.total);
  assert.equal(E.industryContracts('KE')[0].remaining,80);
  const eta=S.materials.inbound[0].eta;tick();assert.equal(S.materials.inbound.length,1);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  assert.equal(E.industryRules(fid)[0].contractOnly,true);assert.equal(E.industryRules(fid)[0].limit,q.total);
  assert.equal(E.industryRule(fid,'stone32',sid,40,20,'off'),'');
  S.t=eta-1;E.step();assert.equal(S.materials.inbound.length,0);assert.equal(S.materials.sites[fid].stock.stone32,20);
  assert.equal(E.industryContracts('KE')[0].remaining,80);
});

test('0.81: vnútroareálový presun využije rozšírený sklad a neúčtuje dopravu',()=>{
  const {E,S}=fixture();assert.equal(E.buyMaterialFacility('warehouse','PO'),'');assert.equal(E.buyMaterialFacility('quarry','PO','stone32'),'');
  const [wh,quarry]=S.materials.owned;wh.readyAt=0;S.t=359;while(!E.siteInfo(wh).open)S.t+=60;
  assert.equal(E.campusUpgrade('sklad',false),'');S.t=E.campus().build.find(x=>x.k==='sklad').end-1;E.step();
  while(!E.siteInfo(wh).open)S.t+=60;
  const capacity=E.siteInfo(wh).capacity;assert.ok(capacity>1800);
  S.materials.sites[wh.id].stock.sand=capacity-10;S.materials.sites[quarry.id].stock.stone32=100;quarry.producing=false;
  assert.equal(E.advertise('zasobovac'),'');assert.equal(E.hire(S.market.cand.find(x=>x.job==='zasobovac').id),'');
  assert.equal(E.industryRule(wh.id,'stone32',quarry.id,capacity,20,'own',{limit:1,contractOnly:true}),'');
  for(let i=0;i<15;i++)E.step();
  assert.equal(S.materials.sites[wh.id].stock.stone32,10);assert.equal(S.materials.sites[quarry.id].stock.stone32,90);
  assert.equal(S.materials.inbound.length,0);assert.equal(E.industryRules(wh.id)[0].last.cost,0);assert.equal(E.industryRules(wh.id)[0].last.mode,'internal');
  for(let i=0;i<15;i++)E.step();assert.match(E.industryRules(wh.id)[0].status,/kapacitu/);
});

test('0.81: limit vlastnej dopravy zahŕňa celý odhad, zákaz neplatí dvakrát a nevytvorí externú objednávku',()=>{
  const {E,S}=fixture();assert.equal(E.buyMaterialFacility('warehouse','PO'),'');
  const f=S.materials.owned[0],sid=-105;f.readyAt=0;S.t=59;while(!E.siteInfo(f).open)S.t+=60;
  assert.equal(E.advertise('zasobovac'),'');assert.equal(E.hire(S.market.cand.find(x=>x.job==='zasobovac').id),'');
  const q=E.industryTransportOptions(f.id,'stone32',sid,19).find(x=>!x.error);assert.ok(q);
  const quote=E.industryOrderQuote(f.id,'stone32',sid,19,'own',q.vid,q.did);assert.equal(quote.error,'');
  assert.equal(E.industryRule(f.id,'stone32',sid,40,19,'own',{limit:quote.material}),'');
  for(let i=0;i<15;i++)E.step();assert.equal(S.materials.inbound.length,0);assert.match(E.industryRules(f.id)[0].status,/limit/);
  assert.notEqual(E.industryRule(f.id,'stone32',sid,40,19,'own',{limit:-1}),'');
  assert.equal(E.industryRule(f.id,'stone32',sid,40,19,'own',{limit:100000}),'');
  for(let i=0;i<30;i++)E.step();const list=S.materials.inbound;
  assert.equal(list.length,1);assert.ok(list[0].jobId&&list[0].auto);assert.equal(S.jobs.filter(j=>j.kind==='industry').length,1);
  assert.equal(E.industryRules(f.id)[0].last.mode,'own');
});

test('source change after dispatch: reassign empty vehicles without duplicate loads or destroying loaded stock',()=>{
  let {E,S,p,ph}=fixture();ph.qty=3;ph.w=10;assert.equal(E.setProjectSupplier(p.id,2,-105,'stone32'),'');
  const f=E.materialSite(-105),next=E.materialSite(-101),v1=S.vehicles[0],v2=S.vehicles[1];
  assert.equal(E.materialRun(p.id,2,v1.id,v1.drv),'');assert.equal(E.materialRun(p.id,2,v2.id,v2.drv),'');
  // Wait until one truck is loaded and the second is waiting at the gate.
  for(let i=0;i<200&&!S.jobs.some(j=>j.order?.projectId===p.id&&j.order.materialLoaded);i++)E.step();
  const loaded=S.jobs.find(j=>j.order?.projectId===p.id&&j.order.materialLoaded),empty=S.jobs.find(j=>j.order?.projectId===p.id&&!j.order.materialLoaded);
  assert.ok(loaded&&empty);const oldStock=stock(E,f,'stone32').stock,oldAvail=stock(E,f,'stone32').available,newAvail=stock(E,next,'stone32').available;
  const quote=E.projectSupplierChangeQuote(p.id,2,next.id,'stone32',true);assert.equal(quote.error,'');assert.equal(quote.loaded,1);assert.equal(quote.redirected,1);
  assert.equal(E.setProjectSupplier(p.id,2,next.id,'stone32',{allowActive:true,redirect:true}),'');
  assert.equal(ph.sourceId,next.id);assert.equal(ph.transit,2);assert.equal(loaded.order.materialSiteId,f.id);assert.equal(empty.order.materialSiteId,next.id);
  close(stock(E,f,'stone32').available,oldAvail+10);close(stock(E,next,'stone32').available,newAvail-10);close(stock(E,f,'stone32').stock,oldStock);
  assert.ok(!S.materials.sites[f.id].queue.some(x=>x.token==='job:'+empty.id));
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;p=E.P_(p.id);ph=p.phases[2];
  for(let i=0;i<1000&&ph.done<2;i++)E.step();assert.equal(ph.done,2);assert.equal(ph.transit,0);
  assert.equal(S.ledger.filter(x=>x.cat==='materialy'&&x.txt.includes('Nákup')&&x.txt.includes(f.name)).length,1);
  assert.equal(S.ledger.filter(x=>x.cat==='materialy'&&x.txt.includes('Nákup')&&x.txt.includes(next.name)).length,1);
});
test('source change while driving retains actual movement and safely releases old reservation; no phantom loading',()=>{
  const {E,S,p,ph}=fixture();ph.qty=2;ph.w=10;assert.equal(E.setProjectSupplier(p.id,2,-105,'stone32'),'');
  const v=S.vehicles[0];assert.equal(E.materialRun(p.id,2,v.id,v.drv),'');E.step();
  const j=S.jobs.find(j=>j.vid===v.id),step=j.steps[j.si],position=E.jobPos(j),old=E.materialSite(-105),next=E.materialSite(-101);
  assert.equal(step.k,'drive');assert.ok(step.done>0);const distance=step.done,odo=v.odo;
  assert.equal(E.setProjectSupplier(p.id,2,next.id,'stone32',{allowActive:true,redirect:true}),'');
  assert.equal(j.steps[j.si],step);close(step.done,distance);close(v.odo,odo);assert.deepEqual(E.jobPos(j),position);
  assert.equal(j.order.materialSiteId,next.id);close(stock(E,old,'stone32').available,stock(E,old,'stone32').stock);
  for(let i=0;i<5000&&ph.done<1;i++)E.step();assert.equal(ph.done,1,JSON.stringify({t:S.t,label:E.jobLabel(j),steps:j.steps.map(x=>[x.k,x.from,x.to,x.done,x.left]),si:j.si,pause:j.pause}));assert.equal(ph.transit,0);
  assert.equal(S.ledger.filter(x=>x.cat==='materialy'&&x.txt.includes('Nákup')&&x.txt.includes(old.name)).length,0);
  assert.equal(S.ledger.filter(x=>x.cat==='materialy'&&x.txt.includes('Nákup')&&x.txt.includes(next.name)).length,1);
});

test('0.99.2: odber 1 000 t na prevádzku, rozbehnutý deň, uloženie a polnoc',()=>{
  const {E,S}=fixture();
  assert.equal(E.buyMaterialFacility('quarry','PO','stone32'),'');
  const f=S.materials.owned[0],id=f.id;
  E.siteInfo(f);
  S.materials.sites[id].stock.stone32=2500;
  assert.equal(E.sellMaterial(id,'stone32',500),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  const q=E.materialSite(id);
  assert.equal(E.saleRemaining(q),500);
  assert.equal(E.sellMaterial(id,'stone32',499.9),'');
  assert.equal(E.sellMaterial(id,'stone32',.1),'');
  assert.equal(E.saleRemaining(q),0);
  const cash=E.S.money;
  assert.match(E.sellMaterial(id,'stone32',.1),/limit/);
  assert.equal(E.S.money,cash);close(stock(E,q,'stone32').stock,1500);
  E.S.t=1080;
  assert.equal(E.saleRemaining(q),1000);
  assert.notEqual(E.sellMaterial(id,'stone32',1000.1),'');
  assert.equal(E.sellMaterial(id,'stone32',1000),'');
  close(stock(E,q,'stone32').stock,500);
});

function autoQuarry(){
  const {E,S,p,ph}=fixture();
  assert.equal(E.buyMaterialFacility('quarry','PO','stone32'),'');
  const id=S.materials.owned[0].id;
  E.setMaterialFacility(id,'producing',false);
  const q=E.quarrySales(id),stock=S.materials.sites[id].stock;
  const targets={},reserves={};
  for(const r of q.rows){stock[r.key]=500;targets[r.key]=r.target;reserves[r.key]=0;}
  return {E,S,p,ph,id,stock,targets,reserves};
}
test('0.99.3: sedem frakcií, pomerné rozdelenie, spoločný strop a obnovenie po polnoci',()=>{
  const {E,S,id,targets,reserves}=autoQuarry();
  assert.equal(E.quarrySales(id).enabled,false);
  E.step();assert.equal(E.quarrySales(id).remaining,1000);
  assert.equal(E.sellMaterial(id,'stone32',100),'');
  assert.equal(E.quarrySalesSet(id,true,targets,reserves),'');
  const income=S.materials.sites[id].income;S.t=119;E.step();
  const info=E.quarrySales(id);
  assert.equal(info.rows.length,7);
  for(const r of info.rows){assert.equal(r.target,150);assert.ok(r.sold>=128.5&&r.sold<=128.6);}
  close(info.remaining,0);close(S.materials.sites[id].income-income,info.revenue);assert.ok(info.revenue>0);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  E.S.t=179;E.step();close(E.quarrySales(id).revenue,info.revenue);
  E.S.t=1439;E.step();close(E.quarrySales(id).remaining,0);
});
test('0.99.3: rezervácie, zásoba, zmena cieľa a vypnutie bez nového denného limitu',()=>{
  const {E,S,ph,id,stock,targets,reserves}=autoQuarry();
  for(const k of Object.keys(targets))targets[k]=0;
  targets.stone32=150;reserves.stone32=50;
  ph.subContract={materialSiteId:id,grade:'stone32',materialTonnes:400};
  assert.ok(E.quarrySalesSet(id,true,{...targets,stone32:-1},reserves));
  assert.equal(E.quarrySalesSet(id,true,targets,reserves),'');
  E.step();close(stock.stone32,450);close(stock.stone63,500);
  delete ph.subContract;
  S.t=119;E.step();close(stock.stone32,350);
  assert.equal(E.quarrySalesSet(id,false,targets,reserves),'');
  targets.stone32=200;S.t=179;E.step();close(stock.stone32,350);
  assert.equal(E.quarrySalesSet(id,true,targets,reserves),'');
  S.t=239;E.step();close(stock.stone32,300);
  S.t=299;E.step();close(stock.stone32,300);
});
