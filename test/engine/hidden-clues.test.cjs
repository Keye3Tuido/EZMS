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

test('通用问号不增加开局格，保留零格与雷位，结构仍合档',()=>{
  const p={w:8,h:8,level:'normal'};
  let source;for(const r of engine.generate(p,1)) if(r.board){source=r.board;break;}
  const before=engine.verify(source,p,{certify:true});
  const result=engine.prepareQuestions(source,p);
  assert.equal(result.report.status,'passed');
  assert.deepEqual(result.board.opening,source.opening);
  assert.deepEqual(result.board.bombs,source.bombs);
  assert.equal(result.report.openingMinimum,true);
  for(const v of result.board.hidden??[]) assert.ok(source.clues[v]>0);
  assert.equal(engine.structureScore(engine.assessDifficulty(result.report.stepFacts),'normal'),0);
});

test('隐藏零格不能改变真实零格统计，也不按零格比例拒绝难度达标局',()=>{
  const ns=engine.adj(16,16), bombs=Array(256).fill(false), clues=Array(256).fill(0);
  const b={w:16,h:16,ns,bombs,clues,mines:0,opening:[0],first:0,hidden:new Set([0])};
  const a=engine.verify(b,{w:16,h:16},{certify:true});
  assert.equal(a.zeroShare,1);
  const rank=engine.generationRanking({w:16,h:16,minAverage:1,minMultiPercent:0,minPeakClues:1});
  assert.ok(rank.fits({averageClues:1,advancedDensity:0,clues:1,zeroShare:1,openingMinimum:true}));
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

test('问号准备累积独立有效删线索分组，每次仍完整认证',()=>{
  const make=require('../../engine/inference/hiding'),bombs=Array(4).fill(false);
  const board={ns:Array.from({length:4},()=>[]),bombs,clues:Array(4).fill(1),mines:0,opening:[0],seed:1};
  const base={status:'passed',steps:3,averageClues:2,advancedDensity:.5,clues:3,stepFacts:[{round:0}]},checked=[];
  const api=make({random:()=>()=>0,opening:()=>[1,1,1,1],constraints:()=>({unknown:[]}),
    verify:b=>{const hidden=[...b.hidden??[]];checked.push(hidden);return {...base,status:hidden.length===4?'stuck':'passed'};},
    assess:()=>({levels:()=>[1,0,0]}),compareLevels:()=>0,levelExponent:()=>1});
  const result=api.prepareQuestions(board,{}, {checks:16});
  assert.equal(result.board.hidden.size,3,'不止保留最大单个分组，应累积多组合法删法');
  assert.ok(checked.some(hidden=>hidden.length===3));
  assert.equal(result.report.status,'passed');
});

test('恢复一个问号、隐藏两个相邻数字：只接受不降低任何下限且严格改进的认证棋盘',{timeout:180000},()=>{
  const inference=require('../../engine/inference')(board,model,require('../../engine/shortest-proof')(model));
  const difficulty=require('../../engine/difficulty')();
  assert.equal(typeof inference.exchangeQuestions,'function');
  const deps={...board,...model,...inference,...require('../../engine/clue-growth')(board)};
  Object.assign(deps,require('../../engine/generation/topology')(deps));
  Object.assign(deps,require('../../engine/generation/growth')(deps));
  const p={w:8,h:8,mines:14},ns=board.adj(8,8);
  let checked=0;
  for(let seed=1;seed<=12;seed++) {
    const [start]=deps.finishGrowth(p,ns,seed,14,deps.growLayout(p,ns,6,seed))??[];
    if(!start) continue;
    const built=require('../../engine/generation/construct')(deps).construct(p,seed,ns,14,start,undefined,{multi:.32,peak:.75},{roundCsp:true});
    if(!built) continue;
    const hidden=inference.hideClues(built,p);
    if(!hidden.size) continue;
    const b={...built,hidden},q={...p,level:'normal'};
    const base=inference.verify(b,q,{certify:true});
    if(base.status!=='passed') continue;
    const out=inference.exchangeQuestions(b,q,{seed:3});
    assert.deepEqual(inference.exchangeQuestions(b,q,{seed:3})?.board.hidden&&[...inference.exchangeQuestions(b,q,{seed:3}).board.hidden].sort(),
      out?.board.hidden&&[...out.board.hidden].sort(),'同种子结果确定');
    checked++;
    if(!out) continue;
    const r=out.report,h=out.board.hidden;
    assert.deepEqual(out.board.bombs,b.bombs);
    for(const v of h) assert.equal(b.bombs[v],false);
    assert.equal(r.status,'passed');assert.equal(r.openingMinimum,true);
    assert.equal(difficulty.structureScore(difficulty.assess(r.stepFacts),'normal'),0);
    assert.ok(r.steps>=base.steps && r.clues>=base.clues && r.averageClues>=base.averageClues && r.advancedDensity>=base.advancedDensity);
    assert.ok(r.averageClues>base.averageClues || r.advancedDensity>base.advancedDensity);
  }
  assert.ok(checked>0,'至少检查一张带问号的认证棋盘');
});

test('问号交换的接受规则：降低步数的候选被拒绝，严格改进且不降下限的候选被接受',()=>{
  const make=require('../../engine/inference/hiding'),difficulty=require('../../engine/difficulty')();
  const ns=board.adj(4,4),bombs=Array(16).fill(false);bombs[15]=true;
  const clues=ns.map(row=>row.reduce((s,u)=>s+Number(bombs[u]),0));
  const b={w:4,h:4,ns,bombs,clues,mines:1,opening:[0],hidden:new Set([5])};
  const fact={round:0,layer:0};
  const run=rule=>{
    const verify=(x)=>{
      const key=[...x.hidden].sort((a,c)=>a-c).join(',');
      const r=rule(key);
      return {status:'passed',openingMinimum:true,steps:r.steps??10,clues:5,averageClues:r.avg??1,advancedDensity:.1,stepFacts:[fact],trace:[]};
    };
    return make({...difficulty,random:board.random,verify}).exchangeQuestions(b,{w:4,h:4},{seed:1});
  };
  const base=key=>key==='5';
  // 任一候选都降低步数：全部拒绝。
  assert.equal(run(key=>base(key)?{}:{avg:2,steps:9}),undefined);
  // 候选只提高平均线索且步数不变：接受，问号5被恢复。
  const out=run(key=>base(key)?{}:{avg:1.2});
  assert.ok(out);assert.equal(out.board.hidden.has(5),false);assert.equal(out.board.hidden.size,2);
  for(const v of out.board.hidden){assert.equal(bombs[v],false);assert.ok(clues[v]>0);assert.ok(ns[5].some(u=>ns[u].includes(v)));}
  assert.equal(out.report.averageClues,1.2);
  // 候选与原棋盘持平：不算改进。
  assert.equal(run(()=>({})),undefined);
});
