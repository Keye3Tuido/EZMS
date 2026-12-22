'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const board=require('../../engine/board')();
const model=require('../../engine/constraints')(board);
const inference=require('../../engine/inference')(board,model,require('../../engine/shortest-proof')(model));
const makeConstruct=require('../../engine/generation/construct');
const makeSearch=require('../../engine/generation/search');
const makeQuality=require('../../engine/generation/round-quality');
const deps={...board,...model,...inference,...require('../../engine/clue-growth')(board)};
Object.assign(deps,require('../../engine/generation/topology')(deps));
Object.assign(deps,require('../../engine/generation/growth')(deps));
Object.assign(deps,require('../../engine/generation/round-quality')(deps));

function simpleAPI(overrides={}) {
  const forbidden=()=>assert.fail('简单外扩不应做逐步最少线索认证');
  return makeConstruct({...deps,minimizeMove:forbidden,openingProof:forbidden,batchMove:forbidden,...overrides});
}

for(const [w,seed] of [[8,4],[12,2],[20,3],[30,3],[50,3]]) test(`${w}×${w} 真实认证首岛向外完成，保留原开局与邻域`,{timeout:60000},()=>{
  const p={w,h:w,mines:Math.round(w*w*.22)}, ns=board.adj(w,w);
  const growth=deps.growLayout(p,ns,6,seed);
  assert.ok(growth);
  const [start]=deps.finishGrowth(p,ns,seed,p.mines,growth);
  assert.ok(start,'首岛已通过 openingProof 的认证');
  const original={map:start.map.slice(),view:start.view.slice(),givens:start.givens.slice()};
  const api=simpleAPI(), result=api.construct(p,seed,ns,p.mines,start,undefined,null,{simple:true});
  assert.ok(result,'有限单次外扩应完成');
  assert.deepEqual(result,api.construct(p,seed,ns,p.mines,start,undefined,null,{simple:true}),'相同 seed 可复现');
  assert.deepEqual(result.opening,original.givens,'不能通过扩大 opening 补格');
  assert.deepEqual(start.map,original.map);
  assert.deepEqual(start.view,original.view);
  const {view,...withoutView}=start;
  assert.deepEqual(api.construct(p,seed,ns,p.mines,withoutView,undefined,null,{simple:true}),result,
    '没有 view 时只从原开局已固定邻域重建数字，不补开格');
  const incomplete={...withoutView,map:start.map.slice()};
  incomplete.map[ns[start.givens[0]][0]]=-1;
  assert.equal(api.construct(p,seed,ns,p.mines,incomplete,undefined,null,{simple:true}),null,
    '未固定开局邻域必须拒绝，不能凭空补数字');
  assert.equal(result.mines,p.mines);
  assert.equal(result.bombs.filter(Boolean).length,p.mines);
  for(let v=0;v<ns.length;v++) {
    if(original.map[v]>=0) assert.equal(result.bombs[v],original.map[v]===1,`固定邻域 ${v}`);
    assert.equal(result.clues[v],ns[v].filter(u=>result.bombs[u]).length);
  }
  for(const v of original.givens) assert.equal(result.clues[v],original.view[v]);
  const outside=ns.map((_,v)=>v).filter(v=>original.map[v]<0 && !result.bombs[v]);
  assert.ok(outside.some(v=>result.clues[v]>0),'外扩产生数字，不只铺空白');
  const zeros=outside.filter(v=>result.clues[v]===0);
  const seen=new Set();
  let largest=0;
  for(const v of zeros) {
    if(seen.has(v)) continue;
    const queue=[v];seen.add(v);
    for(const u of queue) for(const t of ns[u]) if(!result.bombs[t] && result.clues[t]===0 && !seen.has(t)) {
      seen.add(t);queue.push(t);
    }
    largest=Math.max(largest,queue.length);
  }
  assert.ok(largest<outside.length,'外围并非整片空白；不引入人为面积或比例阈值');
  const report=inference.verify(result,p,{certify:true});
  assert.equal(report.status,'passed','由真实公开推理回放认证整局无猜与难度');
  assert.ok(report.steps>0);
});

test('可选局部CSP按公开整轮构造并保持固定邻域、精确雷数和确定性',()=>{
  const p={w:8,h:8,mines:14},ns=board.adj(8,8),seed=4;
  const growth=deps.growLayout(p,ns,6,seed),[start]=deps.finishGrowth(p,ns,seed,14,growth);
  assert.ok(start);
  const before={map:start.map.slice(),view:start.view.slice(),givens:start.givens.slice()};
  const api=makeConstruct(deps),hard={multi:.32,peak:.75};
  const result=api.construct(p,seed,ns,14,start,undefined,hard,{roundCsp:true});
  assert.ok(result);assert.deepEqual(api.construct(p,seed,ns,14,start,undefined,hard,{roundCsp:true}),result);
  assert.deepEqual(start.map,before.map);assert.deepEqual(start.view,before.view);assert.deepEqual(start.givens,before.givens);
  assert.equal(result.bombs.filter(Boolean).length,14);
  for(let v=0;v<ns.length;v++)if(before.map[v]>=0)assert.equal(result.bombs[v],before.map[v]===1);
  for(const v of before.givens)assert.equal(result.clues[v],before.view[v]);
  assert.deepEqual(result.opening.slice(0,before.givens.length),before.givens);
  for(const v of result.opening.slice(before.givens.length))assert.equal(result.bombs[v],false);
  const report=inference.verify(result,p,{certify:true});
  assert.equal(report.status,'passed');assert.equal(report.openingMinimum,true);
});

test('可选CSP可注入整轮评分并按其结果排序候选，仍保持认证与确定性',()=>{
  const p={w:8,h:8,mines:14},ns=board.adj(8,8),seed=4;
  const growth=deps.growLayout(p,ns,6,seed),[start]=deps.finishGrowth(p,ns,seed,14,growth);
  assert.ok(start);
  const calls=[];
  const roundQuality=(config,view,known,cells,state)=>{calls.push(view.length);assert.equal(cells,ns);assert.equal(state.length,ns.length);return 0;};
  const api=makeConstruct(deps),hard={multi:.32,peak:.75};
  const result=api.construct(p,seed,ns,14,start,undefined,hard,{roundCsp:true,roundQuality});
  assert.ok(calls.length>0,'整轮评分被用于候选排序');
  assert.ok(result);assert.equal(result.bombs.filter(Boolean).length,14);
  assert.deepEqual(api.construct(p,seed,ns,14,start,undefined,hard,{roundCsp:true,roundQuality}),result);
  const report=inference.verify(result,p,{certify:true});
  assert.equal(report.status,'passed');assert.equal(report.openingMinimum,true);
});

test('内置整轮评分按公开推理实测本轮平均线索与多线索步，失败时给出负分',()=>{
  const p={w:8,h:8,mines:14},ns=board.adj(8,8),seed=4;
  const growth=deps.growLayout(p,ns,6,seed),[start]=deps.finishGrowth(p,ns,seed,14,growth);
  assert.ok(start);
  const api=makeConstruct(deps);
  assert.equal(typeof api.measureRound,'function');
  const config={...p,mines:14},known=new Set();
  const score=api.measureRound(config,start.view,known,ns);
  assert.ok(Number.isFinite(score));
  assert.equal(api.measureRound(config,start.view,known,ns),score,'同一局面评分确定');
  const blank=Array(ns.length).fill(-1);
  assert.ok(api.measureRound(config,blank,known,ns)<0,'没有可证格的局面不能得正分');
});

test('roundQuality:true 使用内置整轮评分构造并通过完整认证',{timeout:60000},()=>{
  const p={w:8,h:8,mines:14},ns=board.adj(8,8),seed=4;
  const growth=deps.growLayout(p,ns,6,seed),[start]=deps.finishGrowth(p,ns,seed,14,growth);
  let hints=0;const api=makeConstruct((d=>({...d,...makeQuality(d)}))({...deps,hint:(...args)=>{hints++;return deps.hint(...args);}})),hard={multi:.32,peak:.75};
  const result=api.construct(p,seed,ns,14,start,undefined,hard,{roundCsp:true,roundQuality:true});
  assert.ok(hints>0,'内置评分按公开提示逐步实测');
  assert.ok(result);assert.equal(result.bombs.filter(Boolean).length,14);
  for(let v=0;v<ns.length;v++)if(start.map[v]>=0)assert.equal(result.bombs[v],start.map[v]===1);
  const report=inference.verify(result,p,{certify:true});
  assert.equal(report.status,'passed');assert.equal(report.openingMinimum,true);
});

test('50×50可选CSP保留首岛并改善完整余区推理，开局最少即可发布', {timeout:90000},()=>{
  const p={w:50,h:50,mines:550},ns=board.adj(50,50),seed=5;
  const growth=deps.growLayout(p,ns,6,seed),[start]=deps.finishGrowth(p,ns,seed,550,growth);
  assert.ok(start);
  const snapshot={map:start.map.slice(),view:start.view.slice(),givens:start.givens.slice()};
  const result=makeConstruct(deps).construct(p,seed,ns,550,start,undefined,{multi:.32,peak:.75},{roundCsp:true});
  assert.ok(result);assert.equal(result.bombs.filter(Boolean).length,550);
  assert.deepEqual(start.map,snapshot.map);assert.deepEqual(start.view,snapshot.view);
  for(let v=0;v<ns.length;v++)if(snapshot.map[v]>=0)assert.equal(result.bombs[v],snapshot.map[v]===1);
  for(const v of snapshot.givens)assert.equal(result.clues[v],snapshot.view[v]);
  const report=inference.verify(result,p,{certify:true});
  assert.equal(report.status,'passed');assert.equal(report.openingMinimum,true);
  assert.ok(report.averageClues>=1.25);assert.ok(report.advancedDensity>=.03);assert.ok(report.clues>=5);
  const {fits}=require('../../engine/index').generationRanking(p);
  assert.equal(fits(report),true,'成功条件不看指标');
});

test('真实雷图不能替代公开推理；没有可证步骤则有界失败且不扩大开局',()=>{
  const ns=board.adj(3,3), p={w:3,h:3,mines:2};
  const start={givens:[4],map:Int8Array.from([1,0,0,0,0,0,0,0,1]),view:[-1,-1,-1,-1,2,-1,-1,-1,-1]};
  let calls=0;
  const api=simpleAPI({analyze:()=>{calls++;return {status:'stuck',move:null};}});
  assert.equal(api.construct(p,1,ns,2,start,undefined,null,{simple:true}),null);
  assert.equal(calls,3);
  assert.deepEqual(start.givens,[4]);
});

test('原高难路径仍执行最少线索认证',()=>{
  const ns=board.adj(2,2), start={givens:[0],map:Int8Array.from([0,0,0,1]),view:[1,-1,-1,-1]};
  let checked=0;
  const api=makeConstruct({...deps,analyze:()=>({move:{vs:[1],value:0,sources:[0]}}),
    openingProof:()=>{checked++;return {positionMinimum:false};}});
  assert.equal(api.construct({w:2,h:2},1,ns,1,start),null);
  assert.equal(checked,1);
});

test('evaluateShaped 经统一补全入口并交 session.certify',()=>{
  const calls=[], p={w:8,h:8,level:'network'}, start={givens:[0],map:[],view:[]};
  const outward={opening:[0],bombs:[]};
  const target={peak:1,average:1,multiPercent:0};
  const api=makeSearch({adj:board.adj,random:board.random,candidate:()=>null,
    generationRanking:()=>({target,fits:()=>true}),standardDifficulty:()=>({minAverage:1,minMultiPercent:0,minPeakClues:1}),
    difficultyDefaults:()=>({}),usesLargeTopology:()=>false,
    startSession:()=>({constructed:0,passed:0,duplicate:()=>false,improveLaterRounds:()=>null,
      certify:b=>{calls.push(b===outward?'certify outward':'certify corner');return {status:'passed',steps:1};}}),
    beginGrowth:()=>({}),growClues:()=>({route:'network'}),finishGrowth:()=>[start],
    islandCompletions:function*(){},
    construct:()=>assert.fail('搜索入口不再重复外扩'),
    shapedCompletions:function*(...args){calls.push('completion');assert.equal(args[3],start);yield outward;},
  });
  const result=api.generate(p,7).next().value;
  assert.equal(result.board,outward);
  assert.deepEqual(calls,['completion','certify outward']);
});

test('外扩不会再奖励零格批量展开：固定回归样本改善并仍严格无猜',()=>{
  // 这是旧实现的固定失败样本，不是生成筛选阈值；生产代码不按面积淘汰棋盘。
  for(const [w,seed,oldZeros] of [[12,2,18],[20,3,67]]) {
    const p={w,h:w,mines:Math.round(w*w*.22)},ns=board.adj(w,w);
    const growth=deps.growLayout(p,ns,6,seed);
    const [start]=deps.finishGrowth(p,ns,seed,p.mines,growth);
    const result=simpleAPI().construct(p,seed,ns,p.mines,start,undefined,null,{simple:true});
    assert.ok(result);
    assert.ok(result.clues.filter((c,v)=>!result.bombs[v] && c===0).length<oldZeros);
    assert.deepEqual(result.opening,start.givens);
    assert.equal(inference.verify(result,p,{certify:true}).status,'passed');
  }
});

for(const seed of [1,2]) test(`50×50种子${seed}卡住接缝可由安全问号与必要数字桥接合，保留首岛且严格无猜`,{timeout:120000},()=>{
  const w=50,p={w,h:w,mines:550},ns=board.adj(w,w);
  const growth=deps.growLayout(p,ns,6,seed),[start]=deps.finishGrowth(p,ns,seed,p.mines,growth);
  const result=simpleAPI().construct(p,seed,ns,p.mines,start,undefined,null,{simple:true});
  assert.ok(result);
  assert.deepEqual(result.opening.slice(0,start.givens.length),start.givens);
  for(const v of start.givens) assert.equal(result.clues[v],start.view[v]);
  for(let v=0;v<ns.length;v++) if(start.map[v]>=0) assert.equal(result.bombs[v],start.map[v]===1);
  assert.ok(result.hidden.size>0);
  for(const v of result.hidden) assert.equal(result.bombs[v],false);
  assert.equal(result.bombs.filter(Boolean).length,p.mines);
  const report=inference.verify(result,p,{certify:true});
  assert.equal(report.status,'passed');
  assert.ok(report.steps>0);
});

test('首岛公开条件未变且精确分类预算耗尽，不重复扰动同一分类问题',()=>{
  const p={w:5,h:5,mines:5},ns=board.adj(5,5),map=Array(25).fill(-1);
  map[12]=0;for(const v of ns[12])map[v]=Number(v===6);
  let classified=0;
  const api=makeConstruct({...deps,analyze:()=>({move:null}),classifyRows:()=>{
    classified++;return {status:'budget',state:Array(25).fill('unknown')};
  }});
  [...api.shapedCompletions(p,ns,5,{map,givens:[12]},1,1)];
  assert.equal(classified,1);
});

test('共同补全保持原数字邻域和雷数，不再按角落或矩形堆雷',()=>{
  const p={w:12,h:12,mines:32}, ns=board.adj(12,12);
  const growth=deps.growLayout(p,ns,6,2),[start]=deps.finishGrowth(p,ns,2,p.mines,growth);
  const api=simpleAPI(), before=start.map.slice();
  for(const method of ['shapedCompletions','rectangularCompletions']) {
    const first=[...api[method](p,ns,p.mines,start,2,1)];
    assert.ok(first.length);
    const result=first[0];
    assert.equal(result.bombs.filter(Boolean).length,p.mines);
    for(let v=0;v<ns.length;v++) if(before[v]>=0) assert.equal(result.bombs[v],before[v]===1);
    for(const v of start.givens) assert.equal(result.clues[v],start.view[v]);
    assert.deepEqual([...api[method](p,ns,p.mines,start,2,1)][0],result);
  }
  assert.deepEqual(start.map,before);
});

test('大盘普通档补全改用整轮CSP，整轮评分按种子奇偶交替；其他档位与小盘不变',()=>{
  const api=makeConstruct(deps);
  assert.equal(typeof api.completionOptions,'function');
  const big={w:50,h:50,level:'normal'};
  assert.deepEqual(api.completionOptions(big,10),{roundCsp:true,roundQuality:false});
  assert.deepEqual(api.completionOptions(big,11),{roundCsp:true,roundQuality:true});
  assert.deepEqual(api.completionOptions({w:50,h:50,level:'network'},11),{simple:true,fastSimple:true});
  assert.deepEqual(api.completionOptions({w:20,h:20,level:'normal'},11),{simple:true,fastSimple:false});
  assert.deepEqual(api.completionOptions({w:50,h:50},11),{simple:true,fastSimple:undefined});
});

test('50×50普通档的形状补全实际走整轮评分并保持首岛与雷数',{timeout:400000},()=>{
  const p={w:50,h:50,mines:550,level:'normal'},ns=board.adj(50,50),seed=11;
  const [start]=deps.finishGrowth(p,ns,seed,550,deps.growLayout(p,ns,6,seed));
  assert.ok(start);
  let hints=0;
  const api=makeConstruct((d=>({...d,...makeQuality(d)}))({...deps,hint:(...a)=>{hints++;return deps.hint(...a);}}));
  const first=api.shapedCompletions(p,ns,550,start,seed).next().value;
  assert.ok(hints>0,'整轮评分调用公开提示');
  assert.ok(first);assert.equal(first.bombs.filter(Boolean).length,550);
  for(let v=0;v<ns.length;v++) if(start.map[v]>=0) assert.equal(first.bombs[v],start.map[v]===1);
});

test('整轮CSP接受只有雷图和开局数字、没有公开视图的开局',()=>{
  const p={w:8,h:8,mines:14},ns=board.adj(8,8),seed=4;
  const [start]=deps.finishGrowth(p,ns,seed,14,deps.growLayout(p,ns,6,seed));
  const bare={...start,view:undefined};
  const result=makeConstruct(deps).construct(p,seed,ns,14,bare,undefined,{multi:.32,peak:.75},{roundCsp:true});
  assert.ok(result);assert.equal(result.bombs.filter(Boolean).length,14);
  for(const v of start.givens) assert.equal(result.clues[v],start.view[v]);
});
