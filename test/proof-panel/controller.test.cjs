const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,buildProofChain,makeGameRequests,seeds,renderMove,controllerTestElements,roundHarness,proofHarness}=require('./helpers.cjs');

test('停止求解控件只在状态变化时更新，并立即作废待处理工作',async()=>{
  const {$}=controllerTestElements();
  const calls=[];
  const label=$('solvespan');
  label.textContent='自动求解';
  $('solveuse').setAttribute=(...args)=>calls.push(args);
  Object.defineProperty($('solve'),'innerHTML',{set(){throw Error('不应重建停止按钮');}});
  const worker={postMessage(){},addEventListener(){},terminate(){calls.push('terminate');}};
  const gameRequests=makeGameRequests({openWorker:()=>worker,onBusyChange(){}});
  const game={visible:[],proven:new Set(),flags:new Set(),original:{opening:[]}};
  const round=roundHarness({$,game,gameRequests,proof:{currentShownStep(){},cancelProofRequest(){},cancelStepWait(){},showAutoStopped(){}}});
  const result=$('solve').onclick();
  assert.equal(gameRequests.busy,true);
  round.updateSolveControl(true);
  round.updateSolveControl(true);
  assert.equal(label.textContent,'停止求解');
  assert.equal(calls.filter(Array.isArray).length,1);
  $('solve').onclick();
  assert.equal(gameRequests.busy,false);
  await result;
  assert.equal(round.run,2);
  assert.equal(round.auto,false);
  assert.deepEqual(calls,[['href','#stopIcon'],'terminate']);
});


test('最短推导的候选不结束请求，取消后丢弃候选和最终结果',async()=>{
  const events=[];
  const worker={postMessage(){},addEventListener(){},terminate(){events.push('取消');}};
  const requests=makeGameRequests({openWorker:()=>worker,onBusyChange:()=>{}});
  const result=requests.ask('shortest',{},candidate=>events.push(candidate));
  worker.onmessage({data:{progress:'可用推导'}});
  assert.equal(requests.busy,true);
  requests.cancel();
  worker.onmessage({data:{progress:'迟到候选'}});
  worker.onmessage({data:{status:'move'}});
  assert.equal(await result,null);
  assert.deepEqual(events,['可用推导','取消']);
});


test('提交后自动刷新的线索可立即关闭，取消后不渲染旧结果',async()=>{
  const ui=controllerTestElements(), {$}=ui, events=[];
  const worker={postMessage(){},addEventListener(){},terminate(){events.push('terminate');}};
  const gameRequests=makeGameRequests({openWorker:()=>worker,onBusyChange(){}});
  const game={state:'playing',visible:[0,-1,-1],opened:1,board:{mines:1},
    flags:new Set(),proven:new Set(),notes:{discardConfirmations(){}},
    manual:{done:true,cells:kind=>kind==='mine'?[1]:[]}};
  let initial=true;
  const proof=proofHarness(ui,{game,gameRequests,events,next:()=>{
    if(initial) {initial=false;return Promise.resolve({status:'confirmed'});}
    return gameRequests.ask('hint',{});
  }});
  const round=roundHarness({$,game,gameRequests,proof});
  await proof.requestHint($('focus'),'focus');
  assert.equal(proof.visible,true);
  events.length=0;
  $('commitMarks').onclick();
  assert.equal(gameRequests.busy,true);
  const handle=worker.onmessage;
  $('focus').onclick();
  assert.equal(proof.visible,false);
  assert.equal(gameRequests.busy,false);
  handle({data:{status:'confirmed'}});
  await Promise.resolve();
  assert.deepEqual(events,['terminate']);
  assert.equal(game.flags.has(1),true);
  assert.equal(round.auto,false);
});


test('求解一步落红标后按新局面刷新，并保留原模式和折叠状态',async()=>{
  for(const scenario of [{mode:'hint'},{mode:'focus'},{mode:'hint',done:true},{},{mode:'hint',close:true}]) {
    const ui=controllerTestElements(), {$}=ui, events=[];
    const game={flags:new Set(),judgment:{status:'complete',state:['safe']}};
    const gameRequests={busy:false,cancel(){}};
    let round;
    const proof=proofHarness(ui,{game,gameRequests,events,
      findMinimumProof:async()=>scenario.mode || game.manual ? null : {status:'error'},next:async()=>{
      if(game.manual?.marked.size) {events.push(['preview',[...game.manual.marked]]);return {status:'confirmed'};}
      return {status:'move',move:{sources:[0],safe:[0],mines:[]}};
    },stageStep:(result,latest)=>round.stageStep(result,latest)});
    round=roundHarness({$,game,gameRequests,proof,makeManualBatch:()=>({
      done:false,marked:new Map(),recordStep(safe){this.marked.set(safe[0],'safe');this.done=!!scenario.done;}
    }),showMarks:()=>{
      events.push(['marked',[...game.manual.marked]]);
      if(scenario.close) proof.closeProof();
    }});
    if(scenario.mode) await proof.requestHint($(scenario.mode),scenario.mode);
    $('collapseReason').onclick();
    events.length=0;
    await proof.requestHint($('apply'));
    const expected=[['marked',[[0,'safe']]]];
    if(scenario.mode && !scenario.close) {
      if(!scenario.done) expected.push(['preview',[[0,'safe']]]);
      expected.push(['display','confirmed',scenario.mode==='focus']);
    }
    assert.deepEqual(events,expected);
    assert.equal($('reasonLayout').classes.has('reason-collapsed'),true);
    assert.equal(proof.visible,!!scenario.mode&&!scenario.close);
    if(!scenario.mode) {
      await proof.requestHint($('hint'),'hint');
      assert.equal($('reasonLayout').classes.has('reason-collapsed'),false);
      assert.equal(proof.visible,true);
    }
  }
});


test('面板等待首份证明时，求解一步采用同一份推导',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:[1,-1,-1],flags:new Set()};
  const ordinary={status:'move',move:{sources:[0],safe:[1],mines:[]}};
  const verified={status:'move',move:{sources:[0],shortest:{steps:1},safe:[2],mines:[]}};
  const quick=Promise.withResolvers(), minimum=Promise.withResolvers(), staged=[];
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>ordinary,
    previewNext:()=>quick.promise,findMinimumProof:()=>minimum.promise,
    stageStep:async(result,latest)=>{staged.push(latest()??result);return false;}});
  const opening=proof.requestHint($('hint'),'hint');
  const applying=proof.requestHint($('apply'));
  await Promise.resolve();
  assert.deepEqual(staged,[]);
  minimum.resolve(verified);
  await applying;
  quick.resolve(null);
  await opening;
  assert.equal(proof.currentShownStep(),verified);
  assert.deepEqual(staged,[verified]);
});


test('两个方向的界真正参与回代时，共享域仍逐层展示',()=>{
  const game=seeds.decode('!~!\':%6Y%');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const joint=chain.find(row=>row.formula==='C2:C4 = 2');
  const [lower,upper]=joint.refs.map(number=>chain[number-1]);
  assert.deepEqual(lower.chain.slice(2),[['≥','4 − 2'],['=','2']]);
  assert.deepEqual(upper.chain.slice(2),[['≤','2 − 0'],['=','2']]);
  assert.ok(upper.refs.some(ref=>chain[ref-1].chain.at(-2)?.[1]==='3 − 1'));
  assert.deepEqual(joint.formulaTargets[0].cells,[6,10,14]);
  const [mine]=chain.filter(row=>row.mine);
  assert.ok(mine.refs.includes(chain.indexOf(joint)+1));
  assert.deepEqual(mine.chain.slice(2),[['=','4 − 2'],['=','2']]);
});


test('直接相减已经定格时，推导链只显示一条有依据的结论',()=>{
  const game=seeds.decode('!~!)B^,8zg&');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const [result]=chain.slice(2);
  assert.equal(chain.length,3);
  assert.deepEqual(result.chain,[['','C3:C5'],['=','B4 − A4'],['=','1 − 1'],['=','0']]);
  assert.deepEqual(result.refs,[2,1]);
  assert.equal(result.safe,true);
  assert.deepEqual(result.formulaTargets[0].cells,[12,17,22]);
  assert.deepEqual(result.signedAreas,[[12,17,22],[]]);
});


for(const [seed,formula,mines,safe] of [
  ['!~!)B<PHKp1',['B1:D1 − B4:C4','C2 − C3','4 − 2','2'],[1,3],[16,17]],
  ['!~!\':/Ty{',['A3 − C1','A2 − B1','2 − 1','1'],[8],[2]],
]) test(`局面 ${seed} 一次相减同时确认雷格和安全格`,()=>{
  const game=seeds.decode(seed);
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  assert.equal(chain.length,3);
  const result=chain[2];
  assert.deepEqual(result.chain,formula.map((text,i)=>[i?'=':'',text]));
  assert.equal(result.mine,true);
  assert.equal(result.safe,true);
  assert.deepEqual(result.signedAreas,[mines,safe]);
  assert.deepEqual(result.formulaTargets.slice(0,2).map(({cells})=>cells),[mines,safe]);
  assert.match(result.note,/前项每格都有雷.*后项每格都安全/);
});


test('54 条线索的实盘先在共享区合界，再回代确定两侧独占格',()=>{
  const seed="!~!Y$_%#/Xd/P8EPzjr&w'P8UtMAo9Fo=(Xs[`zKC~~g[9_gHEPtWphH/_$Xb|=X9xhZ/P//I,o:i7J)MO)ofQV1iwkj(-ev4f;CAq&J@e";
  const game=seeds.decode(seed);
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  assert.equal(move.shortest.rows.length,54);
  const owners=new Map();
  for(const {vs} of move.shortest.rows) for(const cell of vs) owners.set(cell,(owners.get(cell)??0)+1);
  const shared=[...owners].filter(([,count])=>count===2).map(([cell])=>cell).sort((a,b)=>a-b);
  const traces=buildProofChain(move.shortest.rows,move.shortest.conclusions);
  const joint=[...new Set(traces)];
  assert.equal(joint.length,2);
  assert.ok(joint.every(trace=>trace?.joint));
  for(const {fact} of joint) {
    const bound=fact.kind==='settled'?fact.value===0?fact.upper:fact.lower:fact;
    const exact=bound.terms.find(({from})=>from.kind==='settled')?.from;
    assert.deepEqual(exact?.cells,shared);
    assert.equal(exact.value,67);
    assert.equal(exact.lower.side,'low');
    assert.equal(exact.upper.side,'high');
    const covering=new Set([...exact.lower.factors,...exact.upper.factors].map(([row])=>row));
    assert.equal(covering.size,54);
  }
  const core=renderMove(game,move,[],'core');
  const chain=renderMove(game,move,[],'chain');
  assert.equal(core.filter(row=>row.note.includes('线索式')).length,1);
  assert.equal(chain.filter(row=>row.note.includes('线索式')).length,0);
  const stages=chain.filter(row=>row.note.includes('内代入式'));
  assert.equal(stages.length,54);
  assert.equal(stages.filter(row=>row.note.includes('按互不相交的区域分项')).length,2);
  const premises=stages.map(row=>row.refs.at(-1));
  assert.deepEqual(premises.sort((a,b)=>a-b),Array.from({length:54},(_,i)=>i+1));
  const cellsByStage=new Map();
  for(const stage of stages) {
    const [previous,added]=stage.refs;
    if(added) assert.ok(chain[previous-1].note.includes('内代入式'));
    const scope=move.shortest.rows[(added??previous)-1].vs;
    const partitionCells=new Set(added?cellsByStage.get(chain[previous-1]):[]);
    cellsByStage.set(stage,partitionCells);
    assert.ok(stage.noteTargets.some(({cells})=>scope.length===cells.length && scope.every(cell=>cells.includes(cell))));
    for(const cell of scope) partitionCells.add(cell);
    if(!added) {
      const active=stage.formulaTargets.filter(({label})=>label!=='剩余项');
      assert.deepEqual(active.map(({cells})=>cells),[scope]);
    } else {
      assert.ok(stage.formula.startsWith(`式 ${previous} 左侧`));
      assert.ok(stage.formulaTargets.every(({label})=>label==='剩余项'));
    }
    const remainder=stage.formulaTargets.at(-1);
    if(remainder) {
      assert.equal(remainder.label,'剩余项');
      assert.ok(remainder.cells.length>0 && remainder.cells.every(cell=>!partitionCells.has(cell)));
      assert.deepEqual(stage.previewCells,remainder.cells,stage.formula);
      assert.deepEqual(stage.signedAreas,[remainder.cells,[]],stage.formula);
    } else {
      const left=[...partitionCells].sort((a,b)=>a-b);
      assert.deepEqual(stage.previewCells,left,stage.formula);
      assert.deepEqual(stage.signedAreas,[left,[]],stage.formula);
    }
  }
  assert.deepEqual(stages.filter(row=>!row.formulaTargets.length).map(row=>Number(row.formula.split(' = ').at(-1))).sort((a,b)=>a-b),
    [67,125]);
  assert.deepEqual(chain.filter(row=>row.safe || row.mine).map(row=>[row.safe,row.mine]).sort(),
    [[false,true],[true,false]]);
  const sharedIndex=chain.findIndex(row=>row.note.includes('上下界相同') && row.formulaTargets.some(({cells})=>
    cells.length===shared.length && cells.every((cell,i)=>cell===shared[i])));
  assert.ok(sharedIndex>=0);
  assert.ok(chain.filter(row=>row.safe || row.mine).every(row=>
    row.note.includes('回代共享区') && row.refs.includes(sharedIndex+1)));
});


test('合并四线索实盘的结论时保留共享区的闭合及两侧回代',()=>{
  const game=seeds.decode('!~!,J/N/_[4n&o');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const relation=chain.findIndex(row=>row.note.includes('约束闭合'))+1;
  assert.ok(relation>0);
  assert.equal(chain[relation-1].formula,'C3 = D6');
  const substitutions=chain.flatMap((row,i)=>row.note.includes('回代到')?[i+1]:[]);
  assert.equal(substitutions.length,2);
  assert.ok(substitutions.every(i=>chain[i-1].refs.includes(relation)));
  const results=chain.filter(row=>row.mine);
  assert.equal(results.length,1);
  assert.equal(results[0].formula,'B3:B4 + E6 = 3');
  assert.deepEqual(results[0].refs,substitutions);
  assert.deepEqual(results[0].signedAreas,[[13,19,34],[]]);
});


test('合并安全结论引用两条共享域定值的回代',()=>{
  const game=seeds.decode('!~!*B##qkH1T');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const results=chain.filter(row=>row.safe);
  assert.equal(results.length,1);
  const [result]=results;
  assert.equal(result.formula,'B1 + A5:C5 = 0');
  assert.deepEqual(result.signedAreas,[[1,20,22],[]]);
  const resultIndex=chain.indexOf(result);
  const expected=[['B1','A2:B2 = 1'],['A5:C5','A4:C4 = 2']];
  assert.equal(result.refs.length,expected.length);
  for(const [i,[area,shared]] of expected.entries()) {
    const ref=result.refs[i];
    const settled=chain.findIndex(row=>row.formula===shared && row.note.includes('共享区的上下界相同'));
    assert.ok(settled>=0 && settled+1<ref && ref<=resultIndex);
    const substitution=chain[ref-1];
    assert.equal(substitution.chain[0][1],area);
    assert.deepEqual(substitution.chain.at(-1),['=','0']);
    assert.ok(substitution.refs.includes(settled+1));
  }
});


test('同一线索能回代共享域时直接得到一条合并连等式',()=>{
  const game=seeds.decode('!~!,J%EHb{=wS9');
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const results=chain.filter(row=>row.safe);
  assert.equal(results.length,1);
  const [result]=results;
  assert.deepEqual(result.chain[0],['','A4 + C5']);
  assert.deepEqual(result.chain.slice(-2),[['=','1 − 1'],['=','0']]);
  assert.deepEqual(result.formulaTargets.slice(0,2),[{label:'A4',cells:[18]},{label:'C5',cells:[26]}]);
  const shared=chain.findIndex(row=>row.formula==='C3:C4 = 1');
  assert.ok(shared>=0 && shared<chain.indexOf(result));
  assert.ok(result.refs.includes(shared+1));
  const clue=chain.findIndex(row=>row.formula==='B4 = 1');
  assert.ok(clue>=0 && result.refs.includes(clue+1));
  assert.ok(chain.every(row=>!['A4','C5'].includes(row.chain[0]?.[1])));
});


for(const {seed,value,formula,shared,cells} of [
  {seed:'!~!)BF!*-%=',value:1,formula:'C5 + B3 = 2',shared:'C3:D3 = 1',cells:[11,22]},
  {seed:"!~!4Z#'zJ1RwzA4{hZd]IP",value:0,formula:'G6 + H4:H6 = 0',shared:'E7:G7=F8 − E8≥3 − 1=2',cells:[31,39,46,47]},
]) test(`合并结论沿实际依赖保留跨线索的区域界 ${seed}`,()=>{
  const game=seeds.decode(seed);
  const {move}=engine.shortestHint(game.board,game.visible,[],game.flags);
  const chain=renderMove(game,move,[],'chain');
  const results=chain.filter(row=>value?row.mine:row.safe);
  assert.equal(results.length,1);
  const [result]=results;
  const resultIndex=chain.indexOf(result);
  assert.equal(result.formula,formula);
  assert.deepEqual(result.formulaTargets.flatMap(target=>target.cells).sort((a,b)=>a-b),cells);
  const ancestors=new Set();
  const pending=result.refs.slice();
  while(pending.length) {
    const ref=pending.pop();
    if(ancestors.has(ref)) continue;
    assert.ok(ref>0 && ref<=resultIndex);
    ancestors.add(ref);
    pending.push(...chain[ref-1].refs);
  }
  assert.ok(ancestors.size>result.refs.length,'合并式必须引用传递过程');
  assert.ok([...ancestors].some(ref=>chain[ref-1].formula===shared),'合并式没有用到实际的共享区界');
});


test('正向传播无法闭合时，推导链引用证书中实际收紧的区域界',()=>{
  const {shortestTree}=require('../../engine/shortest-proof')({});
  const rows=[[[1,7],1],[[0,1,2,5,7],3],[[3,6],1],[[2,3,4,5],2],[[1,3,4,5],2],[[0,4,5,7],2]]
    .map(([vs,rhs],i)=>({vs,rhs,source:8+i}));
  const game={board:{w:14,h:1},visible:[...Array(8).fill(-1),...rows.map(row=>row.rhs)]};
  const tree=shortestTree(rows,6,1);
  assert.equal(tree.steps,2);
  const goal={cell:6,cells:[6],value:1,tree};
  const move={shortest:{rows,conclusions:[goal]}};
  const core=renderMove(game,move,[],'core'), chain=renderMove(game,move,[],'chain');
  assert.notDeepEqual(chain,core);
  const scope=chain.findIndex(row=>row.formula==='G1 = 0')+1;
  const passedBound=chain.findIndex(row=>row.formula==='B1 ≥ 1')+1;
  assert.ok(scope>0 && passedBound>scope);
  assert.deepEqual(chain[scope-1].signedAreas,[[6],[]]);
  assert.deepEqual(chain[passedBound-1].signedAreas,[[1],[]]);
  const rejected=chain.findIndex((row,i)=>i+1>passedBound && row.note.includes('超出该范围'))+1;
  assert.ok(rejected>passedBound);
  assert.ok(chain[rejected-1].refs.includes(passedBound));
  assert.deepEqual(chain.at(-1).refs,[scope,rejected]);
  assert.equal(chain.at(-1).formula,'G1 = 1');
  assert.equal(chain.at(-1).mine,true);
});


function eventRound({game,ask,makeManualBatch}) {
  const {$}=controllerTestElements(), events=[];
  const proof={clearHint(){},cancelStepWait(){},cancelProofRequest(){},showAutoStopped(){},visible:false};
  const round=roundHarness({$,game,gameRequests:{busy:false,cancel(){},ask},proof,makeManualBatch,
    coord:i=>String.fromCharCode(65+i%3)+(Math.floor(i/3)+1),onEvent:(...e)=>events.push(e)});
  return {round,events};
}

test('点错时发出 wrong 事件并带原因',async()=>{
  const game={visible:[-1,-1,-1],flags:new Set(),notes:{},
    judgment:{status:'complete',state:['mine','safe','safe']}};
  const {round,events}=eventRound({game,ask:async()=>null,makeManualBatch:()=>({marked:new Map(),record:()=>({wrong:0})})});
  await round.recordManual(game,[0],'safe');
  assert.deepEqual(events,[['wrong',{cell:0,kind:'safe',reason:'无法开格：A1 可能有雷。'}]]);
});

test('落标时发出 marked，标齐时 done 为 true',async()=>{
  const game={visible:[-1,-1,-1],flags:new Set(),notes:{},
    judgment:{status:'complete',state:['mine','safe','safe']}};
  const marked=new Map();
  const batch={marked,get done(){return marked.size===2;},total:2,
    record(cells,kind){for(const i of cells) marked.set(i,kind);return {};}};
  const {round,events}=eventRound({game,ask:async()=>null});
  game.manual=batch;
  await round.recordManual(game,[0],'mine');
  await round.recordManual(game,[1],'safe');
  assert.deepEqual(events,[['marked',{cells:[0],done:false}],['marked',{cells:[1],done:true}]]);
});

test('commit 成功后依次发出 committed，通关时再发 won',async()=>{
  for(const win of [false,true]) {
    const game={state:'playing',board:{mines:1},visible:[0,-1,-1,-1],opened:win?2:1,
      flags:new Set(),proven:new Set(),original:{opening:[]},
      notes:{discardConfirmations(){},discardCells(){}},
      manual:{done:true,marked:new Map(),cells:kind=>kind==='mine'?[3]:[1]}};
    const {round,events}=eventRound({game,ask:async()=>({board:game.board,visible:[0,0,-1,-1],opened:1,cells:[1]})});
    assert.equal(await round.commit(game),true);
    assert.deepEqual(events,win?[['committed',{opened:1,flagged:1}],['won',{}]]:[['committed',{opened:1,flagged:1}]]);
  }
});

test('拔旗时发出 unflagged 事件',()=>{
  const game={visible:[-1,-1,-1],flags:new Set([2]),notes:{discardRedo(){}},state:'playing'};
  const {round,events}=eventRound({game,ask:async()=>null});
  round.play(2,true);
  assert.equal(game.flags.has(2),false);
  assert.deepEqual(events,[['unflagged',{cell:2}]]);
});
