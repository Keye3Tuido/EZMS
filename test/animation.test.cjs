const assert=require('node:assert/strict');
const test=require('node:test');
const {setTimeout:wait}=require('node:timers/promises');
const makeAnimationMode=require('../features/game/animation.js');

// 假生成线程：立即给出一个候选；记录每次生成请求的档位和尺寸。
function harness() {
  const requests=[], mounted=[];
  let game, auto=false;
  const makePool=options=>{
    let candidate;
    return {
      start(p) {requests.push(p);candidate={board:{w:p.w,h:p.h},report:{},p};setTimeout(()=>options.onCandidate(),0);},
      stop(){}, get candidate(){return candidate;}
    };
  };
  let k=0;
  const levels=['normal','network','weighted','integer','dense'];
  const random=()=>(k++*.618034)%1;
  // 6～10 的正方形，档位随机；与页面注入的 pick 相同。
  const pick=()=>{const n=6+Math.floor(random()*5);return {w:n,h:n,level:levels[Math.floor(random()*levels.length)%levels.length]};};
  const mode=makeAnimationMode({makePool,poolOptions:{openWorker:code=>code},pick,levels,
    positionGame:({board})=>({board,state:'playing'}),verificationSummary:()=>null,
    mount:position=>{game=position;mounted.push(position);},getGame:()=>game,isAuto:()=>auto,
    solve:()=>{auto=true;return new Promise(()=>{});},settle:0,firstSettle:0,celebrate:20,startDelay:0});
  return {mode,requests,mounted,win:()=>{game.state='won';auto=false;mode.finished();}};
}

test('动画每局重新抽档位和 6～10 的正方形尺寸',()=>{
  const {mode}=harness();
  const picks=Array.from({length:40},()=>mode.pick());
  assert.deepEqual(new Set(picks.map(p=>p.level)),new Set(mode.levels));
  assert.deepEqual(new Set(picks.map(p=>p.w)),new Set([6,7,8,9,10]));
  for(const {w,h} of picks) assert.equal(w,h);
});

test('通关效果播完后换到按新档位生成的下一局',async()=>{
  const {mode,requests,mounted,win}=harness();
  mode.start();
  await wait(20);
  assert.equal(mounted.length,1);
  win();
  assert.equal(mounted.length,1,'效果播完前不应换局');
  await wait(60);
  assert.equal(mounted.length,2);
  assert.ok(requests.length>=3,'每局都应发起新的生成');
  assert.equal(mounted[1].board.w,requests[1].w);
});
