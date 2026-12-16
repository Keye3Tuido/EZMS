const assert=require('node:assert/strict');
const test=require('node:test');
const makeRoundController=require('../features/game/controller.js');
const {makeManualBatch,makeMarkHistory}=require('../features/marking/model.js');

// 最小对局控制器：只够调用 applyMoves。render 可注入异常，notes.recordConfirmation 可注入提交异常。
function setup({render=()=>{},failOnRecord=0}={}) {
  const events=[];
  const state=Array.from({length:48},(_,i)=>i===18?'mine':'safe');
  let records=0;
  const notes=makeMarkHistory(), record=notes.recordConfirmation;
  notes.recordConfirmation=(...args)=>{
    if(++records===failOnRecord) throw new Error('record boom');
    record(...args);
  };
  const g={board:{w:8,h:6},visible:Array(48).fill(-1),flags:new Set([18]),notes,state:'playing',
    judgment:{status:'complete',state}};
  const el=()=>({dataset:{}});
  const round=makeRoundController({$:el,engine:{confirmationTargets:(s,flags)=>new Set(s.map((_,i)=>i).filter(i=>!flags.has(i)))},
    gameModel:{removeFlag:(game,i)=>{game.flags.delete(i);}},makeManualBatch,manualStepAction:()=>'stage',
    gameRequests:{ask:async()=>null,cancel(){}},getGame:()=>g,isEditing:()=>false,ready:()=>true,generation:{},
    proof:{clearHint(){}},feedback:{sound(){},tile(){}},boardView:{buttons:[]},updateOperationCard(){},historyControls(){},
    controls(){},render,say(){},dismissSearchResult(){},scheduleVerification(){},coord:i=>String(i),
    onEvent:(type,detail)=>events.push([type,detail])});
  return {round,g,events};
}

const ops=[{unflag:18},{cells:[1],kind:'safe'},{cells:[9],kind:'safe'}];

test('applyMoves 成功：拔旗并落标，只发一次 marked',()=>{
  const {round,g,events}=setup();
  round.applyMoves(g,ops);
  assert.equal(g.flags.has(18),false);
  assert.deepEqual([...g.manual.marked.keys()],[1,9]);
  assert.deepEqual(events.map(e=>e[0]),['unflagged','marked']);
});

test('落标后画面渲染异常：不算操作失败，局面保留且 marked 事件仍发出一次',()=>{
  const quiet=console.error; console.error=()=>{};
  try {
    const {round,g,events}=setup({render:()=>{throw new Error('render boom');}});
    assert.doesNotThrow(()=>round.applyMoves(g,ops));
    assert.deepEqual([...g.manual.marked.keys()],[1,9]);
    assert.equal(events.filter(e=>e[0]==='marked').length,1);
  } finally {console.error=quiet;}
});

test('落标过程中出错：恢复旗子与红标，抛出异常，不发事件',()=>{
  const {round,g,events}=setup({failOnRecord:2});
  assert.throws(()=>round.applyMoves(g,ops),/record boom/);
  assert.equal(g.flags.has(18),true);
  assert.equal(g.manual,undefined);
  assert.equal(g.notes.canUndo,false);
  assert.deepEqual(events,[]);
});

test('已有红标时落标出错：红标恢复到执行前的内容',()=>{
  const {round,g}=setup({failOnRecord:3});
  round.applyMoves(g,[{cells:[1],kind:'safe'}]);
  const before=g.manual, marks=[...before.marked];
  assert.throws(()=>round.applyMoves(g,[{cells:[9],kind:'safe'},{cells:[10],kind:'safe'}]),/record boom/);
  assert.equal(g.manual,before);
  assert.deepEqual([...g.manual.marked],marks);
  // 撤销历史只剩第一次落标：撤销一次后红标清空，再没有可撤销的记录。
  g.notes.undo();
  assert.equal(g.manual.marked.size,0);
  assert.equal(g.notes.canUndo,false);
});
