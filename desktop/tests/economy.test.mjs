import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:1500000,items:[['jcb-3cx'],['jcb-3cx'],['man-tgs-41'],['tatra-phoenix'],['scania-r450'],['krone-profiliner']],staff:[['operator',['B','STROJ']],['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']],['driver',['B','C1','C','CE']]]},'normalna','free');
  S.market.orders=[];S.market.sites=[];S.events=[];
  return {E,D,S,v:S.vehicles[0],w:S.vehicles[1],truck:S.vehicles[2],tr:S.trailers[0],m:S.machines[0]};
}
const steps=(E,n)=>{for(let i=0;i<n;i++)E.step();};
const close=(a,b)=>assert.ok(Math.abs(a-b)<.011,a+' != '+b);
const sku=(a,key)=>'part:'+a.cat+':'+key;
const offer=(E,S,opts={})=>{const o={id:S.nid++,title:'Štrk',cargo:'gravel',eq:'tipper',w:10,from:'KE',to:'PO',km:Math.round(E.km('KE','PO')),pay:500,cls:'tipper',dh:12,exp:5000,client:'Test',payer:'A',terms:14,...opts};S.market.orders.push(o);return o;};
test('21 regionálnych predajní, rôzna cena, sortiment a termín; neplatná ponuka nespôsobí platbu',()=>{
  const {E,D,S}=fixture();assert.equal(D.DEALERS.length,21);
  assert.equal(new Set(D.DEALERS.map(d=>E.CITY[d.city].kraj)).size,8);
  assert.equal(new Set(D.DEALERS.map(d=>d.id)).size,21);
  for(const d of D.DEALERS){assert.ok(E.dealerModels(d.id).length>0,d.id);for(const m of E.dealerModels(d.id)){const q=E.dealerQuote(d.id,m.id);assert.ok(q.price>0&&q.minutes>0);}}
  const a=E.dealerQuote('d-truck-po','man-tgs-41'),b=E.dealerQuote('d-truck-tn','man-tgs-41');
  assert.ok(a.price>b.price);assert.ok(a.minutes<b.minutes);
  const old=S.money,assets=S.vehicles.length;
  assert.notEqual(E.buy('man-tgs-41',null,'cash','d-mach-he'),'');
  assert.notEqual(E.buy('man-tgs-41','neexistuje','cash','d-truck-po'),'');assert.equal(S.money,old);assert.equal(S.vehicles.length,assets);
  assert.equal(E.buy('man-tgs-41',null,'cash','d-truck-po'),'');const v=S.vehicles.at(-1),d=S.deliveries.at(-1);
  close(old-S.money,a.price);assert.equal(v.price,a.price);assert.equal(v.dealer,'d-truck-po');assert.equal(d.from,'PO');assert.equal(d.eta-S.t,a.minutes);steps(E,a.minutes);assert.equal(v.city,'PO');assert.equal(v.status,'idle');
});
test('náklady jazdy majú rozpis, plán, prázdne a naložené kilometre; evidované výnosy nie sú druhá platba',()=>{
  let {E,S,v}=fixture();v.city='PO';const o=offer(E,S);
  const e=E.estimate(v,E.P(v.drv),o);assert.ok(e.wear>0&&e.capital>0&&e.wage>0&&e.empty>0);
  assert.equal(E.acceptOrder(o.id,v.id,v.drv),'');steps(E,20);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;v=E.V(v.id);
  for(let i=0;i<1000&&v.status!=='idle';i++)E.step();
  const r=E.economyRows().find(x=>x.kind==='order');assert.equal(r.status,'done');assert.equal(r.planRevenue,o.pay);close(r.planCost,e.cost);assert.ok(r.cost>0&&r.direct>0&&r.allocated>0);
  assert.ok(r.detail.fuel>0&&r.detail.wear>0&&r.detail.empty>0&&r.detail.loaded>0);close(r.cost,r.direct+r.allocated);
  assert.equal(r.invoice.status,'open');assert.equal(r.cash,0);assert.equal(S.recv.length,1);
  const inv=S.recv[0],balance=S.money,entries=S.ledger.length;E.economyRows();E.economyRows();assert.equal(S.money,balance);assert.equal(S.ledger.length,entries);
  const fee=E.factorFee(inv);assert.equal(E.factor(inv.id),'');close(S.money-balance,inv.amt-fee);
  assert.equal(r.invoice.status,'factored');close(r.finance,fee);close(r.cash,inv.amt);
  assert.equal(E.economyRows().filter(x=>x.key===r.key).length,1);assert.notEqual(E.factor(inv.id),'');
  close(E.economyProfit(r),r.revenue-r.cost-fee);
});
test('splatnosť a úhrada prepojená s kalkuláciou pretrvá uloženie; automatický faktoring zachová poplatok',()=>{
  let {E,S,v}=fixture();const o=offer(E,S,{from:'PO',to:'KE',km:Math.round(E.km('PO','KE'))});
  assert.equal(E.acceptOrder(o.id,v.id,v.drv),'');for(let i=0;i<600&&v.status!=='idle';i++)E.step();
  let inv=S.recv[0];inv.payAt=S.t+1;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;steps(E,60);
  const r=E.economyRows().find(x=>x.kind==='order');assert.equal(r.invoice.status,'paid');close(r.cash,r.revenue);
  assert.equal(S.ledger.filter(l=>l.txt.includes('Úhrada faktúry '+r.invoice.no)).length,1);
  const w=E.V(v.id);S.autoFactor=true;const back=offer(E,S);assert.equal(E.acceptOrder(back.id,w.id,w.drv),'');
  for(let i=0;i<600&&w.status!=='idle';i++)E.step();
  const last=E.economyRows().find(x=>x.kind==='order'&&x.key!==r.key);
  assert.equal(last.invoice.status,'factored');assert.ok(last.finance>0);close(last.cash,last.revenue);
});
test('projektové záväzky sa v kalkulácii nezapočítajú dvakrát, rozpracované práce majú odhad a rozpočet',()=>{
  const {E,S}=fixture(),p=E.buildProject('plocha','PO');p.status='active';p.price=p.est*1.3;p.billed=p.price*.3;p.client='Test';S.projects.push(p);
  assert.equal(E.subcontract(p.id,0),'');let q=E.projectEconomy(p);
  assert.ok(q.commitments>0);assert.ok(q.forecast>=q.cost+q.commitments);close(q.planCost,p.est);
  const before=S.money;E.economyRows();assert.equal(S.money,before);
  assert.equal(E.cancelProject(p.id),'');q=E.projectEconomy(p);assert.equal(q.status,'failed');assert.equal(q.commitments,0);assert.ok(q.cost>=p.cost);assert.ok(q.detail.other>0);
});
test('hodinová stavba eviduje plán, prácu a priradené náklady aj po ukončení',()=>{
  const {E,S,v}=fixture(),site={id:S.nid++,kind:'Odvoz',need:'tipper',city:'PO',units:1,days:1,hours:2,rate:58,startBy:1200,exp:600,client:'Test',value:116};
  S.market.sites.push(site);assert.equal(E.acceptSite(site.id,{tippers:[{vid:v.id,did:v.drv}]}),'');
  steps(E,1000);const r=E.economyRows().find(x=>x.key==='s:'+site.id);
  assert.equal(r.status,'done');assert.equal(r.revenue,116);assert.ok(r.planCost>0&&r.cost>0&&r.detail.wage>0&&r.detail.fuel>0);close(r.direct+r.allocated,r.cost);
  assert.equal(E.economyRows().filter(x=>x.key===r.key).length,1);
});
