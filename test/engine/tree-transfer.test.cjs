// 合并树传递与沿边界传递的格子分类逐格一致，并遵守节点预算。
const test=require('node:test');
const assert=require('node:assert/strict');
const {wideFixture}=require('./helpers.cjs');
const board=require('../../engine/board')();
const {constraints}=require('../../engine/constraints')(board);
const {transferCounts}=require('../../engine/constraints/transfer')({});
const {treeCounts}=require('../../engine/constraints/tree')();

function cases(count,size) {
  const list=[];
  for(let seed=1;list.length<count;seed++) {
    const w=size(seed).w, h=size(seed).h;
    const {board:b,visible}=wideFixture(w,h,seed,25,45);
    const context=constraints({w,h,mines:b.mines},visible,new Set(),b.ns);
    if(!context.invalid) list.push({visible,context,bombs:b.bombs});
  }
  return list;
}

test('合并树传递在随机小局面上与沿边界传递逐格一致，有无总雷数均相同',()=>{
  for(const {visible,context} of cases(300,seed=>({w:3+seed%4,h:3+(seed>>2)%3}))) {
    for(const rows of [context.rows,context.rows.filter(row=>row.source!==-1)]) {
      const ctx={...context,rows};
      const expected=transferCounts(visible,ctx,1e9,'cells'), actual=treeCounts(visible,ctx,1e9);
      assert.equal(actual.status,expected.status);
      assert.deepEqual(actual.state,expected.state);
    }
  }
});

test('合并树传递在宽边界局面上一致，已知雷图只省略计算不改结论',()=>{
  for(const {visible,context,bombs} of cases(12,()=>({w:14,h:14}))) {
    const expected=transferCounts(visible,context,1e9,'cells');
    if(expected.status!=='complete') continue;
    assert.deepEqual(treeCounts(visible,context,1e9).state,expected.state);
    assert.deepEqual(treeCounts(visible,context,1e9,{layout:bombs}).state,expected.state);
  }
});

test('合并树传递超出预算时报告 budget，节点数不超过预算',()=>{
  const [{visible,context}]=cases(1,()=>({w:14,h:14}));
  const result=treeCounts(visible,context,50);
  assert.equal(result.status,'budget');
  assert.ok(result.nodes<=50);
});

test('矛盾的公开局面报告 invalid',()=>{
  const visible=[1,-1,-1,-1], ns=board.adj(2,2);
  const context=constraints({w:2,h:2,mines:2},visible,new Set(),ns);
  const local=context.local.map(row=>({...row,rhs:4}));
  assert.equal(treeCounts(visible,{...context,local,rows:[...local,...context.rows.filter(r=>r.source===-1)]},1e9).status,'invalid');
});
