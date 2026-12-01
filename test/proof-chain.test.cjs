const assert=require('node:assert/strict');
const test=require('node:test');
const {buildProofChain}=require('../features/proof/chain');

const rows=[
  {vs:[0,1,2,3],rhs:3},
  {vs:[2,3,4,5],rhs:2},
  {vs:[4,5,6,7],rhs:3},
];
const conclusions=[{cell:0,cells:[0,1],value:1},{cell:6,cells:[6,7],value:1}];

function dependencies(fact) {
  if(fact.kind==='settled') return [fact,...dependencies(fact.lower),...dependencies(fact.upper)];
  return [fact,...(fact.terms??[]).flatMap(({from})=>dependencies(from))];
}

test('两端线索约束两个交集，经中间线索收紧后反推两端',()=>{
  const chains=buildProofChain(rows,conclusions);
  assert.equal(chains.length,2);
  for(const [index,chain] of chains.entries()) {
    assert.equal(chain.kind,'propagated');
    assert.deepEqual(chain.fact.cells,conclusions[index].cells);
    assert.equal(chain.fact.value,2);
    const path=dependencies(chain.fact);
    for(const cells of [[2,3],[4,5]]) {
      assert.ok(path.some(fact=>fact.kind==='bound' && String(fact.cells)===String(cells) && fact.value===1));
    }
    assert.deepEqual([...new Set(path.filter(fact=>fact.kind==='clue').map(fact=>fact.row))].sort(),[0,1,2]);
  }
});

test('界传播只用公开线索，区分无法收紧的结论',()=>{
  assert.deepEqual(buildProofChain(rows.slice(0,2),conclusions),[null,null]);
  const cyclic=[{vs:[1,2],rhs:1},{vs:[1,3],rhs:1},{vs:[0,2,3],rhs:2}];
  const [chain]=buildProofChain(cyclic,[{cell:0,cells:[0],value:0}]);
  assert.equal(chain.kind,'propagated');
  assert.equal(chain.fact.value,0);
  assert.deepEqual(chain.fact.cells,[0]);
  // 第三式减前两式，得到第 0 格的雷数是第 1 格的两倍。
  assert.ok(dependencies(chain.fact).some(fact=>fact.kind==='linear' && fact.cells[0]===1 &&
    fact.side==='high' && fact.value===0 && fact.rounded));
});

test('连续减法在共享区传递约束，并在上下界相遇时回代',()=>{
  const clues=rows.map((row,i)=>({...row,rhs:i===1?2:1,source:i+8}));
  const goals=conclusions.map(goal=>({...goal,value:0}));
  const chains=buildProofChain(clues,goals);
  const facts=chains.flatMap(chain=>dependencies(chain.fact));
  for(const [cells,shared] of [[[2,3],[0,1]],[[4,5],[1,2]]]) {
    const exact=facts.find(fact=>fact.kind==='settled' && String(fact.cells)===String(cells));
    assert.ok(exact);
    assert.equal(exact.value,1);
    assert.deepEqual(exact.shared,shared);
    assert.deepEqual([exact.lower.side,exact.upper.side],['low','high']);
  }
});

test('两组线索在共享区闭合相对关系后回代，不要求各区雷数已经确定',()=>{
  const a=[0,1], c=[2,3], x=[7,8], y=[9,10];
  const clues=[
    {vs:[...c,4,...x],rhs:1,source:11}, {vs:[...a,...x],rhs:1,source:12},
    {vs:[...c,5,...y],rhs:3,source:13}, {vs:[...a,6,...y],rhs:2,source:14},
  ];
  const traces=buildProofChain(clues,[{cell:4,cells:[4],value:0},{cell:5,cells:[5],value:1},{cell:6,cells:[6],value:0}]);
  for(const trace of traces) {
    assert.equal(trace.kind,'related');
    assert.equal(trace.equality.delta,0);
    assert.deepEqual([trace.equality.lower.minimum,trace.equality.upper.minimum],[0,0]);
    assert.deepEqual(new Set([trace.equality.lower.left.join(),trace.equality.upper.left.join()]),new Set([a.join(),c.join()]));
  }
  assert.equal(traces[0].remainder.rhs,0);
  assert.equal(traces[1].remainder.rhs,1);
  assert.equal(traces[2].remainder,traces[1].remainder);
});

test('等强的共享区下界保留各自的回代依据，不受线索排列影响',()=>{
  const clues=[
    {vs:[0,1,2,7,8],rhs:3,source:11},
    {vs:[1,2,4,8,10],rhs:4,source:12},
    {vs:[0,3,5,7,10],rhs:3,source:13},
    {vs:[0,4,5,10],rhs:2,source:14},
    {vs:[0,2,4,9],rhs:1,source:15},
  ];
  const target={cell:3,cells:[3],value:1};
  for(const order of [clues,clues.slice().reverse()]) {
    const [trace]=buildProofChain(order,[target]);
    assert.equal(trace.kind,'related');
    assert.ok(trace.remainder.positive.includes(target.cell));
    assert.equal(trace.remainder.rhs,trace.remainder.positive.length);
  }
});

test('三条线索共同覆盖的区域保留全部共享来源',()=>{
  const clues=[{vs:[0,1,2,3],rhs:1,source:7},{vs:[1,2,3,4,5],rhs:2,source:8},
    {vs:[3,4,5,6],rhs:1,source:9}];
  const [chain]=buildProofChain(clues,[{cell:3,cells:[3],value:0}]);
  assert.equal(chain.kind,'propagated');
  assert.equal(chain.fact.kind,'settled');
  assert.deepEqual(chain.fact.cells,[3]);
  assert.deepEqual(chain.fact.shared,[0,1,2]);
  assert.deepEqual([...new Set(dependencies(chain.fact).filter(fact=>fact.kind==='clue').map(fact=>fact.row))].sort(),[0,1,2]);
});

test('回代依赖保留共享域两侧的实际界',()=>{
  const [trace]=buildProofChain(rows,conclusions);
  const {fact}=trace;
  const shared=fact.terms.find(({from})=>from.kind==='settled').from;
  assert.deepEqual(shared.cells,[2,3]);
  assert.equal(shared.value,1);
  assert.equal(shared.lower.side,'low');
  assert.equal(shared.upper.side,'high');
  assert.deepEqual([...new Set(dependencies(shared.lower).filter(fact=>fact.kind==='clue').map(fact=>fact.row))],[0]);
  assert.deepEqual([...new Set(dependencies(shared.upper).filter(fact=>fact.kind==='clue').map(fact=>fact.row))].sort(),[0,1,2]);
});
