const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,makeMarkHistory,fixtures,settings,largeFloors,search,oracle}=require('./helpers.cjs');

test('number click flags only logically forced mines and preserves the reveal chord', () => {
  const ns=engine.adj(3,2);
  const flags=new Set();
  assert.deepEqual(engine.numberAction(ns,[2,-1,0,-1,1,0],flags,0),{kind:'flag',cells:[1,3]});
  flags.add(1);
  assert.deepEqual(engine.numberAction(ns,[2,-1,0,-1,1,0],flags,0,true),{kind:'flag',cells:[3]});
  assert.deepEqual(engine.numberAction(ns,[1,-1,0,-1,0,0],flags,0),{kind:'open',cells:[3]});
  assert.equal(engine.numberAction(ns,[1,-1,0,-1,0,0],flags,0,true),null);
  assert.equal(engine.numberAction(ns,[1,-1,0,-1,0,0],new Set(),0),null);
  flags.add(3);
  assert.equal(engine.numberAction(ns,[2,-1,0,-1,1,0],flags,0),null);
  assert.equal(engine.numberAction(ns,[0,-1,0,-1,1,0],flags,0),null);
  assert.equal(engine.numberAction(ns,[-1,-1,0,-1,1,0],flags,0),null);
});


test('number click excludes confirmed safe cells and counts confirmed mines', () => {
  const ns=engine.adj(3,3), visible=[-1,-1,-1,-1,1,-1,-1,-1,-1], flags=new Set();
  const confirmed=new Map(Array.from({length:7},(_,i)=>[i<4?i:i+1,'safe']));
  assert.equal(engine.numberAction(ns,visible,flags,4),null);
  assert.deepEqual(engine.numberAction(ns,visible,flags,4,false,confirmed),{kind:'flag',cells:[8]});
  confirmed.set(8,'mine'); confirmed.delete(0);
  assert.deepEqual(engine.numberAction(ns,visible,flags,4,false,confirmed),{kind:'open',cells:[0]});
  assert.equal(engine.numberAction(ns,visible,flags,4,true,confirmed),null);
});


test('classification uses current clues and rejects any cell with a mine-capable layout', () => {
  const p={w:4,h:2,mines:2,start:'random',safe:'safe'};
  const b=engine.candidate(p,14), visible=Array(8).fill(-1);
  engine.reveal(b,visible,b.first);
  const c=engine.classify(p,visible);
  assert.equal(c.status,'complete');
  for(let i=0;i<8;i++) if(visible[i]<0) {
    if(c.state[i]==='safe') assert.equal(engine.gate(c,[i]).status,'safe');
    else assert.notEqual(engine.gate(c,[i]).status,'safe');
  }
  const ambiguous=engine.classify({...p,w:3,h:1,mines:1},[-1,1,-1]);
  assert.equal(engine.gate(ambiguous,[0]).status,'blocked');
  assert.equal(engine.gate(ambiguous,[2]).status,'blocked');
});


test('classification refuses to open cells when the search budget is exhausted', () => {
  const p={w:4,h:2,mines:2,start:'random',safe:'safe'};
  const b=engine.candidate(p,14), visible=Array(8).fill(-1);
  engine.reveal(b,visible,b.first);
  const c=engine.classify(p,visible,{nodeBudget:0});
  assert.equal(c.status,'budget');
  assert.equal(engine.gate(c,[visible.findIndex(v=>v<0)]).status,'unknown');
});


test('number chord refuses the whole batch when a manual flag covers the wrong cell', () => {
  const p={w:3,h:2,mines:1}, visible=[-1,1,-1,-1,-1,-1];
  const flags=new Set([0]), ns=engine.adj(p.w,p.h);
  const chord=engine.numberAction(ns,visible,flags,1);
  assert.equal(chord.kind,'open');
  assert.equal(engine.gate(engine.classify(p,visible),chord.cells).status,'blocked');
  const mixed=engine.classify({w:4,h:1,mines:1},[-1,1,-1,-1]);
  assert.equal(engine.gate(mixed,[3]).status,'safe');
  assert.equal(engine.gate(mixed,[3,0]).status,'blocked');
});


test('safe opening can change the new number while keeping every previous clue and a technique-only solution', () => {
  const p=settings(8,8,16);
  const board=engine.candidate(p,1684164658);
  const current={...p,mines:board.mines}, visible=Array(64).fill(-1), target=6;
  engine.reveal(board,visible,board.first);
  assert.equal(engine.gate(engine.classify(current,visible),[target]).status,'safe');
  const next=engine.advance(board,current,visible,[target]);
  assert.notEqual(next.visible[target],board.clues[target]);
  assert.equal(next.board.bombs.filter(Boolean).length,board.mines);
  for(let i=0;i<64;i++) if(visible[i]>=0) {
    assert.equal(next.visible[i],visible[i]);
    assert.equal(next.board.clues[i],visible[i]);
    assert.equal(next.board.bombs[i],false);
  }
  assert.equal(engine.verify(next.board,current,{visible:next.visible,certify:true}).status,'passed');
});


test('rejects a genuine two-way guess; public total resolves a non-frontier cell', () => {
  const p = {...settings(3,1,1),safe:'safe'};
  const b = engine.candidate(p,1);
  assert.equal(engine.verify(b,p).status,'stuck');
  assert.equal(engine.analyze(p,[-1,1,-1],new Set()).move,null);
  const a = engine.analyze({...p,w:4},[-1,1,-1,-1],new Set());
  assert.deepEqual(a.move.vs,[3]);
  assert.equal(a.move.value,0);
  assert.ok(a.move.sources.includes(-1));
});


test('a digit-only draft can rearrange its witness when a batch of forced safe cells opens', () => {
  const p={w:4,h:3,mines:2};
  const visible=[0,...Array(11).fill(-1)];
  const {board}=engine.publicBoard(p,visible);
  const judge=engine.classify(p,visible);
  assert.equal(judge.state[2],'either');
  const safe=judge.state.flatMap((v,i)=>v==='safe'?[i]:[]);
  assert.deepEqual(safe,[1,4,5]);
  const next=engine.advance(board,p,visible,safe,new Set(),{allowUnsolved:true,exact:true});
  assert.equal(next.opened,3);
  assert.notDeepEqual(next.board.bombs,board.bombs);
  assert.equal(next.board.bombs.filter(Boolean).length,p.mines);
  assert.equal(next.board.clues[0],visible[0]);
  assert.equal(next.visible[0],visible[0]);
  assert.equal(next.visible[2],-1);
});


test('technique-only verification records stalls and never emits recursive moves', () => {
  for (const [w,h,mines,seed,status,level] of fixtures) {
    const p = settings(w,h,mines);
    const r = engine.verify(engine.candidate(p,seed),p,{trace:true,points:true});
    assert.equal(r.status,status);
    assert.equal(Math.max(...r.trace.map(move=>move.level)),level);
    assert.equal(r.trace.length,r.steps);
    assert.ok(r.trace.every(m=>['count','difference','linear','cut','resolution'].includes(m.kind)));
    if(status==='stuck') {
      assert.equal(engine.hint(p,r.point.visible,new Set(r.point.marks),new Set(),{useTotal:false}).status,'stuck');
      assert.ok(engine.classify(p,r.point.visible).state.includes('safe'));
    }
  }
});


test('generates a qualified opening that remains solvable by techniques alone', () => {
  const p = {w:12,h:12,...largeFloors};
  const rounds = engine.generate(p,7), progress=[];
  for(let i=0;i<96;i++) {
    progress.push(rounds.next().value);
    if(progress.at(-1).board) break;
  }
  const result=progress.at(-1);
  assert.ok(result.board);
  assert.equal(rounds.next().done,true);
  const {board,report} = result;
  assert.equal(report.status,'passed');
  assert.ok(result.constructed>=result.passed && result.passed>0);
  assert.equal(board.bombs.length,p.w*p.h);
  assert.equal(board.bombs.filter(Boolean).length,board.mines);
  assert.ok(board.opening.every(v=>!board.bombs[v]));
  assert.ok(progress.length>1 && progress.slice(0,-1).every(r=>!r.board));
  assert.deepEqual(progress.map(r=>r.tried),Array.from({length:result.tried},(_,i)=>i+1));
  const replay = engine.verify(board,p,{trace:true,certify:true});
  assert.deepEqual({...replay,trace:[]},report);
  assert.ok(replay.trace.every(m=>m.positionMinimum));
  const counts=replay.trace.map(m=>m.sources.length);
  assert.equal(report.averageClues,counts.reduce((a,b)=>a+b,0)/counts.length);
  assert.equal(report.clues,Math.max(...counts));
  assert.equal(report.multiSteps,counts.filter(n=>n>=3).length);
  assert.equal(report.advancedDensity,report.multiSteps/counts.length);
  assert.ok(report.multiSteps>0);
  const visible = engine.opening(board), config = {...p,mines:board.mines};
  const hint = engine.hint(config,visible,new Set(),new Set(),{opening:true}).move;
  const {commit,...first}=replay.trace[0];
  assert.deepEqual(hint,first);
  const judgment = engine.classify(config,visible,{nodeBudget:120000});
  assert.equal(judgment.status,'complete');
  assert.ok(hint.vs.every(v=>judgment.state[v]===(hint.value?'mine':'safe')));
});


test('独立的随机种子生成不同的首步线索图', () => {
  const p={w:12,h:12,...largeFloors}, shapes=new Set(), totals=new Set();
  for(const seed of [0,1,2,42]) {
    const {board,report}=search(p,seed);
    assert.ok(board,`seed ${seed}`);
    assert.ok(engine.generationRanking(p).fits(report));
    const replay=engine.verify(board,p,{certify:true,trace:true});
    assert.deepEqual({...replay,trace:[]},report);
    const [move]=replay.trace;
    const visible=engine.opening(board);
    assert.ok(move.positionMinimum && move.sources.every(v=>v<0 || visible[v]>=0));
    const sources=move.sources.filter(v=>v>=0);
    const groups=engine.equivalentGroups(sources.map(v=>({vs:board.ns[v].filter(u=>visible[u]<0)})));
    const degrees=sources.map(v=>sources.filter(u=>u!==v && groups.some(([cell])=>
      board.ns[v].includes(cell) && board.ns[u].includes(cell))).length);
    shapes.add(degrees.sort().join(',')+'|'+groups.map(group=>group.length).sort().join(','));
    totals.add(board.mines);
  }
  assert.ok(shapes.size>=3);
  assert.ok(totals.size>1);
});


test('20×20 默认难度成品包含多处交汇，并经常出现恰好三线索的交汇', () => {
  const p={w:20,h:20}, origins=new Set();
  let withExact=0, withSeveralExact=0, withSeveralFour=0, withSkew=0, tripleGroups=0, mixedContact=false;
  for(const seed of [0,1,2,3,4,21,23]) {
    const search=engine.generate(p,seed,undefined,{originalTarget:true});
    let result;
    for(let round=0;round<12 && !result?.board;round++) result=search.next().value;
    assert.ok(result.board,`种子 ${seed} 未在 12 轮内生成达标局`);
    const {board,report}=result;
    const opened=new Set(board.opening);
    const covers=board.ns.map((row,v)=>opened.has(v)?[]:row.filter(u=>opened.has(u)));
    const exact=new Map(), four=new Map();
    for(const owners of covers) if(owners.length===3 || owners.length===4) {
      const key=owners.join(',');
      const groups=owners.length===3 ? exact : four;
      groups.set(key,(groups.get(key)??0)+1);
    }
    tripleGroups+=exact.size;
    const skew=[...exact.keys()].filter(key=>{
      const owners=key.split(',').map(Number);
      const x=new Set(owners.map(v=>v%p.w)).size, y=new Set(owners.map(v=>Math.floor(v/p.w))).size;
      if(x<=1 || y<=1 || x<3 && y<3) return false;
      let edge=false, corner=false;
      for(const [i,u] of owners.entries()) for(const v of owners.slice(i+1)) {
        if(!board.ns[u].includes(v)) continue;
        if(u%p.w===v%p.w || Math.floor(u/p.w)===Math.floor(v/p.w)) edge=true;
        else corner=true;
      }
      mixedContact ||= edge && corner;
      return true;
    });
    if(skew.length) withSkew++;
    const intersections=[...exact.values()].filter(cells=>cells>=2).length;
    if(intersections) withExact++;
    if(intersections>=2) withSeveralExact++;
    if([...four.values()].filter(cells=>cells>=2).length>=2) withSeveralFour++;
    const pairs=[];
    for(let a=0;a<covers.length;a++) if(covers[a].length>=3) {
      for(let b=a+1;b<covers.length;b++) {
        if(covers[a].filter(u=>covers[b].includes(u)).length>=3) pairs.push([a,b]);
      }
    }
    assert.ok(pairs.some(([a,b])=>pairs.some(pair=>!pair.includes(a) && !pair.includes(b))),`种子 ${seed} 交汇不足两处`);
    assert.ok(engine.generationRanking(p).fits(report));
    assert.deepEqual(engine.verify(board,p,{certify:true}),report);
    origins.add(board.first);
  }
  assert.equal(origins.size,7);
  assert.ok(withSkew>=2,`开局有错位三集合的成品只有 ${withSkew} 局`);
  assert.ok(mixedContact,'至少一组三线索兼有数字边接、角接和共同盖格');
  assert.ok(tripleGroups>=32,`真三集合只有 ${tripleGroups} 组`);
  assert.ok(withExact>=4,`出现恰好三线索交汇的成品只有 ${withExact} 局`);
  assert.ok(withSeveralExact>=2,`有多处恰好三线索交汇的成品只有 ${withSeveralExact} 局`);
  assert.ok(withSeveralFour>=4,`有多处恰好四线索交汇的成品只有 ${withSeveralFour} 局`);
});


test('50×50 默认难度单路搜索生成不同的无猜结构并完整认证', () => {
  const p={w:50,h:50}, shapes=new Set();
  assert.equal(engine.generationSchedule(p,2).limit,1);
  for(const seed of [3,5,6]) {
    const search=engine.generate(p,seed,undefined,{originalTarget:true});
    let result;
    for(let i=0;i<12 && !result?.board;i++) result=search.next().value;
    assert.ok(result?.board,`种子 ${seed} 未在 12 轮内达到默认难度`);
    const {board,report}=result;
    assert.ok(['connected-transfer','linked-rounds','question-seams'].includes(result.route));
    const givens=new Set(board.opening), grown=new Set([board.opening[0]]);
    assert.ok(givens.size>=engine.difficultyDefaults().minPeakClues);
    if(result.route==='question-seams') {
      assert.ok(board.islands>1 && board.hidden.size>0);
      for(const v of board.hidden) {
        assert.equal(board.bombs[v],false,'问号缝安全');
        assert.ok(givens.has(v),'安全缝已公开，但不公开数字');
      }
      const view=engine.opening(board);
      const constraints=require('../../engine/constraints')(require('../../engine/board')()).constraints;
      const context=constraints({...p,mines:board.mines,hidden:board.hidden},view,new Set(),board.ns);
      assert.ok(context.local.every(row=>!board.hidden.has(row.source)),'问号不能泄漏邻域数字');
      for(const region of board.regions) {
        const cells=new Set(Array.from({length:region.w*region.h},(_,v)=>(region.y+Math.floor(v/region.w))*p.w+region.x+v%region.w));
        for(const row of context.local.filter(row=>cells.has(row.source))) assert.ok(row.vs.every(v=>cells.has(v)),
          '单元数字不应跨越安全问号缝约束另一单元');
      }
    } else for(const v of board.opening.slice(1)) {
      assert.ok(board.ns[v].some(u=>!givens.has(u) && board.ns[u].some(w=>grown.has(w))),
        `线索 ${v} 与此前开局断开`);
      grown.add(v);
    }
    const points=board.opening.map(v=>[v%p.w,Math.floor(v/p.w)]), transforms=[];
    for(const swap of [false,true]) for(const sx of [-1,1]) for(const sy of [-1,1]) {
      const coords=points.map(([x,y])=>[sx*(swap?y:x),sy*(swap?x:y)]);
      const left=Math.min(...coords.map(([x])=>x)), top=Math.min(...coords.map(([,y])=>y));
      transforms.push(coords.map(([x,y])=>`${x-left},${y-top}`).sort().join(' '));
    }
    shapes.add(transforms.sort()[0]);
    assert.ok(report.openingMinimum);
    assert.ok(board.mines>=400 && board.mines<=775);
    assert.ok(engine.generationRanking(p).fits(report));
    assert.deepEqual(engine.verify(board,p,{certify:true}),report);
  }
  assert.equal(shapes.size,3,'平移、旋转和镜像归并后，三个成品开局应各有不同形状');
});


test('fixed seeds replay the same certified board', () => {
  const p={w:12,h:12,...largeFloors}, seed=2;
  const first=search(p,seed);
  assert.ok(first.board);
  assert.deepEqual(search(p,seed),first);
});


test('minimum proof replaces an overlong opening certificate and reports exhausted budgets', () => {
  const p=settings(12,12,29);
  const ns=engine.adj(p.w,p.h), visible=Array(144).fill(-1), marks=new Set();
  for(let i=75;i<=81;i++) {
    for(const v of ns[i]) if(visible[v]<0) visible[v]=1;
    visible[i]=0;
  }
  const m=engine.analyze(p,visible,marks).move;
  assert.equal(m.kind,'resolution');
  assert.deepEqual(m.vs,[73]);
  assert.deepEqual(m.sources,[87,86,63,62,90,66,82,69,70,93,94,67,64,91,88]);
  assert.equal(engine.minimumProof(p,visible,marks,m,{budget:16}).minimum,false);
  assert.deepEqual(engine.minimumProof(p,visible,marks,m,{budget:64}),{...m,minimum:true});
  assert.equal(engine.minimumProof(p,visible,marks,m,{budget:0}).minimum,false);
  const limited=engine.hint(p,visible,marks,new Set(),{opening:true,minimumBudget:0});
  assert.equal(limited.status,'minimum-unavailable');
  assert.equal(limited.move,null);
  const provisional=engine.hint(p,visible,marks,new Set(),{opening:true,minimumBudget:0,preview:true}).move;
  assert.equal(provisional.provisional,true);
  assert.deepEqual([...provisional.safe,...provisional.mines],provisional.vs);
  assert.equal(provisional.proofs[0].kind,'resolution');
  const shorter=engine.hint(p,visible,marks,new Set(),{opening:true}).move;
  assert.equal(shorter.minimum,true);
  assert.equal(shorter.openingMinimum,true);
  assert.ok(shorter.sources.length<=m.sources.length);
  assert.equal(shorter.nodes.at(-1).positive.length+shorter.nodes.at(-1).negative.length,1);
  for(const [i,node] of shorter.nodes.entries()) if(node.from) {
    assert.ok(node.from.every(j=>j<i));
    const [a,b]=node.from.map(j=>shorter.nodes[j]);
    assert.ok(a.positive.includes(node.pivot));
    assert.ok(b.negative.includes(node.pivot));
    for(const key of ['positive','negative']) {
      assert.deepEqual(node[key].slice().sort(),[...new Set([...a[key],...b[key]])].filter(v=>v!==node.pivot).sort());
    }
  }
});


test('a player flag alone is not evidence for a hint', () => {
  const p = settings(4,1,1), visible=[-1,1,-1,-1];
  const a = engine.hint(p,visible,new Set(),new Set([3]));
  assert.deepEqual(a.move.vs,[3]);
  assert.equal(a.move.value,0);
  assert.deepEqual(a.marks,[]);
});


test('fewest clues and every conclusion from those clues match an independent oracle', () => {
  let mixed=0, advanced=0;
  for(let seed=0;seed<180;seed++) {
    const p={w:4,h:3,mines:1+seed%5,start:'random',safe:'safe'};
    const board=engine.candidate(p,seed);
    const given=board.bombs.flatMap((m,i)=>m?[]:[i]).slice(seed%3,seed%3+3);
    const visible=board.bombs.map((_,i)=>given.includes(i)?board.clues[i]:-1);
    const proven=new Set(board.bombs.flatMap((m,i)=>m&&seed%2===0?[i]:[]).slice(0,1));
    const m=engine.hint(p,visible,proven,new Set()).move;
    if(!m) continue;
    const hidden=visible.flatMap((n,i)=>n<0&&!proven.has(i)?[i]:[]);
    const clues=[-1,...given];
    const clueSets=clues.map(s=>s<0?hidden:hidden.filter(v=>board.ns[s].includes(v)));
    const rhs=clues.map(s=>s<0?p.mines-proven.size:visible[s]-board.ns[s].filter(v=>proven.has(v)).length);
    const layouts=[];
    for(let bit=0;bit<1<<hidden.length;bit++) {
      const mines=hidden.filter((_,j)=>bit>>j&1);
      const pass=clueSets.reduce((mask,vs,j)=>mask|(vs.filter(v=>mines.includes(v)).length===rhs[j]?1<<j:0),0);
      layouts.push({pass,mines});
    }
    function conclusions(subset) {
      const valid=layouts.filter(l=>(l.pass&subset)===subset);
      assert.ok(valid.length);
      return [hidden.filter(v=>valid.every(l=>!l.mines.includes(v))),hidden.filter(v=>valid.every(l=>l.mines.includes(v)))];
    }
    for(let subset=0;subset<1<<clues.length;subset++) {
      const size=clues.filter((_,i)=>subset>>i&1).length;
      if(size<m.sources.length) assert.deepEqual(conclusions(subset),[[],[]],`seed ${seed}, subset ${subset}`);
    }
    const support=m.sources.reduce((mask,s)=>mask|1<<clues.indexOf(s),0);
    assert.deepEqual([m.safe,m.mines],conclusions(support),`seed ${seed}`);
    assert.ok(m.proofs.every(proof=>proof.sources.every(s=>m.sources.includes(s))));
    if(m.safe.length && m.mines.length) mixed++;
    if(m.sources.length>=3) advanced++;
  }
  assert.ok(mixed>0 && advanced>0,`mixed ${mixed}, advanced ${advanced}`);
});


test('mark history keeps marks on other cells separate and treats clears as one action', () => {
  const h=makeMarkHistory();
  const mark=(symbol,level=0)=>({symbol,level});
  h.edit('red',[[4,mark('x')]]);
  h.edit('blue',[[0,mark('x',3)],[1,mark('/',3)],[2,mark('o',2)],[3,mark('o',3)]]);
  h.clearDeductions();
  assert.deepEqual([...h.layers.blue.keys()],[0,2]);
  h.undo(); assert.equal(h.layers.blue.size,4);
  h.redo(); assert.equal(h.layers.blue.size,2);
  h.clear('blue'); assert.equal(h.layers.red.size,1);
  h.undo(); assert.equal(h.layers.blue.size,2);
  h.edit('red',[[4,mark('s')]]); assert.equal(h.canRedo,false);
  h.undo(); assert.equal(h.layers.red.get(4).symbol,'x');
  h.edit('red',[[4]]); assert.equal(h.layers.red.size,0);
  h.undo(); assert.equal(h.layers.red.size,1);
  assert.equal(h.layers.blue.get(0).symbol,'x');
});


test('blue archiving takes marks from all levels and makes one undoable change', () => {
  const h=makeMarkHistory();
  const source=['x','o','s','/','x','o','s','/'].map((symbol,i)=>[i,{symbol,level:i<4?0:i%2+2}]);
  h.edit('blue',source);
  assert.equal(h.archiveBlue(),'archived');
  assert.equal(h.layers.blue.size,0);
  const expected=['o','o','/','/','o','o','/','/'].map((symbol,i)=>[i,{symbol,level:0}]);
  assert.deepEqual([...h.layers.archivedBlue],expected);
  assert.equal(h.archiveBlue(),false);
  h.undo();
  assert.deepEqual([...h.layers.blue],source);
  assert.equal(h.layers.archivedBlue.size,0);
  h.redo();
  assert.equal(h.layers.blue.size,0);
  assert.deepEqual([...h.layers.archivedBlue],expected);
});


test('blue archiving can start with only an advanced mark', () => {
  const h=makeMarkHistory();
  h.edit('blue',[[1,{symbol:'x',level:2}]]);
  assert.equal(h.archiveBlue(),'archived');
  assert.equal(h.layers.blue.size,0);
  assert.deepEqual([...h.layers.archivedBlue],[[1,{symbol:'o',level:0}]]);
  h.undo();
  assert.equal(h.layers.blue.get(1).level,2);
});


test('blue archiving keeps matching marks, removes conflicts, and preserves other cells', () => {
  const h=makeMarkHistory();
  const mark=(symbol,level=0)=>({symbol,level});
  h.edit('blue',[[0,mark('o')],[1,mark('x')],[2,mark('/')],[3,mark('/')]]);
  h.archiveBlue();
  const original=new Map(h.layers.archivedBlue);
  h.edit('blue',[[0,mark('x',2)],[1,mark('/',3)],[2,mark('o',4)],[4,mark('s',3)]]);
  assert.deepEqual(h.layers.archivedBlue,original);
  h.archiveBlue();
  assert.deepEqual(h.layers.archivedBlue,new Map([[0,mark('o')],[3,mark('/')]]));
  h.undo();
  assert.deepEqual(h.layers.archivedBlue,original);
  assert.equal(h.layers.blue.size,4);
});


test('archiving does not add marks in the same action that clears the last green mark', () => {
  const h=makeMarkHistory();
  const x={symbol:'x',level:0}, ring={symbol:'o',level:0}, slash={symbol:'/',level:0};
  h.edit('blue',[[0,x]]);
  h.archiveBlue();
  h.edit('blue',[[0,slash],[1,x]]);
  h.archiveBlue();
  assert.equal(h.layers.archivedBlue.size,0);
  assert.equal(h.layers.blue.size,0);
  h.undo();
  assert.deepEqual(h.layers.archivedBlue,new Map([[0,ring]]));
  assert.deepEqual(h.layers.blue,new Map([[0,slash],[1,x]]));
  h.redo();
  assert.equal(h.layers.archivedBlue.size,0);
  assert.equal(h.layers.blue.size,0);
  h.edit('blue',[[1,x],[2,x]]);
  h.archiveBlue(i=>i!==2);
  assert.deepEqual(h.layers.archivedBlue,new Map([[1,ring]]));
});
