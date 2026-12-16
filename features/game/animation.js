'use strict';

// 动画模式（/anm）：页面只显示棋盘，循环「随机抽档位和尺寸 → 生成 → 开局 → 自动求解 → 通关效果」。
// 生成、开局和自动求解都走游戏本身的流程；本局播放时，另一组生成线程按新抽的档位和尺寸准备下一局。
function makeAnimationMode({makePool,poolOptions,coreShards,random=Math.random,positionGame,verificationSummary,mount,
  getGame,isAuto,solve,board,settle=1200,firstSettle=300,celebrate=1400}) {
  const levels=['normal','network','weighted','integer','dense'];
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let prepared, waiting, current=0, first=true;

  // 每局重新抽一档难度和 6×6～10×10 的正方形尺寸。
  function pick() {
    const n=6+Math.floor(random()*5);
    return {w:n,h:n,level:levels[Math.floor(random()*levels.length)%levels.length]};
  }

  function deliver(candidate) {
    if(waiting) {const resolve=waiting;waiting=undefined;resolve(candidate);}
    else prepared=candidate;
  }

  // 与游戏的生成相同：线程给出通过无猜认证的候选后，再搜片刻，取最接近本档目标的一局。
  async function prepare() {
    const p=pick(), delay=first?firstSettle:settle;
    first=false;
    const block=p.level==='weighted' && coreShards?.count() ? await coreShards.pick() : undefined;
    const shard=block?`coreBlocks.push(${JSON.stringify(block)});\n`:'';
    let timer, delivered=false;
    const pool=makePool({...poolOptions,openWorker:code=>poolOptions.openWorker(shard+code),
      onChange(){},onStart(){},onProgress(){},
      onCandidate() {timer??=setTimeout(()=>finish(pool.candidate),delay);},
      onResult:(result,resultP)=>finish({...result,p:resultP}),
      onFailure:(_kind,_detail,candidate)=>candidate ? finish(candidate) : setTimeout(prepare,1000)});
    function finish(candidate) {
      if(delivered) return;
      delivered=true;
      clearTimeout(timer);
      pool.stop(true);
      deliver(candidate);
    }
    pool.start(p);
  }

  function nextCandidate() {
    if(!prepared) return new Promise(resolve=>{waiting=resolve;});
    const candidate=prepared;
    prepared=undefined;
    return Promise.resolve(candidate);
  }

  async function show() {
    const game=++current;
    const candidate=await nextCandidate();
    if(game!==current) return;
    void prepare();
    board.classList.remove('celebrating');
    const position=positionGame({board:candidate.board},candidate.p);
    position.openingVerification=verificationSummary(candidate.report);
    mount(position);
    // 棋局可以操作时启动游戏的自动求解；求解停下而未通关时换下一局。
    for(let tries=0;tries<40 && !isAuto();tries++) {
      const running=solve();
      if(isAuto()) {await running;break;}
      await wait(100);
    }
    if(game===current && getGame()===position && position.state!=='won') void show();
  }

  // 游戏判定通关时立刻调用：播放通关效果，播完直接换下一局。
  function finished() {
    const game=current, g=getGame();
    const cx=(g.board.w-1)/2, cy=(g.board.h-1)/2;
    for(const cell of board.querySelectorAll('[data-cell]')) {
      const i=Number(cell.dataset.cell);
      cell.style.setProperty('--d',String(Math.hypot(i%g.board.w-cx,Math.floor(i/g.board.w)-cy)));
    }
    board.classList.add('celebrating');
    setTimeout(()=>{if(game===current) void show();},celebrate);
  }

  function start() {
    void prepare();
    void show();
  }

  return {start,finished,pick,levels};
}

if(typeof module!=='undefined') module.exports=makeAnimationMode;
