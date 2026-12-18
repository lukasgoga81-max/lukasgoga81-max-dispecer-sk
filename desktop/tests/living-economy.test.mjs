import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'economy-test'},{name:'Market test',hq:'PO',ico:'12345678'},{money:3000000,items:[['man-tgs-41'],['tatra-phoenix']],staff:[['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','career');
  S.settings.evPopup=false;S.events=[];S.market.orders=[];S.market.tenders=[];S.market.projects=[];S.competitors=[];
  return {E,S,D:c.window.DATA};
}
const close=(a,b,tol=.001)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const clear=(E,day=1)=>{E.S.t=day*1440-1;E.step();};
const item=(E,region,key)=>E.livingMarket(region).products.find(p=>p.key===key);
test('Living Economy: day-one accessible market, legacy migration and existing offers unchanged',()=>{
  let {E,S}=fixture();assert.equal(S.career.level,1);
  assert.equal(E.livingMarket('PO').regions.length,8);assert.equal(E.livingMarket('PO').products.length,12);
  assert.equal(item(E,'PO','stone32').index,1);
  const before=E.siteInfo(E.materialSite(-105)).products[0].price;
  const offer={id:S.nid++,title:'Old contract',from:'PO',to:'KE',eq:'tipper',w:8,km:50,pay:500,cls:'tipper',dh:18,exp:9999,client:'Test'};
  S.market.orders.push(offer);delete S.livingEconomy;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  assert.equal(E.siteInfo(E.materialSite(-105)).products[0].price,before);
  clear(E);assert.equal(S.market.orders.find(o=>o.id===offer.id).pay,500);
  assert.equal(S.livingEconomy.lastUpdate,1440);
  assert.ok(E.livingMarket('PO').products.some(p=>p.index!==1));
  assert.equal(item(E,'PO','stone32').history.length,1);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));clear(E);
  assert.equal(item(E,'PO','stone32').history.length,1,'same day must not clear twice');
});
test('Living Economy: mine and concrete supplier stock balances, inputs consumed and production capacities',()=>{
  const {E,S,D}=fixture();E.materialSites();
  // Give existing plants space for production, all raw inputs must come from actual stocks.
  S.materials.sites[-141].stock.readymix=100;
  S.materials.sites[-130].stock.asphalt=30;
  const old=JSON.parse(JSON.stringify(S.materials.sites));
  clear(E);
  assert.ok(S.livingEconomy.plants[-141].produced>0);assert.ok(S.livingEconomy.plants[-130].produced>0);
  let input=0;
  for(const f of D.MATERIAL_SITES){
    const p=S.livingEconomy.plants[f.id];assert.ok(p.produced<=p.capacity+1e-6);
    for(const k of Object.keys(old[f.id].stock)){
      if(k==='soil')continue;
      const n=S.materials.sites[f.id].stock[k],expected=old[f.id].stock[k]+(p.output[k]||0)-(p.inputs[k]||0)-(p.offtake[k]||0);
      close(n,expected);assert.ok(n>=0);input+=p.inputs[k]||0;
    }
  }
  assert.ok(input>0);
});
test('Living Economy: reserved loads survive market clearing; fixed supply contract price is preserved',()=>{
  const {E,S}=fixture();E.materialSites();const f=E.materialSite(-105),a=S.materials.sites[f.id];
  a.stock.stone32=1750;
  const project=E.buildProject('plocha','PO');project.status='active';project.price=100000;S.projects.push(project);
  const ph=project.phases.find(p=>p.k==='material');assert.ok(ph);
  ph.qty=80;ph.w=19;E.setProjectSupplier(project.id,ph.i,f.id,'stone32');
  // Explicit outstanding material reservation, no progress until the daily tick.
  ph.subContract={materialSiteId:f.id,grade:'stone32',materialTonnes:1520,price:20000};ph.subQty=80;
  const q=E.industryQuote('PO',f.id,'stone32',100,30);
  assert.equal(E.industrySign('PO',f.id,'stone32',100,30,q.min),'');
  const agreed=E.industryContracts('PO')[0].price;
  // Protect an existing calendar offer too.
  S.calendar.push({id:S.nid++,kind:'order',offerId:777,offer:{materialSiteId:f.id,grade:'stone32',w:19},status:'planned',start:2500,end:4000,keys:[]});
  clear(E);
  assert.ok(a.stock.stone32>=1520+19);
  assert.equal(E.industryContracts('PO')[0].price,agreed);
});
test('Living Economy: player sale reduces background demand and increases measured share, own stock not consumed by NPCs',()=>{
  const {E,S}=fixture();assert.equal(E.buyMaterialFacility('quarry','PO','stone32'),'');
  const f=S.materials.owned.at(-1),a=S.materials.sites[f.id];f.producing=false;a.stock.stone32=600;
  const snapshot=JSON.stringify(S);
  clear(E);const baseline=item(E,'PO','stone32');
  E.S=E.migrate(JSON.parse(snapshot));const old=E.S.money;
  assert.equal(E.sellMaterial(f.id,'stone32',400),'');
  assert.ok(E.S.money>old);assert.equal(E.S.materials.sites[f.id].stock.stone32,200);
  assert.equal(E.livingMarket('PO').pending.stone32,400);
  clear(E);
  const p=item(E,'PO','stone32');assert.equal(p.player,400);
  assert.ok(p.fulfilled<baseline.fulfilled||p.shortage<baseline.shortage);
  assert.ok(p.playershare>0);
  assert.ok(p.index<=baseline.index);
  assert.equal(E.S.materials.sites[f.id].stock.stone32,200);
  // No hidden repricing on a stale confirmed sale.
  const cash=E.S.money;assert.ok(E.sellMaterial(f.id,'stone32',10,1));assert.equal(E.S.money,cash);
});
test('Living Economy: active rival material schedules create regional demand, daily index remains bounded for 45 days',()=>{
  const {E,S}=fixture();S.competitors=[{id:100,n:'Test rival',hq:'PO',fleet:2,rep:85,rev:0}];E.rivalCompany(100);
  S.competitors[0].living.projects.push({id:42,name:'Road',city:'PO',status:'active',start:0,end:100*1440,materialNeed:{stone32:250000},price:3000000,cost:2800000,advance:300000});
  clear(E);const p=item(E,'PO','stone32');assert.ok(p.rivalDemand>0);assert.ok(p.demand>p.rivalDemand);
  for(let day=2;day<=45;day++)clear(E,day);
  for(const r of E.livingMarket('PO').regions){
    const m=E.livingMarket(r.key);assert.ok(m.development>=1&&m.development<=1.35);assert.ok(m.freight>=.9&&m.freight<=1.3);
    for(const p of m.products){assert.ok(p.index>=.76&&p.index<=1.55);assert.ok(p.stock>=0&&p.shortage>=0);assert.equal(p.history.length,30);}
  }
  assert.ok(E.materialSites().filter(f=>!f.own).every(f=>f.products.every(p=>Number.isFinite(p.price)&&p.stock>=0&&p.stock<=(p.key==='asphalt'?500:p.key==='soil'?300:1800))));
});

test('Development grant: optional day-one funding, not revenue or a loan, persisted calendar-year eligibility',()=>{
  let {E,S}=fixture();assert.equal(S.career.level,1);
  const old=S.money, debt=E.debt(), year=E.date(S.t).getUTCFullYear(), report=E.yearReport(year);
  const q=E.developmentGrantInfo();assert.equal(q.year,year);assert.equal(q.amount,1000000);assert.equal(q.claimed,false);assert.equal(S.money,old);
  assert.equal(E.claimDevelopmentGrant(year),'');assert.equal(S.money,old+1000000);assert.equal(E.debt(),debt);assert.equal(S.bank.loans.length,0);
  assert.equal(E.yearReport(year).rev,report.rev);assert.equal(E.yearReport(year).net,report.net);
  assert.equal(E.yearReport(year).cats['dotacia-rozvoj'],1000000);
  assert.ok(E.claimDevelopmentGrant(year));assert.equal(S.money,old+1000000);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  assert.equal(E.developmentGrantInfo().claimed,true);assert.ok(E.claimDevelopmentGrant(year));
  delete S.bank.developmentGrants;S.ledger=[];assert.equal(E.developmentGrantInfo().claimed,true);
  assert.ok(E.claimDevelopmentGrant(year));assert.equal(S.money,old+1000000);
  const next=(Date.UTC(year+1,0,1)-E.date(0).getTime())/60000;
  S.t=next-1;assert.ok(E.claimDevelopmentGrant(year));
  S.t=next;assert.equal(E.developmentGrantInfo().claimed,false);assert.ok(E.claimDevelopmentGrant(year));
  assert.equal(E.claimDevelopmentGrant(year+1),'');assert.equal(S.money,old+2000000);
  assert.ok(E.claimDevelopmentGrant(year+1));assert.equal(E.yearReport(year+1).cats['dotacia-rozvoj'],1000000);
});
