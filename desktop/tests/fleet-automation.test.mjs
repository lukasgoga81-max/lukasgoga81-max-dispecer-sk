import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},{money:1500000,items:[['man-tgs-41'],['tatra-phoenix']],staff:[['driver',['B','C1','C']],['driver',['B','C1','C']]]},'normalna','free');
  S.market.orders=[];S.market.sites=[];S.events=[];
  return {E,D,S,v:S.vehicles[0],w:S.vehicles[1]};
}
const steps=(E,n)=>{for(let i=0;i<n;i++)E.step();};
function offer(E,S,from,to,opts={}){
  const o={id:S.nid++,title:'Štrk',cargo:'gravel',eq:'tipper',w:10,from,to,km:Math.round(E.km(from,to)),pay:500,cls:'tipper',dh:18,exp:S.t+500,client:'Test',payer:'A',terms:14,...opts};
  S.market.orders.push(o);return o;
}
function auto(E,S,off=[]){E.setAuto({on:true,minProfit:0,maint:false,off});E.S=E.migrate(S);S.market.orders=S.market.orders.filter(o=>!o.intl);}

function hire(E,S,role){
  assert.equal(E.advertise(role),'');
  const person=S.market.cand.find(x=>x.job===role);
  assert.equal(E.hire(person.id),'');
  return person;
}
test('Autodispečer nepožičia vodiča nepridelenému autu ani pri absencii',()=>{
  const {E,S,v,w}=fixture(),id=v.drv;
  auto(E,S,[w.id]);
  v.drv=null;
  const o=offer(E,S,'PO','KE',{pay:4000});
  assert.equal(E.dispatchAdvice(v.id).eligible,0);
  steps(E,30);assert.equal(v.status,'idle');
  assert.equal(E.assignPermanent('vehicle',v.id,id),'');
  E.P(id).absent={k:'dovolenka',until:S.t+100};
  w.drv=null;steps(E,30);assert.equal(v.status,'idle');
  E.P(id).absent=null;steps(E,30);
  assert.equal(S.jobs.find(j=>j.vid===v.id)?.order.id,o.id);
});
test('Stále pridelenie počas dodávky prežije uloženie aj prevzatie',()=>{
  const {E,S,D,v}=fixture();
  const buy=id=>E.buy(id,null,'cash',D.DEALERS.find(d=>E.dealerModels(d.id).includes(D.MI[id])).id);
  assert.equal(buy('man-tgs-41'),'');assert.equal(buy('jcb-3cx'),'');
  const truck=S.vehicles.at(-1),machine=S.machines.at(-1),driver=v.drv;
  assert.equal(truck.status,'delivery');assert.equal(machine.status,'delivery');
  assert.ok(E.assignPermanent('vehicle',truck.id,driver));
  assert.equal(E.assignPermanent('vehicle',v.id,null),'');
  assert.equal(E.assignPermanent('vehicle',truck.id,driver),'');
  const op=S.staff.find(x=>x.role==='operator')||{...E.P(driver),id:S.nid++,role:'operator',lic:['B','STROJ']};
  if(!S.staff.includes(op))S.staff.push(op);
  assert.ok(E.assignPermanent('machine',machine.id,driver));
  assert.equal(E.assignPermanent('machine',machine.id,op.id),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  steps(E,Math.max(...S.deliveries.map(d=>d.eta))-S.t);
  assert.equal(E.V(truck.id).drv,driver);assert.equal(E.MA(machine.id).op,op.id);
  assert.equal(E.V(truck.id).status,'idle');assert.equal(E.MA(machine.id).status,'idle');
});
test('Garážmajster vytvorí bez schvaľovania len jeden servisný plán',()=>{
  const {E,S,D,v}=fixture();
  v.components.brakes.used=D.CATS[v.cat].svc*E.COMP_DEFS.brakes.life*.97;
  hire(E,S,'garazmajster');
  assert.equal(E.runGarageMaster(),'');
  const r=E.garageInfo().requests.find(r=>r.resource==='v:'+v.id);
  assert.equal(r.automatic,true,r.autoIssue);
  assert.equal(E.calendarPlans().filter(p=>p.keys.includes(r.resource)).length,1);
});
function depot(){
  const {E,S,D}=fixture();
  assert.equal(E.busLicense(),'');
  assert.equal(E.busBuild('PO','depot'),'');
  const p=E.busState();p.facilities[0].readyAt=S.t;
  for(let i=0;i<2;i++)assert.equal(E.busBuy('city12','PO'),'');
  return {E,S,D,p,b:p.fleet[0],c:p.fleet[1]};
}
test('Depo rešpektuje mesačný rozpočet, uloženie a zmenu mesiaca',()=>{
  const {E,S,b,c}=depot();
  assert.equal(E.busMaintenanceInfo().limit,20000);
  assert.ok(E.setBusMaintenance(true,-1));
  assert.equal(E.setBusMaintenance(true,1280),'');
  b.serviceKm=c.serviceKm=30000;
  steps(E,5);assert.ok(b.serviceUntil);assert.equal(c.serviceUntil,null);
  assert.equal(E.busMaintenanceInfo().remaining,0);
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));
  steps(E,125);assert.equal(E.busState().fleet[1].serviceUntil,null);
  assert.equal(E.busMaintenanceInfo().spent,1280);
  E.S.t+=31*1440;
  steps(E,5);assert.ok(E.busState().fleet[1].serviceUntil);
  assert.equal(E.busMaintenanceInfo().spent,1280);
});
test('Depo počká na prestávku po poslednom spoji, zohľadní personál',()=>{
  const {E,S,D,p,b}=depot();
  assert.equal(E.busHire('PO'),'');assert.equal(E.busSign('PO-1',b.id,p.drivers[0].id),'');
  const l=p.lines[0];
  const base=E.busServiceQuote(b.id);
  hire(E,S,'mechanik');hire(E,S,'garazmajster');
  const q=E.busServiceQuote(b.id);
  assert.ok(q.price<base.price&&q.duration<base.duration);
  b.serviceKm=.91*D.BUS_MODELS[b.model].serviceKm;
  steps(E,65);assert.ok(l.trip);assert.equal(b.serviceUntil,null);
  steps(E,400);assert.equal(l.missed,0);assert.ok(b.serviceUntil);
  assert.equal(E.busMaintenanceInfo().spent,q.price);
  steps(E,q.duration);assert.equal(b.serviceKm,0);
});
