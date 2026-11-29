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
  // 该组需要奇偶性或分支证明，简单区间传播无法单独完成。
  const cyclic=[{vs:[1,2],rhs:1},{vs:[1,3],rhs:1},{vs:[0,2,3],rhs:2}];
  assert.deepEqual(buildProofChain(cyclic,[{cell:0,cells:[0],value:0}]),[null]);
});
