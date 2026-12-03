const test=require('node:test');
const assert=require('node:assert/strict');
const difficulty=require('../../engine/difficulty')();
const engine=require('../../engine/index');

test('轮代价取本轮最贵一步，简单轮不计入难度', () => {
  const facts=[{round:0,clues:2},{round:0,clues:3,sets:2},{round:1,clues:4,layer:1},{round:2,clues:1},{round:3,clues:3,total:true}];
  const a=difficulty.assess(facts);
  assert.deepEqual(a.rounds.map(r=>r.cost),[4,5,1,4]);
  assert.deepEqual(a.excess,[2,3,0,2]);
  assert.equal(a.hardRounds,3);
  assert.equal(a.D1,7);
  assert.equal(a.Dmax,3);
  // q 增大时 D_q 不增，介于 D_∞ 与 D_1 之间。
  let last=Infinity;
  for(const q of [1,1.5,2,3,5,10,40]) {
    const d=a.at(q);
    assert.ok(d<=last+1e-12 && d>=a.Dmax-1e-12 && d<=a.D1+1e-12);
    last=d;
  }
  assert.equal(difficulty.assess([{round:0,clues:2},{round:1,clues:1}]).at(3),0);
});

test('困难档的 q 落在 [1,q*]，中点附近最可能，两端最不可能', () => {
  const draw=(r=>()=>r(1<<30)/(1<<30))(engine.random?.(7)??require('../../engine/board')().random(7));
  const bins=new Array(10).fill(0), n=20000;
  for(let i=0;i<n;i++) {
    const q=difficulty.sampleQ(draw);
    assert.ok(q>=1 && q<=difficulty.qStar);
    bins[Math.min(9,Math.floor((q-1)/(difficulty.qStar-1)*10))]++;
  }
  // Beta(2,2) 在第 i 个十分位的概率为 F((i+1)/10)-F(i/10)，F(x)=3x²-2x³。
  const F=x=>3*x*x-2*x**3;
  bins.forEach((count,i)=>assert.ok(Math.abs(count/n-(F((i+1)/10)-F(i/10)))<.012,`第 ${i} 档 ${count}`));
  assert.ok(bins[4]>bins[0]*4 && bins[5]>bins[9]*4);
  assert.equal(engine.hardExponent(5),engine.hardExponent(5));
});

test('三档的汇总指数：普通为 1，极难为无穷，困难取抽到的 q', () => {
  assert.equal(difficulty.levelExponent({level:'normal'}),1);
  assert.equal(difficulty.levelExponent({level:'extreme'}),Infinity);
  assert.equal(difficulty.levelExponent({level:'hard',q:2.4}),2.4);
  assert.equal(difficulty.levelExponent({level:'hard'}),(1+difficulty.qStar)/2);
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
