'use strict';

// 棋盘缩放与触屏平移：滚轮、加减号键和双指捏合只改变格距，缩放中心下的格子保持在原处，
// 捏合时随两指中点平移。缩放倍数存放在棋盘的 --board-zoom 上，1 倍时移除。
// 棋盘区的触屏手势全部由脚本处理（touch-action: none）：部分浏览器不遵守 pan-x pan-y，
// 会把双指捏合当作整页缩放。单指拖动平移棋盘，到边后转为滚动页面，松手后带惯性。
function makeBoardZoom({board,scroller,document,canZoom,onPinchStart,canPanTouch,onPanStart}) {
  const minPitch=12, maxPitch=144, step=1.25;
  let pinch=null, pan=null, glide=0, job=null, wheelFactor=1, wheelKind=null, settleTimer;

  const value=()=>parseFloat(board.style.getPropertyValue('--board-zoom'))||1;
  // 用不受滚动影响的排版位置计算：浏览器原生平移进行中时读到的滚动位置可能滞后一帧，
  // 按增量修正会逐帧叠加，这里改为直接写入目标滚动位置。
  function geometry() {
    const cell=board.querySelector('[data-cell]');
    if(!cell || board.offsetParent!==scroller) return null;
    const view=scroller.getBoundingClientRect();
    return {left:board.offsetLeft+cell.offsetLeft,top:board.offsetTop+cell.offsetTop,
      pitch:cell.getBoundingClientRect().width+(parseFloat(getComputedStyle(board).columnGap)||0),
      originX:view.left+scroller.clientLeft,originY:view.top+scroller.clientTop};
  }
  // 以格距为单位记下屏幕点在棋盘上的位置，并换算出 1 倍时的格距。
  function anchor(x,y) {
    const g=geometry();
    return g && {u:(x-g.originX+scroller.scrollLeft-g.left)/g.pitch,v:(y-g.originY+scroller.scrollTop-g.top)/g.pitch,fit:g.pitch/value()};
  }
  // 缩小到棋盘刚好完整显示为止，格距不小于 minPitch；1 倍已能完整显示时不再缩小。
  // 可用空间按棋盘区（board-stage）计算，滚动区高度会随棋盘缩小而变矮，不能用它。
  function limits(fit) {
    const z=value(), style=getComputedStyle(scroller), stage=scroller.parentElement;
    const roomX=scroller.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
    const roomY=stage.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom);
    const fits=Math.min(roomX/(board.offsetWidth/z),roomY/(board.offsetHeight/z));
    return [Math.min(1,Math.max(.25,minPitch/fit,fits)),Math.max(1,Math.min(4,maxPitch/fit))];
  }
  // 缩放过程中标记棋盘，应用据此推迟覆盖层重画，停下后再按新尺寸画一次。
  function markZooming() {
    board.dataset.zooming='';
    clearTimeout(settleTimer);
    settleTimer=setTimeout(()=>{if(!pinch) delete board.dataset.zooming;},150);
  }
  function place(next,{u,v,fit},x,y) {
    const [low,high]=limits(fit);
    next=Math.min(high,Math.max(low,next));
    markZooming();
    if(Math.abs(next-1)<.01) next=1;
    if(next!==value()) {
      if(next===1) board.style.removeProperty('--board-zoom');
      else board.style.setProperty('--board-zoom',next.toFixed(4));
    }
    const g=geometry();
    if(!g) return;
    scroller.scrollTo(g.left+u*g.pitch-(x-g.originX),g.top+v*g.pitch-(y-g.originY));
  }
  function zoomAt(next,x,y) {
    const at=anchor(x,y);
    if(at) place(next,at,x,y);
  }
  // 连续的滚轮和捏合事件合并到下一帧，大棋盘每帧只重排一次。
  function schedule(run) {
    const idle=!job;
    job=run;
    if(idle) requestAnimationFrame(()=>{const run=job;job=null;run();});
  }
  // 棋盘可见部分的中心；聚焦的格子在可见范围内时以它为中心。
  function center() {
    const view=scroller.getBoundingClientRect();
    const left=Math.max(view.left,0), right=Math.min(view.right,innerWidth);
    const top=Math.max(view.top,0), bottom=Math.min(view.bottom,innerHeight);
    const focus=document.activeElement?.closest?.('[data-cell]');
    if(focus && board.contains(focus)) {
      const {x,y,width,height}=focus.getBoundingClientRect(), cx=x+width/2, cy=y+height/2;
      if(cx>=left && cx<=right && cy>=top && cy<=bottom) return [cx,cy];
    }
    return [(left+right)/2,(top+bottom)/2];
  }

  // 区分鼠标滚轮和触控板双指滑动：触控板带横向分量；Chromium 和 Safari 中触控板的
  // wheelDeltaY 恰为 deltaY 的 -3 倍；Firefox 没有 wheelDeltaY，鼠标多按行滚动，
  // 触控板按像素滚动且每次增量小。同一串连续事件沿用第一次的判断，不在一次滑动中切换。
  function wheelIsTrackpad(e) {
    if(wheelKind && e.timeStamp-wheelKind.time<250) {wheelKind.time=e.timeStamp;return wheelKind.trackpad;}
    const trackpad=e.deltaX!==0 || (e.wheelDeltaY ? e.wheelDeltaY===-3*e.deltaY :
      e.deltaMode===0 && (Math.abs(e.deltaY)<40 || !Number.isInteger(e.deltaY)));
    wheelKind={time:e.timeStamp,trackpad};
    return trackpad;
  }
  scroller.addEventListener('wheel',e=>{
    // 鼠标滚轮缩放；Shift+滚轮横向滚动；触控板双指滑动照常平移，双指捏合以 Ctrl+滚轮送达。
    if(e.shiftKey || !e.deltaY || !e.cancelable || !canZoom()) return;
    if(!e.ctrlKey && wheelIsTrackpad(e)) return;
    stopGlide();
    const {clientX:x,clientY:y}=e, at=anchor(x,y);
    if(!at) return;
    // 已到最大或最小倍数时，继续同向滚动交给浏览器滚动棋盘或页面。Ctrl+滚轮仍拦下，避免整页缩放。
    const [low,high]=limits(at.fit), zoom=value()*wheelFactor;
    if(!e.ctrlKey && (e.deltaY<0 ? zoom>=high-.001 : zoom<=low+.001)) return;
    e.preventDefault();
    const unit=e.deltaMode===1?16:e.deltaMode===2?scroller.clientHeight:1;
    wheelFactor*=Math.min(2,Math.max(.5,Math.exp(-e.deltaY*unit*(e.ctrlKey?.01:.002))));
    schedule(()=>{const factor=wheelFactor;wheelFactor=1;zoomAt(value()*factor,x,y);});
  },{passive:false});

  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !canZoom()) return;
    const target=e.target;
    if(target instanceof Element && (target.isContentEditable || target.closest('input,textarea,select,dialog'))) return;
    const factor=e.key==='+' || e.key==='=' ? step : e.key==='-' || e.key==='_' ? 1/step : 0;
    if(!factor) return;
    e.preventDefault();
    zoomAt(value()*factor,...center());
  });

  const spread=t=>Math.max(1,Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY));
  const middle=t=>[(t[0].clientX+t[1].clientX)/2,(t[0].clientY+t[1].clientY)/2];
  // 只计落在棋盘区内的手指：另一只手按着工具按钮时不算捏合。
  const onBoard=e=>[...e.touches].filter(t=>t.target instanceof Node && scroller.contains(t.target));
  // 平移先滚动棋盘区，余下的距离交给外层可滚动区域（全屏时是 main，平时是页面）。
  // 棋盘区设了 overscroll-behavior: contain（手机推导分屏）时不传给外层，与原生滚动一致。
  function outerScroller() {
    if(getComputedStyle(scroller).overscrollBehaviorY!=='auto') return null;
    for(let node=scroller.parentElement;node && node!==document.body;node=node.parentElement) {
      const {overflowY}=getComputedStyle(node);
      if(/auto|scroll/.test(overflowY) && node.scrollHeight>node.clientHeight) return node;
    }
    return document.scrollingElement;
  }
  function scrollByChained(dx,dy,outer) {
    const left=scroller.scrollLeft, top=scroller.scrollTop;
    scroller.scrollLeft=left+dx;
    scroller.scrollTop=top+dy;
    const restX=dx-(scroller.scrollLeft-left), restY=dy-(scroller.scrollTop-top);
    if(Math.abs(restX)<.5 && Math.abs(restY)<.5) return true;
    // 没有外层可滚时，棋盘区到边即停止，惯性滑行也随之结束。
    if(!outer) return scroller.scrollLeft!==left || scroller.scrollTop!==top;
    const before=[outer.scrollLeft,outer.scrollTop];
    outer.scrollLeft+=restX;
    outer.scrollTop+=restY;
    return Math.abs(restX)<.5 && Math.abs(restY)<.5 || outer.scrollLeft!==before[0] || outer.scrollTop!==before[1];
  }
  function stopGlide() {cancelAnimationFrame(glide);glide=0;}
  function startGlide(vx,vy,outer) {
    let last=performance.now();
    const frame=now=>{
      const dt=Math.min(32,now-last);
      last=now;
      const decay=Math.pow(.95,dt/16);
      vx*=decay;vy*=decay;
      if(Math.hypot(vx,vy)<.02 || !scrollByChained(vx*dt,vy*dt,outer)) {glide=0;return;}
      glide=requestAnimationFrame(frame);
    };
    glide=requestAnimationFrame(frame);
  }

  scroller.addEventListener('touchstart',e=>{
    stopGlide();
    const touches=onBoard(e);
    if(touches.length===1 && !pinch) {
      const [t]=touches;
      pan={id:t.identifier,target:t.target,x:t.clientX,y:t.clientY,moved:false,samples:[[e.timeStamp,t.clientX,t.clientY]]};
      return;
    }
    pan=null;
    // 多于两指时放弃捏合，并照常清除缩放标记，覆盖层随后按新尺寸重画。
    if(touches.length!==2) {if(touches.length>2 && pinch) {pinch=null;markZooming();}return;}
    if(!canZoom()) return;
    if(!anchor(...middle(touches))) return;
    pinch={zoom:value(),spread:spread(touches),last:middle(touches)};
    board.dataset.zooming='';
    onPinchStart();
    if(e.cancelable) e.preventDefault();
  },{passive:false});
  scroller.addEventListener('touchmove',e=>{
    const touches=onBoard(e);
    if(pan) {
      const t=touches.find(t=>t.identifier===pan.id);
      if(!t || touches.length!==1) return;
      if(!pan.moved) {
        if(Math.hypot(t.clientX-pan.x,t.clientY-pan.y)<6) return;
        if(!canPanTouch(pan.target,e.timeStamp)) {pan=null;return;}
        pan.moved=true;
        pan.outer=outerScroller();
        onPanStart();
      }
      const [, lastX, lastY]=pan.samples.at(-1);
      scrollByChained(lastX-t.clientX,lastY-t.clientY,pan.outer);
      pan.samples.push([e.timeStamp,t.clientX,t.clientY]);
      while(pan.samples.length>2 && e.timeStamp-pan.samples[0][0]>80) pan.samples.shift();
      return;
    }
    if(!pinch || touches.length!==2) return;
    if(e.cancelable) e.preventDefault();
    const gesture=pinch, next=gesture.zoom*spread(touches)/gesture.spread, [x,y]=middle(touches);
    // 每帧取上一帧中点下的内容点，放到新中点下；滚动位置被边界截断时误差不会累积。
    // 抬起手指后仍执行最后一帧，松手时的倍数与位置不丢失。
    schedule(()=>{
      const at=anchor(...gesture.last);
      if(!at) return;
      place(next,at,x,y);
      gesture.last=[x,y];
    });
  },{passive:false});
  const release=e=>{
    const touches=onBoard(e);
    if(pan && !touches.some(t=>t.identifier===pan.id)) {
      const {moved,samples,outer}=pan;
      pan=null;
      const [t0,x0,y0]=samples[0], [t1,x1,y1]=samples.at(-1);
      // 抬手前最后一段时间仍在移动时才继续滑行。
      if(moved && e.type==='touchend' && t1>t0 && e.timeStamp-t1<60) startGlide((x0-x1)/(t1-t0),(y0-y1)/(t1-t0),outer);
    }
    if(touches.length<2 && pinch) {pinch=null;markZooming();}
  };
  scroller.addEventListener('touchend',release);
  scroller.addEventListener('touchcancel',release);
  scroller.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse') stopGlide();});

  return {get value() {return value();},get pinching() {return !!pinch;},get panning() {return !!pan?.moved;}};
}

if(typeof module!=='undefined') module.exports=makeBoardZoom;
