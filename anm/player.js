'use strict';

// 动画页播放器：后台线程不断预备下一局，前台每 0.8 秒播放一步自动求解，通关后放胜利特效并直接换下一局。
// 只显示棋盘，可用 iframe 嵌入其他网页。
function startAnimation({root,openWorker,workerCode,stepMs=800,celebrateMs=1300,fadeMs=280,buffer=2}) {
  const ready=[], waiting=[];
  let pending=0, first=true, cells=[];
  const worker=openWorker(workerCode);

  worker.onmessage=({data})=>{
    pending--;
    if(data) ready.push(data);
    fill();
    while(waiting.length && ready.length) waiting.shift()(ready.shift());
  };
  worker.onerror=()=>{pending=Math.max(0,pending-1);setTimeout(fill,1000);};

  // 首局尽快出现，之后的局面在播放期间生成，按本档目标多搜一会儿。
  function fill() {
    while(ready.length+pending<buffer) {
      pending++;
      worker.postMessage({settle:first?300:1200});
      first=false;
    }
  }
  const nextGame=()=>ready.length ? Promise.resolve(ready.shift()) : new Promise(resolve=>waiting.push(resolve));
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

  const flag='<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4c4-3 8 3 14 0v10c-6 3-10-3-14 0"/></svg>';
  function open(i,n) {
    const cell=cells[i];
    cell.className=`cell open${n?` n${n}`:''}`;
    cell.textContent=n||'';
  }
  function setFlag(i) {
    cells[i].className='cell covered flagged';
    cells[i].innerHTML=flag;
  }

  function mount(game) {
    const {w,h,visible}=game;
    root.style.setProperty('--n',String(Math.max(w,h)));
    root.style.setProperty('--cols',String(w));
    root.dataset.level=game.level;
    root.setAttribute('aria-label',`${w} × ${h} 无猜扫雷自动求解，${game.mines} 雷`);
    cells=Array.from({length:w*h},()=>{
      const cell=document.createElement('span');
      cell.className='cell covered';
      return cell;
    });
    const cx=(w-1)/2, cy=(h-1)/2;
    for(const [i,cell] of cells.entries()) {
      const x=i%w, y=Math.floor(i/w);
      cell.style.setProperty('--d',String(Math.hypot(x-cx,y-cy)));
      if(visible[i]>=0) open(i,visible[i]);
    }
    root.classList.remove('won');
    root.replaceChildren(...cells);
  }

  async function play(game) {
    mount(game);
    root.classList.remove('leaving');
    await wait(stepMs);
    for(const step of game.steps) {
      for(const i of step.flags) setFlag(i);
      for(const [i,n] of step.opened) open(i,n);
      await wait(stepMs);
    }
    // 通关时补上推导中未单独插旗的雷，与游戏通关的显示一致。
    for(const [i,bomb] of game.bombs.entries()) if(bomb && !cells[i].classList.contains('flagged')) setFlag(i);
    root.classList.add('won');
    await wait(celebrateMs);
    root.classList.add('leaving');
    await wait(fadeMs);
  }

  (async()=>{
    root.classList.add('loading');
    fill();
    let game=await nextGame();
    root.classList.remove('loading');
    for(;;) {
      const upcoming=nextGame();
      await play(game);
      game=await upcoming;
    }
  })();
}

if(typeof module!=='undefined') module.exports=startAnimation;
