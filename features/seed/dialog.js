'use strict';

function bindSeedDialog({$,seeds,getGame,isEditing,controls,prepareGame,positionGame,mount,mountDraft,say,gameRequests,cancelPlayRequest}) {
  function seedFeedback(text,tone='') {
    $('seedFeedback').textContent=text;
    $('seedFeedback').dataset.tone=tone;
  }

  let seedImport;
  function seedDialog(importing) {
    const dialog=$('seedDialog');
    const box=$('positionSeedText');
    $('seedDialogTitle').textContent=importing?'导入局面种子':'导出局面种子';
    $('confirmImport').hidden=!importing;
    $('copyPosition').hidden=importing;
    box.readOnly=!importing;
    box.value=importing?'':seeds.encode(getGame());
    seedFeedback('');
    if(!dialog.open) dialog.showModal();
    dialog.classList.remove('is-closing');
    box.focus();
    if(!importing) box.select();
  }

  function closeSeedDialog() {
    const dialog=$('seedDialog');
    if(!dialog.open || dialog.classList.contains('is-closing')) return;
    if(seedImport) {
      seedImport=null;
      cancelPlayRequest();
      $('confirmImport').disabled=false;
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
  $('exportPosition').onclick=()=>seedDialog(false);
  $('closeSeedDialog').onclick=closeSeedDialog;
  $('seedDialog').addEventListener('cancel',e=>{e.preventDefault();closeSeedDialog();});
  $('seedForm').onsubmit=async e=>{
    e.preventDefault();
    const dialog=$('seedDialog'), button=$('confirmImport');
    if(!dialog.open || dialog.classList.contains('is-closing') || button.hidden || seedImport || gameRequests.busy) return;
    const job=seedImport={};
    button.disabled=true;
    try {
      const position=seeds.decode($('positionSeedText').value);
      const g=isEditing()?positionGame(position):await prepareGame(position);
      if(seedImport!==job) return;
      if(isEditing()) mountDraft(g);
      else mount(g);
      say('已导入局面。','success');
    } catch(error) {
      if(seedImport===job) seedFeedback(error.message,'error');
      return;
    } finally {
      if(seedImport===job) {
        seedImport=null;
        button.disabled=false;
      }
    }
    closeSeedDialog();
  };
  $('copyPosition').onclick=async()=>{
    const box=$('positionSeedText');
    try {await navigator.clipboard.writeText(box.value);}
    catch {
      box.focus(); box.select();
      if(!document.execCommand('copy')) {seedFeedback('请按 Ctrl+C 复制已选中的种子。');return;}
    }
    seedFeedback('已复制。','success');
  };

}

if(typeof module!=='undefined') module.exports=bindSeedDialog;
