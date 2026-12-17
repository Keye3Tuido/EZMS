const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,format,makeGameRequests,makeReasonView,makeVerificationController,controllerTestElements,proofHarness}=require('./helpers.cjs');

test('候选标题和棋盘高亮按整份证明去重计算线索',()=>{
  const {$,element}=controllerTestElements();
  const {prepare}=makeReasonView({$,element,format,chip:()=>element('button','proof-cell')});
  const game={board:{w:5},visible:[0,1,2,-1],flags:new Set()};
  for(const provisional of [true,false]) {
    const result={prior:[{sources:[0,1]}],move:{sources:[1,2],safe:[3],mines:[],provisional}};
    const work=prepare(game,result,true,'core');
    let step;
    do {step=work.next();} while(!step.done);
    const {content,highlight}=step.value;
    const caption=content.children[1].children.find(node=>node.classes.has('proof-caption'));
    assert.match(caption.textContent,/最佳推导 · 3 条线索/);
    assert.deepEqual(highlight.sources,[0,1,2]);
  }
});


test('后台核验的最少线索同步更新推理状态，关闭推导后恢复盘面摘要',()=>{
  const {$}=controllerTestElements();
  const {showVerification}=makeReasonView({$});
  const game={current:{status:'deducible',safe:1,mines:0}};
  const status=()=>$('currentStatus').textContent;
  const clues=()=>$('currentClues').textContent;
  const pending='有确定结论，正在验证最少线索…';

  showVerification(game,false);
  assert.equal(status(),pending);
  assert.equal(clues(),'—');

  showVerification(game,false,35);
  assert.equal(clues(),35);
  assert.equal(status(),'有确定结论');

  showVerification(game,false);
  assert.equal(status(),pending);
  assert.equal(clues(),'—');
});


test('最少线索未能证出时，推理指标显示已证下界',()=>{
  const {$}=controllerTestElements();
  const {showVerification}=makeReasonView({$});
  const bounded={status:'passed',averageClues:1.5,peakClues:3,multiClueRatio:.1,atLeast:{averageClues:true,clues:true}};
  showVerification({current:{status:'deducible',safe:1,mines:0,cluesAtLeast:3},verification:bounded,openingVerification:bounded},false);
  assert.equal($('currentClues').textContent,'≥ 3');
  assert.equal($('averageClues').textContent,'≥ 1.50');
  assert.equal($('peakClues').textContent,'≥ 3');
  const exact={...bounded,atLeast:{averageClues:true,clues:false}};
  showVerification({current:{status:'deducible',safe:1,mines:0},verification:exact,openingVerification:exact},false);
  assert.equal($('currentClues').textContent,'—');
  assert.equal($('peakClues').textContent,3);
});


test('快速检查无证明时自动搜索，打开推导复用搜索，换盘忽略旧结果',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const tasks=[];
  const workers=[];
  const minimumRequests=makeGameRequests({openWorker:()=>{
    const worker={postMessage:data=>tasks.push(data),addEventListener(){},terminate(){}};
    workers.push(worker);
    return worker;
  },onBusyChange(){}});
  const boards=Array.from({length:2},()=>({p:{w:3,h:1,mines:1},visible:[0,-1,-1],
    board:{mines:1},original:{opening:[]},proven:new Set(),flags:new Set(),openingVerification:{status:'passed'}}));
  let game=boards[0], inspect;
  const {scheduleVerification,findMinimumProof,cachedMinimumProof}=makeVerificationController({getGame:()=>game,isEditing:()=>false,
    showVerification(){},controls(){},makeWorkerCode:()=>'',minimumRequests,
    openWorker:()=>inspect={postMessage(){},terminate(){}}});
  function acceptInspection(current) {
    scheduleVerification();
    t.mock.timers.tick(160);
    inspect.onmessage({data:{current}});
  }
  const quick={status:'deducible',safe:1,mines:0,proofStatus:'stuck'};
  acceptInspection(quick);
  assert.equal(game.current.minimumStatus,'searching');
  assert.equal(tasks.length,1);
  const previews=[];
  const result=findMinimumProof(game,value=>previews.push(value));
  assert.equal(tasks.length,1);
  const proof={status:'move',move:{sources:[0]}};
  workers[0].onmessage({data:{progress:proof}});
  assert.deepEqual(previews,[proof]);
  workers[0].onmessage({data:proof});
  assert.equal(await result,proof);
  assert.equal(game.current.clues,1);
  assert.equal(await findMinimumProof(game),proof);
  assert.equal(cachedMinimumProof(game),proof);
  assert.equal(tasks.length,1);

  game=boards[1];
  acceptInspection({status:'budget'});
  const stale=workers.at(-1);
  const candidate={status:'move',position:{status:'deducible',safe:1,mines:0},move:{sources:[0,1],provisional:true}};
  stale.onmessage({data:{progress:candidate}});
  assert.equal(game.current.status,'deducible');
  assert.equal(game.current.minimumStatus,'searching');
  assert.equal(game.current.clues,undefined);
  assert.equal(cachedMinimumProof(game),candidate);
  const pending=findMinimumProof(game);
  game=boards[0];
  scheduleVerification();
  stale.onmessage({data:{status:'move',move:{sources:[0,1]}}});
  assert.equal(await pending,null);
  assert.equal(game.current.clues,1);
  assert.equal(boards[1].current.clues,undefined);
});


test('盘面检查无法启动时，精确核验失败可重试且已开齐的盘面仍判为完成',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const p={w:2,h:2,mines:1}, visible=[-1,1,1,1];
  const game={p,board:p,visible,opened:3,proven:new Set(),flags:new Set(),openingVerification:{status:'passed'}};
  const {$}=controllerTestElements(), {showVerification}=makeReasonView({$});
  let attempts=0;
  const {scheduleVerification,findMinimumProof}=makeVerificationController({getGame:()=>game,isEditing:()=>false,
    makeWorkerCode:()=>'',showVerification:()=>showVerification(game,false),controls(){},
    openWorker(){throw Error('无法启动盘面检查');},minimumRequests:{cancel(){},async ask(_kind,data){
      if(++attempts===1) return {status:'error'};
      return engine.shortestHint(data.p,data.visible,data.proven,data.flags);
    }}});
  scheduleVerification();
  t.mock.timers.tick(160);
  await Promise.resolve();
  assert.equal(attempts,1);
  assert.match($('currentStatus').textContent,/打开推导可重试/);
  assert.equal($('expandPosition').hidden,true);
  await findMinimumProof(game);
  assert.equal(attempts,2);
  assert.equal($('currentStatus').textContent,'所有安全格已开');
  assert.equal($('currentClues').textContent,'—');
});


test('旗子有前置证明时，不打开窗口也能核验完整的最少线索数',async()=>{
  const p={w:5,h:4,mines:7}, flags=new Set([5,14,0,10,4,6]);
  const visible=[-1,3,-1,1,-1,-1,-1,-1,2,-1,-1,-1,2,1,-1,-1,-1,-1,-1,-1];
  const {$}=controllerTestElements(), {showVerification}=makeReasonView({$});
  const game={p,visible,flags,proven:new Set(),current:engine.inspect(p,visible,[],flags),
    verification:{status:'passed'},openingVerification:{status:'passed'}};
  let started=0;
  const minimumRequests={cancel(){},async ask(kind,data){
    assert.equal(kind,'shortest');
    started++;
    return engine.shortestHint(data.p,data.visible,data.proven,data.flags);
  }};
  const verification=makeVerificationController({getGame:()=>game,isEditing:()=>false,makeWorkerCode:()=>'',
    controls(){},showVerification:()=>showVerification(game,false),minimumRequests});
  verification.scheduleVerification();
  assert.equal(started,1);
  assert.equal($('currentClues').textContent,'—');
  await verification.findMinimumProof(game);
  assert.equal(started,1);
  assert.equal($('currentClues').textContent,3);
});


test('后台已验证主证明时，较晚到达的盘面检查不会降级线索摘要',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const p={w:5,h:4,mines:7}, flags=new Set([5,14,0,10,4,6]);
  const visible=[-1,3,-1,1,-1,-1,-1,-1,2,-1,-1,-1,2,1,-1,-1,-1,-1,-1,-1];
  const game={p,board:p,visible,flags,proven:new Set(),original:{opening:[]},openingVerification:{status:'passed'}};
  const {$}=controllerTestElements(), {showVerification}=makeReasonView({$});
  const {promise:batch,resolve:finishBatch}=Promise.withResolvers();
  let inspect, report, starts=0, refreshes=0, verified;
  const verification=makeVerificationController({getGame:()=>game,isEditing:()=>false,makeWorkerCode:()=>'',
    controls(){refreshes++;},showVerification:()=>showVerification(game,false),openWorker:()=>inspect={postMessage(){},terminate(){}},
    minimumRequests:{cancel(){},ask(_kind,_data,onProgress){starts++;report=onProgress;return batch;}}});
  verification.scheduleVerification();
  const pending=verification.findMinimumProof(game);
  engine.shortestHint(p,visible,[],flags,{onVerified:result=>{verified=result;}});
  assert.equal(verified.batchPending,true);
  assert.equal(verified.move.sources.length,3);
  report(verified);
  const beforeInspection=$('currentClues').textContent;

  t.mock.timers.tick(160);
  const current=engine.inspect(p,visible,[],flags);
  assert.equal(current.status,'deducible');
  assert.equal(current.clues,undefined);
  inspect.onmessage({data:{current}});
  assert.equal($('currentClues').textContent,3,'初步检查应保留已验证的最少线索');
  assert.equal(beforeInspection,3,'摘要应在主证明通过核验后立即更新');
  assert.equal($('currentStatus').textContent,'有确定结论');
  assert.equal(verification.cachedMinimumProof(game),verified);
  assert.equal(starts,1);

  const beforeBatch=refreshes;
  finishBatch({status:'error'});
  await pending;
  assert.equal(refreshes,beforeBatch,'主证明已同步后无需在补齐失败时重复刷新摘要');
  assert.equal($('currentClues').textContent,3,'补齐失败只影响其余结论');
  assert.equal($('currentStatus').textContent,'有确定结论');
});


test('精确核验结果能纠正盘面摘要里已有的线索数',async()=>{
  const p={w:4,h:2,mines:2}, visible=[-1,2,-1,1,-1,-1,2,-1], flags=new Set([2,4,5]);
  const game={p,visible,flags,proven:new Set(),manual:{marked:new Map([[2,'mine']])},
    current:{status:'deducible',safe:3,mines:0,clues:2,partial:false}};
  const {$}=controllerTestElements(), {showVerification}=makeReasonView({$});
  const show=()=>showVerification(game,false);
  const {findMinimumProof}=makeVerificationController({getGame:()=>game,isEditing:()=>false,makeWorkerCode:()=>'',
    controls(){},showVerification:show,minimumRequests:{async ask(_kind,data){
      const {p,visible,proven,flags,confirmed}=data;
      return engine.shortestHint(p,visible,proven,flags,{confirmed});
    }}});
  show();
  assert.equal($('currentClues').textContent,2);
  const checked=await findMinimumProof(game);
  assert.deepEqual(checked.move.sources,[3]);
  assert.equal($('currentClues').textContent,1);
  assert.equal($('currentStatus').textContent,'有确定结论');
});


test('同一局面的核验失败和重试不会覆盖已有最佳证明',async()=>{
  const game={p:{},visible:[],proven:new Set(),flags:new Set()};
  let progress, finish;
  const minimumRequests={
    ask(_kind,_data,onProgress) {
      progress=onProgress;
      return new Promise(resolve=>{finish=resolve;});
    },
    cancel() {},
  };
  const {findMinimumProof,cachedMinimumProof}=makeVerificationController({
    getGame:()=>game,isEditing:()=>false,makeWorkerCode:()=>'',minimumRequests,
  });
  const result=(steps,provisional=true,batchPending=false)=>({status:'move',batchPending,
    move:{provisional,sources:[1,2,3],shortest:{steps}}});
  let pending=findMinimumProof(game);
  const candidate=result(2);
  progress(candidate);
  finish({status:'error'});
  await pending;
  assert.equal(cachedMinimumProof(game),candidate);

  const updates=[];
  pending=findMinimumProof(game,value=>updates.push(value));
  assert.equal(cachedMinimumProof(game),candidate);
  progress(result(3));
  assert.deepEqual(updates,[]);
  const verified=result(1,false,true);
  progress(verified);
  assert.deepEqual(updates,[verified]);
  finish({status:'error'});
  await pending;

  pending=findMinimumProof(game,value=>updates.push(value));
  progress(result(1));
  assert.equal(cachedMinimumProof(game),verified);
  assert.deepEqual(updates,[verified]);
  const complete=result(1,false);
  finish(complete);
  assert.equal(await pending,complete);
  assert.equal(cachedMinimumProof(game),complete);
});


test('关闭重开同一局面时保留已经显示的更短快速推导',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={p:{},visible:[1,-1,0],flags:new Set(),proven:new Set()};
  const quick={status:'move',prior:[],move:{sources:[0]}};
  const longer={status:'move',prior:[],move:{sources:[0,2],shortest:{steps:1},provisional:true}};
  let report;
  const verification=makeVerificationController({getGame:()=>game,isEditing:()=>false,makeWorkerCode:()=>'',
    minimumRequests:{ask(_kind,_data,notify){report=notify;return new Promise(()=>{});}}});
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>quick,verification});
  await proof.requestHint($('hint'),'hint');
  report(longer);
  assert.deepEqual(proof.currentShownStep().move.sources,[0]);
  proof.closeProof();
  await proof.requestHint($('hint'),'hint');
  assert.deepEqual(proof.currentShownStep().move.sources,[0]);
});


test('快速提示未返回时也显示后台候选和已验证结果，迟到的提示不覆盖已验证结果',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:[1,-1,0],flags:new Set()};
  const candidate={status:'move',prior:[],move:{sources:[0,2],shortest:{steps:2},provisional:true}};
  const verified={status:'move',prior:[],move:{sources:[0],shortest:{steps:1},provisional:false}};
  const quick=Promise.withResolvers(), exact=Promise.withResolvers();
  let report,cancellations=0;
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){cancellations++;}},next:()=>quick.promise,
    findMinimumProof:(_game,notify)=>{report=notify;return exact.promise;}});
  const opening=proof.requestHint($('hint'),'hint');
  const cancellationsBeforeVerification=cancellations;
  assert.equal(typeof report,'function','后台搜索应在快速提示仍在计算时发布进度');
  report(candidate);
  assert.equal(proof.currentShownStep(),candidate);
  assert.equal(cancellations,cancellationsBeforeVerification);
  exact.resolve(verified);
  await Promise.resolve();
  assert.equal(proof.currentShownStep(),verified);
  assert.equal(cancellations,cancellationsBeforeVerification+1);
  assert.match($('proofProgress').textContent,/找到了更短的方案/);
  quick.resolve(candidate);
  await opening;
  assert.equal(proof.currentShownStep(),verified);
});


test('同样长的核验结果若换了结论，会重绘公式而不是只修改标题',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:[1,-1,-1,0],flags:new Set()};
  const result=(cell,provisional)=>({status:'move',prior:[],move:{sources:[0,3],safe:[cell],mines:[],provisional,
    shortest:{rows:[],steps:1,conclusions:[{cell,cells:[cell],value:0,tree:{factors:[[0,1n]]}}]}}});
  const candidate=result(1,true);
  const verified={...result(2,false),verifiedCandidate:true};
  const exact=Promise.withResolvers(), shown=[], captions=[];
  let report;
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>null,
    findMinimumProof:(_game,notify)=>{report=notify;return exact.promise;},
    reasonView:{display(_game,snapshot){shown.push(snapshot);},updateCaption(move){captions.push(move.provisional);}}});
  await proof.requestHint($('hint'),'hint');
  report(candidate);
  assert.equal(proof.currentShownStep(),candidate);
  report({...structuredClone(candidate),batchPending:true,verifiedCandidate:true,
    move:{...structuredClone(candidate.move),provisional:false}});
  assert.deepEqual(shown,[candidate]);
  assert.deepEqual(captions,[false]);
  exact.resolve(verified);
  await Promise.resolve();
  assert.deepEqual(shown,[candidate,verified]);
  assert.equal(proof.currentShownStep(),verified);
});


test('候选分帧渲染失败后仍发布已经排队的最短证明',async t=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:Array(512).fill(-1),flags:new Set()};
  const candidate={status:'move',prior:[],move:{sources:[0,2],shortest:{rows:[],conclusions:[],steps:2},provisional:true}};
  const verified={status:'move',prior:[],move:{sources:[0],shortest:{rows:[],conclusions:[],steps:1}}};
  const exact=Promise.withResolvers(), frames=[], rendered=[];
  const originalFrame=globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame=callback=>frames.push(callback);
  t.after(()=>{
    if(originalFrame) globalThis.requestAnimationFrame=originalFrame;
    else delete globalThis.requestAnimationFrame;
  });
  let report;
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>null,
    findMinimumProof:(_game,notify)=>{report=notify;return exact.promise;},
    reasonView:{
      *prepare(_game,result){
        if(result===candidate) {
          exact.resolve(verified);
          throw new Error('候选公式无法呈现');
        }
        return result;
      },
      showPrepared(result){rendered.push(result);},
    }});
  await proof.requestHint($('hint'),'hint');
  report(candidate);
  assert.equal(frames.length,1);
  frames.shift()();
  await new Promise(setImmediate);
  frames.shift()?.();
  await new Promise(setImmediate);
  assert.deepEqual(rendered,[verified]);
  assert.equal(proof.currentShownStep(),verified);
  assert.doesNotMatch($('proofProgress').textContent,/显示失败|尚未确认最短/);
});


test('已经到达的核验结论跳过尚未展示的候选公式',async t=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:Array(512).fill(-1),flags:new Set()};
  const early={status:'move',prior:[],move:{sources:[0,2,4]}};
  const candidate={status:'move',prior:[],move:{sources:[0,2],shortest:{rows:[],conclusions:[],steps:2},provisional:true}};
  const verified={status:'move',prior:[],move:{sources:[0],shortest:{rows:[],conclusions:[],steps:1}}};
  const exact=Promise.withResolvers(), frames=[], rendered=[];
  const originalFrame=globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame=callback=>frames.push(callback);
  t.after(()=>{
    if(originalFrame) globalThis.requestAnimationFrame=originalFrame;
    else delete globalThis.requestAnimationFrame;
  });
  let report;
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>early,
    findMinimumProof:(_game,notify)=>{report=notify;return exact.promise;},
    reasonView:{
      display(_game,result){rendered.push(result);},
      *prepare(_game,result){return result;},
      showPrepared(result){rendered.push(result);},
    }});
  await proof.requestHint($('hint'),'hint');
  const first=proof.currentShownStep();
  assert.ok(first.move.provisional);
  report(candidate);
  exact.resolve(verified);
  await Promise.resolve();
  assert.equal(frames.length,1);
  frames.shift()();
  await new Promise(setImmediate);
  assert.equal(proof.currentShownStep(),first,'下一帧应该保留当前可见的公式');
  frames.shift()();
  await new Promise(setImmediate);
  assert.deepEqual(rendered,[first,verified]);
  assert.equal(proof.currentShownStep(),verified);
});


test('快速提示先返回时标为待核验，同线索数的精确候选可接替',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:[1,-1,0],flags:new Set()};
  const quick={status:'move',prior:[],move:{sources:[0,2]}};
  const candidate={status:'move',prior:[],move:{sources:[0,2],shortest:{steps:1},provisional:true}};
  let report;
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>quick,
    findMinimumProof:(_game,notify)=>{report=notify;return new Promise(()=>{});}});
  await proof.requestHint($('hint'),'hint');
  assert.equal(proof.currentShownStep()?.move.provisional,true);
  assert.match($('proofProgress').textContent,/尚未确认最短/);
  report(candidate);
  assert.equal(proof.currentShownStep(),candidate);
  assert.doesNotMatch($('proofProgress').textContent,/找到了更短的方案/);
});


test('求解一步未改变棋盘时，窗口继续接收当前推导的核验结果',async()=>{
  const ui=controllerTestElements(), {$}=ui;
  const game={visible:[1,-1,0],flags:new Set()};
  const quick={status:'move',prior:[],move:{sources:[0,2]}};
  const verified={status:'move',prior:[],move:{sources:[0],shortest:{steps:1}}};
  const exact=Promise.withResolvers();
  const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},next:async()=>quick,
    findMinimumProof:()=>exact.promise,stageStep:async()=>false});
  await proof.requestHint($('hint'),'hint');
  await proof.requestHint($('apply'));
  exact.resolve(verified);
  await Promise.resolve();
  assert.equal(proof.currentShownStep(),verified);
});


test('普通求解无结论时等核验结束，再应用同一份证明或解锁',async()=>{
  const verified={status:'move',prior:[],move:{sources:[0],shortest:{steps:1}}};
  for(const result of [verified,{status:'stuck'}]) {
    const ui=controllerTestElements(), {$}=ui;
    const game={visible:[1,-1,0],flags:new Set()};
    const quick=Promise.withResolvers(), exact=Promise.withResolvers(), staged=[];
    const proof=proofHarness(ui,{game,gameRequests:{busy:false,cancel(){}},previewNext:()=>quick.promise,
      next:async()=>({status:'minimum-unavailable'}),findMinimumProof:()=>exact.promise,
      stageStep:async proof=>{if(proof.move) staged.push(proof);return false;}});
    const opening=proof.requestHint($('hint'),'hint');
    const applying=proof.requestHint($('apply'));
    await Promise.resolve();
    assert.equal(proof.applying,true);
    assert.deepEqual(staged,[]);
    exact.resolve(result);
    await applying;
    assert.equal(proof.applying,false);
    assert.equal(proof.currentShownStep(),result.move?result:undefined);
    assert.deepEqual(staged,result.move?[result]:[]);
    quick.resolve(null);
    await opening;
  }
});

test('本步多集合数在盘面检查、技巧提示和最短推导中一致，并显示在本步卡片',()=>{
  const engine=require('../../engine/index'), seeds=require('../../features/seed/codec')(engine.adj);
  const {board,visible}=seeds.decode("!~!1C('JKn6a1FFf31{");
  const current=engine.inspect(board,visible);
  const quick=engine.playableHint(board,visible,[],new Set(),{opening:true});
  const exact=engine.shortestHint(board,visible,[],new Set());
  assert.equal(current.clues,5);
  assert.equal(current.multiSets,1);
  assert.equal(quick.move.multiSets,current.multiSets);
  assert.equal(exact.move.multiSets,current.multiSets);
});
