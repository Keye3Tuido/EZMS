'use strict';

function bindDraftCheck({$,controls,say,gameRequests,cancelPlayRequest}) {
  const cancelButton=$('cancelDraftCheck'), status=$('draftCheckStatus');
  let active;

  function finish() {
    const {trigger}=active;
    active=null;
    const restoreFocus=document.activeElement===cancelButton;
    cancelButton.hidden=status.hidden=true;
    status.textContent='';
    if(restoreFocus) trigger.focus({preventScroll:true});
  }

  function cancel() {
    if(!active) return;
    const {cancelledMessage}=active;
    cancelPlayRequest();
    controls();
    finish();
    say(cancelledMessage);
  }

  cancelButton.onclick=cancel;
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape' || !active) return;
    event.preventDefault();
    cancel();
  },{capture:true});

  return async function waitForDraftCheck(trigger,check,action,cancelledMessage) {
    if(!gameRequests.busy) return check;
    const job=active={trigger,cancelledMessage};
    say('');
    status.textContent=`${action}前正在核对旗子和红标…`;
    cancelButton.hidden=status.hidden=false;
    cancelButton.focus();
    try {
      const result=await check;
      if(active===job) return result;
    } catch(error) {
      if(active===job) throw error;
    } finally {
      if(active===job) finish();
    }
  };
}

function bindSeedDialog({$,seeds,getGame,isEditing,controls,prepareGame,verifyDraftExport,positionGame,mount,mountDraft,say,gameRequests,cancelPlayRequest,waitForDraftCheck}) {
  function seedFeedback(text,tone='') {
    $('seedFeedback').textContent=text;
    $('seedFeedback').dataset.tone=tone;
  }

  let seedImport, seedCopy;

  function setImportBusy(busy) {
    $('positionSeedText').readOnly=busy;
    $('confirmImport').disabled=busy;
  }

  function seedDialog(importing) {
    const dialog=$('seedDialog');
    const box=$('positionSeedText');
    $('seedDialogTitle').textContent=importing?'导入局面种子':'导出局面种子';
    $('confirmImport').hidden=!importing;
    $('copyPosition').hidden=importing;
    box.readOnly=!importing;
    box.value=importing?'':seeds.encode(getGame());
    seedCopy=null;
    seedFeedback('');
    if(!dialog.open) dialog.showModal();
    dialog.classList.remove('is-closing');
    box.focus();
    if(!importing) box.select();
  }

  function closeSeedDialog() {
    const dialog=$('seedDialog');
    if(!dialog.open || dialog.classList.contains('is-closing')) return;
    seedCopy=null;
    if(seedImport) {
      seedImport=null;
      cancelPlayRequest();
      setImportBusy(false);
      seedFeedback('');
      controls();
    }
    dialog.classList.add('is-closing');
    // Keep the native modal active until its fade finishes, then return focus.
    const fade=dialog.getAnimations().find(a=>a.transitionProperty==='opacity');
    const finish=()=>{
      if(!dialog.classList.contains('is-closing')) return;
      dialog.close();
      dialog.classList.remove('is-closing');
    };
    if(fade) fade.finished.then(finish,finish);
    else finish();
  }

  $('importPosition').onclick=()=>seedDialog(true);
  $('exportPosition').onclick=async()=>{
    const game=getGame();
    const button=$('exportPosition');
    if(!game || button.disabled || gameRequests.busy) return;
    const mines=game.board.mines;
    const current=()=>getGame()===game && game.board.mines===mines;
    try {
      const check=isEditing() && verifyDraftExport(game);
      if(check) {
        if(!await waitForDraftCheck(button,check,'导出','已取消种子核对。')) return;
        if(!current() || $('exportPosition').disabled) throw Error('局面已更新，请重新导出。');
        say('');
      }
      seedDialog(false);
    } catch(error) {say(current()?error.message:'局面已更新，请重新导出。','error',{reveal:true});}
  };
  $('closeSeedDialog').onclick=closeSeedDialog;
  $('seedDialog').addEventListener('cancel',e=>{e.preventDefault();closeSeedDialog();});
  $('seedForm').onsubmit=async e=>{
    e.preventDefault();
    const dialog=$('seedDialog'), button=$('confirmImport');
    if(!dialog.open || dialog.classList.contains('is-closing') || button.hidden || seedImport || gameRequests.busy) return;
    const submittedFrom=document.activeElement;
    const job=seedImport={};
    setImportBusy(true);
    seedFeedback('');
    try {
      const position=seeds.decode($('positionSeedText').value);
      const check=isEditing()?null:prepareGame(position);
      if(gameRequests.busy) seedFeedback('正在核对局面，关闭窗口可取消。');
      const g=check?await check:positionGame(position);
      if(seedImport!==job) return;
      if(isEditing()) mountDraft(g);
      else mount(g);
      say('已导入局面。','success');
    } catch(error) {
      if(seedImport===job) {
        seedFeedback(error.message,'error');
        const focused=document.activeElement;
        if(focused===submittedFrom || focused===dialog || !dialog.contains(focused)) {
          const feedback=$('seedFeedback');
          feedback.focus({preventScroll:true});
          const block=feedback.offsetHeight>dialog.clientHeight?'start':'nearest';
          feedback.scrollIntoView({block});
        }
      }
      return;
    } finally {
      if(seedImport===job) {
        seedImport=null;
        setImportBusy(false);
      }
    }
    seedFeedback('');
    closeSeedDialog();
  };
  $('copyPosition').onclick=async()=>{
    const dialog=$('seedDialog');
    if(!dialog.open || dialog.classList.contains('is-closing') || $('copyPosition').hidden) return;
    const job=seedCopy={};
    const box=$('positionSeedText');
    try {await navigator.clipboard.writeText(box.value);}
    catch {
      if(seedCopy!==job) return;
      box.focus(); box.select();
      if(!document.execCommand('copy')) {seedFeedback('请按 Ctrl+C 复制已选中的种子。');return;}
    }
    if(seedCopy===job) seedFeedback('已复制。','success');
  };

}

if(typeof module!=='undefined') module.exports=bindSeedDialog;
