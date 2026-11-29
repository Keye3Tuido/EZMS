'use strict';

function makeGenerationView({$,fields}) {
  function saySearch(text,tone='',shortfall='') {
    const status=$('status'), summary=$('candidateShortfall');
    $('searchCard').hidden=!text;
    status.textContent=text;
    status.dataset.tone=tone;
    if(summary.textContent!==shortfall) summary.textContent=shortfall;
    summary.hidden=!shortfall;
  }

  function showSearchControls(searching,candidate) {
    const cancel=$('cancel');
    cancel.classList.toggle('is-inactive',!searching);
    cancel.setAttribute('aria-hidden',String(!searching));
    cancel.disabled=!searching;
    const useCandidate=$('useCandidate');
    useCandidate.disabled=!candidate;
    useCandidate.textContent=searching?'停止并采用候选':'采用候选';
  }

  function controls({searching,busy,auto,candidate}) {
    for(const id of fields) $(id).disabled=searching;
    $('generate').disabled=searching || busy && !auto;
    showSearchControls(searching,candidate);
  }
  function showMode(editing) { $('settings').hidden=editing; }

  return {saySearch,showSearchControls,controls,showMode};
}

if(typeof module!=='undefined') module.exports=makeGenerationView;
