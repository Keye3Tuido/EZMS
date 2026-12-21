const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,positionSeeds}=require('./helpers.cjs');

test('大幅数字草稿区分整局无猜、局面卡住与计算超限', () => {
  const {board,visible}=positionSeeds.decode('!~!o%n&>U-!%}*J+.+@,!,w-?.O.s/@/f0-0A0S0f0v1=1a242Y3j405!5b5t6V;+?V@:@LA.B&BKC[D!DLDrE9EME`ErF%FIFmG@GfHvI<J.JnK#KcP7TcUFUXV:W2WWXhY.YXY~~ZEZYZlZ~~[1[U[y]L]r_%_H`:`za/aofDkZ');
  const totals=engine.possibleMineTotals(board,visible);
  assert.deepEqual(totals,{status:'complete',values:Array.from({length:364},(_,i)=>148+i)});
  const initial=engine.inspect(board,visible);
  assert.equal(initial.status,'deducible');
  assert.equal(initial.safe,23);
  assert.equal(initial.mines,427);
  const original=engine.publicBoard(board,visible);
  const blocked=engine.verifyPlayable(original.board,board,{visible});
  assert.equal(blocked.status,'stuck');
  assert.ok(blocked.opened>80);
  for(const mines of [148,169]) {
    const p={...board,mines};
    const draft=engine.materialize(p,visible);
    assert.equal(draft.report?.status,'passed');
    assert.equal(draft.report.opened,visible.length-mines);
    assert.equal(draft.board.bombs.filter(Boolean).length,mines);
    const first=engine.playableHint(p,visible,[],[],{opening:true});
    assert.equal(first.status,'move');
    assert.equal(first.move.exact,true);
    const fixed=engine.classify(p,visible,{nodeBudget:150000}).state;
    assert.deepEqual(first.move.safe,fixed.flatMap((kind,i)=>kind==='safe'?[i]:[]));
    assert.deepEqual(first.move.mines,fixed.flatMap((kind,i)=>kind==='mine'?[i]:[]));
    assert.ok(visible.every((n,i)=>n<0 || !draft.board.bombs[i] && draft.board.clues[i]===n));
  }
});


test('有可行雷图但没有确定开局时仍可载入数字草稿', () => {
  const {board:config,visible}=positionSeeds.numbers(3,1,1,'.1.');
  const {status,board,report}=engine.materialize(config,visible);
  assert.equal(status,'complete');
  assert.deepEqual(board,engine.publicBoard(config,visible).board);
  assert.equal(report.status,'stuck');
});


test('主搜索及其替补失败后，仍接收健康辅助线程的达标棋局', () => {
  const makePool=require('../../features/generation/worker-pool');
  const lanes=[], failures=[], results=[];
  const pool=makePool({rank:()=>({target:{}}),scheduleFor:()=>({initial:2}),logicalCores:()=>3,
    randomSeed:()=>1,openWorker:()=>{
      const lane={postMessage(){},terminate(){this.terminated=true;}};
      lanes.push(lane);
      return lane;
    },onChange(){},onStart(){},onCandidate(){},onFailure:kind=>failures.push(kind),onResult:value=>results.push(value)});
  pool.start({w:50,h:50});
  lanes[0].onerror();
  lanes[2].onerror();
  assert.equal(pool.searching,true);
  assert.equal(lanes[1].terminated,undefined);
  const result={tried:2,passed:1};
  lanes[1].onmessage({data:{result}});
  lanes[1].onmessage({data:{question:{...result,board:{}},final:true}});
  assert.deepEqual(results,[{...result,board:{}}]);
  assert.deepEqual(failures,[]);
  assert.equal(pool.searching,false);
});


test('续长 5 至 8 条共享线索保留已经相消的盖格', () => {
  const p={w:20,h:20}, ns=engine.adj(p.w,p.h), start=210;
  for(const [sharedCount,seed] of [[5,5],[6,1],[7,0],[8,0]]) {
    const shape=engine.growClues(p,ns,sharedCount+1,seed,sharedCount,{start});
    assert.ok(shape,`共享数 ${sharedCount} 未能续长`);
    const {givens,weights}=shape;
    for(const cell of ns[givens.at(-1)]) {
      if(givens.includes(cell)) continue;
      const previous=weights.slice(0,-1).reduce((sum,weight,i)=>sum+(ns[givens[i]].includes(cell)?weight:0),0);
      assert.ok(previous || givens.slice(0,-1).every(v=>!ns[v].includes(cell)),`格 ${cell} 的既有相消被破坏`);
    }
  }
});



test('数字与共享区域等权抽选，再抽选该节点的延伸方向', () => {
  const p={w:20,h:20}, ns=engine.adj(p.w,p.h);
  const {pickGrowthNode}=require('../../engine/clue-growth')({});
  const choices=[{v:208,contacts:[209]},{v:231,contacts:[209,211]},{v:212,contacts:[211]}];
  const expected=[[209],[209,211],[211]];
  for(let i=0;i<expected.length;i++) {
    const limits=[];
    const step=pickGrowthNode(choices,n=>{limits.push(n);return limits.length===1?i:0;},ns,
      v=>v===209 || v===211,p.w);
    assert.deepEqual(step.source.owners,expected[i]);
    assert.deepEqual(limits,[3,i===1?3:2]);
  }
  // 231 从已有共享格提出，且没有可以单独提出它的数字节点。
  const direct=[];
  const step=pickGrowthNode([{v:208,contacts:[209]},{v:212,contacts:[211]}],n=>{
    direct.push(n);
    return direct.length===1?2:0;
  },ns,v=>v===209 || v===211,p.w,[{v:231,contacts:[]}]);
  assert.deepEqual(direct,[3,1]);
  assert.equal(step.v,231);
  assert.deepEqual(step.source,{owners:[209,211],cells:[210,230],junction:true});
  const corners=new Set([26,28,66,68]), regionDraws=[];
  const sameRegion=pickGrowthNode([],n=>{
    regionDraws.push(n);
    return regionDraws.length===1?2:0;
  },ns,v=>corners.has(v),p.w,[{v:27,contacts:[]}]);
  // 四条边各有一片共享区，两条对角线的交集同为一格，只占一个节点。
  assert.deepEqual(regionDraws,[5,1]);
  assert.deepEqual(sameRegion.source,{owners:[26,28,66,68],cells:[47],junction:true});
  let fromRegion=false;
  for(let seed=0;seed<30;seed++) {
    const steps=[];
    const shape=engine.growClues(p,ns,9,seed,0,{
      start:210,onStep:(point,direction,contacts,source)=>steps.push({point,direction,contacts,source})
    });
    if(!shape) continue;
    for(const [i,{point,direction,source}] of steps.entries()) {
      const prefix=shape.givens.slice(0,i+1);
      assert.ok(source);
      const {owners,cells}=source;
      assert.ok(owners.length>=1);
      assert.ok(owners.every(v=>prefix.includes(v)));
      assert.equal(point+direction,shape.givens[i+1]);
      if(owners.length>=2) {
        fromRegion=true;
        assert.ok(cells.length>0);
        assert.ok(cells.every(v=>!prefix.includes(v) && owners.every(u=>ns[u].includes(v))));
      }
    }
  }
  assert.ok(fromRegion);
});


test('已形成的多格三线索交汇可以作为节点向外侧继续生长', () => {
  const ns=engine.adj(8,8), {sharedGrowthRegions,pickGrowthNode}=require('../../engine/clue-growth')({});
  const owners=[2,10,18], isOpen=v=>owners.includes(v), v=0;
  const common=ns[owners[0]].filter(cell=>!isOpen(cell) && owners.every(owner=>ns[owner].includes(cell)));
  assert.deepEqual(common,[9,11]);
  const regions=sharedGrowthRegions(v,ns,isOpen);
  assert.deepEqual(regions.get('2,10,18'),{owners,cells:[9]});
  const step=pickGrowthNode([],n=>n-1,ns,isOpen,8,[{v,contacts:[],regions}]);
  assert.equal(step.v,v);
  assert.deepEqual(step.source,{owners,cells:[9],junction:true});
  assert.ok(ns[v].some(cell=>!ns[cell].some(isOpen)), '新点需要把线索网延伸到外侧');
});


test('独立三线索共享起步只返回严格可认证的公开雷图', () => {
  const engine=require('../../engine/index');
  let produced=0;
  for(const seed of Array.from({length:120},(_,i)=>i)) {
    const start=engine.sharedOpening({w:8,h:8},engine.adj(8,8),8,seed,16);
    if(!start) continue;
    produced++;
    assert.equal(start.judgment.status,'complete');
    const regions=new Map();
    for(const cell of start.frontier.keys()) {
      const owners=start.frontier.get(cell).owners;
      if(owners.length===3) regions.set(owners.join(','),(regions.get(owners.join(','))??0)+1);
    }
    assert.ok([...regions.values()].some(size=>size>=2));
  }
  assert.ok(produced>0,'至少应生成一个严格可认证的三线索共享起步');
});

test('几何双共享联合布雷可产生多个公开认证轮次', () => {
  const engine=require('../../engine/index'), ns=engine.adj(8,8), p={w:8,h:8,mines:16};
  let found;
  for(let seed=0;seed<120&&!found;seed++) {
    const board=engine.dualSharedGeometry(p,ns,8,seed,16);
    if(!board) continue;
    const report=engine.verify(board,p,{certify:true,trace:true,traceFacts:true});
    if(report.status==='passed' && new Set(report.stepFacts.map(f=>f.round)).size>=2) found=report;
  }
  assert.ok(found,'双共享联合布雷应产生至少两个认证轮次');
  assert.ok(found.clues>=3);
});

test('联合开局几何统一求雷可形成多个认证轮次',()=>{
  const engine=require('../../engine/index'),ns=engine.adj(8,8),p={w:8,h:8,mines:16};
  let found;
  for(let seed=0;seed<40&&!found;seed++) {
    const board=engine.dualSharedOpening(p,ns,8,seed,16);
    if(!board) continue;
    const report=engine.verify(board,p,{certify:true,traceFacts:true});
    if(report.status==='passed' && new Set((report.stepFacts??[]).map(f=>f.round)).size>=2) found=report;
  }
  assert.ok(found);assert.ok(found.steps>0);
});

test('联合witness预算耗尽后继续尝试，且拒绝难度不足和不保留rhs的雷图',()=>{
  const board=require('../../engine/board')(),model=require('../../engine/constraints')(board);
  const make=require('../../engine/generation/growth');
  const ns=board.adj(3,1),p={w:3,h:1,mines:1,minAverage:2,minMultiPercent:20,minPeakClues:3};
  let calls=0,verified=0;
  const api=make({...board,...model,transferCounts:()=>{
    calls++;return calls===1?{status:'budget'}:{status:'complete',bombs:[false,false,true]};
  },verify:()=>{verified++;return {status:'passed',averageClues:1.5,advancedDensity:0,clues:2};}});
  assert.equal(api.constrainedDualSharedOpening(p,ns,1,0,1,[1],[0,1,0]),undefined);
  assert.ok(calls>1,'一次预算失败不能取消后续排序');assert.ok(verified>0);
  let invalidVerified=0;
  const invalid=make({...board,...model,transferCounts:()=>({status:'complete',bombs:[false,false,false]}),
    verify:()=>{invalidVerified++;return {status:'passed',averageClues:3,advancedDensity:1,clues:4};}});
  assert.equal(invalid.constrainedDualSharedOpening(p,ns,1,0,1,[1],[0,1,0]),undefined);
  assert.equal(invalidVerified,0,'不满足总雷数和rhs的见证不能进入认证');
});

test('联合普通档数值达标也不能接受整数推导结构',()=>{
  const b=require('../../engine/board')(),m=require('../../engine/constraints')(b),difficulty=require('../../engine/difficulty')();
  const make=require('../../engine/generation/growth'),ns=b.adj(3,1),p={w:3,h:1,mines:1};
  const api=make({...b,...m,...difficulty,
    transferCounts:()=>({status:'complete',bombs:[false,false,true]}),
    verify:()=>({status:'passed',averageClues:2,advancedDensity:.5,clues:6,stepFacts:[{round:0,clues:6,layer:2}]})});
  assert.equal(api.constrainedDualSharedOpening(p,ns,1,0,1,[1],[0,1,0]),undefined);
});

test('联合rhs缺失、非法开局或不可能数字在求解前拒绝',()=>{
  const board=require('../../engine/board')(),model=require('../../engine/constraints')(board),make=require('../../engine/generation/growth');
  let calls=0;const api=make({...board,...model,transferCounts:()=>{calls++;assert.fail('非法rhs不应送入见证求解');}});
  const p={w:3,h:1,mines:1},ns=board.adj(3,1);
  for(const [cells,clues] of [[[1],[]],[[1],[0,3,0]],[[0,1],[1,1,0]],[[1,1],[0,1,0]],[[3],[0,1,0]],[[],[]]])
    assert.equal(api.constrainedDualSharedOpening(p,ns,1,0,1,cells,clues),undefined);
  assert.equal(calls,0);
});

test('50×50联合rhs采样保证开局安全、精确雷数并保留真实方程',()=>{
  const board=require('../../engine/board')(),model=require('../../engine/constraints')(board),make=require('../../engine/generation/growth');
  const p={w:50,h:50,mines:450},ns=board.adj(50,50),opening=Array.from({length:32},(_,i)=>i*3);
  let contexts=0;
  const api=make({...board,...model,transferCounts:(visible,context)=>{
    contexts++;const total=context.rows.find(row=>row.source===-1);
    assert.equal(total.rhs,450);assert.equal(context.unknown.length,2500-opening.length);
    assert.ok(opening.every(v=>!context.unknown.includes(v)));
    assert.ok(context.local.every(row=>Number.isInteger(row.rhs)&&row.rhs>=0&&row.rhs<=row.vs.length));
    const actual=model.transferCounts(visible,context,200000,'witness');
    assert.equal(actual.status,'complete');assert.equal(actual.bombs.filter(Boolean).length,450);
    for(const row of context.local) assert.equal(row.vs.filter(v=>actual.bombs[v]).length,row.rhs);
    return {status:'invalid'};
  },verify:()=>assert.fail('没有返回见证时不能认证')});
  assert.equal(api.constrainedDualSharedOpening(p,ns,16,0,450,opening),undefined);
  assert.equal(contexts,1,'大开局无需反复丢弃含雷样本即可获得合法rhs');
});

test('自动采样联合opening rhs并用witness生成高平均雷图',()=>{
  const engine=require('../../engine/index'),ns=engine.adj(8,8),p={w:8,h:8,mines:16};
  const board=engine.jointWitnessOpening(p,ns,8,11,16);
  assert.ok(board);
  const report=engine.verify(board,p,{certify:true,traceFacts:true});
  assert.equal(report.status,'passed');assert.ok(report.averageClues>=1.5);assert.ok(report.clues>=6);
});

test('真实opening rhs约束可生成高平均联合雷图',()=>{
  const engine=require('../../engine/index'),ns=engine.adj(8,8),p={w:8,h:8,mines:16};
  const base=engine.jointWitnessOpening(p,ns,8,11,16);
  assert.ok(base);
  const board=engine.constrainedDualSharedOpening(p,ns,8,0,16,base.opening,base.clues);
  assert.ok(board);
  const found=engine.verify(board,p,{certify:true,traceFacts:true});
  assert.equal(found.status,'passed');assert.ok(found.averageClues>=1.5);
  assert.ok(found.advancedDensity>=.08);assert.ok(found.clues>=6);
  assert.equal(engine.structureScore(engine.assessDifficulty(found.stepFacts),'normal'),0);
});

test('普通逐点生长从已有共同盖格直接延伸，形成三线索交汇', () => {
  const p={w:20,h:20}, ns=engine.adj(p.w,p.h);
  let direct=0, extendedJunction=0;
  for(let seed=0;seed<24;seed++) {
    const moves=[], placed=[];
    const shape=engine.growClues(p,ns,18,seed,0,{
      start:210,junctions:true,
      onStep:(point,direction,contacts,source)=>{
        assert.equal(placed.length,moves.length+1);
        assert.ok(source.owners.every(v=>placed.includes(v)));
        moves.push({v:point+direction,source});
      },
      onPlace:v=>placed.push(v)
    });
    if(!shape) continue;
    assert.deepEqual(placed,shape.givens);
    for(const [i,{v,source}] of moves.entries()) {
      if(!source.junction) continue;
      assert.ok(source.owners.length>=2);
      const prefix=new Set(shape.givens.slice(0,i+1));
      const joined=source.cells.filter(cell=>!prefix.has(cell) && ns[v].includes(cell) &&
        source.owners.every(parent=>prefix.has(parent) && ns[parent].includes(cell)));
      assert.ok(joined.length,'共享节点给出的落点必须接触该节点的共同盖格');
      const covered=joined.filter(cell=>!shape.givens.includes(cell));
      if(covered.length) direct++;
      if(covered.some(cell=>ns[cell].filter(u=>prefix.has(u)).length>=3)) extendedJunction++;
    }
  }
  assert.ok(direct>0,'至少一个开局实际从共享盖格延伸并留下三线索交汇');
  assert.ok(extendedJunction>0,'已交汇的共享盖格还可以继续长出新线索');
});


test('逐点生长令同一组的三条线索共同覆盖至少两个盖格', () => {
  const p={w:20,h:20}, ns=engine.adj(p.w,p.h);
  const origins=new Set();
  for(let seed=0;seed<20;seed++) {
    const moves=[];
    const shape=engine.growClues(p,ns,18,seed,0,{
      junctions:true,
      onStep:(point,direction,contacts,source)=>moves.push({v:point+direction,source})
    });
    if(!shape) continue;
    const placed=new Set(shape.givens);
    for(const [i,{v,source}] of moves.entries()) {
      if(!source.junction || source.cells.length<2) continue;
      assert.equal(v,shape.givens[i+1]);
      assert.ok(source.owners.every(owner=>shape.givens.indexOf(owner)<=i));
      const region=source.cells.filter(cell=>!placed.has(cell));
      assert.ok(region.every(cell=>[v,...source.owners].every(owner=>ns[cell].includes(owner))));
      if(region.length>=2) origins.add(shape.givens[0]);
    }
  }
  assert.ok(origins.size>=2,'多个随机起点应能在生长过程中形成保留到最终形状的多盖格三线索交汇');
});


test('同局从早期反复生长三集合和四集合，并保留实际未开共同盖格', () => {
  const p={w:8,h:8}, ns=engine.adj(p.w,p.h), joins=[];
  const shape=engine.growClues(p,ns,20,1,0,{junctions:true,
    onStep:(point,delta,_contacts,source)=>joins.push({v:point+delta,...source})});
  const repeated=joins.filter(step=>step.junction && step.cells.length>=2);
  assert.ok(joins.indexOf(repeated[0])<5,'首次交汇从生长早期就可参加抽选');
  assert.ok(repeated.length>2,'一次交汇后还可反复从其他共享节点生长');
  assert.ok(repeated.some(step=>step.owners.length===3),'已形成的三集合还能向四集合生长');
  const {sharedGrowthRegions,pickGrowthNode}=require('../../engine/clue-growth')({});
  const open=new Set(shape.givens), isOpen=v=>open.has(v), fours=[];
  for(let v=0;v<ns.length;v++) if(!isOpen(v)) {
    for(const [key,region] of sharedGrowthRegions(v,ns,isOpen)) if(region.owners.length===4) {
      const common=ns[region.owners[0]].filter(cell=>!isOpen(cell) && region.owners.every(u=>ns[u].includes(cell)));
      assert.ok(common.length>=2);
      const step=pickGrowthNode([],()=>0,ns,isOpen,p.w,[{v,contacts:[],regions:new Map([[key,region]])}]);
      assert.equal(step.v,v);
      assert.ok(step.source.owners.length>=4);
      fours.push(key);
    }
  }
  assert.ok(new Set(fours).size>=2,'同局四集合也能各自作为生长节点');
});


test('同峰候选先满足多线索占比，再满足均值', () => {
  const {compareCandidates}=engine.generationRanking({w:20,h:20,minPeakClues:399,minMultiPercent:8,minAverage:1.5});
  const entry=(clues,advancedDensity,averageClues)=>({report:{clues,advancedDensity,averageClues}});
  assert.ok(compareCandidates(entry(60,.02,1.1),entry(59,.3,4))<0);
  assert.ok(compareCandidates(entry(60,.09,1.1),entry(60,.07,3))<0);
  assert.ok(compareCandidates(entry(60,.07,1.1),entry(60,.06,1.2))<0);
  assert.ok(compareCandidates(entry(60,.07,1.1),entry(60,.01,1.5))<0);
  assert.ok(compareCandidates(entry(60,.09,1.6),entry(60,.12,1.2))<0);
  assert.ok(compareCandidates(entry(60,.09,1.6),entry(60,.09,1.2))<0);
});


test('按物理额外边数从多到少试探，在百分比下限处停止删边', () => {
  const board=require('../../engine/board')();
  const {growClues,topologyOf,topologyTrials,reduceTopology}=require('../../engine/generation')(board,{},{});
  const p={w:8,h:8}, ns=board.adj(p.w,p.h);
  const shape=growClues(p,ns,14,1,0,{junctions:true});
  let original=topologyOf(ns,shape.givens);
  assert.equal(original.components,1);
  const dense={...shape,extraEdges:original.extraEdges};
  const reductions=[...reduceTopology(ns,shape,1,0)];
  assert.ok(reductions.length>=2);
  for(const child of reductions) {
    const graph=topologyOf(ns,child.givens);
    assert.equal(graph.components,1);
    assert.deepEqual(child.givens.slice(0,-1),shape.givens.slice(0,-1));
    assert.ok(graph.extraEdges<original.extraEdges);
    assert.ok(graph.neighbors.every((row,i)=>[...row].every(j=>original.neighbors[i].has(j))));
    original=graph;
  }
  const choices=[...reductions.reverse(),dense], all=topologyTrials(choices,0);
  assert.equal(all.minimum,0);
  assert.deepEqual(all.ordered.map(x=>x.extraEdges),choices.map(x=>x.extraEdges).sort((a,b)=>b-a));
  const top=topologyTrials(choices,100);
  assert.equal(top.minimum,dense.extraEdges);
  assert.deepEqual(top.ordered,[dense]);
  const almost=topologyTrials(choices,97);
  assert.equal(almost.minimum,Math.ceil(.97*dense.extraEdges));
  assert.equal(almost.ordered.length,2);
});



test('末点无法删边时从此前的分支重试，并保持逐点连通', () => {
  const board=require('../../engine/board')();
  const {growClues,topologyOf,reduceTopology}=require('../../engine/generation')(board,{},{});
  const p={w:8,h:8}, ns=board.adj(8,8);
  const shape=growClues(p,ns,14,4,0,{junctions:true});
  const [reduced]=reduceTopology(ns,shape,4,0);
  assert.ok(reduced);
  assert.equal(reduced.givens[0],shape.givens[0]);
  const original=topologyOf(ns,shape.givens), next=topologyOf(ns,reduced.givens);
  assert.ok(next.extraEdges<original.extraEdges);
  assert.ok(next.neighbors.every((row,i)=>[...row].every(j=>original.neighbors[i].has(j))));
  for(let i=2;i<=reduced.givens.length;i++) assert.equal(topologyOf(ns,reduced.givens.slice(0,i)).components,1);
});


test('三和四线索分别能唯一确定混配接缝的雷数，去掉任一线索后不能', () => {
  const board=require('../../engine/board')();
  const model=require('../../engine/constraints')(board);
  const {sharedSeamTotals}=require('../../engine/generation')(board,model,{});
  const ns=board.adj(20,20);
  const cases=[
    {givens:[75,77,74,35,94,34,32,72,70,37,92,97],owners:[70,72,92],cells:[71,91],counts:[2,6,3]},
    {givens:[310,350,312,352,353,313,293,292,290,308,288,348,252,250,248,253],
      owners:[252,253,292,293],cells:[272,273],counts:[5,2,2,3]}
  ];
  for(const {givens,owners,cells,counts} of cases) {
    const open=new Set(givens);
    assert.ok(cells.every(v=>!open.has(v) && ns[v].filter(u=>open.has(u)).join()===owners.join()));
    const rows=owners.map((v,i)=>({vs:ns[v].filter(u=>!open.has(u)),rhs:counts[i]}));
    assert.deepEqual(sharedSeamTotals(rows,cells),[1]);
    for(let i=0;i<rows.length;i++) assert.ok(sharedSeamTotals(rows.filter((_,j)=>i!==j),cells).length>1);
  }
});
