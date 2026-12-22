'use strict';

function makeGenerationView({$,fields}) {
  function saySearch(text,tone='') {
    const status=$('status');
    $('searchCard').hidden=!text;
    status.textContent=text;
    status.dataset.tone=tone;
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
