// 群岛局面：线索分成互不相交的几片时，逐岛求出的首步最少线索与单片局面相同。
const test=require('node:test');
const assert=require('node:assert/strict');
const engine=require('../../engine/index');

function single() {
  const ns=engine.adj(12,12), visible=Array(144).fill(-1);
  for(let i=75;i<=81;i++) {
    for(const v of ns[i]) if(visible[v]<0) visible[v]=1;
    visible[i]=0;
  }
  return {p:{w:12,h:12,mines:29},visible};
}

function tiled() {
  const W=24, visible=Array(W*W).fill(-1), base=single();
  for(const [ox,oy] of [[0,0],[12,0],[0,12],[12,12]]) {
    for(let v=0;v<144;v++) if(base.visible[v]>=0) visible[(oy+Math.floor(v/12))*W+ox+v%12]=base.visible[v];
  }
  return {p:{w:W,h:W,mines:116},visible};
}

test('四片相同线索拼成的宽边界局面，逐岛证出与单片相同的首步最少线索',()=>{
  const one=single(), four=tiled();
  const a=engine.hint(one.p,one.visible,new Set(),new Set(),{opening:true});
  const b=engine.hint(four.p,four.visible,new Set(),new Set(),{opening:true});
  assert.ok(a.move?.openingMinimum);
  assert.ok(b.move?.openingMinimum);
  assert.equal(b.move.sources.length,a.move.sources.length);
  assert.ok(!b.move.sources.includes(-1));
  // 推导只用同一片的线索，并在全盘精确分类下钉死结论格。
  const judged=engine.classify(four.p,four.visible,{nodeBudget:1e7});
  for(const v of b.move.safe) assert.equal(judged.state[v],'safe');
  for(const v of b.move.mines) assert.equal(judged.state[v],'mine');
});
