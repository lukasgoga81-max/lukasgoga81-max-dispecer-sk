import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=name=>readFileSync(new URL('../app/game/js/'+name+'.js',import.meta.url),'utf8');
function fixture(){
  const nodes=new Map();
  function node(id){
    if(!nodes.has(id))nodes.set(id,{clientWidth:340,clientHeight:250,classList:{add(){},toggle(){},remove(){}},
      setAttribute(){},addEventListener(k,f){this[k]=f},querySelector:node,querySelectorAll(){return []}});
    return nodes.get(id);
  }
  const ctx=vm.createContext({window:{},ResizeObserver:class{observe(){}},document:{elementFromPoint:()=>({closest:()=>({dataset:{kind:'fleet-group',id:'0'}})})}});
  for(const name of ['geo','map'])vm.runInContext(source(name),ctx);
  let picked;
  const view=ctx.window.MapView(node('host'),{onGroup:items=>picked=items});
  return {view,draw:units=>view.update({units,sites:[],events:[],routes:[]}),html:()=>node('.m-units').innerHTML,
    pick(){node('svg').pointerup({type:'pointerup',pointerId:1});return picked;}};
}
const unit=(id,lon=21.24)=>({id,p:[lon,49],title:'PO'+id+'XX',kind:'vehicle',label:'8',cls:id===4?'issue':'idle'});
test('100 vehicles at one position keep their coordinates, issue flag and tap targets',()=>{
  const f=fixture(),units=Array.from({length:100},(_,i)=>unit(i));
  f.draw(units);
  assert.equal(f.html().match(/fleet-group/g).length,1);
  assert.match(f.html(),/>100<\/text>/);assert.match(f.html(),/problém/);
  assert.equal(f.pick().length,100);assert.equal(f.pick()[87].id,87);
  f.view.focus([21.24,49],8);assert.match(f.html(),/>100<\/text>/);
  assert.ok(units.every(u=>u.p[0]===21.24));
});
test('Zoom separates nearby vehicles and filtering clears old groups',()=>{
  const f=fixture();f.draw([unit(1),unit(2,21.5)]);
  assert.match(f.html(),/fleet-group/);
  f.view.focus([21.24,49],8);
  assert.equal(f.html().match(/data-kind="vehicle"/g).length,2);
  f.draw([]);assert.equal(f.html(),'');
});
test('Search by plate selects the correct asset after sorting',()=>{
  let modal,picked,listener;
  const list={},ui=source('ui');
  const ctx=vm.createContext({document:{addEventListener:(k,fn)=>listener=fn},$:()=>list,esc:s=>s,
    openModal:m=>ctx.MOD=modal=m,closeModal(){},selectMapUnit:(k,id)=>picked=[k,id]});
  vm.runInContext(ui.slice(ui.indexOf('function mapGroupModal'),ui.indexOf('function mapData()')),ctx);
  ctx.mapGroupModal(Array.from({length:100},(_,i)=>unit(i)));
  listener({target:{id:'map-group-search',value:'po-87xx'}});
  assert.equal(list.innerHTML.match(/<button/g).length,1);
  modal.act('group-unit',{dataset:{id:list.innerHTML.match(/data-id="(\d+)"/)[1]}});
  assert.deepEqual(picked,['vehicle',87]);
});
