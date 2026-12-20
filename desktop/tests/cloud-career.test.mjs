import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const ui=readFileSync(new URL('../../game/js/ui.js',import.meta.url),'utf8');
const section=(a,b)=>ui.slice(ui.indexOf(a),ui.indexOf(b,ui.indexOf(a)));
function device(){
  const storage=new Map();
  const c={USER:{id:'c_1',cloud:true},state:{v:2,user:'c_1',company:{name:'Firma'},last:100},
    window:{addEventListener(){}},document:{addEventListener(){}},navigator:{userAgent:'test'},
    LS:{get:(k,d)=>storage.get(k)??d,set:(k,v)=>{storage.set(k,structuredClone(v));return true;}},
    K_SAVE:id=>id,K_TEST:id=>'test'+id,clearInterval(){},setInterval(){return 1;},
    stopLoop(){},openModal(m){c.modal=m;},toast(){},S:()=>c.state};
  vm.runInNewContext(section('const isSandbox =','/* ---------- téma')+
    section('function chooseCareer','async function cloudEnter')+
    'Object.assign(this,{Cloud,Sync,saveGame,chooseCareer});',c);
  c.Cloud.ses={uid:'1'}; c.Sync.start('1',0,false);return c;
}
test('new device and fast local clock use committed remote revision',()=>{
  const d=device(),r={data:{...d.state,last:1},rev:8};
  assert.equal(d.chooseCareer(null,r),'remote');
  assert.equal(d.chooseCareer({...d.state,_sync:{base:7,pending:false}},r),'remote');
  assert.equal(d.chooseCareer({...d.state,_sync:{base:7,pending:true}},r),'conflict');
  assert.equal(d.chooseCareer({...d.state,_sync:{base:8,pending:true}},r),'local');
  assert.equal(d.chooseCareer(null,{...r,data:{...d.state,sandbox:true}}),'invalid');
  assert.equal(d.chooseCareer(d.state,null,true),'invalid');
});
test('three independent clients, stale writer blocked even with same device id',async()=>{
  let row=null;
  const [phone,tablet,web]=Array.from({length:3},device);
  for(const d of [phone,tablet,web]){
    d.LS.set('dsk2.device','same');
    d.Cloud.meta=async()=>row;
    d.Cloud.put=async(data,base)=>{
      if((row?.rev??0)!==base)return -1;
      row={rev:base+1,data,device:'same'};return row.rev;
    };
  }
  phone.state.money=100;phone.saveGame();await phone.Sync.push();
  for(const d of [tablet,web]){
    assert.equal(d.chooseCareer(null,row),'remote');
    d.state=structuredClone(row.data);d.Sync.start('1',row.rev,false);
  }
  tablet.state.money=200;tablet.saveGame();await tablet.Sync.push();
  web.state.money=300;web.saveGame();await web.Sync.push();
  assert.equal(web.Sync.lost,true);assert.equal(row.data.money,200);
  assert.equal(web.LS.get('c_1')._sync.pending,true);
  assert.equal(phone.chooseCareer(phone.LS.get('c_1'),row),'remote');
});
test('changes during upload remain pending and flush on retry',async()=>{
  const d=device();let finish;
  d.Cloud.put=()=>new Promise(resolve=>{finish=resolve;});
  d.saveGame();const p=d.Sync.push();d.state.money=30;d.saveGame();finish(1);await p;
  assert.equal(d.Sync.dirty,true);assert.equal(d.LS.get('c_1')._sync.base,1);
  d.Cloud.put=async(st,b)=>{assert.equal(st.money,30);return b+1;};
  await d.Sync.push();assert.equal(d.LS.get('c_1')._sync.pending,false);
});
test('offline retry, sandbox and mismatched session isolation',async()=>{
  const d=device();let calls=0;
  d.Cloud.put=async()=>{calls++;throw {offline:true};};
  d.saveGame();await d.Sync.push();assert.equal(d.Sync.state,'offline');
  d.state.sandbox=true;await d.Sync.push(true);d.state.sandbox=false;
  d.Cloud.ses.uid='2';await d.Sync.push(true);assert.equal(calls,1);
  d.Cloud.ses.uid='1';d.Cloud.meta=async()=>null;d.Cloud.put=async()=>1;
  await d.Sync.check();assert.equal(d.Sync.rev,1);
});
test('sign-in imports local progress once, rebinds owner and respects cloud revision',async()=>{
  const d=device();
  Object.assign(d,{showLoader(){},hideLoader(){},login:async acc=>{d.USER=acc;d.state=d.LS.get(d.K_SAVE(acc.id));}});
  vm.runInNewContext(section('async function cloudEnter','async function onAuth'),d);
  d.LS.set('local',{...d.state,user:'local',money:42});d.Cloud.get=async()=>null;
  await d.cloudEnter({id:'c_1',cloud:true,importId:'local'});
  assert.equal(d.state.money,42);assert.equal(d.state.user,'c_1');
  assert.equal(d.LS.get('local').user,'local');
  d.Cloud.put=async st=>{assert.equal(st._sync,undefined);return 1;};
  await d.Sync.push();
  d.Cloud.get=async()=>({data:{...d.state,money:501,last:1},rev:2});
  await d.cloudEnter({id:'c_1',cloud:true});
  assert.equal(d.state.money,501);assert.equal(d.Sync.rev,2);
});
test('failed remote read on an empty device cannot start a replacement career',async()=>{
  const d=device();
  let called=false;
  Object.assign(d,{E:{},authTab:'login',cloudErr:()=>'',showLoader(){},hideLoader(){},sessionClear(){},renderAuth(){},login(){called=true;}});
  vm.runInNewContext(section('async function cloudEnter','async function onAuth'),d);
  d.Cloud.clear=()=>{};d.Cloud.get=async()=>{throw {offline:true};};
  await d.cloudEnter({id:'c_1',cloud:true});
  assert.equal(called,false);assert.equal(d.USER,null);
});
