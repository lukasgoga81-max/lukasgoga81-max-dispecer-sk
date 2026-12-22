import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(pack=2){
  let seed=123456789;
  const math=Object.create(Math); math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const c=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});
  for(const f of ['geo.js','data.js','engine.js'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f,import.meta.url),'utf8'),c);
  const E=c.window.ENGINE,D=c.window.DATA,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},D.START_PACKS[pack],'normalna','free');
  return {E,D,S};
}
function valid(E,D,S,o){
  const c=D.CI[o.cargo];assert.ok(c,o.cargo);assert.equal(c.eq,o.eq);assert.equal(E.freightGroup(o),c.group);
  assert.ok(E.CITY[o.from]&&E.CITY[o.to]&&o.from!==o.to);
  assert.ok(o.w>=c.w[0]&&o.w<=c.w[1],o.cargo+': '+o.w);
  assert.ok(Number.isFinite(o.pay)&&o.pay>0&&o.km>0&&o.dh>0&&o.exp>S.t);
  assert.equal(o.km,Math.round(E.km(o.from,o.to)));
  if(o.intl){assert.notEqual(E.countryOf(o.from),E.countryOf(o.to));assert.deepEqual([...o.cc],[E.countryOf(o.from),E.countryOf(o.to)]);if(c.intlMax)assert.ok(E.km(o.from,o.to)<=c.intlMax);}
  else{assert.equal(E.countryOf(o.from),'SK');assert.equal(E.countryOf(o.to),'SK');if(c.maxKm)assert.ok(E.km(o.from,o.to)<=c.maxKm);}
  if(o.materialSiteId){assert.equal(o.intl,undefined);assert.ok(D.MATERIAL_PRODUCTS[o.grade]);assert.equal(o.from,E.materialSite(o.materialSiteId).node);assert.ok(o.w<=19.5);assert.equal(o.transportOnly,true);}
  if(o.adr)assert.ok(c.adr);
}
test('142 rôznych komodít, 14 kategórií a zachované pôvodné ID, výbava a tonáž',()=>{
  const {D}=fixture();assert.equal(D.CARGO.length,142);assert.equal(Object.keys(D.CARGO_GROUPS).length,14);
  assert.equal(new Set(D.CARGO.map(c=>c.id)).size,D.CARGO.length);
  for(const c of D.CARGO){assert.ok(D.CARGO_GROUPS[c.group]&&D.EQUIP[c.eq],c.id);assert.ok(c.w[0]>0&&c.w[1]>=c.w[0]);assert.equal(D.CI[c.id],c);}
  for(const id of ['docs','parts-exp','parcels','pallets','auto','drinks','build-mat','steel','dairy','meat','veg','gravel','sand','soil','chips','salt','grit','machine','adr-fuel','adr-chem','adr-paint','adr-gas'])assert.ok(D.CI[id],id);
});
test('štartovací trh má 108 domácich a 72 medzinárodných ponúk, rozmanitosť a vhodné vozidlá',()=>{
  for(const pack of [0,1,2,3]){
    const {E,D,S}=fixture(pack),dom=S.market.orders.filter(o=>!o.intl),intl=S.market.orders.filter(o=>o.intl);
    assert.equal(dom.length,108);assert.equal(intl.length,72);assert.equal(S.market.cargoPack,1);
    assert.ok(new Set(dom.map(o=>o.group)).size>=12);assert.ok(new Set(intl.map(o=>o.group)).size>=10);
    assert.ok(new Set(dom.map(o=>o.cargo)).size>=45);assert.ok(new Set(intl.map(o=>o.cargo)).size>=35);
    const cc=intl.map(o=>o.cc);assert.ok(cc.some(x=>x[0]==='SK'));assert.ok(cc.some(x=>x[1]==='SK'));assert.ok(cc.some(x=>x[0]!=='SK'&&x[1]!=='SK'));
    assert.equal(new Set(S.market.orders.map(o=>[o.cargo,o.from,o.to].join('|'))).size,S.market.orders.length);
    for(const o of S.market.orders)valid(E,D,S,o);
    if(S.vehicles.length)assert.ok(dom.filter(o=>S.vehicles.some(v=>!E.orderFit(v,o))).length>=10);
    if(pack===2){assert.ok(dom.some(o=>o.materialSiteId));assert.ok(intl.some(o=>o.eq==='tipper'));}
  }
});
test('medzinárodná doprava ponúka potraviny, techniku i pohraničné sklápače; licencia je stále potrebná',()=>{
  const {E,D,S}=fixture(2),v=S.vehicles[0],o=S.market.orders.find(o=>o.intl&&o.eq==='tipper'&&!E.orderFit(v,o));
  assert.ok(o);assert.ok(S.market.orders.some(o=>o.intl&&o.eq==='lowbed'));
  const money=S.money;assert.match(E.acceptOrder(o.id,v.id,v.drv),/licenciu/);assert.equal(S.money,money);
  S.company.euLicense=true;assert.equal(E.acceptOrder(o.id,v.id,v.drv),'');assert.equal(S.jobs.at(-1).order.id,o.id);
  for(let i=0;i<5000&&v.status!=='idle';i++)E.step();
  assert.equal(v.status,'idle');assert.equal(v.city,o.to);assert.equal(S.stats.done,1);
});
test('jednorazová migrácia staršej hry doplní trh bez zmeny aktívnej jazdy, rezervácie a existujúcej ponuky',()=>{
  const {E,S}=fixture(2),v=S.vehicles[0];
  const a=S.market.orders.find(o=>!o.intl&&!E.orderFit(v,o));assert.ok(a);
  assert.equal(E.acceptOrder(a.id,v.id,v.drv),'');
  const reserved=S.market.orders.find(o=>!o.intl&&o.eq==='tipper'&&o.w<=E.equipOf(v).pay&&o.exp>60);
  assert.equal(E.saveCalendar({kind:'order',offerId:reserved.id,vid:v.id,did:v.drv,start:60,end:500}),'');
  const keep=S.market.orders[0],balance=S.money,job=JSON.stringify(S.jobs[0]),cal=JSON.stringify(S.calendar[0]);
  S.market.orders=[keep];delete S.market.cargoPack;
  E.S=E.migrate(JSON.parse(JSON.stringify(S)));const next=E.S;
  assert.equal(next.money,balance);assert.equal(JSON.stringify(next.jobs[0]),job);assert.equal(JSON.stringify(next.calendar[0]),cal);
  assert.equal(JSON.stringify(next.market.orders.find(o=>o.id===keep.id)),JSON.stringify(keep));
  assert.equal(next.market.orders.length,180);assert.equal(new Set(next.market.orders.map(o=>o.id)).size,180);
  next.market.orders.pop();const n=next.market.orders.length;
  E.S=E.migrate(JSON.parse(JSON.stringify(next)));assert.equal(E.S.market.orders.length,n);
});
test('letný trh negeneruje zimné tovary, doplňovanie je dávkované a neprekročí cieľ',()=>{
  const {E,D,S}=fixture();S.t=183*1440;S.market.orders=[];
  assert.equal(E.replenishFreight(false,4),4);assert.equal(E.replenishFreight(true,4),4);
  E.replenishFreight(false);E.replenishFreight(true);
  assert.equal(S.market.orders.length,180);assert.equal(E.replenishFreight(false,4),0);assert.equal(E.replenishFreight(true,4),0);
  assert.ok(S.market.orders.every(o=>!D.CI[o.cargo].winter));
  for(const o of S.market.orders)valid(E,D,S,o);
});

for(const mode of ['rail','ship','air'])test('Automatická prekládka – '+mode,()=>{
  const {E,S}=fixture(); S.money=50000000; S.t=29;
  const city=mode==='rail'?'PO':'BA';
  const a=E.logState();
  if(mode==='rail'){
    const p=E.railwayState();p.licensed=true;
    assert.equal(E.chainBuildTerminal(city),'');
    S.materials.owned.find(f=>f.type==='terminal').readyAt=1;
    assert.equal(E.railBuy('loco','diesel',city),'');
    assert.equal(E.railBuy('wagon','bulk',city),'');
    assert.equal(E.railHire(city),'');
    p.day=0;p.offers=[{id:2345,from:city,to:'KE',model:'bulk',exp:1000,tonnes:30,pay:12000,client:'Test'}];
    E.railAutomation().enabled=true;
  }else if(mode==='ship'){
    assert.equal(E.shipBuy('bulk',city),'');
    assert.equal(E.shipManage(S.shipping.fleet[0].id,'hire'),'');
    S.shipping.auto=true;S.shipping.min=0;
    a.centres.push({city,open:true});
  }else{
    assert.equal(E.airBuy('feeder',city),'');
    E.airState().policy.auto=true;
    S.company.wh={city,stock:0,inT:0,outT:0};
  }
  for(let i=0;i<2;i++)E.step();
  const b=a.bays?.find(x=>x.mode===mode&&x.city===city);
  assert.ok(b,JSON.stringify([S.railway?.automation?.notes,S.shipping?.fleet[0]?.reason,S.air?.planes[0]?.reason]));
  assert.ok(b.saving>0&&b.qty>0);
  if(mode==='rail')assert.equal(E.chainTerminalInfo()[0].reserved,30);
  for(let i=0;i<1440&&S.t<=b.end;i++)E.step();
  assert.equal(a.freight[b.key][mode],b.qty);
  assert.equal(a.freight[b.key].saving,b.saving);
  assert.ok(!a.bays.includes(b));
  if(mode==='rail')assert.equal(E.chainTerminalInfo()[0].reserved,0);
});

test('Obsadené centrum nedá zľavu druhému letu a osobné lety neblokujú prekládku',()=>{
  const {E,S}=fixture(); S.money=50000000;
  for(const m of ['feeder','feeder','commuter'])assert.equal(E.airBuy(m,'BA'),'');
  const [first,second,pax]=S.air.planes;
  const h={city:'BA',open:false};E.logState().centres.push(h);
  const base=E.airOffers(first.id).find(o=>!o.reason);
  assert.equal(base.bays.length,0);
  h.open=true;
  const q=E.airOffers(first.id).find(o=>o.code===base.code);
  assert.equal(q.cost+q.bays[0].saving,base.cost);
  assert.ok(E.airOffers(pax.id).every(o=>!o.bays.length));
  assert.equal(E.airDispatch(first.id,q.code,q.cost),'');
  assert.ok(E.airOffers(second.id).every(o=>!o.bays.length));
  assert.equal(S.logistics.bays.length,1);
});
