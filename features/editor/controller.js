'use strict';

function makeEditorController({$,element,icon,editorModel,gameModel,view,seeds,getGame,isEditing,isAuto,isProofVisible,generation,gameRequests,say,feedback,boardView,positionGame,copyPosition,readDimensions,mount,setMode,render,controls,clearHint,discardOpenedMarks,scheduleVerification,openWorker,totalsCode,closeProof,requestHint,prepareGame,waitForDraftCheck}) {
  let editTool='mine',digit=1,draftTotals,draftTotalsJob;
  function mountDraft(position) {
    editorModel.draft=position;
    view.showDraft(position);
    mount(position);
  }

  function switchMode(next) {
    if(isEditing()===next || generation.searching || gameRequests.busy || isAuto()) return;
    if(next) {
      let position=editorModel.draft;
      if(!position) try {
        const w=$('width').valueAsNumber, h=$('height').valueAsNumber;
        position=positionGame(getGame() ? copyPosition(getGame()) : seeds.dimensionsOk(w,h) ? seeds.create(w,h) :
          seeds.create(Number($('width').defaultValue),Number($('height').defaultValue)));
      } catch(error) {say(error instanceof RangeError?'浏览器无法分配此棋盘，请缩小尺寸。':error.message,'error');return;}
      editorModel.parkedGame=getGame();
      setMode(next); mountDraft(position);
    } else {setMode(next);mount(editorModel.parkedGame);}
    say('');
  }

  function resizeDraft(blank) {
    if(!isEditing() || gameRequests.busy) return;
    try { resizeDraftTo(readDimensions('editWidth','editHeight'),blank); }
    catch(error) {say(error instanceof RangeError?'浏览器无法分配此棋盘，请缩小尺寸。':error.message,'error');}
  }

  function resizeDraftTo(dimensions,blank) {
    mountDraft(positionGame(editorModel.resize(getGame(),dimensions,blank)));
    say(blank?'已新建空白局面。':'已调整棋盘尺寸。');
  }

  function activateCell(i,marking) {
    editCell(i,marking?'flag':getGame().numbers?'number':editTool);
  }

  function editCell(i,tool,value=digit) {
    if(!isEditing() || gameRequests.busy) return;
    const result=editorModel.edit(getGame(),i,tool,value);
    if(result.status==='unchanged') {feedback.sound('click');return;}
    if(result.status==='blocked') {feedback.sound('rejected');say('有雷的格子不能设为已开。','error');return;}
    feedback.sound(result.sound);
    if(result.status==='flag') {render();return;}
    if(isProofVisible()) clearHint();
    if(tool==='mine') boardView.showSize(getGame());
    if(tool==='number' || tool==='question') resetDraftTotals();
    discardOpenedMarks(getGame(),result.opened);
    scheduleVerification(); render(); say('');
  }

  function canUseDraftTotal() {
    return !isEditing() || !getGame()?.numbers || !!draftTotals?.values?.includes(getGame().board.mines);
  }

  function resetDraftTotals() {
    if(draftTotalsJob) {
      clearTimeout(draftTotalsJob.timer);
      draftTotalsJob.worker?.terminate();
      draftTotalsJob=null;
    }
    draftTotals=undefined;
  }

  function calculateDraftTotals(g) {
    if(draftTotalsJob) return;
    const job=draftTotalsJob={};
    function receive(result) {
      if(draftTotalsJob!==job || getGame()!==g) return;
      job.worker?.terminate();
      draftTotalsJob=null;
      draftTotals=result;
      const changedTotal=result.values?.length===1 && !canUseDraftTotal();
      if(changedTotal) editorModel.setMineCount(g,result.values[0]);
      scheduleVerification({keepMinimum:!changedTotal});
      render();
    }
    job.timer=setTimeout(()=>{
      try {
        const {w,h}=g.board;
        const task=job.worker=openWorker(totalsCode);
        task.onmessage=({data})=>receive(data);
        task.onerror=task.onmessageerror=()=>receive({status:'error'});
        task.postMessage({p:{w,h,hidden:g.board.hidden},visible:g.visible});
      } catch {receive({status:'error'});}
    },45);
  }

  $('gameMode').onclick=()=>switchMode(false);
  $('editMode').onclick=()=>switchMode(true);
  $('editorSettings').onsubmit=e=>{e.preventDefault();resizeDraft(false);};
  $('blankPosition').onclick=()=>resizeDraft(true);
  $('copyGamePosition').onclick=()=>{
    if(!editorModel.parkedGame) return;
    mountDraft(positionGame(copyPosition(editorModel.parkedGame)));
    say('已复制当前游戏局面。');
  };
  $('editTools').onclick=e=>{
    const mode=e.target.closest('[data-draft]')?.dataset.draft;
    if(mode) {
      if(gameRequests.busy || (mode==='numbers')===getGame().numbers) return;
      const {w,h,mines}=getGame().board;
      if(mode==='numbers') {
        const position=seeds.numbers(w,h,mines,getGame().visible.map((n,i)=>n<0?'.':getGame().board.hidden?.has(i)?'?':n).join(''),[...getGame().flags]);
        position.notes=gameModel.noteEntries(getGame());
        mountDraft(positionGame(position));
      } else if(getGame().witness) {
        mountDraft(positionGame({...copyPosition(getGame()),board:{...getGame().witness,hidden:new Set(getGame().board.hidden)},numbers:false}));
      } else if(getGame().witness===null) {
        if(!confirm('当前数字无法构成可行雷图。切换为标雷并新建空白局面？')) return;
        mountDraft(positionGame(seeds.create(w,h)));
      } else {
        if(getGame().current) say('尚未取得可用雷图，已保留数字草稿。','error');
        return;
      }
      say('');return;
    }
    const button=e.target.closest('[data-edit]');
    if(!button) return;
    editTool=button.dataset.edit;
    for(const item of $('mineTools').querySelectorAll('[data-edit]')) item.setAttribute('aria-pressed',String(item===button));
  };
  $('draftMines').onchange=()=>{
    const choice=$('draftMines').value;
    if(choice==='') return;
    const value=Number(choice);
    if(!draftTotals?.values?.includes(value) || !editorModel.setMineCount(getGame(),value)) return;
    if(isProofVisible()) clearHint();
    scheduleVerification(); render(); controls();
  };
  function chooseDigit(value) {
    digit=value;
    for(const button of $('digitPalette').children) button.setAttribute('aria-pressed',String(button.dataset.digit===String(digit)));
  }
  for(const value of [0,1,2,3,4,5,6,7,8,'?',-1]) {
    const button=element('button','digit-tool'); button.type='button'; button.dataset.digit=value;
    if(value<0) {button.innerHTML=icon('eraser');button.title='盖回格子';button.setAttribute('aria-label',button.title);}
    else {button.textContent=value;if(value==='?'){button.title='问号：安全，数字未知（?）';button.setAttribute('aria-label',button.title);}}
    button.onclick=()=>chooseDigit(value);
    $('digitPalette').append(button);
  }
  chooseDigit(digit);
  $('draftProof').onclick=()=>{
    if(isProofVisible()) closeProof();
    else void requestHint($('draftProof'),'hint');
  };
  $('playPosition').onclick=async()=>{
    const button=$('playPosition');
    if(!isEditing() || gameRequests.busy || button.disabled) return;
    try {
      const draft=getGame();
      const check=prepareGame(copyPosition(draft),undefined,draft.witness);
      const g=await waitForDraftCheck(button,check,'载入','已取消载入游戏。');
      if(!g) return;
      setMode(false);
      editorModel.parkedGame=undefined;
      mount(g);
      say('已将编辑局面载入游戏。','success');
    } catch(error) {say(error.message,'error',{reveal:true});}
  };
  return {mountDraft,activateCell,editCell,canUseDraftTotal,resetDraftTotals,calculateDraftTotals,get totals(){return draftTotals;}};
}

if(typeof module!=='undefined') module.exports=makeEditorController;
