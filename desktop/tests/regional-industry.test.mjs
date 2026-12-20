import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const js=new URL('../app/game/js/',import.meta.url);
function fixture(hq='PO',difficulty='normalna'){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL(name+'.js',js),'utf8'),c);
  const {DATA:D,ENGINE:E}=c.window;
  const S=E.newState({id:'region-test'},{name:'Region Test',hq,ico:'12345678'},{money:90000000,items:[['jcb-3cx'],['cat-320']],staff:[['operator',['B','STROJ']]]},difficulty,'free');
  return {E,D,S,p:S.railway};
}

function advance(E,t){E.S.t=t-1;E.step();}


function site(E,id){return E.investmentBoard().find(x=>x.id===id);}
function build(E,id){
 const S=E.S;S.rep=100;const p=site(E,id).offer;
 assert.ok(p);assert.equal(E.bid(p.id,p.budget*.9,{scenario:'mixed'}),'');
 assert.ok(E.bid(p.id,p.budget*.9));p.rivals=[];p.bidUntil=S.t+1;E.step();assert.equal(p.status,'active');
 assert.ok(!site(E,id).built);
 for(const ph of p.phases.slice(0,-1))ph.done=ph.qty;
 const ph=p.phases.at(-1),q=E.subOffers(p.id,ph.i).find(x=>!x.error);
 assert.ok(q);assert.equal(E.subcontract(p.id,ph.i,q.id,q.price),'');
 ph.subContract.ready=0;ph.subContract.workLeft=1;S.t+=65;E.step();
 assert.equal(p.status,'done');assert.ok(site(E,id).built);
}
test('Sabinov odomkne automobilku v Prešove, tá výrobu v Stropkove',()=>{
 const {E,S}=fixture();assert.equal(E.investmentRefresh().length,8);
 assert.equal(new Set(E.investmentBoard().map(x=>x.region)).size,8);
 assert.ok(site(E,'po-auto').missing);build(E,'sb-park');
 assert.equal(site(E,'sb-park').orders.length,1);assert.ok(site(E,'po-auto').offer);
 E.S=E.migrate(JSON.parse(JSON.stringify(S)));build(E,'po-auto');
 assert.ok(site(E,'sp-parts').offer);assert.ok(E.livingMarket('PO').development>1);
 advance(E,1440);const po=E.livingMarket('PO');
 assert.equal(po.products.find(x=>x.key==='rebar').factoryDemand,65);
 assert.equal(po.products.find(x=>x.key==='stone32').factoryDemand,75);
 assert.equal(E.investmentBoard().filter(x=>x.built).length,2);
});
test('Rafinéria vyrába zákazky ADR, bez duplicitnej ponuky',()=>{
 const {E}=fixture();build(E,'pk-park');build(E,'ba-oil');
 assert.ok(site(E,'ba-oil').orders[0].adr);
 advance(E,360);assert.equal(site(E,'ba-oil').orders.length,1);
 advance(E,720);assert.equal(site(E,'ba-oil').orders.length,1);
 assert.ok(site(E,'ba-oil').orders[0].adr);
});
test('Dopyt priemyselného parku možno pokryť z vlastného lomu iba raz za deň',()=>{
 const {E,S}=fixture();build(E,'sb-park');assert.equal(E.buyMaterialFacility('quarry','PO','stone32'),'');
 const f=E.materialSites().find(f=>f.own&&f.type==='quarry');
 const r=()=>E.plantRivalOffers(f.id,'stone32').find(o=>o.factory);
 const o=r();assert.ok(o);assert.equal(o.remaining,75);
 S.materials.sites[f.id].stock.stone32=75;
 const q=E.plantPickupQuote(f.id,'stone32',o.id,75);assert.equal(q.error,'');
 const money=S.money;assert.equal(E.plantPickup(f.id,'stone32',o.id,75,q.revenue),'');
 assert.equal(S.money,money+q.revenue);assert.ok(!r());assert.ok(E.plantPickup(f.id,'stone32',o.id,75,q.revenue));
 advance(E,1440);assert.equal(r().remaining,75);assert.notEqual(r().id,o.id);
 assert.equal(E.livingMarket('PO').products.find(x=>x.key==='stone32').player,75);
});

test('Aj stavba odovzdaná konkurentom otvorí ďalšiu súťaž bez druhého preddavku',()=>{
 const {E,S}=fixture();S.rep=100;const p=site(E,'sn-park').offer;
 assert.equal(E.bid(p.id,p.budget),'');
 p.rivals=[{cid:null,name:'Modelstav',price:p.budget*.85,score:{total:101}}];
 p.bidUntil=1;E.step();assert.equal(S.ledger.filter(x=>x.cat==='zabezpeka').reduce((n,x)=>n+x.amt,0),0);assert.equal(S.tenderResults[0].refund,p.deposit);assert.ok(!S.projects.some(x=>x.id===p.id));const rival=site(E,'sn-park').rival;
 assert.equal(rival.company,'Modelstav');assert.ok(site(E,'mi-oil').missing);
 E.S=E.migrate(JSON.parse(JSON.stringify(S)));advance(E,rival.end);
 assert.equal(site(E,'sn-park').built.company,'Modelstav');assert.ok(site(E,'mi-oil').offer);
 assert.equal(E.investmentRefresh().filter(x=>x.investment==='mi-oil').length,1);
});
test('Nedostatok vstupov obmedzí zákazky, po obnove dodávok sa výroba rozbehne',()=>{
 const {E,S,D}=fixture();build(E,'sb-park');
 for(const f of D.MATERIAL_SITES){
   E.siteInfo(f);const stock=S.materials.sites[f.id].stock;
   if(stock.stone32!=null)stock.stone32=0;
 }
 advance(E,5*1440);const x=site(E,'sb-park');assert.equal(x.stats.utilization,0);
 assert.equal(x.stats.limiting,'stone32');assert.equal(x.orders.length,0);
 advance(E,7*1440);assert.ok(x.stats.utilization>0);assert.ok(site(E,'sb-park').orders.length);
});
test('Produkcia rafinérie pokrýva dopyt po bitúmene a ovplyvní cenu',()=>{
 const {E}=fixture();build(E,'pk-park');build(E,'ba-oil');advance(E,1440);
 const b=E.livingMarket('BA').products.find(x=>x.key==='bitumen');
 assert.equal(b.refinerySupply,30);assert.ok(b.produced>=30);assert.equal(b.shortage,0);assert.ok(b.index<1);
});
