const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,format,makeMarkHistory,makeManualBatch,inkTrails,settings,search,oracle}=require('./helpers.cjs');

test('高峰搜索能在不同随机棋局中重复生长出多格三线索交汇', () => {
  const p={w:20,h:20,minPeakClues:399,minAverage:1,minMultiPercent:0};
  let multiple=0;
  const starts=new Set();
  for(let seed=0;seed<12;seed++) {
    const {candidate}=engine.generate(p,seed,undefined,{originalTarget:true}).next().value;
    if(!candidate) continue;
    assert.ok(candidate.report.clues>=36);
    const {board}=candidate;
    starts.add(board.first);
    const opened=new Set(board.opening), byOwners=new Map();
    for(const [cell,neighbors] of board.ns.entries()) {
      if(opened.has(cell)) continue;
      const owners=neighbors.filter(v=>opened.has(v));
      for(let i=0;i<owners.length;i++) for(let j=i+1;j<owners.length;j++) for(let k=j+1;k<owners.length;k++) {
        const key=[owners[i],owners[j],owners[k]].join(',');
        if(!byOwners.has(key)) byOwners.set(key,[]);
        byOwners.get(key).push(cell);
      }
    }
    const regions=new Set([...byOwners.values()].filter(cells=>cells.length>=2).map(cells=>cells.join(',')));
    if(regions.size>=2 && candidate.sharedGrowth>=2) multiple++;
  }
  assert.ok(starts.size>=8);
  assert.ok(multiple>=7,`12 个随机种子中至少 7 局应连续长出多个交汇，实测 ${multiple}`);
});


test('同峰且其余难度达标的候选按真实交汇区排序', () => {
  const {compareCandidates}=engine.generationRanking({minPeakClues:20});
  const {countSharedIntersections}=require('../../engine/clue-growth')({});
  const ns=engine.adj(8,8);
  const report={clues:15,averageClues:1.6,advancedDensity:.1,sections:[]};
  const one={report,sharedGrowth:4,board:{ns,opening:[2,10,18]}};
  const two={report,sharedGrowth:0,board:{ns,opening:[2,10,18,45,53,61]}};
  assert.ok(compareCandidates(two,one)<0);
  assert.ok(compareCandidates(one,two)>0);
  assert.equal(countSharedIntersections(one.board),1);
  assert.equal(countSharedIntersections(two.board),2);
  assert.equal(countSharedIntersections({ns,opening:[25,33,41,28,35,22,40]}),1,'重叠的交汇盖格只计一个区域');
  assert.ok(compareCandidates({...two,report:{...report,advancedDensity:.05}},one)>0,'未达密度时仍优先难度');
});


test('高峰搜索在初始线索网无法配平雷数时仍找到较小的认证候选', () => {
  const p={w:8,h:8,mines:37,minPeakClues:22,minAverage:1,minMultiPercent:0};
  const search=engine.generate(p,3,undefined,{originalTarget:true});
  let result;
  for(let i=0;i<24 && !result?.candidate;i++) result=search.next().value;
  assert.ok(result.candidate,'搜索需要换用较小的线索网，不能一直构造失败');
  assert.equal(result.target.peak,22);
  assert.equal(result.candidate.board.mines,37);
  assert.equal(engine.verify(result.candidate.board,p,{certify:true}).status,'passed');
});


test('未触及线索上界的搜索可超过旧轮次限制，也可手动停止', () => {
  const rounds=engine.generate({w:2,h:3,mines:4,minPeakClues:2,minAverage:2,minMultiPercent:0},12345);
  for(let i=1;i<=3001;i++) {
    const {value,done}=rounds.next();
    assert.equal(done,false);
    assert.equal(value.tried,i);
    assert.equal(value.board,undefined);
  }
  assert.equal(rounds.return().done,true);
  assert.equal(rounds.next().done,true);
});


test('随机生长的六线索开局通过最少线索与整局认证', () => {
  const p={w:8,h:8,minAverage:1.2,minMultiPercent:5,minPeakClues:6};
  const {board,report,target}=search(p,0,4);
  assert.ok(board);
  assert.deepEqual(target,{average:1.2,multiPercent:5,peak:6});
  assert.deepEqual(engine.generate({...p,minMultiPercent:0},3).next().value.target,{...target,multiPercent:0});
  assert.ok(report.averageClues>=1.2 && report.advancedDensity>=.05 && report.clues>=6);
  const replay=engine.verify(board,p,{certify:true,trace:true});
  assert.deepEqual({...replay,trace:[]},report);
  const [move]=replay.trace;
  assert.ok(move.positionMinimum && move.sources.length===6);
  assert.ok(move.safe.length && move.mines.length);
  const inputs=format.summands(move.inequality);
  assert.equal(inputs.length,move.sources.length);
  assert.deepEqual(new Set(move.sources),new Set(board.opening));
  const cancelled=format.cancellation(inputs.map(input=>input.terms)).cancelled;
  assert.ok(cancelled.length>0);
  assert.ok(move.proofs.every(proof=>proof.sources.length===move.sources.length));
});


test('interchangeable variables require identical clue memberships and coefficients', () => {
  const groups = engine.equivalentGroups([{vs:[0,1,5]},{vs:[0,1,6]},{vs:[2,3]}]);
  assert.deepEqual(groups,[[0,1],[5],[6],[2,3]]);
  assert.deepEqual(format.terms([[0,2],[1,2],[2,1],[3,-1],[5,-1]],groups),[
    {coefficient:2,cells:[0,1]},{coefficient:1,cells:[2]},
    {coefficient:-1,cells:[3]},{coefficient:-1,cells:[5]},
  ]);
  assert.equal(format.label([0,4,5],4,3),'A1A2B2');
  assert.equal(format.label(new Set([0,1,4,5]),4,3),'A1:B2');
  assert.equal(format.label([4,5,6,7],4,3),'第2行');
  assert.equal(format.label([1,5,9],4,3),'B列');
});


test('rectangles span only targets and already-open gaps', () => {
  const visible=Array(12).fill(-1);
  visible[5]=6;
  const safe=[0,1,4,8,9];
  assert.equal(format.label(safe,4,3,visible),'A1:B3');
  assert.deepEqual(format.regions([...safe,2],4,3,visible),[safe,[2]]);
  visible[5]=-1;
  assert.equal(format.label(safe,4,3,visible),'A1B1A2A3B3');
  assert.deepEqual(format.regions(safe,4,3,visible),[[0,4,8],[1],[9]]);
});


test('small rectangle searches only read gaps within their target bounds', () => {
  const w=16, h=2000, first=1500*w+7;
  const cells=[first,first+2,first+w,first+w+2];
  const reads=new Set();
  const visible=new Proxy({[first+1]:0,[first+w+1]:0},{
    get(target,key) {
      reads.add(Number(key));
      return target[key];
    }
  });
  assert.deepEqual(format.regions(cells,w,h,visible),[cells]);
  assert.deepEqual([...reads].sort((a,b)=>a-b),[first+1,first+w+1]);
});


test('tall rectangle searches skip empty starting rows and stop when all targets fit', () => {
  const w=2, h=500, size=w*h, gap=Math.floor(size/2);
  const all=Array.from({length:size},(_,cell)=>cell).filter(cell=>cell!==gap);
  for(const [cells,blocked,groups,maxReads] of [
    [[0,size-1],gap,[[0],[size-1]],size],
    [all,-1,[all],1]
  ]) {
    let reads=0;
    const visible=new Proxy({}, {get(_,key) { reads++; return Number(key)===blocked?-1:0; }});
    assert.deepEqual(format.regions(cells,w,h,visible),groups);
    assert.ok(reads<=maxReads,`expected at most ${maxReads} reads, got ${reads}`);
  }
});


test('large irregular proof regions cap rectangle work and still cover exactly the selected cells', () => {
  const w=100,h=100;
  const cells=Array.from({length:w*h},(_,cell)=>cell).filter(cell=>(cell+Math.floor(cell/w))%3!==0);
  let reads=0;
  const visible=new Proxy({}, {get() {reads++;return -1;}});
  const regions=format.regions(cells,w,h,visible);
  assert.deepEqual(regions.flat().sort((a,b)=>a-b),cells);
  assert.ok(reads<=12000,`rectangle search made ${reads} reads`);
});


test('opening conclusions cover two safe rectangles and one mine rectangle without overlap', () => {
  const p=settings(12,12,31), visible=Array(144).fill(-1);
  for(const [v,c] of [[63,2],[87,2],[65,4],[89,6],[67,4],[91,2],[69,2]]) visible[v]=c;
  const {move}=engine.hint(p,visible,new Set(),new Set(),{opening:true});
  for (const [targets,expected] of [[move.safe,['C7:D9','H7:I9']],[move.mines,['F7:F9']]]) {
    const groups=format.regions(targets,p.w,p.h,visible);
    assert.deepEqual(groups.map(g=>format.label(g,p.w,p.h,visible)),expected);
    assert.deepEqual(groups.flat().sort((a,b)=>a-b),targets);
  }
});


test('proof references separate subtraction signs from unsigned coefficients', () => {
  assert.deepEqual(format.referenceTerms([{id:1,k:1},{id:2,k:-1},{id:3,k:-2},{id:51,k:3}]),[
    {id:1,operator:'',factor:''},{id:51,operator:'+',factor:'3'},
    {id:2,operator:'−',factor:''},{id:3,operator:'−',factor:'2'},
  ]);
  assert.deepEqual(format.referenceTerms([{id:4,k:-3}]),[
    {id:4,operator:'−',factor:'3'},
  ]);
});


test('closed ink prefers a loop with the fewest bends', () => {
  const [ring] = inkTrails([0,1,2,3,4,5,6,7],4);
  assert.equal(ring.closed,true);
  const points=ring.cells.map(i=>[i%4,Math.floor(i/4)]);
  const edges=points.slice(1).map((p,i)=>[p[0]-points[i][0],p[1]-points[i][1]]);
  edges.push([points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1]]);
  let turns=0;
  for(let i=0;i<edges.length;i++) { const a=edges[i], b=edges[(i+1)%edges.length]; if(a[0]!==b[0] || a[1]!==b[1]) turns++; }
  assert.equal(turns,4);
});


test('proof references follow displayed subtraction and reflected rounding', () => {
  const r=(id,k,reflected=false)=>({id,k,reflected});
  const shown=(refs,reflected)=>format.referenceTerms(refs,reflected)
    .map(({operator,factor,id})=>`${operator}${factor}${id}`).join('');
  assert.equal(shown([r(1,1),r(2,-1)],true),'2−1');
  assert.equal(shown([r(4,1,true),r(3,1)],true),'4−3');
  assert.equal(shown([r(4,1,true),r(3,1)],false),'3−4');
  assert.equal(shown([r(4,1,true)],true),'4');
  assert.equal(format.rounding(true),'向上取整');
  assert.equal(format.rounding(false),'向下取整');
  for(let n=-7;n<=7;n++) assert.ok(Math.ceil(-n/2)===-Math.floor(n/2));
});


test('coincident references combine and cancelled terms disappear', () => {
  assert.deepEqual(format.referenceTerms([{id:1,k:1},{id:2,k:-1},{id:1,k:-1},{id:2,k:-1},{id:3,k:1}],true),[
    {id:2,operator:'',factor:'2'},{id:3,operator:'−',factor:''},
  ]);
});


test('only completely cancelled cells get the cancellation pattern', () => {
  const inputs=[[[0,1],[1,1],[2,3]],[[0,-1],[1,-4],[2,-1],[3,1]]];
  assert.deepEqual(format.cancellation(inputs),{
    cancelled:[0],positive:[2,3],negative:[1],weights:new Map([[1,-3],[2,2],[3,1]])
  });
  assert.deepEqual(format.cancellation(inputs,true),{
    cancelled:[0],positive:[1],negative:[2,3],weights:new Map([[1,3],[2,-2],[3,-1]])
  });
});


test('a weighted bound can fix cells while other terms can still vary', () => {
  const terms=[[0,2],[1,-3],[2,1]];
  assert.deepEqual(format.fixedCells(terms,'≤',-2),[[0,0],[1,1]]);
  assert.deepEqual(format.fixedCells(terms,'≥',2),[[0,1],[1,0]]);
  assert.deepEqual(format.fixedCells(terms,'≤',0),[]);
  assert.deepEqual(format.fixedCells(terms,'≥',0),[]);
});


test('isolating a weighted cell chooses the correct bound after moving the other terms', () => {
  assert.deepEqual(format.isolateConclusion([[1,1],[5,-2],[7,-1]],'=',1,5,0),{
    divisor:2,constant:-1,terms:[[1,1],[7,-1]],relation:'=',bound:'≤',limit:0
  });
  assert.deepEqual(format.isolateConclusion([[2,-3],[3,1],[4,-1]],'≤',-3,2,1),{
    divisor:3,constant:3,terms:[[3,1],[4,-1]],relation:'≥',bound:'≥',limit:2
  });
});


test('an equality from direct cancellation is already the conclusion', () => {
  const p=settings(5,5,4), visible=Array(25).fill(-1);
  visible[6]=2; visible[7]=3; visible[9]=1;
  const {move}=engine.hint(p,visible,new Set(),new Set(),{opening:true});
  assert.deepEqual(move.safe,[0,4,5,10,14]);
  const [safe]=move.proofs;
  assert.deepEqual(format.summands(safe.inequality).map(part=>[part.row.source,part.k]),[[6,1],[7,-1],[9,1]]);
  assert.equal(safe.inequality.rhs,0);
  assert.deepEqual(format.fixedCells(safe.inequality.terms,'=',0),move.safe.map(v=>[v,0]));
});


test('bounds that fix every cell need no reverse bound or restated equality', () => {
  const positive=[[0,1],[1,1]], mixed=[[0,1],[1,-1]], weighted=[[0,2],[1,2]];
  assert.deepEqual(format.fixedCells(positive,'≤',0),[[0,0],[1,0]]);
  assert.deepEqual(format.fixedCells(positive,'≥',2),[[0,1],[1,1]]);
  assert.deepEqual(format.fixedCells(mixed,'=',-1),[[0,0],[1,1]]);
  assert.deepEqual(format.fixedCells(weighted,'<',2),[[0,0],[1,0]]);
});


test('comparison formatting preserves the original sign, boundary and meaning', () => {
  const raw=Object.freeze([[0,-2],[1,-2],[2,1]].map(Object.freeze));
  const groups=[[0,1],[2]];
  const relations={'<':(a,b)=>a<b,'≤':(a,b)=>a<=b,'>':(a,b)=>a>b,'≥':(a,b)=>a>=b,'=':(a,b)=>a===b};
  for(const [sign,relation] of Object.entries(relations)) for(let rhs=-6;rhs<=4;rhs++) {
    const display=format.comparison(raw,sign,rhs,groups);
    assert.ok(display.constant>=0);
    assert.equal(display.sign,sign);
    assert.equal(display.constant,Math.abs(rhs));
    assert.deepEqual(display.terms.map(t=>t.cells),rhs<0?groups:groups.slice().reverse());
    for(let bits=0;bits<8;bits++) {
      const bit=v=>(bits>>v)&1;
      const lhs=raw.reduce((sum,[v,c])=>sum+c*bit(v),0);
      const shown=display.terms.reduce((sum,t)=>sum+t.coefficient*t.cells.reduce((n,v)=>n+bit(v),0),0);
      const comparable=relations[display.sign];
      assert.equal(display.constantFirst?comparable(display.constant,shown):comparable(shown,display.constant),relation(lhs,rhs));
    }
  }
  assert.deepEqual(raw,[[0,-2],[1,-2],[2,1]]);
});


test('a conclusive bound keeps its comparison symbol', () => {
  assert.deepEqual(format.relation('≤',0),{sign:'≤',constant:0,constantFirst:false});
  assert.deepEqual(format.relation('≥',3),{sign:'≥',constant:3,constantFirst:false});
  assert.deepEqual(format.relation('≤',-2),{sign:'≤',constant:2,constantFirst:true});
  assert.deepEqual(format.relation('=',0),{sign:'=',constant:0,constantFirst:false});
});


test('recursive classification matches all valid layouts on small positions', () => {
  for(let seed=0;seed<200;seed++) {
    const p={w:4,h:3,mines:1+seed%6,start:'random',safe:'safe'};
    const board=engine.candidate(p,seed), visible=Array(12).fill(-1);
    engine.reveal(board,visible,board.first);
    const safe=visible.flatMap((v,i)=>v<0&&!board.bombs[i]?[i]:[]);
    if(safe.length) engine.reveal(board,visible,safe[seed%safe.length]);
    oracle(p,board,visible,new Set(),null,engine.classify(p,visible));
  }
});


test('small residual positions agree with every valid layout', () => {
  const p = {...settings(5,5,5),start:'random',safe:'safe'};
  const checked=new Map();
  for (let seed=0;seed<250;seed++) {
    const b=engine.candidate(p,seed), visible=Array(p.w*p.h).fill(-1), marks=new Set();
    engine.reveal(b,visible,b.first);
    for (const m of engine.verify(b,p,{trace:true}).trace) {
      if(oracle(p,b,visible,marks,m)) checked.set(m.kind,(checked.get(m.kind)??0)+1);
      for(const v of m.vs) if(m.value) marks.add(v); else engine.reveal(b,visible,v);
    }
  }
  for(const kind of ['count','difference','linear']) assert.ok(checked.get(kind)>0,kind);
});


test('proof display replaces unchanged and weaker cuts while preserving useful cuts', () => {
  const row=(terms,rhs)=>({row:{},terms,rhs});
  const floor=a=>({kind:'floor',a,terms:a.terms.map(([v,c])=>[v,Math.floor(c/2)]).filter(([,c])=>c),rhs:Math.floor(a.rhs/2)});
  const same=row([[4,-1],[9,-1]],-1);
  assert.equal(format.simplifyInequality(floor(same)),same);
  const stronger=row([[4,-1],[9,-1],[10,-1]],-3);
  const weak=floor(stronger), b=row([[4,1]],1);
  const sum={kind:'sum',a:weak,b,terms:[[9,-1],[10,-1]],rhs:-1};
  const compact=format.simplifyInequality(sum);
  assert.equal(compact.a,stronger);
  assert.equal(compact.rhs,-2);
  assert.equal(sum.rhs,-1);
  const useful=floor(row([[4,-2],[9,1]],1));
  assert.equal(format.simplifyInequality(useful),useful);
});


test('proof display shares equivalent written bounds without conflating opposite bounds', () => {
  const raw=[[4,-1],[9,2]], reverse=[[9,-2],[4,1]];
  const upper=format.lineIdentity(raw,'≤',-1);
  const lower=format.lineIdentity(reverse,'≥',1);
  assert.equal(upper.key,lower.key);
  assert.notEqual(upper.flipped,lower.flipped);
  assert.notEqual(upper.key,format.lineIdentity(raw,'≥',-1).key);
  assert.notEqual(upper.key,format.lineIdentity(raw,'=',-1).key);
  assert.equal(format.lineIdentity(raw,'=',-1).key,format.lineIdentity(reverse,'=',1).key);
});


test('proof display retains only conclusions and their transitive dependencies', () => {
  const lines=[{refs:[]},{refs:[1]},{refs:[1]},{refs:[3],keep:true},{refs:[2]},{refs:[],keep:true}];
  assert.deepEqual(format.usedLines(lines),[1,3,4,6]);
});


test('integer cut rounds negative coefficients down and preserves the bound', () => {
  const p = settings(16,16,40);
  const b = engine.candidate(p,1002253454);
  const m = engine.verify(b,p,{trace:true}).trace.find(m=>m.kind==='cut');
  assert.ok(m);
  const input=format.summands(m.inequality);
  const cut=input.find(r=>r.kind==='floor');
  assert.ok(cut && input.every(r=>r.row || r.kind==='floor'));
  assert.ok(format.summands(cut.a).every(r=>r.row));
  assert.equal(input.reduce((sum,r)=>sum+r.rhs,0),m.inequality.rhs);
  const vars=m.inequality.terms.map(([v])=>v);
  const proofs=[];
  const collect = r => {
    if(r.row) proofs.push(r.row);
    else { collect(r.a); if(r.b) collect(r.b); }
    for(const [v] of r.terms) if(!vars.includes(v)) vars.push(v);
  };
  collect(m.inequality);
  assert.ok(vars.length<=16);
  let legal=0;
  for(let mask=0;mask<(1<<vars.length);mask++) {
    const at = v => (mask>>vars.indexOf(v))&1;
    if(proofs.some(r=>r.vs.reduce((s,v)=>s+at(v),0)!==r.rhs)) continue;
    legal++;
    assert.ok(m.inequality.terms.reduce((s,[v,c])=>s+c*at(v),0)<=m.inequality.rhs);
    for(const v of m.vs) assert.equal(at(v),m.value);
  }
  assert.ok(legal>0);
});


test('manual red confirmations and blue ink share undo and redo in action order',()=>{
  const notes=makeMarkHistory();
  const batch=makeManualBatch(['mine','safe','both'],new Set(),engine.confirmationTargets,notes);
  const ink={symbol:'o',level:0};
  batch.record([0],'mine');
  notes.edit('blue',[[2,ink]]);
  batch.record([1],'safe');
  assert.equal(batch.done,true);
  notes.undo();
  assert.deepEqual(batch.cells('safe'),[]);
  assert.equal(batch.done,false);
  notes.undo();
  assert.equal(notes.layers.blue.has(2),false);
  notes.undo();
  assert.equal(batch.marked.size,0);
  notes.redo();
  notes.redo();
  assert.deepEqual(batch.cells('mine'),[0]);
  assert.deepEqual(notes.layers.blue.get(2),ink);
  batch.record([0],'mine');
  batch.record([2],'safe');
  assert.equal(notes.canRedo,true);
  notes.redo();
  assert.equal(batch.done,true);
  notes.undo();
  notes.edit('blue',[[2,undefined]]);
  assert.equal(notes.canRedo,false);
});


test('红标批次和移旗可整批撤销，提交后清除对应历史',()=>{
  const notes=makeMarkHistory();
  const flags=new Set([0]);
  const batch=makeManualBatch(['mine','mine','safe'],flags,engine.confirmationTargets,notes);
  notes.edit('blue',[[0,{symbol:'o',level:0}]]);
  batch.record([1],'mine',0);
  assert.equal(flags.has(0),false);
  assert.equal(batch.total,3);
  notes.undo();
  assert.equal(flags.has(0),true);
  assert.equal(batch.total,2);
  assert.equal(batch.marked.size,0);
  notes.redo();
  assert.equal(flags.has(0),false);
  assert.deepEqual(batch.cells('mine'),[1]);
  batch.recordStep([2],[0,1]);
  assert.equal(batch.done,true);
  assert.deepEqual(batch.cells('safe'),[2]);
  assert.deepEqual(batch.cells('mine'),[0,1]);
  notes.undo();
  assert.deepEqual([...batch.marked],[[1,'mine']]);
  notes.redo();
  assert.deepEqual(batch.cells('safe'),[2]);
  assert.deepEqual(batch.cells('mine'),[0,1]);
  notes.undo();
  notes.discardCells([2]);
  notes.discardConfirmations();
  assert.equal(notes.canRedo,false);
  notes.undo();
  assert.equal(notes.layers.blue.has(0),false);
  assert.equal(flags.has(0),false);
  assert.equal(notes.canUndo,false);
});



test('选区雷数保留离散取值和负系数，并遵守全局总雷数',()=>{
  const p={w:5,h:1,mines:2};
  const visible=[-1,1,-1,1,-1];
  const weights=new Map([[0,2],[2,-2],[4,2]]);
  assert.deepEqual(engine.selectionTotals(p,visible,new Map(),weights),{status:'complete',values:[4]});
  assert.deepEqual(engine.selectionTotals({...p,mines:1},visible,new Map(),weights),{status:'complete',values:[-2]});
  assert.deepEqual(engine.selectionTotals({w:4,h:1,mines:1},Array(4).fill(-1),new Map(),new Map([[0,2]])),
    {status:'complete',values:[0,2]});
  assert.deepEqual(engine.selectionTotals(p,visible,new Map([[2,1]]),weights),{status:'invalid'});
});
