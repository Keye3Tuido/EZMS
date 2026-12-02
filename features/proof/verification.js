'use strict';

function makeVerificationController({getGame,isEditing,canUseDraftTotal,getDraftTotals,calculateDraftTotals,showVerification,controls,openWorker,makeWorkerCode,minimumRequests}) {
  let verificationWorker, verificationTimer, minimumJob;
  const parkedProofs=new WeakMap();
  const checkedCurrents=new WeakSet();
  function verificationSummary({status,steps,averageClues,clues,advancedDensity,multiSets,multiSteps,atLeast}) {
    return {status,...(status==='passed' && steps>0 && Number.isFinite(averageClues)?
      {averageClues,peakClues:clues,multiClueRatio:advancedDensity,multiSets,multiSteps,...(atLeast?{atLeast}:{})}:{})};
  }

  const workerCode=makeWorkerCode(verificationSummary);

  function needsMinimum(current) {
    return current?.status==='budget' || current?.status==='deducible' && current.clues==null;
  }

  function updateMinimum(job) {
    const {game,result,candidate}=job;
    const current=game.current;
    // 主证明通过核验时，同组其余结论可能仍在计算，或者补齐已经失败。
    const verified=result?.move ? result : candidate?.batchPending ? candidate : undefined;
    const verifiedClues=verified?.move.sources.length;
    const exactPosition=verified?.position??result?.position;
    const verifiedCurrent=!current && (exactPosition || result?.status==='invalid') ||
      verified?.position?.status==='deducible' && (current?.status==='error' ||
        current?.status==='deducible' && (current.partial || current.clues!==verifiedClues));
    // 候选可恢复盘面判定和推导入口，线索数仍由最短性核验决定。
    const candidatePosition=(!current || current.status==='budget') && candidate?.position?.status==='deducible'
      ? candidate.position : undefined;
    if (!needsMinimum(current) && !verifiedCurrent && !candidatePosition) return;
    if (exactPosition && game.opened===game.visible.length-game.p.mines) {
      game.current={status:'finished'};
    } else if (verified) {
      game.current={...current,...verified.position,partial:false,clues:verifiedClues,multiSets:verified.move.multiSets,minimumStatus:undefined};
    } else if (result?.position || result?.status==='invalid') {
      game.current=result.position??{status:'invalid'};
    } else {
      game.current={...current,...candidatePosition,minimumStatus:result?'error':'searching'};
    }
    const checked=verified || result && result.status!=='error';
    if(checked) checkedCurrents.add(game.current);
    showVerification(checked || candidatePosition ? {current,waitForFirstProof:!checked} : undefined);
    controls();
  }

  function cachedMinimumProof(game) {
    if(minimumJob?.game!==game) return parkedProofs.get(game);
    return minimumJob.result?.move ? minimumJob.result : minimumJob.candidate;
  }

  function proofClueCount({move,prior=[]}) {
    return prior.length ? new Set([...move.sources,...prior.flatMap(earlier=>earlier.sources)]).size : move.sources.length;
  }

  function compareProofs(candidate,previous) {
    if(!previous?.move) return null;
    const difference=proofClueCount(candidate)-proofClueCount(previous);
    if(difference) return difference;
    if(!candidate.move.shortest || !previous.move.shortest) return null;
    return candidate.move.shortest.steps-previous.move.shortest.steps;
  }

  function rememberQuickProof(game,candidate) {
    const job=minimumJob;
    if(job?.game!==game || job.result && job.result.status!=='error') return;
    const previous=job.candidate;
    if(!previous || previous.move.provisional && compareProofs(candidate,previous)<0) job.candidate=candidate;
  }

  function sameProof(a,b) {
    if(a===b) return true;
    if(!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length && keys.every(key=>Object.hasOwn(b,key) && sameProof(a[key],b[key]));
  }

  function reuseVerifiedCertificate(result,previous) {
    const shortest=previous?.move?.shortest;
    if(!result.verifiedCandidate || !shortest || !sameProof(shortest,result.move?.shortest)) return result;
    // 核验任务独立于推导窗口。缓存保留同一证书，窗口重开时仍能使用已有的链。
    return {...result,move:{...result.move,shortest}};
  }

  function findMinimumProof(game,onCandidate) {
    if(game!==getGame()) return Promise.resolve(null);
    if(minimumJob?.game===game && minimumJob.result?.status!=='error') {
      if(onCandidate && !minimumJob.result) {
        minimumJob.onCandidate=onCandidate;
        if(minimumJob.candidate) onCandidate(minimumJob.candidate);
      }
      return minimumJob.promise;
    }
    const cached=cachedMinimumProof(game);
    if(cached && !cached.move.provisional && !cached.batchPending) return Promise.resolve(cached);
    parkedProofs.delete(game);
    const job=minimumJob={game,onCandidate,candidate:cached};
    const {p,visible,proven,flags,manual}=game;
    const editing=isEditing();
    job.promise=minimumRequests.ask('shortest',{p,visible,proven:editing?[]:[...proven].filter(cell=>flags.has(cell)),
      flags:editing?[]:[...flags],confirmed:editing?[]:[...(manual?.marked??[])]},candidate=>{
      if(minimumJob!==job || game!==getGame()) return;
      const previous=job.candidate;
      if(previous && candidate.move.provisional) {
        if(!previous.move.provisional) return;
        const difference=compareProofs(candidate,previous);
        if(difference!==null && difference>=0) return;
      }
      job.candidate=reuseVerifiedCertificate(candidate,previous);
      if(candidate.batchPending || game.current?.status==='budget') updateMinimum(job);
      job.onCandidate?.(job.candidate);
    }).then(result=>{
      if(minimumJob!==job || game!==getGame() || !result) return null;
      job.result=reuseVerifiedCertificate(result,job.candidate);
      if(result.status!=='error') job.candidate=undefined;
      job.onCandidate=undefined;
      updateMinimum(job);
      return job.result;
    });
    updateMinimum(job);
    return job.promise;
  }

  function detachMinimumProof(game,onCandidate) {
    if(minimumJob?.game===game && minimumJob.onCandidate===onCandidate) minimumJob.onCandidate=undefined;
  }

  function continueMinimum(game) {
    if(minimumJob?.game===game) {updateMinimum(minimumJob);return;}
    const cached=parkedProofs.get(game);
    if(cached && !cached.move.provisional && !cached.batchPending) updateMinimum({game,result:cached});
    else if(cached || needsMinimum(game.current)) void findMinimumProof(game);
  }

  function scheduleVerification({keepMinimum=false}={}) {
    clearTimeout(verificationTimer);
    verificationWorker?.terminate();
    verificationWorker=null;
    const g=getGame();
    // 模式切换保留同一盘面的证明，活动任务及其回调仍随挂载取消。
    if(minimumJob && (minimumJob.game!==g || keepMinimum)) {
      const proof=cachedMinimumProof(minimumJob.game);
      if(proof) parkedProofs.set(minimumJob.game,proof);
    }
    minimumJob=undefined;
    minimumRequests.cancel();
    if(g && !keepMinimum) parkedProofs.delete(g);
    const needsOpeningVerification=g && !isEditing() && !g.openingVerification;
    if(isEditing() && g?.numbers && !canUseDraftTotal()) {
      if(!getDraftTotals()) calculateDraftTotals(g);
      const status={invalid:'invalid-digits',complete:'invalid-total',budget:'total-budget',error:'total-error'}[getDraftTotals()?.status];
      g.current=status?{status}:undefined;
      g.witness=getDraftTotals()?.status==='invalid'?null:undefined;
      showVerification(); controls(); return;
    }
    if(!g) {showVerification();return;}
    const needsInspection=!g.current || !g.verification || needsOpeningVerification;
    if(needsInspection && g.board.mines===g.visible.length && (!g.numbers || !g.opened)) {
      g.current={status:'no-safe-cell'}; showVerification(); controls(); return;
    }
    // 开局检查可能跳过已有的盘面判定，恢复搜索时无需等它返回。
    continueMinimum(g);
    showVerification();
    if(!needsInspection) return;
    if(isEditing() && g.numbers) controls();
    function recoverInspection() {
      g.verification??={status:'error'};
      if(!g.current) {
        // 初步检查失败时，仍可用独立的精确搜索判定当前盘面。
        g.current={status:'budget'};
        continueMinimum(g);
      }
    }
    verificationTimer=setTimeout(()=>{
      try {
        const task=verificationWorker=openWorker(workerCode);
        const receive=message=>{
          if(task!==verificationWorker || g!==getGame()) return;
          const {current,witness,verification,openingVerification,error,done}=message;
          if(done) {task.terminate(); verificationWorker=null;}
          if(Object.hasOwn(message,'witness')) g.witness=witness;
          // 摘要随当前盘面重置。晚到的初查仍可提供整局指标和可行雷图。
          if(current && !checkedCurrents.has(g.current)) {
            g.current=current;
            continueMinimum(g);
          }
          if(verification) g.verification=verification;
          if(openingVerification) g.openingVerification=openingVerification;
          if(error) recoverInspection();
          showVerification(); controls();
        };
        task.onmessage=({data})=>receive(data);
        const fail=()=>receive({error:true,done:true});
        task.onerror=fail;
        task.addEventListener?.('messageerror',fail);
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
        recoverInspection();
        showVerification(); controls();
      }
    },160);
  }

  return {scheduleVerification,verificationSummary,findMinimumProof,cachedMinimumProof,detachMinimumProof,
    rememberQuickProof,proofClueCount,compareProofs,sameProof};
}

if(typeof module!=='undefined') module.exports=makeVerificationController;
