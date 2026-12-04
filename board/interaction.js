'use strict';

function bindBoardInteraction({$,getGame,allowFlagKey,isAuto,gameRequests,input,ready,selection,viewport,element,icon,feedback,dismissSearchResult,activateCell,play,clearHint,recordManual,boardView}) {
  const board = $('board'), scroller=board.parentElement;
  const touchFlagHold=320;
  const canPan=()=>scroller.scrollWidth>scroller.clientWidth || scroller.scrollHeight>scroller.clientHeight;
  const syncPan=new ResizeObserver(()=>board.classList.toggle('pannable',canPan()));
  syncPan.observe(scroller);
  syncPan.observe(board);
  let flagDrag, inkDrag, panDrag, skipDragClick=false;
  // 第二根手指落下时放弃单指的拖旗和画笔，改为捏合缩放。
  // 单指拖动平移：画笔落在格子上、已在拖旗、或长按已到时不平移；长按未到时放弃待定的拖旗。
  const zoom=makeBoardZoom({board,scroller,document,canZoom:()=>!!getGame(),onPinchStart:()=>{
    if(inkDrag) {inkDrag=null;input.cancelStroke();}
    clearFlagDrag();
    skipDragClick=true;
  },canPanTouch:(target,time)=>{
    if(inkDrag || input.writing && target.closest?.('[data-cell]')) return false;
    return !flagDrag || !flagDrag.ghost && !!flagDrag.holdUntil && time<flagDrag.holdUntil;
  },onPanStart:()=>{
    clearFlagDrag();
    skipDragClick=true;
  }});
  document.addEventListener('click',event=>{
    if(!event.detail || !skipDragClick || !board.contains(event.target)) return;
    skipDragClick=false;
    event.preventDefault();
    event.stopPropagation();
  },true);
  scroller.addEventListener('wheel',e=>{
    if(!e.shiftKey || e.ctrlKey || e.deltaX || !e.deltaY || !e.cancelable ||
      scroller.scrollWidth<=scroller.clientWidth) return;
    const unit=e.deltaMode===1?16:e.deltaMode===2?scroller.clientWidth:1;
    e.preventDefault();
    scroller.scrollLeft+=e.deltaY*unit;
  },{passive:false});
  board.addEventListener('touchstart',e=>{
    if(input.writing && e.target.closest('[data-cell]')) e.preventDefault();
  },{passive:false});
  board.addEventListener('touchmove',e=>{
    // A quick swipe scrolls the board. A held touch on an open or flagged tile drags a flag.
    if(e.touches.length===1 && flagDrag?.holdUntil && e.timeStamp>=flagDrag.holdUntil) e.preventDefault();
  },{passive:false});
  function cellAt(x,y) {
    const cell=document.elementFromPoint(x,y)?.closest('[data-cell]');
    if(cell && board.contains(cell)) return Number(cell.dataset.cell);
  }
  function moveInk(e) {
    if(inkDrag?.id!==e.pointerId) return;
    const {x,y,spacing}=inkDrag, dx=e.clientX-x, dy=e.clientY-y;
    // Capture keeps the gesture active across gaps; sample the segment to avoid skipping cells.
    const count=Math.max(1,Math.ceil(Math.hypot(dx,dy)/spacing)), cells=[];
    for(let step=1;step<=count;step++) {
      const i=cellAt(x+dx*step/count,y+dy*step/count);
      if(i!==undefined) cells.push(i);
    }
    inkDrag.x=e.clientX;inkDrag.y=e.clientY;
    input.drawStroke(cells);
  }
  function stopInk(e,finish=false) {
    if(inkDrag?.id!==e.pointerId) return;
    if(finish) moveInk(e);
    inkDrag=null;input.endStroke();
  }
  function clearFlagDrag() {
    flagDrag?.sizeObserver?.disconnect();
    flagDrag?.ghost?.remove();
    flagDrag=null;
  }
  // 鼠标在没有其他拖动操作的位置按住拖动可平移放大后的棋盘，中键在任何位置都可平移。
  scroller.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='mouse' || !e.isPrimary || e.button>1 || inkDrag || flagDrag || !canPan()) return;
    if(e.button===0 && e.target.closest('.axis')) return;
    // 按在滚动条上时交给浏览器拖动滚动条。
    const view=scroller.getBoundingClientRect();
    if(e.clientX-view.left-scroller.clientLeft>=scroller.clientWidth || e.clientY-view.top-scroller.clientTop>=scroller.clientHeight) return;
    if(e.button===1) e.preventDefault();
    panDrag={id:e.pointerId,x:e.clientX,y:e.clientY,left:scroller.scrollLeft,top:scroller.scrollTop,moved:false};
  });
  // 中键按下时不启动浏览器的自动滚动。
  scroller.addEventListener('mousedown',e=>{if(e.button===1 && panDrag) e.preventDefault();});
  scroller.addEventListener('pointermove',e=>{
    if(panDrag?.id!==e.pointerId) return;
    const dx=e.clientX-panDrag.x, dy=e.clientY-panDrag.y;
    if(!panDrag.moved) {
      // 阈值高于手抖幅度，点格子时手略动也仍算点击。
      if(!e.buttons || Math.hypot(dx,dy)<10) return;
      panDrag.moved=true;
      skipDragClick=true;
      scroller.setPointerCapture(e.pointerId);
      scroller.classList.add('panning');
    }
    scroller.scrollLeft=panDrag.left-dx;
    scroller.scrollTop=panDrag.top-dy;
  });
  function stopPan(e) {
    if(panDrag?.id!==e.pointerId) return;
    panDrag=null;
    scroller.classList.remove('panning');
  }
  board.addEventListener('pointerdown',e=>{
    if(!e.isPrimary || e.button!==0) return;
    if(inkDrag || zoom.pinching) return;
    clearFlagDrag(); skipDragClick=false;
    const cell=e.target.closest('[data-cell]');
    if(!cell) return;
    const i=Number(cell.dataset.cell);
    if(selection.active) return;
    if(input.writing) {
      if(input.startStroke(i)) {
        dismissSearchResult();
        inkDrag={id:e.pointerId,x:e.clientX,y:e.clientY,spacing:Math.max(1,cell.offsetWidth/4)};
        skipDragClick=true;
        board.setPointerCapture(e.pointerId);
        cell.focus({preventScroll:true});
        if(getGame().visible[i]>=0) feedback.sound('click');
        input.drawStroke([i]);
      }
      return;
    }
    if(!ready() || gameRequests.busy || isAuto() || !$('markFlower').inert) return;
    const from=getGame().flags.has(i)?i:undefined;
    if(getGame().visible[i]<0 && from===undefined) return;
    const holdToDrag=e.pointerType==='touch' &&
      (canPan() || (from===undefined && viewport.classList.contains('mobile-proof-split')));
    const holdUntil=holdToDrag ? e.timeStamp+touchFlagHold : 0;
    flagDrag={id:e.pointerId,x:e.clientX,y:e.clientY,from,source:cell,game:getGame(),holdUntil};
  });
  board.addEventListener('pointermove',e=>{
    if(inkDrag?.id===e.pointerId) {moveInk(e);return;}
    const drag=flagDrag;
    if(drag?.id!==e.pointerId || drag.game!==getGame()) return;
    if(!drag.ghost) {
      if(!e.buttons || Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<8) return;
      if(e.timeStamp<drag.holdUntil) {flagDrag=null;return;}
      // 越过拖动阈值后再捕获指针，让直接点按仍落在原格子上。
      dismissSearchResult();
      board.setPointerCapture(e.pointerId);
      drag.ghost=element('span','drag-flag');
      drag.ghost.innerHTML=icon('flag');
      drag.ghost.setAttribute('aria-hidden','true');
      viewport.append(drag.ghost);
      const updateSize=()=>{
        const {width}=drag.source.getBoundingClientRect();
        const {style}=drag.ghost;
        // Scrollbar gutters can shift the preview origin away from the pointer's viewport origin.
        style.transform='none';
        const {left,top}=drag.ghost.getBoundingClientRect();
        style.removeProperty('transform');
        style.setProperty('--flag-origin-x',`${left}px`);
        style.setProperty('--flag-origin-y',`${top}px`);
        style.setProperty('--tile',`${width}px`);
      };
      updateSize();
      drag.sizeObserver=new ResizeObserver(updateSize);
      drag.sizeObserver.observe(drag.source,{box:'border-box'});
      // Exiting fullscreen can restore scrollbar gutters without resizing the source cell.
      drag.sizeObserver.observe(viewport,{box:'border-box'});
    }
    drag.ghost.style.setProperty('--pointer-x',`${e.clientX}px`);
    drag.ghost.style.setProperty('--pointer-y',`${e.clientY}px`);
  });
  function stopFlagDrag(e,drop=false) {
    const drag=flagDrag;
    if(drag?.id!==e.pointerId) return;
    clearFlagDrag();
    if(!drag.ghost) {
      // Releasing a held touch without dragging must not play the tile's tap action.
      if(drop && drag.holdUntil && e.timeStamp>=drag.holdUntil) skipDragClick=true;
      return;
    }
    skipDragClick=true;
    if(!drop || drag.game!==getGame() || !ready() || gameRequests.busy || isAuto() || input.writing) return;
    const i=cellAt(e.clientX,e.clientY);
    if(i===undefined || getGame().visible[i]>=0) {
      if(drag.from!==undefined) play(drag.from,true);
      else feedback.sound('click');
    } else if(!getGame().flags.has(i)) {
      clearHint(); getGame().focus=i;
      void recordManual(getGame(),[i],'mine',drag.from);
    } else feedback.sound('click');
  }
  document.addEventListener('pointerup',e=>{stopInk(e,true);stopFlagDrag(e,true);stopPan(e);});
  document.addEventListener('pointercancel',e=>{stopInk(e);stopFlagDrag(e);stopPan(e);});
  scroller.addEventListener('lostpointercapture',stopPan);
  board.addEventListener('lostpointercapture',e=>{if(e.target===board) {stopInk(e);stopFlagDrag(e);}});
  board.addEventListener('click',e=>{
    const b=e.target.closest('[data-cell]'); if(!b) return;
    dismissSearchResult();
    const i=Number(b.dataset.cell);
    if(selection.selectBoardCell(i)) return;
    if(input.stamp(i)) return;
    activateCell(i,e.shiftKey);
  });
  board.addEventListener('contextmenu',e=>{
    const b=e.target.closest('[data-cell]'); if (b) {
      e.preventDefault();
      if(inkDrag || flagDrag?.holdUntil) return;
      dismissSearchResult();
      const i=Number(b.dataset.cell);
      if(selection.selectBoardCell(i)) return;
      if(input.erase(i)) return;
      activateCell(i,true);
    }
  });
  board.addEventListener('keydown',e=>{
    const b=e.target.closest('[data-cell]'); if (!b || !getGame()) return;
    const i=Number(b.dataset.cell), w=getGame().board.w;
    let n=i;
    switch (e.key) {
      case 'ArrowLeft': if(i%w) n--; break;
      case 'ArrowRight': if(i%w<w-1) n++; break;
      case 'ArrowUp': if(i>=w) n-=w; break;
      case 'ArrowDown': if(i+w<boardView.buttons.length) n+=w; break;
      case 'f': case 'F':
        if(!allowFlagKey()) return;
        e.preventDefault();
        dismissSearchResult();
        if(selection.selectBoardCell(i)) return;
        if(!input.writing) activateCell(i,true);
        return;
      default: return;
    }
    e.preventDefault();
    if(n!==i) dismissSearchResult();
    getGame().focus=n; boardView.buttons[i].tabIndex=-1; boardView.buttons[n].tabIndex=0; boardView.buttons[n].focus();
  });
}

if(typeof module!=='undefined') module.exports=bindBoardInteraction;
