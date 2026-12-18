import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function fixture(){let seed=2912907;const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const cx=vm.createContext({window:{},console,Intl,Math:math,Date,JSON,Float64Array,Int32Array,Uint8Array,Infinity});for(const f of ['geo','data','engine'])vm.runInContext(readFileSync(new URL('../app/game/js/'+f+'.js',import.meta.url),'utf8'),cx);
  const {ENGINE:E,DATA:D}=cx.window,S=E.newState({id:'test'},{name:'Test',hq:'PO',ico:'12345678'},D.START_PACKS[1],'normalna','free');S.money=1000000;return {E,S,D};}
function project(E,S,type='plocha',legacy=true){const p=E.buildProject(type,'PO',{legacy});p.status='active';p.price=p.est*1.3;p.client='Test';S.projects.push(p);return p;}
const advance=(E,n)=>{for(let i=0;i<n;i++)E.step();};
const payments=S=>S.ledger.filter(x=>x.cat==='subdodavky');
const onePhase=(E,S)=>{const p=project(E,S),ph=p.phases.find(x=>x.k==='build');ph.i=0;ph.qty=1;ph.subDays=1;ph.subPrice=ph.unitSub;p.phases=[ph];p.est=ph.subPrice;p.price=p.est*1.3;return {p,ph};};
const book=(E,p,ph,id)=>{const q=E.subOffers(p.id,ph.i).find(x=>x.id===id)||E.subOffers(p.id,ph.i).find(x=>!x.error);assert.ok(q);assert.equal(E.subcontract(p.id,ph.i,q.id,q.price),'');return q;};
test('ponuky 12 fiktívnych firiem pre všetky fázy; stav, rozdielna cena a kapacita',()=>{
 const {E,S}=fixture(),p=project(E,S);assert.equal(E.subPartnerList().length,12);for(const ph of p.phases){const q=E.subOffers(p.id,ph.i);assert.ok(q.length>=5);assert.ok(new Set(q.map(x=>x.price)).size>1);assert.ok(new Set(q.map(x=>x.minutes)).size>1);assert.ok(q.every(x=>x.price>=x.floor&&x.floor>0&&!x.error&&x.lead>0));}assert.equal(S.subnetwork,undefined);
});
test('rokovanie: protinávrh, neprijateľný návrh, limit troch kôl, fixná dohodnutá cena a migrácia bez platby',()=>{
 const {E,S}=fixture(),{p,ph}=onePhase(E,S),q=E.subOffers(p.id,0).find(x=>x.price-x.floor>10),cash=S.money;
 assert.equal(E.negotiateSub(p.id,0,q.id,1),'');let n=E.subOffers(p.id,0).find(x=>x.id===q.id);assert.equal(n.price,q.price);assert.match(n.feedback,/odmietol/);
 assert.equal(E.negotiateSub(p.id,0,q.id,Math.ceil(q.floor)),'');n=E.subOffers(p.id,0).find(x=>x.id===q.id);assert.ok(n.price<q.price&&n.price>=q.floor);assert.equal(E.negotiateSub(p.id,0,q.id,Math.max(1,n.price-1)),'');n=E.subOffers(p.id,0).find(x=>x.id===q.id);assert.equal(n.rounds,3);assert.notEqual(E.negotiateSub(p.id,0,q.id,1),'');assert.equal(S.money,cash);assert.equal(payments(S).length,0);
 const restored=E.migrate(JSON.parse(JSON.stringify(S)));E.S=restored;const r=E.subOffers(p.id,0).find(x=>x.id===q.id);assert.equal(r.price,n.price);assert.notEqual(E.subcontract(p.id,0,q.id,q.price),'');assert.equal(E.subcontract(p.id,0,q.id,n.price),'');assert.equal(E.P_(p.id).phases[0].subContract.price,n.price);assert.equal(E.S.money,cash);
});
test('zmena rozsahu a uplynutie platnosti obnoví ponuku, cena sa nemení za chrbtom hráča',()=>{
 const {E,S}=fixture(),{p,ph}=onePhase(E,S),q=E.subOffers(p.id,0)[0];assert.equal(E.negotiateSub(p.id,0,q.id,q.price-1),'');let a=E.subOffers(p.id,0).find(x=>x.id===q.id);assert.equal(a.rounds,1);E.setProjectWeekend(p.id,true);a=E.subOffers(p.id,0).find(x=>x.id===q.id);assert.equal(a.rounds,0);assert.equal(E.negotiateSub(p.id,0,q.id,a.price-1),'');S.t+=3*1440+1;assert.equal(E.subOffers(p.id,0).find(x=>x.id===q.id).rounds,0);
});
test('rezervácia dokončovacích prác: bez postupu pred pripravením, následne skutočný výkon, platba iba pri konci',()=>{
 const {E,S}=fixture(),p=project(E,S),build=p.phases.find(x=>x.k==='build');build.qty=1;build.subDays=1;const fee=book(E,p,build),c=build.subContract;assert.ok(fee.waiting);assert.equal(E.projectSubDue(p),fee.price);assert.equal(E.projectEconomy(p).commitments,fee.price);assert.equal(payments(S).length,0);
 S.t=c.ready+1;advance(E,600);assert.equal(c.workLeft,c.workTotal);assert.equal(c.started,null);assert.equal(build.done,0);for(const ph of p.phases.slice(0,build.i))ph.done=ph.qty;
 advance(E,3*1440);assert.equal(p.status,'done');assert.equal(build.done,build.qty);assert.equal(payments(S).length,1);assert.equal(payments(S)[0].amt,-fee.price);assert.equal(E.projectSubDue(p),0);assert.equal(E.subPartnerList().find(f=>f.id===fee.id).trust,54);assert.equal(p.subPaid,fee.price);
});
test('obsadená partia nemôže prijať ďalšiu fázu; pri ukončení sa uvoľní, zrušenie neplatí neodpracovanú prácu',()=>{
 const {E,S}=fixture(),id='dunaj',f=E.subPartnerList().find(x=>x.id===id),booked=[];for(let i=0;i<f.cap;i++){const {p,ph}=onePhase(E,S);book(E,p,ph,id);booked.push(p);}
 const {p,ph}=onePhase(E,S);let q=E.subOffers(p.id,0).find(x=>x.id===id);assert.match(q.error,/obsadené/);assert.notEqual(E.subcontract(p.id,0,id,q.price),'');assert.equal(E.cancelProject(booked[0].id),'');assert.equal(payments(S).length,0);assert.equal(E.subPartnerList().find(x=>x.id===id).busy,f.cap-1);q=E.subOffers(p.id,0).find(x=>x.id===id);assert.equal(q.error,'');assert.equal(E.subcontract(p.id,0,id,q.price),'');
});
test('partner po troch uhradených prácach dá lepšiu ponuku a posunie súkromný projekt bez opätovného zadania sebe',()=>{
 const {E,S}=fixture(),id='vychod';const {p,ph}=onePhase(E,S),original=E.subOffers(p.id,0).find(x=>x.id===id).price;const projects=[];
 for(let k=0;k<3;k++){const a=k===0?{p,ph}:onePhase(E,S);book(E,a.p,a.ph,id);a.ph.subContract.ready=S.t;a.ph.subContract.workLeft=1;advance(E,1440);assert.equal(a.p.status,'done');projects.push(a.p);}
 const f=E.subPartnerList().find(x=>x.id===id);assert.equal(f.completed,3);assert.equal(f.trust,72);assert.equal(f.relation,'Spriatelená firma');assert.equal(S.subnetwork.history.length,3);const check=onePhase(E,S);check.ph.unitSub=ph.unitSub;check.ph.subPrice=ph.subPrice;assert.ok(E.subOffers(check.p.id,0).find(x=>x.id===id).price<original);
 advance(E,1440);const r=S.market.projects.find(x=>x.partnerRef===id);assert.ok(r);assert.ok(r.partnerGross>r.price&&r.price>r.est);assert.equal(E.acceptProject(r.id),'');assert.ok(E.subOffers(r.id,0).every(x=>x.id!==id));assert.equal(S.subnetwork.partners[id].referrals,1);
});

test('dohodnuté objemové práce zachovajú bilanciu zeminy, zvolenú rýchlosť a platbu až po konci',()=>{
 const {E,S}=fixture(),p=project(E,S,'plocha',false),[dig,haul,...rest]=p.phases;dig.qty=haul.qty=60;for(const ph of rest)ph.done=ph.qty;
 const h=book(E,p,haul,'zemplin');const dc=haul.subContract;assert.ok(Math.abs(dc.volumeRate-dc.volumeTotal/dc.workTotal)<1e-8);S.t=dc.ready;advance(E,300);assert.equal(haul.done,0);const d=book(E,p,dig,'vychod');for(let n=0;n<6000&&p.status==='active';n++){E.step();const x=E.projectLogistics(p);assert.ok(x.hauled<=x.dug+1e-6&&x.stock>=0);if(p.status==='active')assert.equal(payments(S).length,0);}
 assert.equal(p.status,'done');assert.equal(p.subPaid,d.price+h.price);assert.equal(payments(S).length,2);
});
test('nová subdodávka materiálu rezervuje skutočné množstvo a zaplatí iba dohodnutú cenu',()=>{
 const {E,S}=fixture(),p=project(E,S,'plocha',false),ph=p.phases.find(x=>x.k==='material');ph.qty=2;ph.w=10;assert.equal(E.setProjectSupplier(p.id,ph.i,-105,'stone32'),'');const f=E.materialSite(-105),stock=()=>E.siteInfo(f).products.find(x=>x.key==='stone32'),before=stock().stock,q=book(E,p,ph,'vychod');assert.equal(stock().available,before-20);assert.equal(payments(S).length,0);
 S.t=ph.subContract.ready;let prior;for(let n=0;n<4*1440&&ph.done<ph.qty;n++){prior=stock().stock;assert.ok(prior>=20);E.step();}assert.equal(ph.done,ph.qty);assert.ok(S.materials.entries.some(x=>x.id===f.id&&x.txt.includes('Výdaj subdodávke')&&x.tonnes===20));assert.equal(stock().stock,prior-20);assert.equal(E.projectSubDue(p),q.price);assert.equal(payments(S).length,0);E.cancelProject(p.id);assert.equal(p.subPaid,q.price);assert.equal(payments(S).length,1);
});
test('0.76: zmluvná subdodávka pracuje po úsekoch počas objemového výkopu a odvozu bez predčasnej úhrady',()=>{
  const {E,S}=fixture(),p=project(E,S,'plocha',false),[dig,haul,mat,build]=p.phases;
  dig.qty=haul.qty=400;mat.qty=10;mat.done=10;build.qty=1;build.subDays=1;build.subPrice=build.unitSub;
  const d=E.subOffers(p.id,dig.i).find(x=>x.id==='vychod'),h=E.subOffers(p.id,haul.i).find(x=>x.id==='zemplin'),b=book(E,p,build,'sever');
  assert.equal(E.subcontract(p.id,dig.i,d.id,d.price),'');assert.equal(E.subcontract(p.id,haul.i,h.id,h.price),'');
  const c=build.subContract;dig.subContract.ready=haul.subContract.ready=c.ready=S.t;S.t=59;
  let parallel=false,paused=false;
  for(let i=0;i<8000&&p.status==='active';i++){
    const before=E.projectPhaseProgress(build);E.step();const after=E.projectPhaseProgress(build);
    if(after>before+1e-7&&dig.done<dig.qty&&haul.done<haul.qty)parallel=true;
    const prep=E.constructionReadiness(p,build);assert.ok(after<=prep.limit+1e-7);
    if(after>0&&after<1&&!prep.remaining&&E.projectWorkNow(p))paused=true;
    if(p.status==='active')assert.equal(payments(S).length,0);
  }
  assert.ok(parallel,'stavebné práce musia reálne rásť pred koncom výkopu aj odvozu');
  assert.ok(paused,'čata musí niekedy dostihnúť pripravený objem');
  assert.equal(p.status,'done');assert.equal(build.done,1);assert.equal(payments(S).length,3);
  assert.equal(p.subPaid,d.price+h.price+b.price);
});
test('0.76: subdodávka bez partnera rešpektuje limit uvoľnených úsekov a vyúčtuje len vykonaný podiel pri zrušení',()=>{
  const {E,S}=fixture(),p=project(E,S),build=p.phases.at(-1),prior=p.phases.slice(0,-1);
  build.qty=1;build.subDays=1;
  for(const x of prior)x.done=x.qty*.52;
  assert.equal(E.subcontract(p.id,build.i),'');
  const price=build.subContract.price;S.t=59;advance(E,700);
  assert.ok(Math.abs(E.projectPhaseProgress(build)-.5)<1e-7);assert.equal(build.done,0);assert.equal(payments(S).length,0);
  const c=build.subContract;assert.ok(Math.abs(c.workLeft-c.workTotal*.5)<1e-7);
  assert.equal(E.cancelProject(p.id),'');assert.ok(Math.abs(p.subPaid-price*.5)<.011);assert.equal(payments(S).length,1);
});
