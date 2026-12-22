import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../app/game/js/',import.meta.url);
function fixture(items=[['renault-trafic','furgon'],['vw-caddy-cargo','furgon'],['eis-daily-tip','sklapac']],hq='PO'){
  let seed=81234;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL(f,root),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA;
  const S=E.newState({id:'sme-test'},{name:'Test',hq,ico:'12345678'},{money:600000,items,staff:[['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','career');
  return {E,D,S};
}
test('VO: 12 projects, transit coverage, realistic margins, old career migration',()=>{
 const {E,S}=fixture();assert.equal(S.market.tenders.length,12);
 for(const type of ['busStop','stanica','railStation','railBed','railPlatform']){
   const p=S.market.tenders.find(x=>x.type===type);assert.ok(p);
   if(type.startsWith('rail'))assert.ok(E.railCities().includes(p.city));
   assert.ok(p.phases.every(x=>Number.isFinite(x.subPrice)));
   assert.ok(p.budget*.85>p.est*1.25);
   assert.ok(E.constructionStages(p,p.phases.at(-1)).every(x=>x.n));
 }
 const p=S.market.tenders[0];assert.equal(E.bid(p.id,p.budget*.9),'');
 const save=JSON.parse(JSON.stringify(S));save.market.tenders=save.market.tenders.slice(0,3);delete save.publicMarketV2;
 E.S=E.migrate(save);assert.equal(E.S.market.tenders.length,12);assert.equal(E.S.market.tenders[0].deposit,p.deposit);
 E.S=E.migrate(JSON.parse(JSON.stringify(E.S)));assert.equal(E.S.market.tenders.length,12);
});
test('VO: same rivals at all prices, quality and rank matter, no extra points below 85%',()=>{
 const {E,S}=fixture(),p=S.market.tenders[0];const before=E.tenderProfile(p);
 S.projects=Array.from({length:6},()=>({src:'client',status:'done',done:90,deadline:100,type:p.type}));
 S.rep=95;for(const c of S.competitors)c.rev=-1;
 const top=E.tenderProfile(p);assert.ok(top.refs>before.refs);assert.equal(top.pos,1);
 const score=f=>E.tenderScore(p,p.budget*f,top);assert.equal(score(.85).cost,score(.8).cost);assert.equal(score(.9).position,5);
 let wins=[0,0],rookie=0;
 for(let i=1;i<=2000;i++){
  const q={...p,id:i,budget:1000000,est:650000};
  for(const [k,f] of [.9,.85].entries()){
   const x=E.tenderEvaluation({...q,myBid:q.budget*f,bidScore:score(f)});
   assert.ok(x.best>=850000&&x.best<=1000000);wins[k]+=Number(x.won);
  }
  rookie+=Number(E.tenderEvaluation({...q,myBid:900000,bidScore:E.tenderScore(q,900000,before)}).won);
 }
 console.log('2000 simulated votes: top firm (-10%, -15%), starter (-10%)',wins,rookie);
 assert.ok(wins[0]>1000&&wins[0]<2000&&wins[1]>=wins[0]&&wins[0]>rookie);
});
for(const win of [true,false])test('VO: deposit returned exactly once after reload, win='+win,()=>{
 const {E,S}=fixture(),p=S.market.tenders[0];p.bidUntil=S.t+2;const cash=S.money;
 assert.equal(E.bid(p.id,p.budget*.90),'');assert.equal(S.money,cash-p.deposit);
 assert.notEqual(E.bid(p.id,p.budget*.90),'');
 p.rivals=[{name:'Firma',price:p.budget*.85,score:{total:win?60:100,references:15,reliability:25}}];
 E.S=E.migrate(JSON.parse(JSON.stringify(S)));for(let i=0;i<5;i++)E.step();
 const r=E.S.tenderResults[0];assert.equal(r.won,win);assert.equal(r.refund,p.deposit);
 const entries=E.S.ledger.filter(x=>x.cat==='zabezpeka'||x.cat==='trzby-projekty');
 assert.equal(entries.reduce((sum,x)=>sum+x.amt,0),win?Math.round(p.myBid*.1):0);
 assert.equal(E.S.ledger.filter(x=>x.cat==='zabezpeka').length,2);
 assert.equal(E.S.projects.filter(x=>x.id===p.id).length,Number(win));
});

test('VO 2.0 – centrum, záruka, načítanie, vyrovnanie a rámec',()=>{
 const {E,S}=fixture(),list=E.voOpen(),p=list[0];
 assert.equal(list.filter(x=>x.civic!=null).length,8);
 assert.equal(E.voOpen().length,list.length);
 for(const x of list){
   const q=E.voAnalyse(x,x.budget);
   assert.ok(q.rows.every(a=>Number.isFinite(a.capital)&&a.days>0),x.n);
 }
 const money=S.money;
 assert.ok(E.bid(p.id,p.budget,{security:'line'}));
 assert.equal(S.money,money);
 assert.equal(E.voAction('line'),'');
 assert.equal(E.bid(p.id,p.budget,{security:'line',partners:['terra']}),'');
 assert.equal(p.deposit,0);
 assert.equal(p.team.share,.7);
 assert.equal(E.voSecurity(0).held,p.security.amount);
 assert.equal(S.money,money-5000-p.security.fee);
 p.rivals=[{name:'Firma',price:p.budget,score:{total:100}}];p.bidUntil=S.t+1;
 E.S=E.migrate(JSON.parse(JSON.stringify(S)));E.step();
 assert.equal(E.voSecurity(0).held,0);
 assert.equal(E.S.tenderResults[0].refund,0);
});
test('VO 2.0 – rozpočtár nepodáva bez schválenia a platí limit portfólia',()=>{
 const {E,S}=fixture(),v=E.voState();
 E.voOpen();
 for(const role of Object.keys(E.VO_ROLES))assert.equal(E.voAction('role',role),'');
 assert.equal(E.voSet({...v.policy,min:0,margin:0,cash:0,limit:1,mode:'review'}),'');
 S.t=359;E.step();
 assert.ok(Object.keys(v.draft).length);
 assert.ok(!E.voList().some(x=>x.myBid));
 v.policy.mode='auto';S.t=719;E.step();
 assert.equal(E.voList().filter(x=>x.myBid).length,1);
});
test('VO 2.0 – nová mestská stavba, banková záruka a vyrovnanie straty s dvoma partnermi',()=>{
 const {E,S}=fixture([['jcb-3cx'],['cat-320']]);S.rep=100;
 const p=E.voOpen().find(p=>p.civic===0);
 const start=S.money;
 assert.equal(E.bid(p.id,p.budget,{security:'bank',partners:['terra','dunaj']}),'');
 assert.equal(S.money,start-p.security.fee);
 assert.equal(p.team.share,.55);
 p.rivals=[];p.bidUntil=S.t+1;E.step();
 assert.equal(p.status,'active');
 assert.equal(E.cancelProject(p.id),'');
 assert.ok(p.team.settled&&p.team.transfer<0);
 assert.ok(Math.abs(p.team.members.reduce((a,x)=>a+x.transfer,0)-p.team.transfer)<.02);
 const money=S.money;
 assert.ok(E.cancelProject(p.id));
 assert.equal(S.money,money);
});
