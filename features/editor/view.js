'use strict';

function makeEditorView({$}) {
  let shownDraftTotals;
  function showDraftMineTotals(result,selected,locked) {
    const select=$('draftMines');
    if(shownDraftTotals!==result || !select.options.length) {
      shownDraftTotals=result;
      const placeholder={complete:'请选择',invalid:'无可行值',budget:'尚未算出',error:'计算失败'}[result?.status]??'计算中…';
      const prompt=new Option(placeholder,'');
      prompt.disabled=true;
      const options=document.createDocumentFragment();
      options.append(prompt);
      for(const n of result?.values??[]) options.append(new Option(String(n),String(n)));
      select.replaceChildren(options);
      $('draftMineStatus').textContent=result?.status==='complete' ? `共 ${result.values.length} 个可行总雷数。` : placeholder;
    }
    select.value=selected===undefined?'':String(selected);
    select.disabled=locked || result?.status!=='complete';
  }

  function showDraft(position) {
    $('editWidth').value=position.board.w;
    $('editHeight').value=position.board.h;
    $('mineTools').hidden=position.numbers;
    $('numberTools').hidden=!position.numbers;
    for(const button of $('editTools').querySelectorAll('[data-draft]')) button.setAttribute('aria-pressed',String((button.dataset.draft==='numbers')===position.numbers));
  }

  function controls({game,editing,locked,hasParkedGame,draftMinesValid,draftTotals}) {
    $('playPosition').disabled=locked || !game || game.board.mines===game.visible.length || !!(game.numbers && !game.witness);
    $('draftProof').disabled=locked || game?.current?.status!=='deducible';
    if(editing && game?.numbers) showDraftMineTotals(draftTotals,draftMinesValid ? game.board.mines : undefined,locked);
    for(const control of $('editorSettings').elements) control.disabled=locked;
    $('copyGamePosition').disabled=locked || !hasParkedGame;
    const checkingDraft=editing && game?.numbers && (!game.current || !draftMinesValid && game.witness!==null);
    for(const button of $('editTools').querySelectorAll('button')) {
      const waitsForDraft=checkingDraft && button.dataset.draft==='mine';
      button.disabled=waitsForDraft || locked && !(editing && button.matches('[data-draft], [data-edit]'));
    }
  }
  function showMode(editing) {
    for(const id of ['editorSettings','editTools','draftProof','playPosition']) $(id).hidden=!editing;
  }

  return {showDraft,controls,showMode};
}

if(typeof module!=='undefined') module.exports=makeEditorView;
