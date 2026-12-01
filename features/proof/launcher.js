'use strict';

function bindProofLauncher({$,showReason,onReset}) {
  const reasonLauncher=$('reasonMenu');
  let reasonHold, suppressReasonClick=false;
  function stopReasonHold(e) {
    if(!reasonHold || (e && e.pointerId!==reasonHold.id)) return;
    clearTimeout(reasonHold.timer);
    reasonHold=undefined;
    reasonLauncher.classList.remove('holding');
  }
  reasonLauncher.onpointerdown=e=>{
    if(e.button!==0 || !e.isPrimary || reasonLauncher.disabled) return;
    suppressReasonClick=false;
    const timer=setTimeout(()=>{
      suppressReasonClick=true;
      stopReasonHold();
      if(reasonLauncher.disabled) return;
      onReset();
    },500);
    reasonHold={timer,id:e.pointerId,x:e.clientX,y:e.clientY};
    reasonLauncher.classList.add('holding');
    reasonLauncher.setPointerCapture(e.pointerId);
  };
  reasonLauncher.onpointermove=e=>{
    if(reasonHold?.id!==e.pointerId) return;
    const {left,right,top,bottom}=reasonLauncher.getBoundingClientRect();
    const outside=e.clientX<left || e.clientX>right || e.clientY<top || e.clientY>bottom;
    if(outside || Math.hypot(e.clientX-reasonHold.x,e.clientY-reasonHold.y)>9) {
      suppressReasonClick=true;
      stopReasonHold(e);
    }
  };
  reasonLauncher.onpointerup=reasonLauncher.onpointercancel=reasonLauncher.onlostpointercapture=stopReasonHold;
  reasonLauncher.oncontextmenu=e=>e.preventDefault();
  reasonLauncher.onclick=e=>{
    const blocked=e.detail!==0 && suppressReasonClick;
    suppressReasonClick=false;
    if(!blocked) showReason($('reasonFlower').inert,true);
  };
}
