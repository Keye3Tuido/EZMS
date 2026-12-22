const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,positionSeeds,manualStepAction,makeMarkHistory,makeManualBatch,inkTrails,inkPath,easy,compactFloors,search}=require('./helpers.cjs');

test('clear blue removes the ordinary layer first and the archive on a separate action', () => {
  const h=makeMarkHistory();
  const x={symbol:'x',level:0}, layeredX={symbol:'x',level:2};
  h.edit('red',[[1,x]]);
  h.edit('blue',[[0,x]]);
  h.archiveBlue();
  h.edit('blue',[[0,layeredX]]);
  assert.equal(h.clearBlue(),true);
  assert.equal(h.layers.blue.size,0);
  assert.equal(h.layers.archivedBlue.size,1);
  assert.equal(h.clearBlue(),true);
  assert.equal(h.layers.archivedBlue.size,0);
  assert.equal(h.clearBlue(),false);
  assert.equal(h.layers.red.size,1);
  h.undo(); assert.equal(h.layers.archivedBlue.size,1);
  h.undo(); assert.equal(h.layers.blue.get(0),layeredX);
  h.redo(); assert.equal(h.layers.blue.size,0);
  h.redo(); assert.equal(h.layers.archivedBlue.size,0);
});


test('clearing second-level deductions preserves assumptions and other layers', () => {
  const h=makeMarkHistory();
  const original=[['x',2],['s',2],['o',2],['/',2],['o',3],['/',4],['/',0]]
    .map(([symbol,level],i)=>[i,{symbol,level}]);
  h.edit('blue',original);
  assert.equal(h.clearDeductions(2),true);
  assert.deepEqual([...h.layers.blue.keys()],[0,1,4,5,6]);
  assert.equal(h.clearDeductions(2),false);
  h.undo(); assert.deepEqual([...h.layers.blue].sort(([a],[b])=>a-b),original);
  h.redo(); assert.deepEqual([...h.layers.blue.keys()],[0,1,4,5,6]);
});


test('a blue stroke writes, overwrites or erases each visited cell in one history entry', () => {
  const h=makeMarkHistory();
  const x={symbol:'x',level:0}, layeredX={symbol:'x',level:3};
  h.edit('red',[[3,x]]);
  h.edit('blue',[[1,x]]);
  const paint=h.stroke('blue',0,layeredX);
  assert.equal(paint.visit(0),true);
  assert.equal(paint.visit(1),true);
  assert.equal(paint.visit(3),false);
  assert.equal(paint.visit(0),false);
  assert.equal(h.layers.blue.get(1),layeredX);
  assert.equal(paint.finish(),true);
  assert.equal(paint.visit(2),false);
  h.undo(); assert.deepEqual([...h.layers.blue],[[1,x]]);
  h.redo(); assert.equal(h.layers.blue.size,2);

  h.edit('blue',[[2,x]]);
  const erase=h.stroke('blue',1,{...layeredX});
  for(const cell of [1,2,0,2]) erase.visit(cell);
  erase.finish();
  assert.equal(h.layers.blue.size,0);
  assert.equal(h.layers.red.get(3),x);
  h.undo(); assert.equal(h.layers.blue.size,3);
  assert.equal(h.layers.blue.get(2),x);
  h.redo(); assert.equal(h.layers.blue.size,0);
});


test('manual confirmations wait for all forced cells and reject incorrect batches atomically', () => {
  const makeBatch=(state,flags)=>makeManualBatch(state,flags,engine.confirmationTargets);
  const batch=makeBatch(['mine','mine','safe','safe','both','open'],new Set([0,3,4]));
  assert.deepEqual(batch.record([1,4],'mine'),{wrong:4,state:'both'});
  assert.deepEqual(batch.record([2,1],'safe'),{wrong:1,state:'mine'});
  assert.equal(batch.marked.size,0);
  assert.deepEqual(batch.record([0,1],'mine'),{done:false,total:3});
  assert.deepEqual(batch.record([2,2],'safe'),{done:false,total:3});
  assert.deepEqual(batch.record([3],'safe'),{done:true,total:3});
  assert.deepEqual(batch.cells('safe'),[2,3]);
  assert.deepEqual(batch.cells('mine'),[1]);
  assert.deepEqual(makeBatch(['mine','both'],new Set()).record([0],'mine'),{done:true,total:1});
});


test('manual reveal automatically opens every connected zero neighbor without extra steps', () => {
  const {board,visible}=positionSeeds.create(3,2,'000000');
  const exact=engine.advance(board,board,visible,[0],new Set(),{exact:true,allowUnsolved:true});
  assert.deepEqual(exact.visible,Array(6).fill(0));
  assert.equal(exact.opened,6);
  assert.deepEqual(exact.cells,[0,1,2,3,4,5]);
  const report=engine.verify(board,{w:3,h:2,mines:0},{visible:exact.visible,certify:true});
  assert.equal(report.steps,0);
});


test('opening a zero ignores erroneous flags in its automatic reveal area', () => {
  const {board,visible}=positionSeeds.create(3,2,'000000');
  const flags=new Set([1,4]);
  const opened=engine.reveal(board,visible,0,flags);
  assert.equal(opened,6);
  assert.deepEqual(visible,Array(6).fill(0));
});


test('solve-one uses the same staged-then-commit decision as auto solve', () => {
  assert.equal(manualStepAction(undefined),'stage');
  assert.equal(manualStepAction({done:false}),'stage');
  assert.equal(manualStepAction({done:true}),'commit');
});


test('ink covers each marked cell once, connects only neighbors and rounds bends', () => {
  assert.deepEqual(inkTrails([3,4],4),[{cells:[3],closed:false},{cells:[4],closed:false}]);
  assert.deepEqual(inkTrails([0,1],4),[{cells:[0,1],closed:false}]);
  const [square]=inkTrails([0,1,4,5],4);
  assert.equal(square.closed,true);
  const [rectangle]=inkTrails([0,1,2,4,5,6],4);
  assert.equal(rectangle.closed,true);
  assert.equal(rectangle.cells.length,6);
  assert.equal(inkTrails([1,4,5,6,9],4).length,3);
  const cells=[0,1,2,4,6,8,9,10,14,16];
  const trails=inkTrails(cells,4);
  assert.deepEqual(trails.flatMap(t=>t.cells).sort((a,b)=>a-b),cells);
  for(const {cells,closed} of [...trails,square,rectangle]) {
    const path=closed?[...cells,cells[0]]:cells;
    for(let i=1;i<path.length;i++) {
      const [a,b]=path.slice(i-1,i+1);
      assert.equal(Math.abs(a%4-b%4)+Math.abs((a>>2)-(b>>2)),1);
    }
  }
  assert.equal(inkPath([[10,10]],20),'M3.3999999999999995,10H16.6');
  const points=[[10,10],[30,10],[30,30]];
  assert.match(inkPath(points,20),/Q30,10 /);
  assert.match(inkPath(points,20,2),/Q28,12 /);
  assert.match(inkPath(points,20,-2),/Q32,8 /);
  const loop=[...points,[10,30]];
  for(const [offset,seam] of [[0,'10,10'],[2,'12,12'],[-2,'8,8']]) {
    const d=inkPath(loop,20,offset,true);
    assert.equal(d.match(/Q/g).length,4);
    assert.match(d,new RegExp(`Q${seam} ${d.match(/^M([^L]+)/)[1]}Z$`));
  }
});


test('small boards can pass with low generation thresholds', () => {
  for (const [w,h] of [[1,2],[2,1],[1,3],[3,1],[2,2],[2,3],[3,2],[3,3],[4,4],[5,5]]) {
    const p={w,h,...easy};
    const {board,report}=search(p,0,24);
    assert.ok(board,`${w} × ${h}`);
    assert.equal(report.status,'passed');
    assert.ok(report.steps>=0);
  }
});


test('difficulty floors are independent of board size and each can be overridden', () => {
  const defaults={minAverage:1.5,minMultiPercent:8,minPeakClues:5};
  for(const [w,h] of [[1,1],[3,2],[5,5],[8,8],[12,12],[28,25]])
    assert.deepEqual(engine.difficultyDefaults(w,h),defaults);
  const p={w:4,h:4}, first=opts=>engine.generate({...p,...opts},0).next().value;
  assert.deepEqual(first({}),first(defaults));
  assert.deepEqual(first({minAverage:1}).target,{average:1,multiPercent:8,peak:5});
  assert.deepEqual(first({minMultiPercent:0}).target,{average:1.5,multiPercent:0,peak:5});
  assert.deepEqual(first({minPeakClues:2}).target,{average:1.5,multiPercent:8,peak:2});
  assert.throws(()=>engine.generate({w:2,h:2},0).next(),/难度下限/);
  assert.throws(()=>engine.generate({w:1,h:1,...easy},0).next(),/需要推理/);
});


test('below the peak target, a higher peak wins even if only the other candidate meets the multi-clue target', () => {
  const p={w:5,h:5,minAverage:24,minMultiPercent:18,minPeakClues:10};
  const compare=engine.generationRanking(p).compareClosest;
  const weaker={clues:3,advancedDensity:.3,averageClues:1.8};
  const stronger={clues:4,advancedDensity:.15,averageClues:1.5};
  assert.ok(compare(stronger,weaker)<0);
  assert.ok(compare(weaker,stronger)>0);
});


test('default generation uses staged clues and does not accept an inflated ten-clue replay', () => {
  const {board}=positionSeeds.decode('!~!)Bw#/*+l');
  const replay=engine.verify(board,board,{certify:true,trace:true});
  assert.equal(replay.status,'passed');
  assert.deepEqual(replay.trace.map(m=>m.sources.length),[3,4,1,1,1,1,1,1,1,1,1]);
  assert.equal(replay.averageClues,16/11);
  assert.equal(replay.advancedDensity,2/11);
  assert.equal(replay.clues,4);

  const p={w:5,h:5};
  const result=search(p,0,4);
  assert.deepEqual(result.target,{average:1.5,multiPercent:8,peak:5});
  // 成功只要求整局无猜且开局最少，指标只供显示。
  assert.ok(result.board);
  const measured=engine.verify(result.board,p,{certify:true});
  assert.deepEqual(result.report,measured);
  assert.equal(measured.openingMinimum,true);
});


test('status-only verification follows the same certified route without difficulty statistics', () => {
  const p={w:5,h:5,...compactFloors}, {board}=search(p,3);
  for(const options of [{},{visible:engine.opening(board)}]) {
    const measured=engine.verify(board,p,{...options,certify:true,trace:true});
    const check=engine.verify(board,p,{...options,certify:true,trace:true,measureDifficulty:false});
    const {status,opened,steps,openingMinimum,trace}=measured;
    assert.equal(status,'passed');
    assert.deepEqual(check,{status,opened,steps,openingMinimum,trace});
    assert.ok(trace.every(move=>move.positionMinimum && move.proofs.length));
  }
});


test('live verification replays the actual staged hints and exact manual commits', () => {
  const p={w:5,h:5,...compactFloors}, {board}=search(p,3);
  const replay=engine.verify(board,p,{trace:true,certify:true});
  const visible=engine.opening(board), proven=new Set();
  const config={...p,mines:board.mines};
  const firstOpened=visible.filter(v=>v>=0).length;
  let manual, opened=firstOpened, grouped=false;
  for(const move of replay.trace) {
    manual??=makeManualBatch(engine.classify(config,visible,{nodeBudget:Infinity}).state,proven,engine.confirmationTargets);
    const {move:next}=engine.hint(config,visible,proven,proven,{
      opening:opened===firstOpened,confirmed:manual.marked});
    const {commit,...proof}=move;
    assert.deepEqual(proof,next);
    assert.equal(manual.record(move.safe,'safe').wrong,undefined);
    assert.equal(manual.record(move.mines,'mine').wrong,undefined);
    assert.equal(manual.done,!!commit);
    if(commit) {
      assert.deepEqual(commit,{safe:manual.cells('safe'),mines:manual.cells('mine')});
      for(const v of commit.mines) proven.add(v);
      const advanced=engine.advance(board,config,visible,commit.safe,proven,
        {allowUnsolved:true,exact:true,flags:proven});
      assert.ok(advanced);
      assert.equal(advanced.board,board);
      visible.splice(0,visible.length,...advanced.visible);
      opened=visible.filter(value=>value>=0).length;
      manual=undefined;
    } else grouped=true;
  }
  assert.ok(grouped);
  assert.equal(opened,visible.length-board.mines);
});


test('峰值或平均线索门槛超出可用线索上界时立即拒绝搜索', () => {
  const p={w:5,h:5,minAverage:1,minMultiPercent:0,minPeakClues:1};
  for(const options of [{minPeakClues:25},{mines:20,minPeakClues:6},{mines:20,minAverage:5.1}]) {
    assert.throws(()=>engine.generate({...p,...options},2).next(),/请调低难度或增大棋盘/);
  }
});
