import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(pack=1,hq='BA'){
  let seed=1978234;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f+'.js',import.meta.url),'utf8'),c);
  const {ENGINE:E,DATA:D}=c.window,S=E.newState({id:'test'},{name:'Test',hq,ico:'12345678'},D.START_PACKS[pack],'normalna','free');
  return {E,D,S};
}
const steps=(E,n)=>{for(let i=0;i<n;i++)E.step();};
const vehicle=(S,cls)=>S.vehicles.find(v=>v.cat===cls);
const allocate=(S,v)=>[{vid:v.id,drivers:[v.drv]}];
const near=(a,b,t=.02)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
function plant(S){return S.market.contracts.find(c=>c.hub==='vw'&&c.type==='plant'&&c.shift==='one');}
function driver(S,v){return S.staff.find(p=>p.id===v.drv);}
function addCopy(S,v){
  const n=JSON.parse(JSON.stringify(v));n.id=S.nid++;n.plate='TEST'+n.id;n.drv=null;n.job=null;n.status='idle';n.trl=null;S.vehicles.push(n);return n;
}
function addDriver(S,base){
  const p=JSON.parse(JSON.stringify(base));p.id=S.nid++;p.n='Vodič '+p.id;p.busy=null;p.absent=null;p.day=0;p.cont=0;S.staff.push(p);return p;
}
test('32 ponúk, 20 modelových klientov, 5 tendrov, reálne okruhy a nosnosť',()=>{
  const {E,D,S}=fixture(),local=S.market.contracts.filter(c=>c.dedicated);assert.equal(local.length,32);assert.equal(S.market.rfq.length,5);
  assert.equal(new Set(local.map(c=>c.hub)).size,20);
  assert.equal(new Set(local.map(c=>c.type)).size,6);
  assert.deepEqual([...new Set(local.map(c=>c.shift))].sort(),['one','three','two']);
  for(const q of [...local,...S.market.rfq]){
    assert.ok(q.dedicated&&q.commodity&&D.LOGISTICS_HUBS.some(h=>h.id===q.hub));
    assert.equal(q.stops[0].node,q.from);assert.equal(q.stops.at(-1).node,q.from);
    assert.ok(q.stops.every(x=>E.CITY[x.node]&&x.minutes>0));
    let w=0;for(let i=0;i<q.stops.length;i++){const st=q.stops[i];w+=st.pick-st.drop;assert.ok(w>=-.001&&w<=q.w+.001);if(i<q.legs.length){near(q.legs[i].w,w);assert.equal(q.legs[i].loaded,w>.001);}}
    near(w,0);near(q.legs.reduce((s,x)=>s+x.km,0),q.km,.06);
    assert.ok(q.time*1.25+20<=471&&q.minDaily>0&&q.shifts===E.LOG_SHIFT[q.shift].length);
  }
  assert.ok(S.market.contracts.some(c=>c.type==='retail'&&c.cls==='c12'&&c.stops.length>=4));
  assert.ok(S.market.contracts.some(c=>c.type==='plant'&&c.shift==='three'));
});
test('podpis vyžaduje kompatibilnú kapacitu, blokuje burzu, kalendár aj predaj; opakované hodinové okruhy',()=>{
  const {E,S}=fixture(),c=plant(S),v=vehicle(S,'c12'),p=driver(S,v);
  assert.ok(c&&v);const n=S.contracts.length;
  assert.notEqual(E.acceptContract(c.id), '');assert.equal(S.contracts.length,n);
  assert.notEqual(E.acceptContract(c.id,allocate(S,vehicle(S,'tractor'))),'');
  assert.equal(E.acceptContract(c.id,allocate(S,v)),'');
  assert.equal(E.logisticsVehicle(v),c);assert.equal(E.logisticsDriver(p),c);
  const other=S.market.contracts.find(x=>x.type==='plant'&&x.shift==='one');assert.notEqual(E.acceptContract(other.id,allocate(S,v)),'');
  assert.match(E.vehicleIssue(v),/Zmluvná/);
  const o=S.market.orders.find(o=>!o.intl&&o.eq==='curtain'&&o.w<=E.equipOf(v).pay);
  assert.notEqual(E.acceptOrder(o.id,v.id,p.id),'');
  assert.notEqual(E.saveCalendar({kind:'move',vid:v.id,did:p.id,to:'TT',start:60,end:120}),'');
  assert.notEqual(E.sell('vehicle',v.id),'');assert.notEqual(E.fire(p.id),'');
  assert.equal(E.logisticsCalendar(0,1440).filter(x=>x.keys.includes('v:'+v.id)).length,1);
  steps(E,480);assert.ok(c.runs>=4);assert.ok(c.returns>0&&c.revenue>0&&c.loaded>0);
  assert.equal(S.recv.filter(x=>x.contractId===c.id).length,0);
  assert.ok(c.pending.length>=4);
  const revenue=c.revenue;c.nextBill=S.t+10;steps(E,20);
  const invoices=S.recv.filter(x=>x.contractId===c.id);assert.equal(invoices.length,1);near(invoices[0].amt,c.billed);
  assert.ok(c.billed>=revenue-.01);assert.ok(invoices[0].ecoItems.length>=4);
  const rows=E.economyRows().filter(x=>invoices[0].ecoItems.some(i=>i.key===x.key));assert.ok(rows.every(x=>x.invoice?.id===invoices[0].id));near(rows.reduce((n,r)=>n+r.revenue,0),invoices[0].amt);
  assert.equal(E.factor(invoices[0].id),'');near(rows.reduce((n,r)=>n+r.cash,0),invoices[0].amt);
  steps(E,20);assert.equal(S.recv.filter(x=>x.contractId===c.id).length,1);
});
test('12 t distribúcia obsluhuje predajne, znižuje hmotnosť a vezie vratné obaly; sadzba za km a manipulácie',()=>{
  const {E,S}=fixture(1,'SC'),c=S.market.contracts.find(c=>c.hub==='lidl'&&c.type==='retail'&&c.cls==='c12'),v=vehicle(S,'c12');
  assert.ok(c);assert.equal(E.acceptContract(c.id,allocate(S,v)),'');
  const expected=c.legs.reduce((s,l)=>s+l.km,0)*c.kmRate+c.stops.reduce((s,x)=>s+x.ops,0)*c.opRate;
  let observed=false;for(let i=0;i<480;i++){E.step();const j=S.jobs.find(j=>j.order?.contractId===c.id);if(j&&j.onboard>0&&j.onboard<c.w)observed=true;}
  assert.ok(observed&&c.runs>=1&&c.stopsDone>=2&&c.returns>0);
  near(c.pending[0].amount,expected,.04);assert.equal(v.city,c.from);
});
test('dve a tri zmeny potrebujú rozdielnych vodičov; skutočné striedanie a korektná výmena',()=>{
  const {E,S}=fixture(),c=S.market.contracts.find(c=>c.type==='plant'&&c.shift==='three'),v=vehicle(S,'c12'),p=driver(S,v),p2=addDriver(S,p),p3=addDriver(S,p);
  assert.ok(c);v.city=c.from;assert.notEqual(E.acceptContract(c.id,[{vid:v.id,drivers:[p.id,p.id,p3.id]}]),'');
  assert.equal(E.acceptContract(c.id,[{vid:v.id,drivers:[p.id,p2.id,p3.id]}]),'');
  const d=new Set();for(let i=0;i<1440;i++){E.step();const j=S.jobs.find(j=>j.order?.contractId===c.id);if(j)d.add(j.did);}
  assert.deepEqual([...d].sort(),[p.id,p2.id,p3.id].sort());
  while(v.status==='job')E.step();
  const replacement=addCopy(S,v),np=addDriver(S,p);
  assert.equal(E.replaceLogistics(c.id,0,{vid:replacement.id,drivers:[np.id,p2.id,p3.id]}),'');
  assert.equal(E.logisticsVehicle(v),null);assert.equal(E.logisticsVehicle(replacement),c);assert.equal(E.logisticsDriver(p),null);
});
test('výberové konanie zmluvných kapacít: kontrola všetkých zdrojov pri uzávierke a aktivácia jedného kontraktu',()=>{
  const {E,S}=fixture(),q=S.market.rfq.find(x=>x.cls==='c12');
  // Ak náhodná burza neponúkne 12 t, použijeme platnú ponuku z katalógu ako modelový tender.
  const offer=q||{...plant(S),id:S.nid++,big:true,lanes:2,deadline:S.t+1,minRep:70};if(!q)S.market.rfq.push(offer);
  const v=vehicle(S,'c12'),p=driver(S,v),a=[];
  for(let i=0;i<offer.lanes;i++){const x=i?addCopy(S,v):v;const ids=[];for(let j=0;j<offer.shifts;j++)ids.push(i===0&&j===0?p.id:addDriver(S,p).id);a.push({vid:x.id,drivers:ids});}
  const bid=Math.ceil(offer.base*.6);
  assert.notEqual(E.rfqBid(offer.id,bid,a.slice(1)),'');
  assert.equal(E.rfqBid(offer.id,bid,a),'');
  assert.equal(E.logisticsVehicle(v),null);
  offer.deadline=S.t+1;S.rep=100;E.step();
  assert.ok(S.rfqResults.some(r=>r.id===offer.id&&r.won));
  const c=S.contracts.find(c=>c.dedicated&&c.big);
  assert.ok(c);assert.equal(c.slots.length,offer.lanes);assert.equal(c.minDaily,bid);
  for(const x of a)assert.equal(E.logisticsVehicle(E.V(x.vid)),c);
});
test('migrácia a ukončenie počas okruhu: staré zmluvy zachované, rozbehnutá jazda a vyúčtovanie presne raz',()=>{
  const {E,S}=fixture(),c=plant(S),v=vehicle(S,'c12');
  const legacy={id:S.nid++,status:'active',start:0,until:99999,vid:null,did:null,days:[1],hour:8,from:'BA',to:'TT',pay:300,runs:0,missed:0};S.contracts.push(legacy);
  assert.equal(E.acceptContract(c.id,allocate(S,v)),'');steps(E,30);
  assert.ok(S.jobs.some(j=>j.order?.contractId===c.id));
  const raw=JSON.parse(JSON.stringify(S));delete raw.market.logisticsPack;
  E.S=E.migrate(raw);const sc=E.S.contracts.find(x=>x.id===c.id);
  assert.equal(JSON.stringify(E.S.contracts.find(x=>x.id===legacy.id)),JSON.stringify(legacy));
  assert.equal(E.cancelContract(sc.id),'');assert.equal(sc.status,'closing');
  for(let i=0;i<300&&sc.status==='closing';i++)E.step();
  assert.equal(sc.status,'cancelled');assert.equal(E.logisticsVehicle(E.V(v.id)),null);
  assert.equal(E.S.recv.filter(x=>x.contractId===sc.id).length,1);const billed=sc.billed;
  steps(E,60);assert.equal(sc.billed,billed);
});
test('zmluvný klient rešpektuje plánovaný servis a zabezpečí platený návrat do centrály',()=>{
  const {E,S}=fixture(1,'PO'),c=S.market.contracts.find(c=>c.hub==='coop'&&c.type==='retail'&&c.cls==='c12')||plant(S),v=vehicle(S,'c12');
  v.city='KE';assert.equal(E.acceptContract(c.id,allocate(S,v)),'');
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,serviceCity:'PO',start:600,end:900,source:'local'}),'');
  const o={id:S.nid++,title:'Platený návrat',cargo:'pallets',eq:'dry',w:2,from:'KE',to:'PO',km:E.km('KE','PO'),pay:1000,cls:'c12',dh:20,exp:500,client:'Test',payer:'A',terms:30};
  S.market.orders=[o];steps(E,10);
  assert.equal(S.jobs.find(j=>j.vid===v.id)?.order.id,o.id);
  steps(E,590);assert.equal(v.city,'PO');assert.equal(E.calendarPlans()[0].status,'running');
  assert.equal(E.logisticsVehicle(v),c);
});
test('garantovaná odmena sa doplatí len za skutočnú dostupnosť a ani pri ďalšom dni sa neduplikuje',()=>{
  const {E,S}=fixture(),c=plant(S),v=vehicle(S,'c12');
  c.minDaily=1000;v.city=c.from;assert.equal(E.acceptContract(c.id,allocate(S,v)),'');
  steps(E,1079);
  const rec=c.slots[0].days[0],earned=rec.earned,floor=c.minDaily*Math.min(1,rec.available/480);
  assert.ok(rec.available>200&&rec.available<=480);assert.ok(floor>earned);
  E.step();
  const top=c.pending.filter(x=>x.key.startsWith('lg:'));assert.equal(top.length,1);near(top[0].amount,floor-earned);
  const rev=c.revenue;steps(E,10);near(c.revenue,rev);
});

test('obstaranie: všetky triedy kontraktov majú kompatibilný leasingový katalóg; nábor a cenová ponuka bez zmien stavu',()=>{
  const {E,D,S}=fixture();const snapshot=JSON.stringify(S);
  for(const c of [...S.market.contracts.filter(c=>c.dedicated),...S.market.rfq]){
    const opts=E.logisticsLeaseOptions(c);assert.ok(opts.length,c.cls+' '+c.eq);
    for(const q of opts){assert.ok(q.down>0&&q.monthly>0&&q.minutes>0);const [v,tr]=q.items.map(x=>D.MI[x.model]);assert.equal(v.cat,c.cls);
      if(c.cls==='tractor'){assert.equal(tr.cat,'trailer');assert.ok(tr.eq.includes(c.eq)&&tr.pay>=c.w);}else assert.ok(v.pay>=c.w);
      near(q.down,q.items.reduce((n,a)=>n+Math.round(a.price*.2),0));
    }
    const a=Array.from({length:c.lanes},()=>({lease:opts[0].key,drivers:Array(c.shifts).fill('hire')})),p=E.logisticsPlan(c,a);
    assert.equal(p.nHire,c.lanes*c.shifts);assert.ok(p.upfront>p.down);assert.ok(p.salary>0);assert.ok(p.monthly>0);
  }
  assert.equal(JSON.stringify(S),snapshot);
});
test('podpis s leasingom a náborom je atómový, technika chránená, zmluva začne po dodaní a mzdy sa účtujú bežne',()=>{
  const {E,S}=fixture(1,'BA'),c=plant(S),q=E.logisticsLeaseOptions(c)[0],a=[{lease:q.key,drivers:['hire']}];
  const money0=S.money;S.money=1;const snapshot=JSON.stringify(S);assert.match(E.acceptContract(c.id,a),/hotovosti/);assert.equal(JSON.stringify(S),snapshot);
  S.money=Math.max(money0,100000);const n=S.vehicles.length,pn=S.staff.length,ln=S.leases.length,balance=S.money,plan=E.logisticsPlan(c,a);
  assert.equal(E.acceptContract(c.id,a),'');near(balance-S.money,plan.upfront);assert.equal(S.vehicles.length,n+1);assert.equal(S.staff.length,pn+1);assert.equal(S.leases.length,ln+1);
  const v=E.V(c.slots[0].vid),p=E.P(c.slots[0].drivers[0]);assert.equal(v.status,'delivery');assert.equal(p.sal,plan.salary);assert.ok(E.hasLic(p,'C'));assert.equal(E.logisticsVehicle(v),c);assert.equal(E.logisticsDriver(p),c);assert.equal(c.start,plan.minutes);assert.equal(c.until-c.start,c.months*30*1440);assert.equal(c.procurement[0].upfront,plan.upfront);
  assert.notEqual(E.fire(p.id),'');steps(E,c.start-1);assert.equal(c.runs,0);assert.equal(c.missed,0);assert.equal(v.status,'delivery');
  steps(E,1440);assert.ok(c.runs>0);assert.equal(E.cancelContract(c.id),'');while(c.status==='closing')steps(E,1);assert.ok(S.staff.includes(p)&&S.leases.some(l=>l.aid===v.id&&l.left>0));assert.equal(E.logisticsVehicle(v),null);
});
test('leasing ťahača aj návesu: obe dodávky, správna výbava, výmena a pretrvanie záväzkov po výpovedi',()=>{
  const {E,S}=fixture(),c=S.market.contracts.find(c=>c.cls==='tractor'&&c.lanes===1),q=E.logisticsLeaseOptions(c)[0],a=[{lease:q.key,drivers:Array(c.shifts).fill('hire')}];S.money=500000;
  const old=S.leases.length;assert.equal(E.acceptContract(c.id,a),'');const v=E.V(c.slots[0].vid),t=E.T(v.trl);assert.equal(S.leases.length,old+2);assert.equal(t.on,v.id);assert.equal(t.status,'delivery');assert.equal(v.status,'delivery');assert.ok(E.equipOf(v).eq.includes(c.eq));assert.notEqual(E.sell('trailer',t.id),'');assert.notEqual(E.uncouple(v.id),'');
  const saved=JSON.parse(JSON.stringify(S));E.S=E.migrate(saved);const cc=E.S.contracts.find(x=>x.id===c.id);assert.equal(E.logisticsVehicle(E.V(v.id)),cc);assert.equal(E.T(t.id).on,v.id);
  steps(E,cc.start+1440);assert.ok(cc.runs>=1);while(E.V(v.id).status==='job')steps(E,1);const before=E.S.leases.length;
  assert.equal(E.replaceLogistics(cc.id,0,{lease:q.key,drivers:cc.slots[0].drivers.slice()}),'');assert.equal(E.S.leases.length,before+2);assert.notEqual(cc.slots[0].vid,v.id);assert.equal(E.logisticsVehicle(E.V(v.id)),null);
});
test('tender s obstaraním: žiadne poplatky pred výhrou, výhra vykoná celý plán; nedostatok hotovosti ho zamietne',()=>{
  for(const fund of [true,false]){
    const {E,S}=fixture();S.money=900000;S.rep=100;const q=S.market.rfq[0],option=E.logisticsLeaseOptions(q)[0],allocation=Array.from({length:q.lanes},()=>({lease:option.key,drivers:Array(q.shifts).fill('hire')}));const counts=[S.vehicles.length,S.staff.length,S.leases.length],cash=S.money;
    assert.equal(E.rfqBid(q.id,Math.ceil(q.base*.6),allocation),'');assert.deepEqual([S.vehicles.length,S.staff.length,S.leases.length],counts);assert.equal(S.money,cash);assert.equal(q.allocation[0].drivers[0],'hire');
    if(!fund)S.money=0;q.deadline=S.t+1;E.step();const result=S.rfqResults.find(r=>r.id===q.id);assert.equal(result.won,fund);
    if(fund){const c=S.contracts.find(x=>x.id!==q.id&&x.big);assert.ok(c);assert.equal(c.slots.length,q.lanes);assert.equal(S.staff.length,counts[1]+q.lanes*q.shifts);assert.equal(S.vehicles.length,counts[0]+q.lanes);}
    else{assert.match(result.reason,/hotovosti/);assert.deepEqual([S.vehicles.length,S.staff.length,S.leases.length],counts);}
  }
});

test('neúspešný tender nespôsobí nákup ani nábor',()=>{
  const {E,S}=fixture();S.money=900000;S.rep=100;const q=S.market.rfq[0],option=E.logisticsLeaseOptions(q)[0],a=Array.from({length:q.lanes},()=>({lease:option.key,drivers:Array(q.shifts).fill('hire')})),counts=[S.vehicles.length,S.staff.length,S.leases.length];
  assert.equal(E.rfqBid(q.id,Math.floor(q.base*1.6),a),'');q.deadline=S.t+1;E.step();assert.equal(S.rfqResults.find(r=>r.id===q.id).won,false);assert.deepEqual([S.vehicles.length,S.staff.length,S.leases.length],counts);
});

test('zmluvná flotila: nočný zákazkový list na depe nevyžaduje zrušenie kontraktu',()=>{
  const {E,S}=fixture(),c=plant(S),v=vehicle(S,'c12');
  v.city=c.from;assert.equal(E.acceptContract(c.id,allocate(S,v)),'');
  v.svcAt=v.odo-15000;
  const tasks=[{task:'service',source:'local'}],slot=E.suggestWorkshopSlot('vehicle',v.id,tasks,S.t+1);
  assert.ok(slot);assert.equal(slot.city,c.from);assert.equal(E.contractServiceFree(v,slot.start,slot.end),true);
  assert.equal(E.saveWorkshopBundle('vehicle',v.id,tasks,slot.start),'');
  const plan=E.calendarPlans().find(x=>x.resource==='v:'+v.id);assert.equal(plan.serviceCity,c.from);
  steps(E,slot.end-S.t+1);assert.equal(plan.status,'done');assert.equal(E.logisticsVehicle(v),c);assert.equal(E.wearOf(v),0);
});
test('zmluvné vozidlo: mobilný servis v depe, zákazka sa nezruší a výjazd sa eviduje v dielni',()=>{
  const {E,S}=fixture(),c=plant(S),v=vehicle(S,'c12');
  v.city=c.from;assert.equal(E.acceptContract(c.id,allocate(S,v)),'');
  const support=addCopy(S,v);support.cat='van';support.model='service-sprinter';support.city=c.from;support.svcAt=support.odo;support.components={};support.tyres={type:'celorocne',km:0,life:1};support.fuel=60;
  const d=addDriver(S,driver(S,v));d.lic=['B'];
  v.svcAt-=10000;
  assert.equal(E.serviceFleet(support),true);
  assert.notEqual(E.orderFit(support,{eq:'express',w:0}),'');
  const r=E.supportQuote('vehicle',v.id,support.id,d.id,'service');assert.ok(!r.error,r.error);
  assert.equal(E.dispatchSupport('vehicle',v.id,support.id,d.id,'service'),'');
  assert.equal(v.status,'field-service');assert.equal(E.logisticsVehicle(v),c);
  assert.ok(S.jobs.some(j=>E.workshopJourney(j)&&j.support?.id===v.id));
  steps(E,r.eta-S.t+1);assert.notEqual(v.status,'field-service');assert.ok(E.wearOf(v)<1);assert.ok(!S.jobs.some(j=>j.support?.id===v.id));
  assert.equal(E.logisticsVehicle(v),c);assert.ok(E.workshopState().history.some(x=>x.aid===v.id&&x.status==='done'));
});

function nonstopFixture(){
  const {E,S}=fixture(),c=S.market.contracts.find(c=>c.type==='plant'&&c.shift==='three'),v=vehicle(S,'c12'),p=driver(S,v);
  v.city=c.from;c.days=[0,1,2,3,4,5,6];
  assert.equal(E.acceptContract(c.id,[{vid:v.id,drivers:[p.id,addDriver(S,p).id,addDriver(S,p).id]}]),'');
  return {E,S,c,v};
}
test('24 h: náhradná kapacita pri servise, iba jeden okruh, uloženie, návrat pôvodného vozidla',()=>{
  let {E,S,c,v}=nonstopFixture();const spare=addCopy(S,v),vid=v.id,sid=spare.id,cid=c.id;
  v.svcAt=v.odo-15000;const tasks=[{task:'service',source:'local'}],slot=E.suggestWorkshopSlot('vehicle',vid,tasks,S.t+1);
  assert.ok(slot);assert.equal(E.contractServiceFree(v,slot.start,slot.end),false);
  assert.equal(E.saveWorkshopBundle('vehicle',vid,tasks,slot.start),'');
  steps(E,slot.start-S.t+10);
  assert.equal(E.calendarPlans()[0].status,'running');assert.equal(v.status,'service');
  assert.equal(c.slots[0].replacement.vid,sid);assert.equal(E.logisticsVehicle(spare),c);assert.notEqual(E.sell('vehicle',sid),'');
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));S=E.S;c=S.contracts.find(x=>x.id===cid);v=E.V(vid);
  assert.equal(E.logisticsVehicle(E.V(sid)),c);let spareRan=false;
  for(let i=0;i<800;i++){
    E.step();const jobs=S.jobs.filter(j=>j.order?.contractId===cid);
    assert.ok(jobs.length<=1);if(jobs.some(j=>j.vid===sid))spareRan=true;
    if(!c.slots[0].replacement&&E.calendarPlans()[0].status==='done')break;
  }
  assert.ok(spareRan,'náhradné vozidlo musí vykonať reálny okruh');
  assert.equal(E.calendarPlans()[0].status,'done');assert.equal(c.slots[0].vid,vid);assert.equal(c.slots[0].replacement,undefined);
  assert.equal(E.logisticsVehicle(E.V(sid)),null);assert.equal(E.logisticsVehicle(v),c);
});
test('0.75: no backup does not prevent servicing, replacement request persists and no automatic purchase',()=>{
  const {E,S,c,v}=nonstopFixture();v.svcAt=v.odo-15000;
  const tasks=[{task:'service',source:'local'}],slot=E.suggestWorkshopSlot('vehicle',v.id,tasks,S.t+1),count=S.vehicles.length;
  assert.ok(slot);assert.equal(E.saveWorkshopBundle('vehicle',v.id,tasks,slot.start),'');
  steps(E,slot.start-S.t+10);
  const r=c.slots[0].replacement;assert.ok(r);assert.equal(r.vid,null);assert.equal(E.calendarPlans()[0].status,'running');
  assert.equal(S.vehicles.length,count);assert.equal(v.status,'service');
  const spare=addCopy(S,v);spare.status='idle';steps(E,20);
  assert.equal(c.slots[0].replacement.vid,spare.id);assert.equal(E.calendarPlans()[0].status,'running');
});
test('24 h: mobilná oprava vyžiada náhradu aj bez plánovaného zákazkového listu',()=>{
  const {E,S,c,v}=nonstopFixture(),spare=addCopy(S,v),support=addCopy(S,v);
  support.cat='van';support.model='service-sprinter';support.city='BA';support.svcAt=support.odo;support.components={};support.tyres={type:'celorocne',km:0,life:1};support.fuel=60;
  const d=addDriver(S,driver(S,v));d.lic=['B'];
  v.svcAt-=10000;const q=E.supportQuote('vehicle',v.id,support.id,d.id,'service');assert.ok(!q.error,q.error);
  assert.equal(E.dispatchSupport('vehicle',v.id,support.id,d.id,'service'),'');E.step();
  assert.equal(v.status,'field-service');assert.equal(c.slots[0].replacement.vid,spare.id);
  let carried=false;
  for(let i=0;i<800;i++){
    E.step();const jobs=S.jobs.filter(j=>j.order?.contractId===c.id);assert.ok(jobs.length<=1);
    if(jobs.some(j=>j.vid===spare.id))carried=true;
    if(v.status!=='field-service'&&!c.slots[0].replacement)break;
  }
  assert.ok(carried);assert.equal(c.slots[0].replacement,undefined);assert.equal(E.logisticsVehicle(spare),null);assert.equal(E.logisticsVehicle(v),c);
});
test('0.75: one-shift vehicle can change tyres during a contract shift, spare serves the lane',()=>{
  const {E,S}=fixture(),c=plant(S),v=vehicle(S,'c12');
  v.city=c.from;c.days=[0,1,2,3,4,5,6];assert.equal(E.acceptContract(c.id,allocate(S,v)),'');
  const spare=addCopy(S,v);S.t=c.start;const start=S.t+1;
  assert.equal(E.contractServiceFree(v,start,start+120),false);
  assert.equal(E.saveCalendar({kind:'service',resource:'v:'+v.id,task:'tyre:zimne',source:'local',serviceCity:c.from,start,end:start+120}),'');
  steps(E,10);assert.equal(v.status,'service');assert.equal(c.slots[0].replacement.vid,spare.id);
  let carried=false;
  for(let i=0;i<800;i++){
    E.step();const jobs=S.jobs.filter(j=>j.order?.contractId===c.id);assert.ok(jobs.length<=1);
    if(jobs.some(j=>j.vid===spare.id))carried=true;
    if(v.tyres.type==='zimne'&&!c.slots[0].replacement)break;
  }
  assert.ok(carried);assert.equal(v.tyres.type,'zimne');assert.equal(E.logisticsVehicle(v),c);assert.equal(c.slots[0].replacement,undefined);
});
