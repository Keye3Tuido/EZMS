const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,positionSeeds,search,wideFixture}=require('./helpers.cjs');

test('高峰值搜索采用通过认证的十五线索生长棋局', () => {
  const p={w:20,h:20,minAverage:1,minMultiPercent:0,minPeakClues:15};
  const generator=engine.generate(p,2);
  let accepted;
  for(let i=0;i<12 && !accepted?.board;i++) accepted=generator.next().value;
  const {board,report,route}=accepted;
  assert.ok(['grown-transfer','junction-transfer','cycle-transfer'].includes(route));
  assert.ok(engine.generationRanking(p).fits(report));
  assert.deepEqual(engine.verify(board,p,{certify:true}),report);
});


test('20×20 的十五线索混合图开局，去掉任何一条后都没有固定格', () => {
  const p={w:20,h:20,minAverage:1,minMultiPercent:0,minPeakClues:15};
  const bombs=[
    '00000000111000000000000000001010000000000000000010001100000000000000110100011000',
    '10000000101101001000111111100100101010001111111000000100000011111111101111011000',
    '11111000011111001000111110011111111010001111100111111100000011111110111111100000',
    '11111111111111100000111111111111111000001111111111111110000011111111111111100000',
    '11111111111111100000111111111111111000001111111111111110000011111111111111100000',
  ].join('').split('').map(v=>v==='1');
  const ns=engine.adj(p.w,p.h), opening=[29,50,72,74,89,95,111,128,132,134,168,175,186,195,227];
  const clues=ns.map(row=>row.filter(v=>bombs[v]).length);
  const board={w:p.w,h:p.h,ns,opening,bombs,clues,mines:bombs.filter(Boolean).length};
  const replay=engine.verify(board,p,{certify:true,trace:true});
  assert.equal(replay.status,'passed');
  assert.equal(replay.openingClues,15);
  assert.equal(replay.clues,15);
  const givens=new Set(board.opening);
  const degree=board.opening.map(v=>board.opening.filter(u=>u!==v &&
    board.ns[v].some(x=>!givens.has(x) && board.ns[u].includes(x))).length);
  assert.ok(degree.some(n=>n>=3));
  assert.ok(degree.reduce((sum,n)=>sum+n,0)>=2*givens.size);
  assert.equal(replay.trace[0].positionMinimum,true);
  for(const v of board.opening) {
    const view=engine.opening(board);
    view[v]=-1;
    const weakened=engine.transfer({...p,mines:board.mines},view,{knownSafe:new Set([v]),nodeBudget:Infinity});
    assert.equal(weakened.status,'complete');
    assert.ok(weakened.state.every(state=>state!=='safe' && state!=='mine'));
  }
});


test('20×20 同时达到峰值 15 与多线索步骤占比 10%', () => {
  const p={w:20,h:20,minPeakClues:15,minAverage:1.5,minMultiPercent:10};
  const result=search(p,7,12);
  assert.ok(result.board);
  assert.ok(engine.generationRanking(p).fits(result.report));
  assert.deepEqual(engine.verify(result.board,p,{certify:true}),result.report);
});


test('棋局引擎只公开逐点增长，不再提供线索块拼接', () => {
  assert.equal(typeof engine.growClues,'function');
  assert.equal('composeClues' in engine,false);
  assert.equal('composeClueSearch' in engine,false);
});


test('逐点增长的每个新点与已有线索相接，融合保留各接缝的相消关系', () => {
  const p={w:20,h:20}, ns=engine.adj(p.w,p.h);
  const shapes=new Set();
  let fusions=0, alternativeSourceCount=0;
  for(let seed=0;seed<12;seed++) {
    const steps=[];
    const shape=engine.growClues(p,ns,15,seed,0,{onStep:(point,direction,contacts)=>{
      steps.push({point,direction,contacts});
    }});
    assert.ok(shape);
    assert.equal(new Set(shape.givens).size,15);
    const grown=[];
    for(const [i,v] of shape.givens.entries()) {
      const contacts=grown.filter(u=>ns[v].filter(cell=>ns[u].includes(cell)).length>=2);
      if(i) {
        assert.ok(contacts.length);
        const step=steps[i-1];
        assert.equal(step.point+step.direction,v);
        assert.ok(contacts.includes(step.point));
        if(step.contacts.length>1 && step.contacts[0]!==step.point) alternativeSourceCount++;
      }
      if(contacts.length>1) fusions++;
      for(const u of contacts) assert.equal(shape.weights[shape.givens.indexOf(u)],-shape.weights[i]);
      grown.push(v);
    }
    shapes.add(shape.givens.join(','));
  }
  assert.equal(shapes.size,12);
  assert.ok(fusions>0);
  assert.ok(alternativeSourceCount>0);
});


test('共享线索从第二个线索起逐步选择来源和方向', () => {
  const p={w:20,h:20}, ns=engine.adj(p.w,p.h);
  for(const sharedCount of [3,4]) {
    const firstDirections=new Set(), laterSources=new Set();
    for(let seed=0;seed<16;seed++) {
      const steps=[];
      const shape=engine.growClues(p,ns,sharedCount,seed,sharedCount,{start:210,onStep:(point,direction,contacts)=>{
        steps.push({point,direction,contacts});
      }});
      assert.ok(shape);
      assert.equal(steps.length,sharedCount-1);
      for(const [i,{point,direction,contacts}] of steps.entries()) {
        assert.equal(point+direction,shape.givens[i+1]);
        assert.ok(shape.givens.slice(0,i+1).includes(point));
        assert.ok(contacts.includes(point));
        assert.deepEqual(new Set(contacts),new Set(shape.givens.slice(0,i+1)));
      }
      firstDirections.add(steps[0].direction);
      laterSources.add(steps[1].point);
      const shared=ns[shape.givens[0]].filter(v=>shape.givens.every(u=>ns[u].includes(v)));
      assert.equal(shared.length,2);
      assert.equal(shape.weights.reduce((sum,weight)=>sum+weight,0),sharedCount===4?0:-1);
    }
    assert.ok(firstDirections.size>4,'第一步可以沿短边或长边生长');
    assert.ok(laterSources.size>1,'同一共享区有多个可选来源');
  }
});


test('逐点增长的第一格在整个棋盘上抽取', () => {
  const p={w:5,h:4}, ns=engine.adj(p.w,p.h);
  const origins=new Set(Array.from({length:256},(_,seed)=>engine.growClues(p,ns,1,seed,0).givens[0]));
  assert.deepEqual([...origins].sort((a,b)=>a-b),ns.map((_,v)=>v));
});


test('紧凑开局可从大棋盘的任意格逐点扩展', () => {
  const board=require('../../engine/board')();
  const {growDenseClues}=require('../../engine/clue-growth')(board);
  const p={w:50,h:50};
  const ns=board.adj(p.w,p.h);
  for(const start of [0,24,1249,1275,2499]) {
    const next=board.random(start);
    let draws=0;
    const {givens}=growDenseClues(p,18,n=>{
      if(draws++!==0) return next(n);
      assert.equal(n,ns.length);
      return start;
    });
    assert.equal(givens[0],start);
    const open=new Set(givens);
    assert.equal(open.size,18);
    const grown=new Set([start]);
    for(const v of givens.slice(1)) {
      assert.ok(ns[v].some(cell=>!open.has(cell) && ns[cell].some(u=>grown.has(u))));
      grown.add(v);
    }
  }
});


test('共享线索生长支持共同盖格周围的所有可构造数量', () => {
  const p={w:20,h:20}, ns=engine.adj(p.w,p.h);
  for(const sharedCount of [1,2,3,4,5,6,7,8]) {
    const shape=engine.growClues(p,ns,sharedCount,5,sharedCount,{start:210});
    assert.equal(shape?.givens.length,sharedCount);
    assert.equal(shape.givens[0],210);
    assert.ok(ns[210].some(v=>!shape.givens.includes(v) && shape.givens.every(u=>ns[u].includes(v))));
  }
  for(const sharedCount of [5,6,7,8]) {
    assert.equal(engine.growClues(p,ns,9,5,sharedCount,{start:210})?.givens.length,9);
  }
  for(const sharedCount of [-1,1.5,9,NaN]) assert.equal(engine.growClues(p,ns,9,5,sharedCount),undefined);
  const narrow={w:3,h:2}, neighbors=engine.adj(narrow.w,narrow.h);
  assert.equal(engine.growClues(narrow,neighbors,5,5,5,{start:0})?.givens.length,5);
  assert.equal(engine.growClues(narrow,neighbors,6,5,6,{start:0}),undefined);
});


test('随机生长的预算不会在第 72 个线索处耗尽', () => {
  const board=require('../../engine/board')();
  const generation=require('../../engine/generation')(board,{},{});
  const dimensions={w:40,h:40}, ns=board.adj(dimensions.w,dimensions.h);
  assert.equal(generation.growClues(dimensions,ns,73,7,0)?.givens.length,73);
});


test('可行的 7×7 数字草稿可在默认预算内生成完整雷图', () => {
  const {board:config,visible,flags}=positionSeeds.decode('!~!8S#2!!o###6$3$F$W%V%h%{');
  assert.equal(engine.inspect(config,visible,[],flags).status,'deducible');
  const {status,board}=engine.publicBoard(config,visible);
  assert.equal(status,'complete');
  assert.equal(board.bombs.filter(Boolean).length,16);
  for(const [v,value] of visible.entries()) if(value>=0) {
    assert.equal(board.bombs[v],false);
    assert.equal(board.clues[v],value);
  }
});


test('7×7 数字草稿的最少线索验证能给出第一步并完成首轮确认', () => {
  const {board:config,visible,flags}=positionSeeds.decode('!~!8S#2!!o###6$3$F$W%V%h%{');
  for(const opening of [true,false]) {
    const {status,move}=engine.hint(config,visible,[],flags,{opening});
    assert.equal(status,'move');
    assert.equal(move.sources.length,5);
    assert.equal(move.positionMinimum,true);
    const classified=engine.classify(config,visible,{nodeBudget:Infinity}).state;
    assert.deepEqual(move.safe,[3,17,21,23,25,27,31,45]);
    assert.ok(move.safe.every(v=>classified[v]==='safe') && move.mines.every(v=>classified[v]==='mine'));
  }
  const {board}=engine.publicBoard(config,visible);
  const report=engine.verify(board,config,{certify:true,trace:true});
  assert.ok(report.trace.some(step=>step.commit?.safe.length));
});


test('数字种子优先采用通过整局无猜验证的兼容雷图', () => {
  const {board:config,visible}=positionSeeds.decode('!~!8S#2!!o###6$3$F$W%V%h%{');
  const initial=engine.publicBoard(config,visible);
  assert.equal(engine.verify(initial.board,config,{certify:true}).status,'stuck');

  const {status,board,report}=engine.materialize(config,visible);
  assert.equal(status,'complete');
  assert.equal(report.status,'passed');
  assert.equal(report.opened,33);
  assert.equal(board.bombs.filter(Boolean).length,16);
  for(const [v,n] of visible.entries()) if(n>=0) {
    assert.equal(board.bombs[v],false);
    assert.equal(board.clues[v],n);
  }
  assert.equal(engine.verify(board,config,{certify:true}).status,'passed');
});


test('宽边界的另一种排序能在原预算内完成公开条件分类', () => {
  const {board,visible}=wideFixture(25,25,19,20,40);
  assert.equal(board.mines,125);
  for(const nodeBudget of [120000,150000]) {
    const report=engine.classify(board,visible,{nodeBudget});
    assert.equal(report.status,'complete');
    assert.ok(report.nodes<=nodeBudget);
    assert.equal(report.state.filter(state=>state==='safe').length,181);
    assert.equal(report.state.filter(state=>state==='mine').length,45);
  }
});


test('整轮分类超出预算时仍可使用技巧推导推进自动求解', () => {
  const board=require('../../engine/board')();
  const model=require('../../engine/constraints')(board);
  let firstClassification=true;
  const {playableHint}=require('../../engine/inference')(board,{
    ...model,
    classifyRows(...args) {
      if(firstClassification) {
        firstClassification=false;
        return {status:'budget'};
      }
      return model.classifyRows(...args);
    },
  });
  const result=playableHint({w:3,h:1,mines:1},[0,-1,-1],[],[],{exactRound:true});
  assert.equal(result.status,'move');
  assert.deepEqual(result.move.safe,[1]);
  assert.deepEqual(result.move.sources,[0]);
});


test('宽边界回合缩窄后恢复完整证明及整局难度统计', () => {
  const {board,visible}=wideFixture(20,20,5,18,48);
  const report=engine.verifyPlayable(board,board,{visible});
  assert.equal(report.status,'passed');
  assert.equal(report.opened,331);
  assert.equal(report.clues,6);
  assert.equal(report.averageClues,165/147);
  assert.equal(report.advancedDensity,2/147);
});


test('宽边界局面通过精确回退后仍可补齐余局线索统计', () => {
  const seed='!~!W$_%zO1Wkf)*]QbfZk.nQjTzM>dS7A%QXP[JA3sK_$Q&*,8izGWcNx3(Pe@9jUb.o@2OuE+-jy6_q.TEwjq+bh7UR$oP>=k/KzFg(';
  const {board,visible,flags}=positionSeeds.decode(seed);
  const options={visible,marks:flags,flags,opening:true};
  const report=engine.verifyPlayable(board,board,options);
  assert.equal(report.status,'passed');
  assert.equal(report.steps,137);
  assert.equal(report.averageClues,221/137);
  assert.equal(report.clues,66);
  assert.equal(report.advancedDensity,3/137);
  const playable=engine.verifyPlayable(board,board,{...options,measureDifficulty:false});
  assert.equal(playable.status,'passed');
  assert.equal(playable.averageClues,undefined);
});


test('宽边界可用单线索时保留局面和通关难度统计', () => {
  const w=20,h=20,ns=engine.adj(w,h),bombs=ns.map((_,i)=>i===0);
  const clues=ns.map(row=>row.filter(v=>bombs[v]).length);
  const visible=clues.map((n,i)=>(i%w+Math.floor(i/w))%2?n:-1);
  const opening=visible.flatMap((n,i)=>n>=0?[i]:[]);
  const board={w,h,ns,bombs,clues,opening,mines:1};
  assert.equal(engine.inspect(board,visible).clues,1);
  const report=engine.verifyPlayable(board,board,{visible});
  assert.equal(report.status,'passed');
  assert.equal(report.opened,399);
  assert.equal(report.clues,1);
  assert.equal(report.averageClues,1);
  assert.equal(report.advancedDensity,0);
});
