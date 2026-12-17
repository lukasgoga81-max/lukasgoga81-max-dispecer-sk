import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const ctx=vm.createContext({});
vm.runInContext(readFileSync(new URL('../../game/js/multiplayer.js',import.meta.url),'utf8'),ctx);
const M=ctx.EISMarket;
function fixture(handler){
  const values=new Map(),calls=[];let user='a',i=0;
  const store={get:(k,d)=>values.get(k)??d,set:(k,v)=>(values.set(k,v),true),del:k=>values.delete(k)};
  const client=M.createClient({rpc:async(...a)=>{calls.push(a);return handler(...a)},store,identity:()=>user,uuid:()=>String(++i)});
  return {client,calls,store,user:u=>{user=u;}};
}
test('price conversion rejects fractions of a cent and invalid ranges',()=>{
  for(const [input,n] of [['1',100],['12,35',1235],['10000',1000000],['0.99',null],['1.999',null],['1e2',null],['-1',null],['10000.01',null]])assert.equal(M.cents(input),n);
});
test('a timeout retains request and exact payload; retry sends same identifier',async()=>{
  let first=true;
  const f=fixture(async()=>{if(first){first=false;throw Object.assign(new Error('offline'),{offline:true});}return {ok:true};});
  const payload={listing_id:'x',total_cents:500};
  await assert.rejects(f.client.command('buy',payload));
  assert.equal(f.client.pending().p_request_id,'1');
  await assert.rejects(f.client.command('buy',payload),/PENDING/);
  await f.client.retry();
  assert.equal(f.calls.length,2);
  assert.deepEqual(f.calls[0],f.calls[1]);
  assert.equal(f.client.pending(),null);
});
test('known transactional rollback releases pending; unknown response does not',async()=>{
  let known=true;
  const f=fixture(async()=>{if(known)throw Object.assign(new Error('INSUFFICIENT_FUNDS'),{code:'P0001'});return {};});
  await assert.rejects(f.client.command('buy',{}));
  assert.equal(f.client.pending(),null);known=false;
  await assert.rejects(f.client.command('buy',{}),/UNCONFIRMED/);
  assert.equal(f.client.pending().p_request_id,'2');
});
test('concurrent command blocked, account isolation and sandbox identity guard',async()=>{
  let resolve;
  const f=fixture(()=>new Promise(r=>{resolve=r;}));
  const first=f.client.command('list',{});
  assert.equal(f.client.busy,true);
  await assert.rejects(f.client.command('list',{}),/PENDING/);
  f.user('b');assert.equal(f.client.pending(),null);
  f.user(null);await assert.rejects(f.client.read(),/AUTH_REQUIRED/);
  resolve({ok:true});await first;
  f.user('a');assert.equal(f.client.pending(),null);
});
test('dashboard rejects malformed results and changed identity',async()=>{
  const f=fixture(async()=>({version:1,company:null}));
  assert.equal((await f.client.read()).company,null);
  let resolve;
  const g=fixture(()=>new Promise(r=>{resolve=r;}));
  const reading=g.client.read();g.user('b');resolve({version:1,company:null});
  await assert.rejects(reading,/AUTH_REQUIRED/);
});
