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
  const sites=E.materialSites();assert.equal(sites.length,30);assert.equal(new Set(sites.map(f=>f.id)).size,30);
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
  for(let i=0;i<4000&&ph.done<ph.qty;i++)E.step();
  assert.equal(ph.done,ph.qty);assert.equal(p.status,'active');close(stock(E,f,'stone32').stock,before-20);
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
  assert.equal(E.buyRubble(r.id,100),'');E.step();
  close(stock(E,q,'stone32').stock,60);close(E.siteInfo(r).raw,65);close(stock(E,r,'recycled').stock,31.5);close(E.siteInfo(r).waste,3.5);
  assert.equal(E.sellMaterial(q.id,'stone32',20),'');close(stock(E,q,'stone32').stock,40);
  assert.equal(E.setMaterialFacility(q.id,'producing',false),'');for(let i=0;i<60;i++)E.step();close(stock(E,q,'stone32').stock,40);
  assert.ok(E.siteInfo(r).processed>35);assert.ok(S.materials.entries.length>4);
  const old=E.buildProject('plocha','PO',{legacy:true});old.status='active';const orig=old.phases[2].from;S.projects.push(old);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.P_(old.id).phases[2].from,orig);assert.equal(E.P_(old.id).phases[2].sourceId,undefined);
});
