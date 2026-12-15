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
  const {E,D,S}=fixture();assert.equal(S.market.contracts.length,32);assert.equal(S.market.rfq.length,5);
  assert.equal(new Set(S.market.contracts.map(c=>c.hub)).size,20);
  assert.equal(new Set(S.market.contracts.map(c=>c.type)).size,6);
  assert.deepEqual([...new Set(S.market.contracts.map(c=>c.shift))].sort(),['one','three','two']);
  for(const q of [...S.market.contracts,...S.market.rfq]){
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
