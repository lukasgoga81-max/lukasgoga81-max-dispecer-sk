import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=42;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const {DATA:D,ENGINE:E}=c.window;
  const S=E.newState({id:'080-test'},{name:'Test 080',hq:'BA',ico:'12345678'},D.START_PACKS[1],'normalna','free');S.money=2000000;
  return {E,S,D};
}
test('pobočky majú oddelené časované stavby, úroveň a zachovanie pri migrácii',()=>{
  let {E,S}=fixture();assert.equal(E.openBranch('KE','parkovisko'),'');
  assert.equal(E.branchCampusInfo('KE').lv.dielna,0);
  const q=E.branchCampusQuote('KE','dielna');assert.equal(q.error,'');const cash=S.money;
  assert.equal(E.branchCampusUpgrade('KE','dielna'),'');assert.equal(S.money,cash-q.price);
  assert.notEqual(E.branchCampusUpgrade('KE','dielna'),'');
  assert.equal(E.branchCampusInfo('KE').lv.dielna,0);
  const due=E.branchCampusInfo('KE').build[0].end;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  assert.equal(E.branchCampusInfo('KE').build[0].end,due);
  S.t=due-1;E.step();assert.equal(E.branchCampusInfo('KE').lv.dielna,1);
  assert.equal(E.branchCampusInfo('KE').value,q.price);assert.notEqual(E.closeBranch(S.company.branches.find(b=>b.city==='KE').id),'');
});
test('materiálový sklad má rezervácie a interný presun bez duplikácie materiálu',()=>{
  const {E,S}=fixture();
  assert.equal(E.buyMaterialFacility('warehouse','BA'),'');
  assert.equal(E.buyMaterialFacility('quarry','BA','stone32'),'');
  const wh=E.industryInfo('BA').facilities.find(f=>f.type==='warehouse');
  const quarry=E.industryInfo('BA').facilities.find(f=>f.type==='quarry');
  S.materials.sites[quarry.id].stock.stone32=100;
  assert.notEqual(E.industryOrderQuote(wh.id,'stone32',quarry.id,20).error,'');
  S.t=wh.readyAt;assert.equal(E.industryOrder(wh.id,'stone32',quarry.id,20),'');
  assert.equal(E.siteInfo(E.materialSite(quarry.id)).products.find(x=>x.key==='stone32').stock,80);
  assert.equal(E.siteInfo(E.materialSite(wh.id)).products.find(x=>x.key==='stone32').stock,20);
  assert.ok(!E.industrySources(wh.id,'asphalt').length);
});
test('domáci turnus bez MKD licencie a palivová doložka nemenia už vypísanú cenu',()=>{
  const {E,S}=fixture();const c=S.market.contracts.find(c=>c.domestic&&c.from==='BA');
  assert.ok(c);assert.ok(c.legs.every(l=>!l.intl));
  const v=S.vehicles.find(v=>v.cat==='tractor'),p=E.P(v.drv);S.rep=95;
  const terms=E.mkdTerms(c,{premium:-12,fuelIndex:true});assert.equal(terms.fuelIndex,true);
  assert.equal(E.acceptContract(c.id,{vid:v.id,did:p.id,premium:-12,fuelIndex:true}),'');
  S.diesel+=.45;const pay=E.mkdIndexedPay(c,c.legs[0]);assert.ok(pay>c.legs[0].pay);
  S.t=c.anchor-1;E.step();const o=S.jobs.find(j=>j.order?.contractId===c.id)?.order||S.market.orders.find(o=>o.contractId===c.id);
  assert.ok(o);assert.equal(o.pay,pay);S.diesel+=.8;assert.equal(o.pay,pay);assert.notEqual(E.mkdIndexedPay(c,c.legs[0]),pay);
});
test('nová diaľnica umožňuje prípravu bez asfaltu, ale nie jeho pokládku; starý projekt bez zmeny',()=>{
  const {E}=fixture(),p=E.buildProject('dialnica','PO'),old=E.buildProject('dialnica','PO',{legacy:true});
  assert.ok(p.roadV2);assert.ok(!old.roadV2);assert.ok(!old.phases.some(ph=>ph.mat==='asphalt'));
  const ph=p.phases.find(ph=>ph.k==='build'),asphalt=p.phases.find(ph=>ph.mat==='asphalt');
  for(const x of p.phases)if(x!==ph&&x!==asphalt)x.done=x.qty;
  assert.ok(E.constructionReadiness(p,ph).remaining>0);const stage=E.constructionStages(p,ph).find(x=>x.key==='surfacing');
  assert.ok(stage.classes.includes('paver')&&stage.classes.includes('roller'));
  ph.done=stage.start;assert.equal(E.constructionReadiness(p,ph).remaining,0);
  asphalt.done=asphalt.qty/2;assert.ok(Math.abs(E.constructionReadiness(p,ph).remaining-stage.qty/2)<1e-7);
  assert.equal(E.roadSections(p).prepared,10);
});
