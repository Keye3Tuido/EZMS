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


test('all three difficulty floors filter the certified path', () => {
  const p={w:5,h:5,...compactFloors};
  const r=search(p,0);
  assert.ok(r.board);
  assert.ok(r.report.averageClues>=1.2 && r.report.advancedDensity>=.10 && r.report.clues>=2);
  assert.deepEqual(search({...p,minAverageDepth:1000},0),r);
  for(const [key,value] of [
    ['minAverage',20],
    ['minMultiPercent',100],
    ['minPeakClues',24],
  ]) {
    const miss=search({...p,[key]:value},0,12);
    assert.equal(miss.board,undefined);
    assert.ok(miss.passed>0);
    assert.deepEqual(Object.keys(miss.closest).sort(),['average','multiPercent','peak']);
  }
});


test('progress keeps the full certified candidate and publishes each improvement', () => {
  const p={w:5,h:5,minAverage:20,minMultiPercent:30,minPeakClues:9};
  const updates=[];
  const rounds=engine.generate(p,0,progress=>updates.push(progress));
  for(let i=0;i<7;i++) {
    const progress=rounds.next().value;
    const {board,candidate,closest,passed}=progress;
    assert.equal(board,undefined);
    if(!passed) {
      assert.equal(candidate,undefined);
      continue;
    }
    assert.ok(candidate);
    assert.equal(candidate,updates.at(-1).candidate);
    const report=engine.verify(candidate.board,p,{certify:true});
    assert.equal(report.status,'passed');
    assert.deepEqual(candidate.report,report);
    assert.deepEqual(closest,{average:report.averageClues,multiPercent:report.advancedDensity*100,peak:report.clues});
  }
  assert.ok(updates.length>1);
  assert.equal(new Set(updates.map(({candidate})=>candidate)).size,updates.length);
});


test('a candidate meeting the peak target outranks one meeting only the multi-clue target', () => {
  const p={w:8,h:8,minAverage:18,minMultiPercent:50,minPeakClues:6};
  const {candidate}=search(p,5,6);
  assert.ok(candidate.report.clues>=p.minPeakClues);
  assert.ok(candidate.report.advancedDensity<p.minMultiPercent/100);
  const multiOnly={clues:5,advancedDensity:.55,averageClues:2};
  const {compareClosest}=engine.generationRanking(p);
  assert.ok(compareClosest(candidate.report,multiOnly)<0);
});


test('below the peak target, a higher peak wins even if only the other candidate meets the multi-clue target', () => {
  const p={w:5,h:5,minAverage:24,minMultiPercent:18,minPeakClues:10};
  const compare=engine.generationRanking(p).compareClosest;
  const weaker={clues:3,advancedDensity:.3,averageClues:1.8};
  const stronger={clues:4,advancedDensity:.15,averageClues:1.5};
  assert.ok(compare(stronger,weaker)<0);
  assert.ok(compare(weaker,stronger)>0);
});


test('once the peak target is met, higher multi-clue density wins even with a lower qualifying peak', () => {
  const p={w:6,h:6,minAverage:35,minMultiPercent:0,minPeakClues:3};
  const {board,candidate}=search(p,0,2);
  assert.equal(board,undefined);
  assert.equal(candidate.report.clues,3);
  assert.deepEqual(engine.verify(candidate.board,p,{certify:true}),candidate.report);
  const strongerPeak={...candidate.report,clues:4,advancedDensity:candidate.report.advancedDensity/2};
  assert.ok(engine.generationRanking(p).compareClosest(candidate.report,strongerPeak)<0);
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
  if(result.board) {
    const measured=engine.verify(result.board,p,{certify:true});
    assert.deepEqual(result.report,measured);
    assert.ok(measured.averageClues>=1.5 && measured.advancedDensity>=.08 && measured.clues>=5);
  } else {
    const {average,multiPercent,peak}=result.closest;
    assert.ok(result.passed>0);
    assert.ok(average<1.5 || multiPercent<8 || peak<5);
  }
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


test('higher floors guide compact and medium boards to certified multi-clue paths', () => {
  for(const [w,limit,minAverage,minMultiPercent,minPeakClues] of [[5,32,2,30,3],[8,32,1.6,14,4]]) {
    const p={w,h:w,minAverage,minMultiPercent,minPeakClues};
    const {board,report}=search(p,2,limit);
    assert.ok(board,`${w} x ${w}`);
    assert.ok(report.averageClues>=minAverage);
    assert.ok(report.advancedDensity>=minMultiPercent/100);
    assert.ok(report.clues>=minPeakClues);
    assert.ok(report.multiSteps>=2);
    const replay=engine.verify(board,p,{certify:true,trace:true});
    assert.deepEqual({...replay,trace:[]},report);
    assert.ok(replay.trace.every(move=>move.positionMinimum && move.proofs.length));
    assert.equal(report.advancedDensity,replay.trace.filter(move=>move.sources.length>=3).length/replay.steps);
    if(w===8) assert.deepEqual(search(p,2,limit).board,board);
  }
});


test('high difficulty generation rechecks options without a verified batch', () => {
  const p={w:8,h:8,minAverage:2,minMultiPercent:10,minPeakClues:6};
  const result=search(p,3,12);
  assert.ok(result.passed>0);
  if(result.board) {
    const report=engine.verify(result.board,p,{certify:true});
    assert.equal(report.status,'passed');
    assert.ok(report.averageClues>=2 && report.advancedDensity>=.1 && report.clues>=6);
  } else assert.equal(result.tried,12);
});


test('峰值或平均线索门槛超出可用线索上界时立即拒绝搜索', () => {
  const p={w:5,h:5,minAverage:1,minMultiPercent:0,minPeakClues:1};
  for(const options of [{minPeakClues:25},{mines:20,minPeakClues:6},{mines:20,minAverage:5.1}]) {
    assert.throws(()=>engine.generate({...p,...options},2).next(),/请调低难度或增大棋盘/);
  }
});


test('20×20 目标峰值 399 从一个随机线索长出交汇并保留高峰候选', () => {
  const p={w:20,h:20,minPeakClues:399};
  const origins=new Set(), layouts=new Set();
  for(const seed of [3,8]) {
    const progress=[];
    const rounds=engine.generate(p,seed,next=>progress.push(next.closest.peak),{originalTarget:true});
    let result;
    for(let i=0;i<18;i++) result=rounds.next().value;
    assert.equal(result.target.peak,399);
    assert.equal(result.board,undefined);
    assert.ok(result.closest?.peak>=50,JSON.stringify(result.closest));
    assert.ok(progress.every((peak,i)=>i===0 || peak>=progress[i-1]));
    const {board}=result.candidate;
    const replay=engine.verify(board,p,{certify:true,trace:true});
    assert.equal(replay.status,'passed');
    assert.equal(replay.clues,result.closest.peak);
    assert.ok(replay.openingClues<=replay.clues,'认证按整局最高轮次计量');
    assert.equal(board.opening[0],board.first);
    const grown=new Set(), openingCells=new Set(board.opening);
    const owners=board.ns.map((row,cell)=>openingCells.has(cell)?[]:row.filter(v=>openingCells.has(v)));
    const exact=new Map();
    for(const members of owners) if(members.length===3) {
      const key=members.join(',');
      exact.set(key,(exact.get(key)??0)+1);
    }
    assert.ok([...exact.values()].filter(cells=>cells>=2).length>=2,'高峰候选应有多处真正的三线索共同覆盖');
    const edges=new Set(owners.flatMap(members=>members.flatMap((v,i)=>members.slice(i+1).map(u=>`${v},${u}`))));
    assert.ok(edges.size>=board.opening.length,'实际相交关系应包含闭环');
    const parents=new Map(board.opening.map(v=>[v,v]));
    function root(v) {
      while(parents.get(v)!==v) v=parents.get(v);
      return v;
    }
    let joinedAt, closedAt;
    for(const [i,point] of board.opening.entries()) {
      const adjacent=board.ns[point].flatMap(cell=>owners[cell].filter(v=>grown.has(v)));
      if(i) assert.ok(adjacent.length,'每个新点都与已生长的部分相接');
      if(board.ns[point].some(cell=>owners[cell].filter(v=>grown.has(v)).length===2)) joinedAt??=i;
      // 单独的双数字接缝才计入环，排除三线索共享同一格形成的假环。
      const branches=new Set(board.ns[point].filter(cell=>owners[cell].length===2)
        .flatMap(cell=>owners[cell].filter(v=>grown.has(v))));
      for(const branch of branches) {
        if(root(point)===root(branch)) closedAt??=i;
        else parents.set(root(point),root(branch));
      }
      grown.add(point);
    }
    assert.ok(joinedAt>=3,'两条数字线索的共享格在多步生长后参与交汇');
    assert.ok(closedAt>=3,'两条已生长的支路由新线索合成环');
    assert.ok(rounds.return().done);
    origins.add(board.first);
    layouts.add(board.bombs.map(Number).join(''));
  }
  assert.equal(origins.size,2);
  assert.equal(layouts.size,2);
});


test('20×20 可在目标 399 时认证峰值 60 和多处三线索共同覆盖', () => {
  const p={w:20,h:20,minPeakClues:399};
  const rounds=engine.generate(p,8,undefined,{originalTarget:true});
  let result;
  for(let i=0;i<18;i++) {
    result=rounds.next().value;
    if(result.closest?.peak>=60 && result.candidate.sharedGrowth) break;
  }
  rounds.return();
  assert.ok(result.closest?.peak>=60,JSON.stringify(result.closest));
  assert.equal(result.target.peak,399);
  const {board}=result.candidate;
  const verified=engine.verify(board,p,{certify:true});
  assert.equal(verified.status,'passed');
  assert.equal(verified.clues,result.closest.peak);
  assert.ok(verified.openingClues<verified.clues);
  const given=new Set(board.opening), coverage=new Map();
  for(const [v,neighbors] of board.ns.entries()) {
    if(given.has(v)) continue;
    const owners=neighbors.filter(u=>given.has(u));
    if(owners.length!==3) continue;
    const key=owners.join(',');
    coverage.set(key,(coverage.get(key)??0)+1);
  }
  assert.ok([...coverage.values()].filter(count=>count>=2).length>=2);
});


test('20×20 高峰候选从已生长的共享区继续长出三重覆盖，峰值在后续轮达到', () => {
  const p={w:20,h:20,minPeakClues:399,minAverage:1,minMultiPercent:0};
  const result=engine.generate(p,0,undefined,{originalTarget:true}).next().value;
  const {board}=result.candidate;
  const newPoint=board.opening.at(-1), previous=new Set(board.opening.slice(0,-1));
  const pairs=new Map();
  for(const cell of board.ns[newPoint]) {
    if(previous.has(cell)) continue;
    const owners=board.ns[cell].filter(v=>previous.has(v));
    for(let i=0;i<owners.length;i++) for(let j=i+1;j<owners.length;j++) {
      const key=owners[i]+','+owners[j];
      pairs.set(key,(pairs.get(key)??0)+1);
    }
  }
  assert.ok([...pairs.values()].some(count=>count>=2),'最后一个生长点应延续同一片共享区的至少两个盖格');
  const replay=engine.verify(board,p,{certify:true,trace:true});
  assert.equal(replay.status,'passed');
  assert.ok(replay.clues>=34 && replay.openingClues<replay.clues);
});
