const assert=require('node:assert/strict');
const test=require('node:test');
const {setTimeout:wait}=require('node:timers/promises');
const makeAnimationMode=require('../features/game/animation.js');

// 假生成线程：立即给出一个候选；记录每次生成请求的档位和尺寸。
function harness() {
  const requests=[], mounted=[];
  let game, auto=false;
  const classes=new Set();
  const board={classList:{add:c=>classes.add(c),remove:c=>classes.delete(c)},querySelectorAll:()=>[]};
  const makePool=options=>{
    let candidate;
    return {
      start(p) {requests.push(p);candidate={board:{w:p.w,h:p.h},report:{},p};setTimeout(()=>options.onCandidate(),0);},
      stop(){}, get candidate(){return candidate;}
    };
  };
  let k=0;
  const mode=makeAnimationMode({makePool,poolOptions:{openWorker:code=>code},random:()=>(k++*.618034)%1,
    positionGame:({board})=>({board,state:'playing'}),verificationSummary:()=>null,
    mount:position=>{game=position;mounted.push(position);},getGame:()=>game,isAuto:()=>auto,
    solve:()=>{auto=true;return new Promise(()=>{});},board,settle:0,firstSettle:0,celebrate:20});
  return {mode,requests,mounted,classes,win:()=>{game.state='won';auto=false;mode.finished();}};
}

test('动画每局重新抽档位和 6～10 的正方形尺寸',()=>{
  const {mode}=harness();
  const picks=Array.from({length:40},()=>mode.pick());
  assert.deepEqual(new Set(picks.map(p=>p.level)),new Set(mode.levels));
  assert.deepEqual(new Set(picks.map(p=>p.w)),new Set([6,7,8,9,10]));
  for(const {w,h} of picks) assert.equal(w,h);
});

test('通关立刻播放效果，播完换到按新档位生成的下一局',async()=>{
  const {mode,requests,mounted,classes,win}=harness();
  mode.start();
  await wait(20);
  assert.equal(mounted.length,1);
  win();
  assert.ok(classes.has('celebrating'),'通关时没有立刻播放效果');
  await wait(60);
  assert.equal(mounted.length,2);
  assert.ok(!classes.has('celebrating'));
  assert.ok(requests.length>=3,'每局都应发起新的生成');
  assert.equal(mounted[1].board.w,requests[1].w);
});
