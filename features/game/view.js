'use strict';

function makeGameControls({$}) {
  function updateOperationCard() {
    $('operationCard').hidden=$('operationText').hidden && $('operationRound').hidden;
  }

  function say(text,tone='') {
    const status=$('operationText');
    status.textContent=text;
    status.dataset.tone=tone;
    status.hidden=!text;
    updateOperationCard();
  }

  function controls({game,editing,searching,busy,auto}) {
    $('restart').hidden=editing;
    $('gameTime').hidden=editing;
    $('restart').disabled=searching || busy && !auto || !game;
  }

  return {updateOperationCard,say,controls};
}

if(typeof module!=='undefined') module.exports=makeGameControls;
