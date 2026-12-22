import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../app/game/js/',import.meta.url);
function fixture(items=[['jcb-3cx'],['cat-320'],['man-tgs-41']],hq='PO'){
  let seed=81234;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL(f,root),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA;
  const S=E.newState({id:'sme-test'},{name:'Test',hq,ico:'12345678'},{money:2000000,items,staff:[['operator',['B','STROJ']],['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','free');
  S.rep=100;return {E,D,S};
}
function setup(){
 const {E,S}=fixture([]);
 S.money=1e7;
 const q=E.divisionQuote('PO',4,false);
 assert.equal(E.buyRoadBase('PO',4,false,q.token),'');
 assert.equal(S.money,1e7-q.total);
 assert.ok(E.buyRoadBase('PO',4,false,q.token));
 const p=E.buildProject('cesta3','PO');
 Object.assign(p,{status:'offer',src:'client',exp:1000,price:2000000,days:300,client:'Test'});
 S.market.projects.push(p);
 return {E,S,p,r:S.roadBases.PO};
}
test('Plán spúšťa výkop, odvoz aj čatu a prežije uloženie',()=>{
 const {E,S,p,r}=setup();
 assert.equal(E.acceptProject(p.id,{paving:r,scenario:'own'}),'');
 S.t=359;E.step();
 assert.equal(p.phases[0].mode,'own');
 assert.ok(p.phases[1].res.tippers.length>=1);
 assert.equal(p.phases.at(-1).crewId,r.crew);
 E.S=E.migrate(JSON.parse(JSON.stringify(S)));
 assert.equal(E.S.projects.find(x=>x.id===p.id).paving.machines.length,7);
 assert.equal(E.roadAssign(p.id,null),'');
});
test('Zimný sklápač blokuje prijatie, celý balík sa dá opraviť',()=>{
 const {E,S,p,r}=setup();
 S.winter=[{id:1,status:'active',vids:[r.trucks[0]]}];
 assert.ok(E.acceptProject(p.id,{paving:r}));
 assert.ok(S.market.projects.includes(p));
 S.winter=[];
 assert.equal(E.acceptProject(p.id,{paving:r}),'');
});
test('Automatický prechod cez frézovanie, asfaltovanie a odovzdanie',()=>{
 const {E,S,p,r}=setup();
 for(const ph of p.phases)ph.qty=ph.k==='build'?2:ph.unit==='m3'?25:1;
 p.weekend=true;
 assert.equal(E.acceptProject(p.id,{paving:r,scenario:'own'}),'');
 S.t=359;const seen=new Set();
 for(let i=0;i<13000&&p.status==='active';i++){
  E.step();
  for(const m of S.machines)if(m.proj===p.id)seen.add(m.model);
 }

 assert.equal(p.status,'done');
 for(const k of ['wirtgen-w120','vogele-1800','hamm-hd90'])assert.ok(seen.has(k));
});
test('Divízia so závodmi má obsluhu, účtuje celú cenu a nezdvojí areál',()=>{
 const {E,S}=fixture([]); S.money=1e7;
 const q=E.divisionQuote('PO',5,true);
 assert.ok(q.plantUnits.length>=3);
 assert.equal(E.buyRoadBase('PO',5,true,q.token),'');
 assert.equal(S.money,1e7-q.total);
 const sites=S.materials.owned.filter(x=>x.city==='PO');
 assert.equal(sites.length,2);
 assert.ok(sites.every(f=>f.plantFleet.units.length));
 assert.ok(sites.find(f=>f.type==='asphalt').operatorId);
 assert.equal(E.constructionCrews()[0].members.length,10);
});

test('Cestná sieť – priamy dopyt, prijatie a vyslanie divízie z areálu',()=>{
 const {E,S,r}=setup();
 assert.equal(E.findRoadClient(),'');
 const p=E.roadBoard().direct.find(p=>p.accessRoad);
 assert.ok(p&&p.src==='client');
 assert.ok(E.findRoadClient());
 assert.equal(E.acceptProject(p.id),'');
 assert.ok(!E.roadBoard().direct.includes(p)&&E.roadBoard().active.includes(p));
 assert.equal(E.roadAssign(p.id,r),'');
 assert.equal(p.phases[0].mode,'own');
 assert.ok(p.phases[1].res.tippers.length);
 assert.ok(E.acceptProject(p.id));
 assert.ok(E.findRoadClient());
});

test('Cestná sieť – ponuka, vyhodnotenie a mobilizácia po výhre',()=>{
 const {E,S,r}=setup();
 const p=E.roadBoard().open.find(t=>t.type==='cesta3'&&!E.voCheck(t));
 assert.ok(p);
 assert.equal(E.bid(p.id,Math.round(p.budget*.9/100)*100,{scenario:'own',paving:r}),'');
 assert.ok(E.roadBoard().sent.includes(p)&&!E.roadBoard().active.includes(p));
 assert.ok(E.bid(p.id,p.budget));
 assert.ok(r.trucks.every(id=>!E.V(id).proj));
 p.rivals=[];p.bidUntil=S.t+1;
 for(let i=0;i<10;i++)E.step();
 assert.ok(E.roadBoard().active.includes(p));
 assert.equal(p.paving.crew,r.crew);
 assert.equal(p.phases[0].mode,'own');
 assert.ok(!E.roadBoard().sent.includes(p));
});
