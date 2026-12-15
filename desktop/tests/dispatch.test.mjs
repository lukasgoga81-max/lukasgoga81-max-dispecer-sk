import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:1500000,items:[['man-tgs-41'],['tatra-phoenix']],staff:[['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','free');
  S.market.orders=[];S.market.sites=[];S.events=[];
  return {E,S,v:S.vehicles[0],w:S.vehicles[1]};
}
const steps=(E,n)=>{for(let i=0;i<n;i++)E.step();};
function offer(E,S,from,to,opts={}){
  const o={id:S.nid++,title:'Štrk',cargo:'gravel',eq:'tipper',w:10,from,to,km:Math.round(E.km(from,to)),pay:500,cls:'tipper',dh:18,exp:S.t+500,client:'Test',payer:'A',terms:14,...opts};
  S.market.orders.push(o);return o;
}
function auto(E,S,off=[]){E.setAuto({on:true,minProfit:0,maint:false,off});E.S=E.migrate(S);S.market.orders=S.market.orders.filter(o=>!o.intl);}
test('stratégia zisku a vyťaženia mení poradie a automatika rešpektuje zvolenú stratégiu',()=>{
  const {E,S,v,w}=fixture(),a=offer(E,S,'KE','PO'),b=offer(E,S,'PO','KE');
  for(const [o,hourly] of [[a,140],[b,100]]){
    const e=E.estimate(v,E.P(v.drv),o);o.pay=e.cost+hourly*Math.max(1,e.time/60);
  }
  E.setAuto({minProfit:0,strategy:'profit'});assert.equal(E.dispatchAdvice(v.id).candidates[0].oid,a.id);
  E.setAuto({strategy:'utilization'});const c=E.dispatchAdvice(v.id).candidates[0];assert.equal(c.oid,b.id);assert.equal(c.share,1);assert.equal(c.est.empty,0);
  auto(E,S,[w.id]);steps(E,30);assert.equal(S.jobs.find(j=>j.vid===v.id)?.order.id,b.id);
  assert.ok(S.market.orders.some(o=>o.id===a.id));
});
test('odporúčanie neodpisuje peniaze ani ponuky a vysvetľuje nevyhovujúce jazdy',()=>{
  const {E,S,v}=fixture();
  offer(E,S,'PO','KE',{pay:1});offer(E,S,'PO','KE',{eq:'curtain'});
  offer(E,S,'PO','KE',{dh:.1});offer(E,S,'BA','KE',{pay:10000,dh:72});offer(E,S,'PO','KE',{intl:true});
  const valid=offer(E,S,'PO','KE',{pay:1000});
  E.setAuto({minProfit:100,maxEmpty:50,intl:false});
  const before=JSON.stringify(S.market.orders),money=S.money;
  const a=E.dispatchAdvice(v.id);assert.equal(a.total,6);assert.equal(a.eligible,1);assert.equal(a.candidates[0].oid,valid.id);
  for(const k of ['profit','vehicle','time','empty','intl'])assert.equal(a.rejected[k].n,1,k);
  assert.equal(S.money,money);assert.equal(JSON.stringify(S.market.orders),before);
  E.P(v.drv).busy='test';assert.equal(E.dispatchAdvice(v.id).eligible,0);
});
test('automatika vypraví viac vozidiel na rôzne ponuky a nepoužije vodiča ani ponuku dvakrát',()=>{
  const {E,S,v,w}=fixture(),a=offer(E,S,'PO','KE',{pay:1500}),b=offer(E,S,'PO','PP',{pay:1300});
  auto(E,S);steps(E,30);
  const js=S.jobs.filter(j=>[a.id,b.id].includes(j.order?.id));
  assert.equal(js.length,2);assert.equal(new Set(js.map(j=>j.vid)).size,2);assert.equal(new Set(js.map(j=>j.did)).size,2);
  assert.equal(S.market.orders.filter(o=>[a.id,b.id].includes(o.id)).length,0);
});
test('neuskutočniteľná rezervácia neblokuje návrat na servis',()=>{
  const {E,S,v,w}=fixture();v.city='KE';const o=offer(E,S,'KE','BA',{pay:10000});
  assert.equal(E.saveCalendar({kind:'order',offerId:o.id,vid:v.id,did:v.drv,start:30,end:120}),'');
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,serviceCity:'PO',source:'local',start:360,end:660}),'');
  auto(E,S,[w.id]);steps(E,30);
  const x=E.calendarPlans().find(p=>p.kind==='order');assert.equal(x.status,'failed');assert.match(x.reason,/návrat na servis/);
  assert.ok(S.market.orders.some(p=>p.id===o.id));
  for(let i=0;i<330;i++){S.market.orders=[];E.step();}
  assert.equal(v.city,'PO');assert.equal(E.calendarPlans().find(p=>p.kind==='service').status,'running');
});
test('prehľad meria dokončené cestné jazdy a presuny, neúplné a staré záznamy sa vynechajú',()=>{
  let {E,S,v}=fixture();v.city='KE';const o=offer(E,S,'PO','PP',{pay:1000});
  assert.equal(E.acceptOrder(o.id,v.id,v.drv),'');for(let i=0;i<1000&&v.status!=='idle';i++)E.step();
  assert.equal(E.relocate(v.id,v.drv,'PO'),'');for(let i=0;i<1000&&v.status!=='idle';i++)E.step();
  const r=E.dispatchUtilization(7).total;assert.equal(r.orders,1);assert.equal(r.moves,1);assert.ok(r.loaded>0&&r.empty>0);assert.equal(r.share,r.loaded/(r.loaded+r.empty));
  const rows=S.economy.rows;rows.push({...rows[0],key:'legacy',legacy:true},{...rows[0],key:'old',end:S.t-8*1440});
  const f=E.dispatchUtilization(7).total;assert.equal(f.partial,1);assert.equal(f.empty,r.empty);assert.equal(f.loaded,r.loaded);
  assert.equal(E.dispatchUtilization(30).total.moves,2);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.dispatchUtilization(7).total.loaded,r.loaded);
});
test('staré uloženia zachovajú stratégiu zisku, nové predvolia vyťaženie a zmena prežije migráciu',()=>{
  const {E,S}=fixture();assert.equal(S.auto.strategy,'utilization');delete S.auto.strategy;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));assert.equal(E.S.auto.strategy,'profit');
  E.setAuto({strategy:'utilization'});E.S=E.migrate(JSON.parse(JSON.stringify(E.S)));assert.equal(E.S.auto.strategy,'utilization');
});
