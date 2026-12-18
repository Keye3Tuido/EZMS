'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const make=require('../../engine/generation/continuation');
const makeSession=require('../../engine/generation/session');
const makePieces=require('../../engine/inference/pieces');

test('四线索最小性后备穷尽全部三元组，短解或预算不足不得通过',()=>{
  const rows=Array.from({length:5},(_,source)=>({source,rhs:1,vs:[0,1]}));
  const context={rows,local:rows,unknown:[0,1],frontier:new Set([0,1])};
  let calls=0,status='complete',fixed=false;
  const {smallSupportMinimum}=makePieces({classifyRows:(visible,subset)=>{
    calls++;assert.equal(subset.rows.length,3);
    return {status,state:[fixed?'safe':'either','either'],nodes:1};
  }});
  assert.equal(smallSupportMinimum([-1,-1],context,4,100),true);
  assert.equal(calls,10);
  fixed=true;assert.equal(smallSupportMinimum([-1,-1],context,4,100),false);
  fixed=false;status='budget';assert.equal(smallSupportMinimum([-1,-1],context,4,100),false);
  status='complete';assert.equal(smallSupportMinimum([-1,-1],context,4,2),false);
  assert.equal(smallSupportMinimum([-1,-1],context,5,100),false);
});

test('真实四线索交替链的三元子集无固定格，短解与总雷数短解被拒绝',()=>{
  const board=require('../../engine/board')(),model=require('../../engine/constraints')(board);
  const {smallSupportMinimum}=makePieces(model),visible=Array(8).fill(-1);
  const rows=[{vs:[0,1,2],rhs:1},{vs:[1,2,3,4],rhs:2},
    {vs:[3,4,5,6],rhs:2},{vs:[5,6,7],rhs:2}].map((row,source)=>({...row,source}));
  const context={rows,local:rows,unknown:board.range(8),frontier:new Set(board.range(8))};
  assert.equal(smallSupportMinimum(visible,context,4,120000),true);
  const full=model.classifyRows(visible,context,120000,true);
  assert.equal(full.state[0],'safe');assert.equal(full.state[7],'mine');
  const short=[{source:0,vs:[0,1,2],rhs:0},...rows.slice(1)];
  assert.equal(smallSupportMinimum(visible,{...context,rows:short,local:short},4,120000),false);
  assert.equal(smallSupportMinimum(visible,{...context,rows:[...rows,{source:-1,vs:board.range(8),rhs:0}]},4,120000),false);
});

test('真实增长盘四线索补证后完整认证，后续峰值高于开局',()=>{
  const engine=require('../../engine/index'),ns=engine.adj(20,20);
  const bits='0010000000000000000000001000000000010010000000000000000000000100000100000000000000001000000000001001000000000000000000000001000000000000000000010010000000000000000000000000000000001000000000000000000000010000000000000000000000011100000000000100011101000000000000001001010010000000001110100000000100000100001010010001010001010110000110010010110001011000110000100001100001111001000011000001010101010000';
  const bombs=[...bits].map(v=>v==='1'),opening=[342,344,366,302,327,304,349,388,287,248,265,360,243,280,351,305,288];
  const board={w:20,h:20,ns,bombs,mines:67,seed:1580013426,opening,first:opening[0],
    clues:ns.map(row=>row.filter(v=>bombs[v]).length)};
  const report=engine.verify(board,{w:20,h:20,minPeakClues:15,minAverage:1,minMultiPercent:0},{certify:true});
  assert.equal(report.status,'passed');assert.equal(report.openingMinimum,true);
  assert.equal(report.openingClues,14);assert.equal(report.clues,15);assert.equal(report.steps,120);
});

test('正式checkpoint只复制verify公开状态，不读取隐藏雷位',()=>{
  const board={w:2,h:1,bombs:[false,true],opening:[0],clues:[1,0],mines:1};
  const api=make({verify:(value,p,options)=>{
    assert.equal(value,board);assert.equal(options.certify,true);
    options.observeRound?.([-1,1],new Set([1]),['safe','mine']);
    return {status:'passed',trace:[{sources:[0],safe:[1],mines:[]}],traceFacts:[{round:0}]};
  }});
  const point=api.verifiedCheckpoint(board,{w:2,h:1,mines:1});
  assert.deepEqual(point.visible,[-1,1]);
  assert.deepEqual([...point.flags],[1]);
  assert.deepEqual([...point.marks],[1]);
  assert.deepEqual(point.state,['safe','mine']);
  assert.equal(point.trace.length,1);assert.equal(point.traceFacts.length,1);
});

test('公开锚点外扩只使用首轮公开提交并重新认证',()=>{
  const engine=require('../../engine/index'),ns=engine.adj(8,8),p={w:8,h:8,mines:16};
  let found;
  for(let seed=0;seed<120&&!found;seed++) {
    const board=engine.dualSharedGeometry(p,ns,8,seed,16);
    if(board) found=engine.publicAnchorExtension(board,p);
  }
  assert.ok(found);
  assert.ok(found.report.clues<found.next.clues);
  assert.equal(found.report.status,'passed');assert.equal(found.next.status,'passed');
});

test('候选去重区分问号条件，同一问号集合不受插入顺序影响',()=>{
  const {startSession}=makeSession({});
  const session=startSession({p:{},seed:1,ranking:{target:{},primary:()=>0},multi:0});
  const board={opening:[0],bombs:[false,true,false,false]};
  assert.equal(session.duplicate(board),false);
  assert.equal(session.duplicate({...board,hidden:new Set([2])}),false);
  assert.equal(session.duplicate({...board,hidden:new Set([2,3])}),false);
  assert.equal(session.duplicate({...board,hidden:new Set([3,2])}),true);
  assert.equal(session.duplicate({...board,hidden:new Set()}),true);
});

test('认证布局改进保留原开局邻域与雷数，拒绝步数下降及认证未完成',()=>{
  const b={w:5,h:1,ns:[[1],[0,2],[1,3],[2,4],[3]],bombs:[false,true,false,true,false],clues:[1,0,2,0,1],opening:[0],mines:2};
  let calls=0;
  const baseline={status:'passed',steps:4,averageClues:1.2,advancedDensity:0,clues:3,
    stepFacts:[{round:0}],trace:[{sources:[0],safe:[2],mines:[]}]};
  const api=make({random:()=>n=>n-1,assess:()=>({}),structureScore:()=>0,
    verify:board=>{
      calls++;
      assert.deepEqual(board.opening,b.opening);
      assert.equal(board.bombs[0],false);assert.equal(board.bombs[1],true);
      assert.equal(board.bombs.filter(Boolean).length,2);
      return calls===1?baseline:{...baseline,status:calls%2?'minimum-unavailable':'passed',steps:3,averageClues:2};
    }});
  const g=api.refineLayouts({},b,1,{average:1.5,multiPercent:8});
  for(let i=0;i<12;i++) {const n=g.next();if(n.done)break;assert.equal(n.value,undefined);}
  g.return();assert.ok(calls>1);
});
