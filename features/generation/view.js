'use strict';

function makeGenerationView({$,fields,timers=globalThis}) {
  // 开局成功的提示停留几秒后渐隐并隐藏，不一直遮挡棋盘；进度与错误提示保持显示。
  const linger=1000, fade=600;
  let pending;
  function cancelFade() {
    if(pending) timers.clearTimeout(pending);
    pending=undefined;
    $('searchCard').classList.remove('fading');
  }
  function saySearch(text,tone='') {
    const status=$('status'), card=$('searchCard');
    cancelFade();
    card.hidden=!text;
    status.textContent=text;
    status.dataset.tone=tone;
    if(!text || tone!=='success') return;
    pending=timers.setTimeout(()=>{
      card.classList.add('fading');
      pending=timers.setTimeout(()=>{pending=undefined;card.classList.remove('fading');card.hidden=true;},fade);
    },linger);
  }

  function showSearchControls(searching) {
    const cancel=$('cancel');
    cancel.classList.toggle('is-inactive',!searching);
    cancel.setAttribute('aria-hidden',String(!searching));
    cancel.disabled=!searching;
  }

  function controls({searching,busy,auto}) {
    for(const id of fields) $(id).disabled=searching;
    $('generate').disabled=searching || busy && !auto;
    showSearchControls(searching);
  }
  function showMode(editing) { $('settings').hidden=editing; }

  return {saySearch,showSearchControls,controls,showMode};
}

if(typeof module!=='undefined') module.exports=makeGenerationView;
