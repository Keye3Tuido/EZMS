'use strict';

// pure 模式的倒计时视图：棋盘中央叠一个环形进度加剩余秒数（styles/pure.css）。
// 根节点绝对定位盖在棋盘区上，显示与隐藏不占布局空间；减少动态效果时只显示数字。
// 计时只看截止时间，窗口旋转或排版切换不影响倒计时。
function makeCountdown({root}) {
  const number=root.querySelector('[data-countdown-number]');
  let running=0, run=0;

  function start(seconds,kind) {
    const id=++run, ms=Math.max(0,seconds*1000), deadline=performance.now()+ms;
    running++;
    root.dataset.kind=kind;
    root.style.setProperty('--countdown-duration',`${ms}ms`);
    // 重新挂上动画类，连续两次倒计时时环形进度从头开始。
    root.classList.remove('counting');
    root.hidden=false;
    void root.offsetWidth;
    root.classList.add('counting');
    const show=()=>{
      const text=String(Math.max(0,Math.ceil((deadline-performance.now())/1000)));
      if(number.textContent!==text) number.textContent=text;
    };
    show();
    const ticker=setInterval(show,100);
    return new Promise(resolve=>setTimeout(resolve,ms)).finally(()=>{
      clearInterval(ticker);
      running--;
      // 后一次倒计时已经开始时不收起它的界面。
      if(id===run) {
        root.hidden=true;
        root.classList.remove('counting');
      }
    });
  }

  return {run:start,get active() {return running>0;}};
}

if(typeof module!=='undefined') module.exports=makeCountdown;
