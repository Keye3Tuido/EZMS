const test=require('node:test');
const assert=require('node:assert/strict');
const engine=require('../engine/index');
const seeds=require('../features/seed/codec')(engine.adj);
const makeEditor=require('../features/editor/model');
function setup(numbers=false) {
  const position=numbers?seeds.numbers(3,3,1):seeds.create(3,3);
  const g={...position,p:{w:3,h:3,mines:position.board.mines},flags:new Set(),focus:0};
  const editor=makeEditor({engine,seeds,gameModel:{noteEntries:()=>[[],[]]}});
  return {g,editor};
}
test('标雷编辑器可直接画问号，不触发零格连锁，数字工具可恢复线索',()=>{
  const {g,editor}=setup();
  assert.equal(editor.edit(g,4,'question').status,'changed');
  assert.ok(g.board.hidden.has(4));
  assert.deepEqual(g.board.opening,[4]);
  assert.equal(g.visible.filter(v=>v>=0).length,1);
  editor.edit(g,4,'mine');
  assert.ok(!g.board.hidden.has(4));
  assert.equal(g.visible[4],-1);
  assert.equal(editor.edit(g,4,'question').status,'blocked');
});
test('数字草稿问号不提供零约束，填数字或擦除会移除问号',()=>{
  const {g,editor}=setup(true);
  editor.edit(g,4,'number','?');
  assert.ok(g.board.hidden.has(4));
  const totals=engine.possibleMineTotals(g.p,g.visible);
  assert.equal(totals.status,'complete');
  assert.ok(totals.values.includes(8),'问号不应被当成0限制相邻雷数');
  editor.edit(g,4,'number',2);
  assert.ok(!g.board.hidden.has(4));
  assert.equal(g.visible[4],2);
  editor.edit(g,4,'number','?');editor.edit(g,4,'number',-1);
  assert.ok(!g.board.hidden.has(4));
});
test('调整尺寸按坐标搬运问号，新建空白不继承问号',()=>{
  for(const numbers of [false,true]) {
    const {g,editor}=setup(numbers);
    editor.edit(g,4,'question');
    const next=editor.resize(g,{w:4,h:4},false);
    assert.deepEqual([...next.board.hidden],[5]);
    assert.ok(next.visible[5]>=0);
    const blank=editor.resize(g,{w:4,h:4},true);
    assert.equal(blank.board.hidden?.size??0,0);
  }
});
