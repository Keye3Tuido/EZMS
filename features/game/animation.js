'use strict';

const makeAnimationPrefetch=typeof module==='undefined'?makeGamePrefetch:require('./prefetch');

// 动画模式（/anm）：页面只显示棋盘，循环「随机抽档位和尺寸（pick 由页面注入） → 生成 → 开局 → 自动求解 → 通关效果」。
// 生成、开局和自动求解都走游戏本身的流程；本局播放时，另一组生成线程按新抽的档位和尺寸准备下一局。
function makeAnimationMode({makePool,poolOptions,coreShards,pick,levels,positionGame,verificationSummary,mount,
  getGame,isAuto,solve,settle=1200,firstSettle=0,celebrate=1400,startDelay=1000}) {
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let current=0;
  const prefetch=makeAnimationPrefetch({makePool,poolOptions,coreShards,pick,settle,firstSettle});

  async function show() {
    const game=++current;
    const candidate=await prefetch.next();
    if(game!==current) return;
    prefetch.prepare();
    const position=positionGame({board:candidate.board},candidate.p);
    position.openingVerification=verificationSummary(candidate.report);
    mount(position);
    // 每局开局后先停一秒，让观看者看清开局，再启动游戏的自动求解；求解停下而未通关时换下一局。
    await wait(startDelay);
    if(game!==current) return;
    for(let tries=0;tries<40 && !isAuto();tries++) {
      const running=solve();
      if(isAuto()) {await running;break;}
      await wait(100);
    }
    if(game===current && getGame()===position && position.state!=='won') void show();
  }

  // 游戏判定通关并开始播放通关效果后调用：效果播完直接换下一局。
  function finished() {
    const game=current;
    setTimeout(()=>{if(game===current) void show();},celebrate);
  }

  function start() {
    prefetch.prepare();
    void show();
  }

  return {start,finished,pick,levels};
}

if(typeof module!=='undefined') module.exports=makeAnimationMode;
