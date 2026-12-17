// 问号格：已开、安全、不公开数字。它与"该格未开但已知安全、没有线索"的局面推理完全相同。
const test=require('node:test');
const assert=require('node:assert/strict');
const {wideFixture}=require('./helpers.cjs');
const board=require('../../engine/board')();
const model=require('../../engine/constraints')(board);
const engine=require('../../engine/index');

test('问号格与已知安全且无线索的格精确分类逐格相同',()=>{
  let checked=0;
  for(let seed=1;checked<200;seed++) {
    const w=4+seed%4, h=4+(seed>>2)%3;
    const {board:b,visible}=wideFixture(w,h,seed,25,50);
    const open=visible.flatMap((v,i)=>v>=0?[i]:[]);
    if(open.length<3) continue;
    const r=board.random(seed), hidden=new Set(open.filter(()=>r(3)===0));
    if(!hidden.size) continue;
    const p={w,h,mines:b.mines,hidden};
    const withHidden=model.constraints(p,visible,new Set(),b.ns);
    const asSafe=model.constraints({w,h,mines:b.mines},visible.map((v,i)=>hidden.has(i)?-1:v),new Set(),b.ns,hidden);
    if(withHidden.invalid || asSafe.invalid) continue;
    const a=model.classifyRows(visible,withHidden,1e7,true), c=model.classifyRows(visible,asSafe,1e7,true);
    if(a.status!=='complete' || c.status!=='complete') continue;
    for(let i=0;i<w*h;i++) if(!hidden.has(i)) assert.equal(a.state[i],c.state[i]);
    checked++;
  }
});

test('问号格打开时不连锁，点它不联动',()=>{
  const ns=engine.adj(3,3), bombs=Array(9).fill(false);
  const clues=ns.map(row=>row.filter(v=>bombs[v]).length);
  const b={w:3,h:3,ns,bombs,clues,mines:0,opening:[4],first:4,hidden:new Set([4])};
  const visible=engine.opening(b);
  assert.deepEqual(visible.flatMap((v,i)=>v>=0?[i]:[]),[4]);
  assert.equal(engine.numberAction(ns,visible,new Set(),4,false,undefined,b.hidden),null);
  b.hidden=new Set();
  assert.equal(engine.opening(b).filter(v=>v>=0).length,9);
});
