// 表单、工具可用性和状态卡片。应用提供状态及需要触发的界面更新。
function makeControlsView({$,fields,icon}) {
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

  function controls({game,editing,auto,busy,searching,candidate,hasParkedGame,draftMinesValid,draftTotals,proofPending},
    {batchControls,updateSelectionAxes,selectionHistoryControls,updateSolveControl}) {
    const live = game?.state === 'playing', locked = searching || auto || busy;
    for (const id of fields) $(id).disabled = searching;
    $('generate').disabled = searching || busy && !auto;
    showSearchControls(searching,candidate);
    for (const id of ['gameMode','editMode','importPosition']) $(id).disabled = locked;
    $('exportPosition').disabled = locked || !game;
    $('playPosition').disabled = locked || !game || game.board.mines===game.visible.length || !!(game.numbers && !game.witness);
    $('draftProof').disabled = locked || game?.current?.status!=='deducible';
    if(editing && game?.numbers) showDraftMineTotals(draftTotals,draftMinesValid ? game.board.mines : undefined,locked);
    // 完整结果确认旧值不可用时，先选一个可行值。未算完的草稿仍可保存。
    $('exportPosition').disabled ||= !draftMinesValid && draftTotals?.status==='complete';
    $('expandPosition').disabled=locked;
    batchControls();
    for (const control of $('editorSettings').elements) control.disabled = locked;
    $('copyGamePosition').disabled = locked || !hasParkedGame;
    const checkingDraft=editing && game?.numbers && (!game.current || !draftMinesValid && game.witness!==null);
    for (const button of $('editTools').querySelectorAll('button')) {
      const waitsForDraft=checkingDraft && button.dataset.draft==='mine';
      button.disabled = waitsForDraft || locked && !(editing && button.matches('[data-draft], [data-edit]'));
    }
    $('restart').hidden = editing;
    $('gameTime').hidden = editing;
    $('board').setAttribute('aria-busy',String(busy));
    $('answers').disabled=locked || !live;
    for(const id of ['focus','hint']) $(id).disabled=searching || auto || !live || busy && !proofPending;
    $('reasonMenu').disabled = editing || !game || searching;
    $('selectionMenu').disabled = editing || !game || locked;
    updateSelectionAxes();
    selectionHistoryControls();
    $('markMenu').disabled = !game || searching || busy || auto || !editing && !live;
    $('restart').disabled = searching || busy && !auto || !game;
    updateSolveControl(live);
    $('reasonMenu').innerHTML=icon('hintIcon');
    $('reasonMenu').title='推理工具';
    $('reasonMenu').setAttribute('aria-label','推理工具');
    $('answers').setAttribute('aria-pressed',String(!!game?.answers));
    $('answers').querySelector('span').textContent = game?.answers ? '隐藏答案' : '展示答案';
  }

  function showMode(next,closeSelection) {
    $('gameMode').setAttribute('aria-pressed',String(!next));
    $('editMode').setAttribute('aria-pressed',String(next));
    $('settings').hidden=next;
    if(next) closeSelection();
    $('selectionMenu').hidden=next;
    $('reasonMenu').hidden=next;
    for(const id of ['editorSettings','editTools','draftProof','playPosition']) $(id).hidden=!next;
  }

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

  return {updateOperationCard,say,saySearch,showSearchControls,controls,showMode,showDraft};
}

if(typeof module!=='undefined') module.exports=makeControlsView;
