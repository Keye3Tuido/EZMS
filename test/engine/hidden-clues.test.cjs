// 问号格：已开、安全、不公开数字。它与"该格未开但已知安全、没有线索"的局面推理完全相同。
const test=require('node:test');
const assert=require('node:assert/strict');
const {wideFixture}=require('./helpers.cjs');
const board=require('../../engine/board')();
const model=require('../../engine/constraints')(board);
const engine=require('../../engine/index');

test('问号格与已知安全且无线索的格精确分类逐格相同',()=>{
  let checked=0;
  for(let seed=1;checked<200;seed++) {
    const w=4+seed%4, h=4+(seed>>2)%3;
    const {board:b,visible}=wideFixture(w,h,seed,25,50);
    const open=visible.flatMap((v,i)=>v>=0?[i]:[]);
    if(open.length<3) continue;
    const r=board.random(seed), hidden=new Set(open.filter(()=>r(3)===0));
    if(!hidden.size) continue;
    const p={w,h,mines:b.mines,hidden};
    const withHidden=model.constraints(p,visible,new Set(),b.ns);
    const asSafe=model.constraints({w,h,mines:b.mines},visible.map((v,i)=>hidden.has(i)?-1:v),new Set(),b.ns,hidden);
    if(withHidden.invalid || asSafe.invalid) continue;
    const a=model.classifyRows(visible,withHidden,1e7,true), c=model.classifyRows(visible,asSafe,1e7,true);
    if(a.status!=='complete' || c.status!=='complete') continue;
    for(let i=0;i<w*h;i++) if(!hidden.has(i)) assert.equal(a.state[i],c.state[i]);
    checked++;
  }
});

test('问号格打开时不连锁，点它不联动',()=>{
  const ns=engine.adj(3,3), bombs=Array(9).fill(false);
  const clues=ns.map(row=>row.filter(v=>bombs[v]).length);
  const b={w:3,h:3,ns,bombs,clues,mines:0,opening:[4],first:4,hidden:new Set([4])};
  const visible=engine.opening(b);
  assert.deepEqual(visible.flatMap((v,i)=>v>=0?[i]:[]),[4]);
  assert.equal(engine.numberAction(ns,visible,new Set(),4,false,undefined,b.hidden),null);
  b.hidden=new Set();
  assert.equal(engine.opening(b).filter(v=>v>=0).length,9);
});

test('开局删线索后仍无猜，同一棋盘得到同一组问号，再删任一线索都会必须猜',()=>{
  const p={w:8,h:8,level:'normal'};
  let b;for(const r of engine.generate(p,1)) if(r.board) {b=r.board;break;}
  const hidden=engine.hideClues(b,p);
  assert.ok(hidden.size>0);
  assert.deepEqual([...engine.hideClues(b,p)].sort((x,y)=>x-y),[...hidden].sort((x,y)=>x-y));
  const passed=extra=>engine.verifyPlayable({...b,hidden:new Set([...hidden,...extra])},p,{measureDifficulty:false}).status==='passed';
  assert.ok(passed([]));
  const opened=new Set(), view=engine.opening({...b,hidden});
  for(let v=0;v<view.length;v++) if(!b.bombs[v] && !hidden.has(v)) opened.add(v);
  for(const v of opened) assert.equal(passed([v]),false,`格 ${v} 还能再删`);
});

test('问号数量不参与难度排序，达标与未达标候选均相同',()=>{
  const report={clues:5,averageClues:1.6,advancedDensity:.1,sections:[],openingClues:3,openingDepth:2,firstOpened:3};
  const b={bombs:Array(16).fill(false),mines:0,ns:engine.adj(4,4),opening:[0,1,2]};
  for(const peak of [5,99]) {
    const rank=engine.generationRanking({w:4,h:4,minPeakClues:peak});
    const few={report,board:{...b,hidden:new Set([3])}};
    const many={report,board:{...b,hidden:new Set([3,4,5])}};
    assert.equal(rank.compareCandidates(many,few),0);
    assert.equal(rank.compareCandidates(few,many),0);
  }
});

test('生成线程对候选和成品通用准备问号，保留连接问号且缓存',async()=>{
  const code=require('../../features/generation/search-worker');
  const vm=require('node:vm'), sent=[];
  const b={hidden:new Set([3]),bombs:[false,false,false,false]};
  const candidate={board:b,report:{status:'passed'}}, result={...candidate,tried:2};
  let calls=0;
  const context={postMessage:data=>sent.push(data),performance:{now:()=>1000},setTimeout,
    makeMinesEngine:()=>({prepareQuestions(board){calls++;return {board,report:{status:'passed'}};},
      dualSharedOpening(){return null;},generationRanking(){return {target:{}};},verify(){return {status:'stuck'};},
      *generate(p,seed,progress){progress({candidate,tried:1});yield result;}})};
  vm.createContext(context);
  vm.runInContext(code,context);
  await context.onmessage({data:{p:{w:2,h:2},seed:1}});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(sent.length,4);
  assert.equal(calls,1);
  assert.equal(sent[0].candidate.board,b);
  assert.equal(sent[1].result.board,b);
  assert.deepEqual([...sent[1].result.board.hidden],[3]);
  assert.equal(sent[2].question.board,b);
  assert.equal(sent[3].question.board,b);
});


test('通用问号不增加开局格，保留零格，且实际难度及推进过程不下降',()=>{
  const p={w:8,h:8,level:'normal'};
  let source;for(const r of engine.generate(p,1)) if(r.board){source=r.board;break;}
  const before=engine.verify(source,p,{certify:true});
  const result=engine.prepareQuestions(source,p);
  assert.equal(result.report.status,'passed');
  assert.deepEqual(result.board.opening,source.opening);
  assert.deepEqual(result.board.bombs,source.bombs);
  assert.ok(result.report.steps>=before.steps);
  const rounds=r=>new Set(r.stepFacts.map(f=>f.round)).size;
  assert.ok(rounds(result.report)>=rounds(before));
  for(const v of result.board.hidden??[]) assert.ok(source.clues[v]>0);
  const a=engine.assessDifficulty(before.stepFacts).levels(1),b=engine.assessDifficulty(result.report.stepFacts).levels(1);
  const first=[2,1,0].find(i=>Math.abs(b[i]-a[i])>1e-9);
  assert.ok(first===undefined || b[first]>a[first]);
});

test('隐藏零格不能改变真实零格统计，也不按零格比例拒绝难度达标局',()=>{
  const ns=engine.adj(16,16), bombs=Array(256).fill(false), clues=Array(256).fill(0);
  const b={w:16,h:16,ns,bombs,clues,mines:0,opening:[0],first:0,hidden:new Set([0])};
  const a=engine.verify(b,{w:16,h:16},{certify:true});
  assert.equal(a.zeroShare,1);
  const rank=engine.generationRanking({w:16,h:16,minAverage:1,minMultiPercent:0,minPeakClues:1});
  assert.ok(rank.fits({averageClues:1,advancedDensity:0,clues:1,zeroShare:1}));
});

test('删线索回放同轮批量开格只复制一次轮前状态',()=>{
  const make=require('../../engine/inference/hiding'),n=100;
  const visible=Array(n).fill(-1);visible[0]=1;
  let copies=0;
  visible.slice=function(...args){copies++;return Array.prototype.slice.apply(this,args);};
  const api=make({opening:()=>visible,random:()=>()=>0,
    constraints:()=>({unknown:Array.from({length:n-1},(_,i)=>i+1)}),
    classifyRows:()=>({status:'complete',state:Array(n).fill('safe')}),
    reveal:(board,view,v)=>{view[v]=1;return 1;}});
  const hidden=api.hideClues({ns:Array(n).fill([]),bombs:Array(n).fill(false),mines:0,seed:1},{},{order:[]});
  assert.equal(hidden.size,0);
  assert.equal(copies,2,'每轮仅一份快照和一份开格前视图，不按安全格数复制整盘');
});

test('问号准备不能以分层汇总上升抵消平均线索或多线索占比下降',()=>{
  const make=require('../../engine/inference/hiding');
  const b={w:2,h:1,ns:[[1],[0]],bombs:[false,false],clues:[1,1],mines:0,opening:[0],seed:1};
  const base={status:'passed',steps:2,averageClues:2,advancedDensity:.5,clues:3,stepFacts:[{round:0}]};
  for(const changed of [{averageClues:1.9},{advancedDensity:.4},{clues:2}]) {
    const api=make({random:()=>()=>0,opening:()=>[1,-1],reveal:(b,v,i)=>{v[i]=1;return 1;},
      constraints:()=>({unknown:[1]}),classifyRows:()=>({status:'complete',state:['open','safe']}),
      verify:board=>({...base,...(board.hidden?.size?changed:{})}),
      assess:()=>({levels:()=>[1,0,0]}),compareLevels:()=>1,levelExponent:()=>1});
    assert.equal(api.prepareQuestions(b,{}).board,b);
  }
});
