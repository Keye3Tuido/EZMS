const test=require('node:test');
const assert=require('node:assert/strict');
const difficulty=require('../../engine/difficulty')();
const engine=require('../../engine/index');

test('轮代价先比层次再比同层次代价，简单的 ±1 轮不计入难度', () => {
  const facts=[{round:0,clues:2},{round:0,clues:3,sets:2},{round:1,clues:4,layer:1},{round:2,clues:1},{round:3,clues:3,total:true}];
  const a=difficulty.assess(facts);
  assert.deepEqual(a.rounds.map(r=>[r.layer,r.cost]),[[0,4],[1,4],[0,1],[0,4]]);
  // ±1 轮只计超出阈值 2 的部分；加权线性轮全部计入。
  assert.deepEqual(a.excess,[2,4,0,2]);
  assert.equal(a.hardRounds,3);
  assert.deepEqual(a.levels(1),[4,4,0]);
  assert.deepEqual(a.levels(Infinity),[2,4,0]);
  assert.deepEqual(a.highest(Infinity),{layer:1,name:'加权线性',value:4});
  // 同一层内 q 增大时 D_q 不增，介于该层的 D_∞ 与 D_1 之间。
  let last=Infinity;
  for(const q of [1,1.5,2,3,5,10,40]) {
    const d=a.levels(q)[0];
    assert.ok(d<=last+1e-12 && d>=2-1e-12 && d<=4+1e-12);
    last=d;
  }
  assert.equal(difficulty.assess([{round:0,clues:2},{round:1,clues:1}]).at(3),0);
});

test('层次优先：少线索的加权线性推导难于多线索的 ±1 交替加减', () => {
  const plain=difficulty.assess([{round:0,clues:36,sets:12}]), weighted=difficulty.assess([{round:0,clues:5,layer:1}]);
  const integer=difficulty.assess([{round:0,clues:3,layer:2}]);
  for(const q of [1,2,Infinity]) {
    assert.ok(difficulty.compareLevels(weighted.levels(q),plain.levels(q))>0);
    assert.ok(difficulty.compareLevels(integer.levels(q),weighted.levels(q))>0);
    assert.ok(weighted.at(q)>plain.at(q) && integer.at(q)>weighted.at(q));
  }
  const order=level=>[plain,weighted,integer].map((a,i)=>({stepFacts:[[{round:0,clues:36,sets:12}],[{round:0,clues:5,layer:1}],[{round:0,clues:3,layer:2}]][i],
    clues:[36,5,3][i],advancedDensity:.1,averageClues:1.5,name:['plain','weighted','integer'][i]}))
    .sort(engine.generationRanking({w:12,h:12,level}).compareClosest).map(r=>r.name);
  // 先比是否达到本档结构：普通、网络、密排只含 ±1，权解含加权线性，数推含整数推导；未达到时离本档越近越好。
  assert.deepEqual(order('normal'),['plain','weighted','integer']);
  assert.deepEqual(order('dense'),['plain','weighted','integer']);
  assert.deepEqual(order('weighted'),['weighted','plain','integer']);
  assert.deepEqual(order('integer'),['integer','weighted','plain']);
});

test('五档的汇总指数与含量：普通比各轮之和，其余比最难一轮；含量按档位取对应的步数或多集合数', () => {
  assert.equal(difficulty.levelExponent({level:'normal'}),1);
  for(const level of ['network','weighted','dense','integer']) assert.equal(difficulty.levelExponent({level}),Infinity);
  const a=difficulty.assess([{round:0,clues:5,layer:1},{round:1,clues:4,layer:2},{round:2,clues:6,sets:3},{round:3,clues:4,layer:2}]);
  assert.equal(difficulty.levelContent(a,'weighted'),1);
  assert.equal(difficulty.levelContent(a,'integer'),2);
  assert.equal(difficulty.levelContent(a,'dense'),3);
  assert.equal(difficulty.levelContent(a,'network'),6);
  assert.equal(difficulty.levelContent(a,'normal'),0);
  // 网络档要求每步为二部结构：出现三条以上线索共同覆盖的格，或共有格成奇环，即未达到。
  assert.equal(difficulty.structureScore(difficulty.assess([{round:0,clues:4,bipartite:true}]),'network'),0);
  assert.ok(difficulty.structureScore(difficulty.assess([{round:0,clues:4,sets:1}]),'network')<0);
  assert.ok(difficulty.structureScore(difficulty.assess([{round:0,clues:5,bipartite:false}]),'network')<0);
  // 开局的整个公开局面也须是二部结构。
  assert.ok(difficulty.structureScore(difficulty.assess([{round:0,clues:2,bipartite:true,opening:false}]),'network')<0);
});

test('认证回放按轮记录每步的线索数、层次、交汇数与是否用到总雷数', () => {
  const board=engine.candidate({w:8,h:8,mines:10,start:'center',safe:'zero'},2940958500);
  const report=engine.verify(board,{w:8,h:8,mines:10},{certify:true,trace:true});
  assert.equal(report.status,'passed');
  assert.equal(report.stepFacts.length,report.steps);
  const rounds=report.trace.filter(m=>m.commit).length;
  assert.equal(new Set(report.stepFacts.map(f=>f.round)).size,rounds);
  for(const [i,fact] of report.stepFacts.entries()) {
    assert.equal(fact.clues,report.trace[i].sources.length);
    assert.ok([0,1,2].includes(fact.layer));
    assert.equal(fact.total,report.trace[i].sources.includes(-1));
  }
  // 计数与作差都是 ±1 推导。
  for(const [i,m] of report.trace.entries()) if(m.kind==='count' || m.kind==='difference') assert.equal(report.stepFacts[i].layer,0);
});

test('数推档在结构之后先比整数推导步数', () => {
  const one=[{round:0,clues:9,layer:2},{round:1,clues:2}], three=[{round:0,clues:4,layer:2},{round:1,clues:4,layer:2},{round:2,clues:4,layer:2}];
  assert.equal(difficulty.assess(three).integerSteps,3);
  // one 的最难一轮更贵（9 对 4），但 three 的整数推导步更多，数推档选 three。
  const order=[{stepFacts:one,clues:9,advancedDensity:.1,averageClues:1.5,name:'one'},{stepFacts:three,clues:4,advancedDensity:.1,averageClues:1.5,name:'three'}]
    .sort(engine.generationRanking({w:12,h:12,level:'integer'}).compareClosest).map(r=>r.name);
  assert.deepEqual(order,['three','one']);
  // 整数推导步数相同时第三比峰值线索数：wide 最难一轮较便宜，但峰值线索更多，排在前面。
  const narrow=[{round:0,clues:4,layer:2,sets:6},{round:1,clues:5}], wide=[{round:0,clues:3,layer:2},{round:1,clues:7}];
  assert.equal(difficulty.levelTiebreak(difficulty.assess(wide),'integer'),7);
  assert.equal(difficulty.levelTiebreak(difficulty.assess(wide),'weighted'),7);
  assert.equal(difficulty.levelTiebreak(difficulty.assess(wide),'dense'),0);
  const order2=[{stepFacts:narrow,clues:5,advancedDensity:.1,averageClues:1.5,name:'narrow'},{stepFacts:wide,clues:7,advancedDensity:.1,averageClues:1.5,name:'wide'}]
    .sort(engine.generationRanking({w:12,h:12,level:'integer'}).compareClosest).map(r=>r.name);
  assert.deepEqual(order2,['wide','narrow']);
});

test('权解零件：互不相交，认证后含加权线性推导', () => {
  const board=require('../../engine/board')(), model=require('../../engine/constraints')(board);
  const inference=require('../../engine/inference')(board,model,require('../../engine/shortest-proof')(model));
  const deps={...board,...model,...inference,...require('../../engine/clue-growth')(board),junctionTable:require('../../engine/junction-table'),
    coreLibrary:require('../../engine/cores/library')(require('../../engine/cores/blocks'))};
  for(const part of ['topology','growth','construct']) Object.assign(deps,require('../../engine/generation/'+part)(deps));
  const {weightedParts}=require('../../engine/generation/splice')(deps);
  const p={w:12,h:12}, ns=board.adj(12,12);
  let certified=0;
  for(let seed=0;seed<16;seed++) {
    const parts=weightedParts(p,ns,seed);
    assert.ok(parts && parts.parts.length>=1);
    assert.equal(new Set(parts.givens).size,parts.givens.length);
    let free=0, placed=0;
    for(const v of parts.map) {if(v<0) free++; else if(v===1) placed++;}
    const mines=placed+Math.round(free*.15);
    const [layout]=deps.shapedCompletions(p,ns,mines,parts,seed,1);
    const report=inference.verify(layout,{...p,mines},{certify:true});
    if(report.status!=='passed') continue;
    certified++;
    // 补全后约三分之一通过认证；通过的局都含加权线性推导。
    assert.ok(difficulty.assess(report.stepFacts).weightedSteps>0,`种子 ${seed}`);
  }
  assert.ok(certified>=3,`16 个种子中只有 ${certified} 局通过认证`);
});

test('核心库：库中核心逐个复核为最小的加权线性核心，核心块按对称归一去重', () => {
  const {judge,canonical}=require('../../scripts/cores/judge.cjs');
  const blocks=require('../../engine/cores/blocks'), library=require('../../engine/cores/library')(blocks);
  const weighted=blocks.filter(b=>b.layer==='weighted').flatMap(b=>b.cores);
  assert.ok(library.count('weighted')>=300);
  assert.equal(new Set(weighted.map(canonical)).size,weighted.length);
  // 抽查 30 个：层次为加权线性，删去任一条线索都不再是。
  for(let i=0;i<weighted.length;i+=Math.ceil(weighted.length/30)) assert.deepEqual(
    (({layer,minimal})=>({layer,minimal}))(judge(weighted[i])),{layer:1,minimal:true},weighted[i]);
  // 同一核心旋转后归一结果相同；格式不符的核心不进库。
  const rotated=t=>{const rows=t.split('/'), w=Math.max(...rows.map(r=>r.length));
    return [...Array(w)].map((_,x)=>rows.map(r=>r[x]??' ').reverse().join('').replace(/\s+$/,'')).join('/');};
  assert.equal(canonical(rotated(weighted[0])),canonical(weighted[0]));
  assert.equal(require('../../engine/cores/library')([{layer:'weighted',name:'x',cores:['abc','  ']}]).count('weighted'),0);
  // 标有 canonical 的块须真是归一文本，否则库按原文去重会漏掉同一核心的其他朝向。
  for(const b of blocks.filter(b=>b.canonical)) assert.ok(b.cores.every(t=>canonical(t)===t),b.name);
});

test('核心入库筛选：模拟实战中加权推导常出现的核心保留，±1 一路推完的去掉', () => {
  const {playShare}=require('../../scripts/cores/judge.cjs');
  // 穷举得到的 6 线索核心：核心外随机布雷时总出现加权推导。
  assert.ok(playShare('   ***/*.*.0*./*000*0./*.0*.../ ***')>=0.25);
  // 游走得到的 8 线索核心：单轮判定为加权线性，但翻开 ±1 推出的格后其余格也能用 ±1 推完。
  assert.equal(playShare('   ****/   *00*/*..*0../*000.0./***.*../ *0*/ ***'),0);
});

test('整数推导零件：放置互不相交，认证后最难一轮是整数推导', () => {
  const board=require('../../engine/board')(), model=require('../../engine/constraints')(board);
  const inference=require('../../engine/inference')(board,model,require('../../engine/shortest-proof')(model));
  const deps={...board,...model,...inference,...require('../../engine/clue-growth')(board),junctionTable:require('../../engine/junction-table')};
  for(const part of ['topology','growth','construct']) Object.assign(deps,require('../../engine/generation/'+part)(deps));
  const {spliceParts,catalog,candidates}=require('../../engine/generation/splice')(deps);
  // 每个候选零件都有整数推导层的封闭取值。
  for(const module of candidates(2)) assert.ok(catalog(module).sealed.some(s=>s.layer===2),JSON.stringify(module.owners));
  const p={w:12,h:12}, ns=board.adj(12,12);
  let certified=0;
  for(let seed=0;seed<16;seed++) {
    const spliced=spliceParts(p,ns,seed,{layer:2});
    assert.ok(spliced && spliced.parts.length>=1);
    assert.equal(new Set(spliced.givens).size,spliced.givens.length);
    let free=0, placed=0;
    for(const v of spliced.map) {if(v<0) free++; else if(v===1) placed++;}
    const mines=placed+Math.round(free*.2);
    const [layout]=deps.shapedCompletions(p,ns,mines,spliced,seed,1);
    const report=inference.verify(layout,{...p,mines},{certify:true});
    if(report.status!=='passed') continue;
    certified++;
    assert.equal(Math.max(...difficulty.assess(report.stepFacts).rounds.map(r=>r.layer)),2,`种子 ${seed}`);
  }
  assert.ok(certified>=4,`16 个种子中只有 ${certified} 局通过认证`);
});

test('核心分片：随机取一片，加载过的复用，加载失败时返回空并可重试；库按序号取用时才解析', async () => {
  const makeCoreShards=require('../../features/generation/core-shards');
  const loads=[];
  let fail=true;
  const shards=makeCoreShards({names:['a','b'],random:()=>.7,load:name=>{loads.push(name);
    return fail ? Promise.reject(new Error(name)) : Promise.resolve({layer:'weighted',name,cores:[]});}});
  assert.equal(shards.count(),2);
  assert.equal(await shards.pick(),undefined);
  fail=false;
  assert.equal((await shards.pick()).name,'b');
  assert.equal((await shards.pick()).name,'b');
  assert.deepEqual(loads,['b','b']);
  assert.equal(await makeCoreShards().pick(),undefined);
  // Node 端载入全部分片：每片线索数分布相近，与核心块不重复。
  const blocks=require('../../engine/cores/blocks'), parts=require('../../engine/cores/shards');
  assert.ok(parts.length>=2 && parts.every(b=>b.layer==='weighted' && b.canonical && b.cores.length>0));
  const sizes=parts.map(b=>b.cores.length);
  assert.ok(Math.max(...sizes)-Math.min(...sizes)<=1);
  const base=new Set(blocks.flatMap(b=>b.cores));
  assert.ok(parts.every(b=>b.cores.every(t=>!base.has(t))));
  const library=require('../../engine/cores/library')([...blocks,parts[0]]);
  const t=library.template('weighted',0);
  assert.ok(Array.isArray(t) && t.some(([,,c])=>c==='0'));
  assert.equal(library.template('weighted',0),t);
  assert.equal(library.template('weighted',library.count('weighted')),undefined);
});
