import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const js=new URL('../app/game/js/',import.meta.url);
function fixture(pack='zeleznica',hq='PO',difficulty='normalna'){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL(name+'.js',js),'utf8'),c);
  const {DATA:D,ENGINE:E}=c.window;
  const S=E.newState({id:'rail-test'},{name:'Rail Test',hq,ico:'12345678'},D.START_PACKS.find(p=>p.id===pack),difficulty,'free');
  return {E,D,S,p:S.railway};
}

function advance(E,t){E.S.t=t-1;E.step();}
test('Dispečer čaká na posádku a výnos, vypraví jednu súpravu a zachová ju v uložení',()=>{
  const {E,S,p}=fixture(),l=p.locos[0],d=p.crew[0];
  assert.equal(E.railAutomation().enabled,false);
  assert.equal(E.setRailAutomation(true,true,20000,100000),'');
  advance(E,30);assert.equal(p.jobs.length,0);
  assert.equal(E.setRailAutomation(true,true,20000,100),'');
  d.ready=90;advance(E,60);assert.equal(p.jobs.length,0);
  assert.match(E.railAutomation().notes[0],/rušňovodič/);
  advance(E,90);assert.equal(p.jobs.length,1);
  const j=p.jobs[0];assert.equal(j.loco,l.id);assert.equal(j.driver,d.id);
  assert.ok(j.margin>=100);assert.equal(j.wagons.length,3);
  assert.equal(new Set(j.wagons).size,3);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  advance(E,j.arrive);assert.equal(E.S.railway.done,1);
  assert.equal(E.railAutomation().runs,1);
  assert.equal(E.S.railway.history[0].id,j.id);
});
test('Rezervované súpravy a posun majú prednosť pred automatikou',()=>{
  const {E,p}=fixture(),l=p.locos[0],w=p.wagons;
  p.shunts.push({loco:l.id,wagons:w.map(x=>x.id),end:120});
  p.builds.push({kind:'depot',from:l.city,done:true,price:0});
  E.setRailAutomation(true,true,20000,0);
  advance(E,30);assert.equal(p.jobs.length,0);
  w[0].serviceKm=60000;advance(E,45);assert.ok(!w[0].serviceUntil);
  p.shunts=[];p.lines.push({id:9001,paused:true,loco:l.id,driver:p.crew[0].id,wagons:w.map(x=>x.id)});
  advance(E,60);assert.equal(p.jobs.length,0);
});
test('Spoločný rozpočet rušňov a vozňov, depo a prechod mesiaca',()=>{
  const {E,S,p}=fixture(),l=p.locos[0],w=p.wagons[0];
  l.serviceKm=18000;w.serviceKm=59000;
  assert.equal(E.railAutomation().limit,20000);
  advance(E,15);assert.equal(E.railAutomation().spent,0);
  p.builds.push({kind:'depot',from:l.city,done:true,price:0});
  assert.ok(E.setRailAutomation(false,true,-1,0));
  assert.equal(E.setRailAutomation(false,true,6650,0),'');
  advance(E,30);assert.equal(l.serviceUntil,390);assert.ok(!w.serviceUntil);
  assert.equal(E.railAutomation().spent,6650);assert.match(E.railAutomation().serviceNote,/limite/);
  assert.ok(E.setRailAutomation(false,true,500,0));
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  advance(E,390);assert.equal(E.S.railway.locos[0].serviceKm,0);
  assert.equal(E.railAutomation().spent,6650);
  advance(E,31*1440);assert.equal(E.railAutomation().spent,784);
  assert.ok(E.S.railway.wagons[0].serviceUntil>E.S.t);
});
test('Letecká zákazka má jednu kapacitu, jeden výdavok a jednu faktúru aj po obnovení',()=>{
  const {E,S}=fixture();S.money=3000000;
  assert.ok(E.airBuy('invalid','KE'));assert.ok(E.airBuy('regional','PO'));
  assert.equal(E.airBuy('feeder','KE'),'');assert.equal(E.airBuy('regional','KE'),'');
  const [x,y]=E.airState().planes,offer=E.airOffers(x.id)[0],money=S.money;
  assert.ok(E.airOffers(x.id).every(q=>q.tonnes<=4&&q.distance>0&&q.to!=='KE'));
  assert.ok(E.airOffers(y.id).some(q=>q.tonnes>4));
  assert.equal(E.airDispatch(x.id,offer.code),'');
  assert.equal(S.money,money-offer.cost);assert.ok(E.airDispatch(y.id,offer.code));
  assert.ok(E.airSell(x.id));assert.ok(E.airService(x.id));
  const end=E.airState().jobs[0].arrive;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));advance(E,end);
  const a=E.airState();assert.equal(a.jobs.length,0);assert.equal(a.history.length,1);
  assert.equal(a.planes[0].city,offer.to);assert.equal(a.revenue,offer.pay);
  E.step();assert.equal(E.S.recv.filter(i=>i.no===a.history[0].invoice).length,1);
  assert.equal(a.cost,offer.cost);
});
test('Servis lietadla a expirácia starej ponuky',()=>{
  const {E,S}=fixture();S.money=1000000;E.airBuy('feeder','PP');
  const x=E.airState().planes[0],q=E.airOffers(x.id)[0];
  x.minutes=3599;assert.ok(E.airDispatch(x.id,q.code));
  assert.equal(E.airService(x.id),'');assert.equal(E.airOffers(x.id).length,0);
  advance(E,x.serviceUntil);assert.equal(x.minutes,0);
  advance(E,1440);assert.ok(E.airDispatch(x.id,q.code));
  assert.equal(E.airSell(x.id),'');assert.ok(E.airSell(x.id));
});
