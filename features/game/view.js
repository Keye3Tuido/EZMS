'use strict';

function makeGameControls({$}) {
  function updateOperationCard() {
    $('operationCard').hidden=$('operationText').hidden && $('operationRound').hidden;
  }

  function say(text,tone='',{reveal=false}={}) {
    const status=$('operationText');
    status.textContent=text;
    status.dataset.tone=tone;
    status.hidden=!text;
    updateOperationCard();
    if(reveal && text) status.scrollIntoView({block:'nearest'});
  }

  function controls({game,editing,searching,busy,auto}) {
    $('restart').hidden=editing;
    $('gameTime').hidden=editing;
    $('restart').disabled=searching || busy && !auto || !game;
  }

  return {updateOperationCard,say,controls};
}

if(typeof module!=='undefined') module.exports=makeGameControls;
