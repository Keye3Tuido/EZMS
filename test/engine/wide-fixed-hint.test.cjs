'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const makeHint=require('../../engine/inference/hint');
test('单片宽边界已有精确确定结论时，不把最少线索未完成误报为必须猜',()=>{
  const cells=Array.from({length:140},(_,i)=>i), row={source:140,rhs:1,vs:cells};
  const context={rows:[row],local:[row],unknown:cells,frontier:new Set(cells)};
  let minimized=false;
  const api=makeHint({adj:()=>[],constraints:()=>context,analyze:()=>({status:'stuck',move:null,frontier:140}),
    classifyRows:()=>({status:'complete',state:cells.map((_,i)=>i===0?'safe':'either')}),
    targetProof:()=>null,isWideFrontier:n=>n>128,clueComponents:()=>[{rows:[row],cells}],
    minimizeMove:(p,v,m,move)=>{minimized=true;assert.equal(move.kind,'enumeration');return {...move,positionMinimum:false,lowerBound:3};}});
  const result=api.hint({w:14,h:10},cells.map(()=>-1),[],[]);
  assert.equal(minimized,true);
  assert.equal(result.status,'minimum-unavailable');
  assert.equal(result.move,null);
});
