// 多片线索的宽边界局面：分量精确分类与整盘合并树分类逐格一致，计入与不计总雷数均相同。
const test=require('node:test');
const assert=require('node:assert/strict');
const board=require('../../engine/board')();
const model=require('../../engine/constraints')(board);
const {treeCounts}=require('../../engine/constraints/tree')();
const {transferCounts}=require('../../engine/constraints/transfer')({});
const {classifyComponents}=require('../../engine/constraints/components')({transferCounts,treeCounts});

function islands(seed) {
  const W=24, r=board.random(seed), ns=board.adj(W,W), bombs=Array(W*W).fill(false), visible=Array(W*W).fill(-1);
  for(let v=0;v<W*W;v++) {
    const x=v%W, y=Math.floor(v/W), inside=x%8<6 && y%8<6;
    bombs[v]=r(100)<(inside ? (seed%3?25:40) : 15);
  }
  const clues=ns.map(row=>row.filter(u=>bombs[u]).length);
  for(let v=0;v<W*W;v++) {
    const x=v%W, y=Math.floor(v/W);
    if(!bombs[v] && x%8>=1 && x%8<=4 && y%8>=1 && y%8<=4 && r(100)<45) visible[v]=clues[v];
  }
  return {W,ns,visible,mines:bombs.filter(Boolean).length};
}

test('多片线索局面的分量分类与整盘分类逐格一致',()=>{
  let checked=0;
  for(let seed=1;seed<=60;seed++) {
    const {W,ns,visible,mines}=islands(seed);
    for(const p of [{w:W,h:W,mines},{w:W,h:W}]) {
      const context=model.constraints(p,visible,new Set(),ns);
      if(context.invalid) continue;
      const split=classifyComponents(visible,context,1e7);
      const whole=treeCounts(visible,context,1e8);
      if(!split || whole.status!=='complete') continue;
      assert.equal(split.status,whole.status);
      assert.deepEqual(split.state,whole.state);
      checked++;
    }
  }
  assert.ok(checked>=60);
});

test('只有一片线索时不拆分',()=>{
  const ns=board.adj(5,5), visible=Array(25).fill(-1);
  visible[12]=1;
  const context=model.constraints({w:5,h:5,mines:3},visible,new Set(),ns);
  assert.equal(classifyComponents(visible,context,1e6),undefined);
});
