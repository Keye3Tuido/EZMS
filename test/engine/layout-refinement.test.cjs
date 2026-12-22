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

test('续局基线只完整认证一次，不重复执行同一棋盘的verify',()=>{
  const board={ns:[[1],[0,2],[1]],bombs:[false,false,true],opening:[0],clues:[0,1,0],mines:1};
  let calls=0;
  const api=make({random:()=>()=>0,verify:(b,p,options)=>{
    calls++;options.observeRound([0,-1,-1],new Set(),['open','safe','mine']);
    return {status:'passed',steps:1,trace:[{sources:[0],safe:[1],mines:[2],commit:{safe:[1],mines:[2]}}],
      traceFacts:[{round:0,clues:1}],stepFacts:[{round:0,clues:1}],advancedDensity:0,averageClues:1};
  }});
  const run=api.extendContinuations({w:3,h:1,mines:1},board,1,()=>true,()=>false);
  run.next();run.return();assert.equal(calls,1);
});

test('续局正式基线轨迹与独立完整认证逐项一致',()=>{
  const b=require('../../engine/board')(),m=require('../../engine/constraints')(b);
  const inference=require('../../engine/inference')(b,m,require('../../engine/shortest-proof')(m));
  const p={w:8,h:8,mines:10,start:'center',safe:'zero'},board=b.candidate(p,2940958500);
  const api=make({...b,...m,...inference,...require('../../engine/difficulty')()});
  const expected=inference.verify(board,p,{certify:true,trace:true,traceFacts:true});
  const actual=api.continuationReplay(p,board);
  assert.ok(actual);assert.deepEqual(actual.report,expected);
  assert.equal(actual.rounds.filter(round=>round.commit).length,expected.trace.filter(move=>move.commit).length);
});

test('问号不产生数字约束，续局交换签名不得冻结其周围雷数',()=>{
  const b={ns:[[1],[0,2],[1,3],[2]],bombs:[false,true,false,false],hidden:new Set([0])};
  const point={visible:[1,-1,-1,-1],flags:new Set(),state:['open','either','either','either']};
  const api=make({});
  const swap=api.continuationSwaps(b,point)(()=>0);
  assert.ok(swap,'仅因问号邻接不同的雷格和安全格允许交换');
  const after=b.bombs.slice();for(const v of swap)after[v]=!after[v];
  assert.equal(after.filter(Boolean).length,1);
  assert.equal(after[1],false);assert.equal(after[2],true);
});

test('续局交换不能把尚未打开的问号安全格变成雷',()=>{
  const board={ns:[[1],[0,2],[1,3],[2]],bombs:[false,true,false,false],hidden:new Set([2])};
  const point={visible:[-1,-1,-1,-1],flags:new Set(),state:['safe','either','either','either']};
  const pick=make({}).continuationSwaps(board,point);
  const swap=pick(()=>0);
  assert.ok(swap,'存在非问号安全格时仍可交换');
  assert.equal(swap.includes(2),false,'问号是安全条件，不能成为换雷目标');
  const after=board.bombs.slice();for(const v of swap)after[v]=!after[v];
  assert.equal(after[2],false);assert.equal(after.filter(Boolean).length,1);
  assert.equal(after[1],false);assert.equal(after[3],true);
});

test('大盘续局检查点按真实简单步骤缺口排序，包含后期轮次',()=>{
  const api=make({});
  const first={start:0,end:1,commit:{safe:[0]}},last={start:8,end:12,commit:{safe:[1]}};
  const current={rounds:[first,last],report:{steps:12,trace:Array.from({length:12},(_,i)=>({sources:i===0?[0,1,2,3]:[i]}))}};
  assert.equal(api.continuationPoints({w:50,h:50},current)[0],last);
  assert.deepEqual(api.continuationPoints({w:8,h:8},current),[first]);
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

test('局部换雷保持雷数、冻结格与问号安全，只接受不降低任何下限的认证棋盘',{timeout:120000},()=>{
  const board=require('../../engine/board')(),model=require('../../engine/constraints')(board);
  const inference=require('../../engine/inference')(board,model,require('../../engine/shortest-proof')(model));
  const difficulty=require('../../engine/difficulty')();
  const deps={...board,...model,...inference,...require('../../engine/clue-growth')(board)};
  Object.assign(deps,require('../../engine/generation/topology')(deps));
  Object.assign(deps,require('../../engine/generation/growth')(deps));
  const p={w:8,h:8,mines:14},ns=board.adj(8,8),seed=4;
  const [start]=deps.finishGrowth(p,ns,seed,14,deps.growLayout(p,ns,6,seed));
  const built=require('../../engine/generation/construct')(deps).construct(p,seed,ns,14,start,undefined,{multi:.32,peak:.75},{roundCsp:true});
  assert.ok(built);
  const frozen=new Set([...start.map].flatMap((v,i)=>v>=0?[i]:[]));
  let calls=0;
  const verify=(...args)=>{calls++;return inference.verify(...args);};
  const api=make({...deps,...difficulty,verify,structureScore:difficulty.structureScore,assess:difficulty.assess});
  assert.equal(typeof api.localMineSwaps,'function');
  const base=inference.verify(built,p,{certify:true,trace:true});
  const out=api.localMineSwaps({...p,level:'normal'},built,{frozen,seed:7,trials:30});
  assert.ok(calls>1,'逐个候选做真实认证');
  if(out) {
    const r=out.report,b=out.board;
    assert.equal(b.bombs.filter(Boolean).length,14);
    for(const v of frozen) assert.equal(b.bombs[v],built.bombs[v]);
    for(const v of b.opening) assert.equal(b.bombs[v],false);
    for(let v=0;v<ns.length;v++) assert.equal(b.clues[v],ns[v].reduce((s,u)=>s+Number(b.bombs[u]),0));
    assert.equal(r.status,'passed');assert.equal(r.openingMinimum,true);
    assert.ok(r.steps>=base.steps && r.clues>=base.clues && r.averageClues>=base.averageClues && r.advancedDensity>=base.advancedDensity);
    assert.ok(r.averageClues>base.averageClues || r.advancedDensity>base.advancedDensity);
    assert.equal(difficulty.structureScore(difficulty.assess(r.stepFacts),'normal'),0);
  }
  assert.deepEqual(api.localMineSwaps({...p,level:'normal'},built,{frozen,seed:7,trials:30})?.board.bombs,out?.board.bombs,'同种子结果确定');
});

test('交出前打磨：交替问号交换与局部换雷，有预算上限，不降低任何下限，结果确定',{timeout:180000},()=>{
  const board=require('../../engine/board')(),model=require('../../engine/constraints')(board);
  const inference=require('../../engine/inference')(board,model,require('../../engine/shortest-proof')(model));
  const difficulty=require('../../engine/difficulty')();
  const deps={...board,...model,...inference,...require('../../engine/clue-growth')(board),...difficulty};
  Object.assign(deps,require('../../engine/generation/topology')(deps));
  Object.assign(deps,require('../../engine/generation/growth')(deps));
  const p={w:8,h:8,mines:14,level:'normal'},ns=board.adj(8,8),seed=4;
  const [start]=deps.finishGrowth(p,ns,seed,14,deps.growLayout(p,ns,6,seed));
  const built=require('../../engine/generation/construct')(deps).construct(p,seed,ns,14,start,undefined,{multi:.32,peak:.75},{roundCsp:true});
  const prepared=inference.prepareQuestions(built,p).board;
  let swaps=0,exchanges=0;
  const spy={...deps,exchangeQuestions:(...a)=>{exchanges++;return inference.exchangeQuestions(...a);}};
  const api=make(spy);
  assert.equal(typeof api.polishCandidate,'function');
  const orig=api.localMineSwaps;
  const base=inference.verify(prepared,p,{certify:true});
  const out=api.polishCandidate(p,prepared,{seed:7,swapTrials:20,exchangeLimit:20,rounds:2,fits:()=>false});
  assert.ok(exchanges>0,'调用问号交换');
  assert.ok(out?.board && out.report.status==='passed');
  const r=out.report,b=out.board;
  assert.equal(b.bombs.filter(Boolean).length,14);
  for(const v of b.opening) assert.equal(b.bombs[v],false);
  for(const v of b.hidden??[]) assert.equal(b.bombs[v],false);
  assert.ok(r.steps>=base.steps && r.clues>=base.clues && r.averageClues>=base.averageClues && r.advancedDensity>=base.advancedDensity);
  assert.equal(difficulty.structureScore(difficulty.assess(r.stepFacts),'normal'),0);
  const again=api.polishCandidate(p,prepared,{seed:7,swapTrials:20,exchangeLimit:20,rounds:2,fits:()=>false});
  assert.deepEqual(again.board.bombs,b.bombs);assert.deepEqual([...again.board.hidden].sort(),[...b.hidden].sort());
  // 已达标的棋盘原样返回，不再耗费预算。
  const done=api.polishCandidate(p,prepared,{fits:()=>true});
  assert.equal(done.board,prepared);
});
