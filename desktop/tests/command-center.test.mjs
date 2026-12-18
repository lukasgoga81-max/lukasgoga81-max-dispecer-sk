import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=81245;
  const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const name of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'command'},{name:'Operačné centrum',hq:'PO',ico:'12345678'},{money:1500000,items:[['man-tgs-41'],['tatra-phoenix']],staff:[['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','career');
  S.market.orders=[];S.market.sites=[];S.events=[];
  return {E,S,v:S.vehicles[0],w:S.vehicles[1]};
}
test('Operačný presun skupiny: trasa, náklady, jedineční vodiči, atómový príkaz, uloženie a prejazd',()=>{
  let {E,S,v,w}=fixture();assert.equal(S.career.level,1);
  const ids=[v.id,w.id],stops=['KE','PP','PO'],cash=S.money;
  assert.ok(E.commandMoveQuote([v.id,v.id],stops).error);
  assert.ok(E.commandMoveQuote(ids,['unknown']).error);
  assert.ok(E.commandMoveQuote(ids,['constructor']).error);
  assert.ok(E.commandMoveQuote(ids,['KE','KE']).error);
  const q=E.commandMoveQuote(ids,stops);assert.equal(q.error,'');
  assert.equal(q.rows.length,2);assert.equal(new Set(q.rows.map(r=>r.did)).size,2);assert.equal(q.rows[0].legs.length,3);assert.ok(q.km>0&&q.cost>q.direct&&q.minutes>0);
  assert.equal(S.money,cash);assert.equal(S.jobs.length,0);
  assert.ok(E.commandMove(ids,stops,'invalid'));assert.equal(S.jobs.length,0);
  const stk=w.stk;w.stk=S.t-1;assert.ok(E.commandMove(ids,stops,q.signature));assert.equal(S.jobs.length,0);assert.equal(S.money,cash);w.stk=stk;
  assert.equal(E.commandMove(ids,stops,q.signature),'');
  assert.equal(S.jobs.length,2);assert.equal(S.money,cash);assert.equal(new Set(S.jobs.map(j=>j.did)).size,2);
  for(const j of S.jobs){assert.equal(j.command,true);assert.deepEqual([...j.steps.map(s=>s.to)],stops);}
  for(let i=0;i<80;i++)E.step();
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;
  for(let i=0;i<6000&&S.jobs.some(j=>j.command);i++)E.step();
  assert.ok(!S.jobs.some(j=>j.command));for(const id of ids)assert.equal(E.V(id).city,'PO');
  const used=E.dispatchUtilization(7).total;assert.equal(used.moves,2);assert.ok(Math.abs(used.empty-q.km)<.01,used.empty+' vs '+q.km);
});
test('Nedostatok vodičov alebo rezervácia zablokuje celú skupinu, bez čiastočného vypravenia',()=>{
  const {E,S,v,w}=fixture(),ids=[v.id,w.id],stops=['KE'];
  const wdriver=E.P(w.drv);wdriver.busy='test';
  const q=E.commandMoveQuote(ids,stops);assert.ok(q.error);
  assert.ok(E.commandMove(ids,stops,q.signature));assert.equal(S.jobs.length,0);
  wdriver.busy=null;
  assert.equal(E.saveCalendar({kind:'block',resource:'v:'+w.id,start:S.t+15,end:S.t+240,note:'Rezerva'}),'');
  assert.ok(E.commandMoveQuote(ids,stops).error);assert.equal(S.jobs.length,0);
});
test('Priamy náklad z mapy: skutočná ponuka, vhodná súprava, odhad bez finančného pohybu, iba jedno prijatie',()=>{
  const {E,S,v,w}=fixture();w.city='BA';
  const o={id:S.nid++,title:'Štrk',cargo:'gravel',eq:'tipper',w:10,from:'PO',to:'KE',km:E.km('PO','KE'),pay:1500,cls:'tipper',dh:18,exp:S.t+500,client:'Test',payer:'A',terms:14};
  S.market.orders.push(o,{...o,id:S.nid++,contractId:91},{...o,id:S.nid++,exp:S.t});
  assert.equal(E.commandSpotOrders('PO').length,1);assert.equal(E.commandSpotOrders('KE').length,0);
  const cash=S.money,q=E.commandOrderQuote([w.id,v.id],o.id);
  assert.equal(q.error,'');assert.equal(q.vid,v.id);assert.equal(q.est.empty,0);assert.ok(q.est.profit>0);assert.equal(S.money,cash);
  assert.ok(E.commandAcceptOrder(o.id,q.vid,-1));assert.equal(S.jobs.length,0);
  assert.equal(E.commandAcceptOrder(o.id,q.vid,q.did),'');assert.equal(S.jobs[0].order.id,o.id);assert.ok(S.jobs[0].command);
  assert.ok(E.commandAcceptOrder(o.id,w.id,w.drv));assert.equal(S.jobs.length,1);assert.equal(S.money,cash);
});
