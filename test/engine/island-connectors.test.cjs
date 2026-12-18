'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const makeIslands=require('../../engine/generation/islands');
const {adj,random}=require('../../engine/board')();

// 两片岛之间保留几组缝隙；其余 map 格已由岛内 givens/frontier 固定。
function fixture(verify,seed=7,{gapCells,...options}={}) {
  const p={w:16,h:16}, ns=adj(p.w,p.h), map=new Int8Array(ns.length);
  const island=[204,205,220,221], gaps=gapCells??[85,86,87,133,134,135,181,182,183,229,230,231];
  for(const v of [...island,...gaps]) map[v]=-1;
  for(const v of [68,116,164,212]) map[v]=1;
  const original=map.slice(), calls=[];
  const api=makeIslands({random,
    growLayout:()=>({givens:island,frontier:new Map([[203,0],[219,1]]),map}),
    finishGrowth:()=>[{map:Int8Array.from(map,(value,v)=>v===219?1:value)}],
    verify:(board,params,opts)=>{
      calls.push({opening:board.opening.slice(),hidden:[...board.hidden??[]]});
      return verify(board,params,opts,calls.length);
    },
  });
  const boards=[...api.islandCompletions(p,ns,20,{map,givens:[0]},seed,{attempts:1,...options})];
  return {boards,calls,gaps,island,original,map};
}

const passed=()=>({status:'passed'});

test('问号仅取原始缝隙非零安全格，稀疏、固定种子且保留岛内线索',()=>{
  const a=fixture(passed), b=fixture(passed);
  assert.equal(a.boards.length,1);
  const board=a.boards[0];
  assert.ok(board.hidden instanceof Set);
  assert.ok(board.hidden.size>0 && board.hidden.size<=4);
  assert.deepEqual([...board.hidden],[...b.boards[0].hidden]);
  for(const v of board.hidden) {
    assert.ok(a.gaps.includes(v));
    assert.equal(board.bombs[v],false);
    assert.ok(board.clues[v]>0);
    assert.ok(board.opening.includes(v));
    for(const u of board.hidden) if(u!==v) {
      assert.ok(Math.max(Math.abs(u%16-v%16),Math.abs(Math.floor(u/16)-Math.floor(v/16)))>=3);
    }
  }
  for(const v of [0,...a.island]) {
    assert.ok(board.opening.includes(v));
    assert.ok(!board.hidden.has(v));
  }
  for(let v=0;v<a.original.length;v++) if(a.original[v]>=0 && ![203,219].includes(v)) {
    assert.equal(board.bombs[v],a.original[v]===1,`岛内固定格 ${v}`);
    assert.ok(!board.hidden.has(v));
  }
  assert.equal(board.bombs[203],false);
  assert.equal(board.bombs[219],true);
  assert.deepEqual(a.map,a.original,'不修改传入的 map');
  assert.deepEqual(a.calls.at(-1).hidden,[...board.hidden],'最终验证含 hidden');
  assert.deepEqual(a.calls.at(-1).opening,board.opening,'最终验证含完整 opening');
});

test('优先在卡住连接位置挖问号，仍卡住才补缝隙数字而不碰岛内 frontier',()=>{
  let target, digit;
  const result=fixture((board,p,opts,call)=>{
    assert.equal(opts.certify,true);
    assert.equal(opts.measureDifficulty,false);
    if(call===1) {
      target=85;
      assert.ok(board.clues[target]>0 && !board.bombs[target]);
      return {status:'stuck',point:{cells:[203,target]}};
    }
    if(!digit) digit=resultSafeDigit(board);
    if(!board.opening.includes(digit)) return {status:'stuck',point:{cells:[203,219,digit]}};
    return {status:'passed'};
  });
  function resultSafeDigit(board) {
    return [85,86,87,133,134,135,181,182,183,229,230,231].find(v=>!board.bombs[v] && !board.opening.includes(v));
  }
  assert.equal(result.boards.length,1);
  const board=result.boards[0];
  assert.ok(board.hidden.has(target));
  assert.ok(board.opening.includes(digit));
  assert.ok(!board.hidden.has(digit));
  assert.ok(!board.opening.includes(203),'禁止补开岛内 frontier');
});

test('最终仍卡住、无缝隙安全格或认证未完成的候选不交出',()=>{
  for(const status of ['stuck','minimum-unavailable','budget','invalid']) {
    const result=fixture((board,p,opts,call)=>call===1?{status:'passed'}:
      {status,point:{cells:[203,219,...Array.from({length:256},(_,v)=>v)]}});
    assert.equal(result.boards.length,0,status);
    assert.ok(result.calls.length<=18,'补开有界且最后一次变更仍重新认证');
    if(status!=='stuck') assert.equal(result.calls.length,2,'认证未完成不补格');
  }
  const protectedOnly=fixture(()=>({status:'stuck',point:{cells:[203,219]}}));
  assert.equal(protectedOnly.boards.length,0);
});

test('大片原始缝隙仍只挖少量非零站点，零格保持原状',()=>{
  const gapCells=Array.from({length:256},(_,v)=>v).filter(v=>![0,68,116,164,212,203,219,204,205,220,221].includes(v));
  const {boards}=fixture(passed,7,{gapCells});
  assert.equal(boards.length,1);
  const board=boards[0];
  assert.ok(board.hidden.size>1 && board.hidden.size<=4);
  const zeros=gapCells.filter(v=>!board.bombs[v] && board.clues[v]===0);
  assert.ok(zeros.length>20);
  for(const v of zeros) {
    assert.ok(!board.hidden.has(v));
    assert.ok(!board.opening.includes(v));
  }
  for(const v of board.hidden) {
    assert.ok(gapCells.includes(v) && !board.bombs[v] && board.clues[v]>0);
    for(const u of board.hidden) if(u!==v) assert.ok(Math.max(Math.abs(u%16-v%16),Math.abs(Math.floor(u/16)-Math.floor(v/16)))>=3);
  }
});

test('补开轮数耗尽也要验证最后的 opening，不能交出最终卡住的棋盘',()=>{
  const gapCells=Array.from({length:256},(_,v)=>v).filter(v=>![0,68,116,164,212,203,219,204,205,220,221].includes(v));
  const {boards,calls}=fixture(()=>({status:'stuck',point:{cells:gapCells}}),7,{gapCells});
  assert.equal(boards.length,0);
  assert.equal(calls.length,18,'初始一次，问号后一次，16 次补开各认证一次');
  assert.equal(calls.at(-1).opening.length-calls[1].opening.length,32);
});

test('初始 minimum-unavailable 不是需猜，不据此补开；短边上限仍为 30',()=>{
  const unavailable=fixture(()=>({status:'minimum-unavailable',point:{cells:[85]}}));
  assert.equal(unavailable.boards.length,0);
  assert.equal(unavailable.calls.length,1);
  const api=makeIslands({random,growLayout:()=>assert.fail('超范围不生长'),finishGrowth:()=>[],verify:passed});
  assert.deepEqual([...api.islandCompletions({w:31,h:31},adj(31,31),20,{map:[],givens:[]},7)],[]);
});

test('不提供预分块再生成的拼接入口',()=>{
  assert.equal(makeIslands({}).tiledCompletions,undefined);
});
