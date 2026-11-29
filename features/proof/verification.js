'use strict';

function makeVerificationController({getGame,isEditing,canUseDraftTotal,getDraftTotals,calculateDraftTotals,showVerification,controls,openWorker,makeWorkerCode}) {
  let verificationWorker, verificationTimer;
  function verificationSummary({status,steps,averageClues,clues,advancedDensity}) {
    return {status,...(status==='passed' && steps>0 && Number.isFinite(averageClues)?
      {averageClues,peakClues:clues,multiClueRatio:advancedDensity}:{})};
  }

  const workerCode=makeWorkerCode(verificationSummary);

  function scheduleVerification() {
    clearTimeout(verificationTimer);
    verificationWorker?.terminate();
    verificationWorker=null;
    const g=getGame();
    const needsOpeningVerification=g && !isEditing() && !g.openingVerification;
    if(isEditing() && g?.numbers && !canUseDraftTotal()) {
      if(!getDraftTotals()) calculateDraftTotals(g);
      const status={invalid:'invalid-digits',complete:'invalid-total',budget:'total-budget',error:'total-error'}[getDraftTotals()?.status];
      g.current=status?{status}:undefined;
      g.witness=getDraftTotals()?.status==='invalid'?null:undefined;
      showVerification(); controls(); return;
    }
    if(!g || g.current && g.verification && !needsOpeningVerification) {showVerification();return;}
    if(g.board.mines===g.visible.length && (!g.numbers || !g.opened)) {
      g.current={status:'no-safe-cell'}; showVerification(); controls(); return;
    }
    showVerification();
    if(isEditing() && g.numbers) controls();
    verificationTimer=setTimeout(()=>{
      try {
        const task=verificationWorker=openWorker(workerCode);
        const receive=({current,witness,verification,openingVerification,error,done})=>{
          if(task!==verificationWorker || g!==getGame()) return;
          if(done) {task.terminate(); verificationWorker=null;}
          if(current) {g.current=current;g.witness=witness;}
          if(verification) g.verification=verification;
          if(openingVerification) g.openingVerification=openingVerification;
          if(error) {g.current??={status:'error'};g.verification??={status:'error'};}
          showVerification(); controls();
        };
        task.onmessage=({data})=>receive(data);
        task.onerror=()=>receive({error:true,done:true});
        const confirmed=g.manual?[...g.manual.marked]:[];
        const sameAsOpening=needsOpeningVerification && !g.verification && g.visible===g.originalVisible && !g.proven.size && !confirmed.length &&
          g.flags.size===g.originalFlags.length && g.originalFlags.every(v=>g.flags.has(v));
        // Draft marks describe the editor's notes, not the puzzle being verified.
        task.postMessage({p:g.p,board:g.board,visible:g.visible,proven:[...g.proven],flags:isEditing()?[]:[...g.flags],numbers:g.numbers,
          hasCurrent:!!g.current && !!g.verification,hasVerification:!!g.verification,
          opening:isEditing() || g.opened===g.original.opening.length,confirmed,sameAsOpening,
          original:needsOpeningVerification && !sameAsOpening?{board:g.original,visible:g.originalVisible,flags:g.originalFlags}:null});
      } catch {
        verificationWorker?.terminate(); verificationWorker=null;
        g.current??={status:'error'}; g.verification??={status:'error'};
        showVerification(); controls();
      }
    },160);
  }

  return {scheduleVerification,verificationSummary};
}

if(typeof module!=='undefined') module.exports=makeVerificationController;
