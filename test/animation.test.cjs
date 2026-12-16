const assert=require('node:assert/strict');
const test=require('node:test');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const engine=require('../engine');
const makeAnimationSequence=require('../anm/sequence.js');

const root=join(__dirname,'..');
const engineScripts=(file,prefix)=>[...readFileSync(join(root,file),'utf8').matchAll(/<script defer src="([^"?]+)\?v=([^"]+)"/g)]
  .filter(([,src])=>src.startsWith(prefix+'engine/')).map(([,src,version])=>`${src.slice(prefix.length)}?v=${version}`);

test('动画页加载与游戏页相同的引擎脚本和版本',()=>{
  const game=engineScripts('index.html','');
  assert.ok(game.length>20);
  assert.deepEqual(engineScripts('anm/index.html','../'),game);
});

test('动画序列随机抽取五档难度和 6～10 的正方形尺寸',()=>{
  let k=0;
  const sequence=makeAnimationSequence(engine,{random:()=>(k++*.618034)%1});
  const picks=Array.from({length:40},()=>sequence.pick());
  assert.deepEqual(new Set(picks.map(p=>p.level)),new Set(['normal','network','weighted','integer','dense']));
  assert.deepEqual(new Set(picks.map(p=>p.w)),new Set([6,7,8,9,10]));
  for(const {w,h} of picks) assert.equal(w,h);
});

test('动画序列的每一步只按公开线索推进，结束时恰好通关',()=>{
  const sequence=makeAnimationSequence(engine);
  for(const level of ['normal','network']) {
    const p={w:7,h:7,level};
    const board=sequence.generate(p,0,8000);
    assert.ok(board,`${level} 未生成棋局`);
    const steps=sequence.solve(board,{...p,mines:board.mines});
    assert.ok(steps?.length,`${level} 未能自动求解`);
    const visible=engine.opening(board), flags=new Set();
    for(const step of steps) {
      assert.ok(step.flags.length || step.opened.length);
      for(const i of step.flags) {assert.equal(board.bombs[i],true,'旗子插在了安全格');flags.add(i);}
      for(const [i,n] of step.opened) {
        assert.equal(board.bombs[i],false,'打开了雷');
        assert.equal(n,board.clues[i]);
        visible[i]=n;
      }
    }
    assert.equal(visible.filter(v=>v>=0).length,visible.length-board.mines);
  }
});
