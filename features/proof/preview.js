'use strict';

// 推导预览：在推导面板中发布候选与最短证明，跟踪后台核验并按需切换推导链样式。
function makeProofPreview(deps) {
  const {state,$,reasonView,getGame,isEditing,ready,shortestRequests,previewNext,controls,renderProof,publishVerification,chainTraces,updateShownProofClues,cancelChain,prepareChain,display,currentPreview,publishShownStep,findMinimumProof,cachedMinimumProof,rememberQuickProof,proofClueCount,compareProofs,sameProof,proofProgress}=deps;

  const minimumPending='正在后台核验，尚未确认最短。';
  const batchPending='已验证最短方案，正在补齐同组结论。';

  function announceImprovement(session,candidate,difference) {
    if(difference>=0 || difference===null) return;
    const {shortest}=candidate.move;
    const clues=proofClueCount(candidate);
    session.improvement=`找到了更短的方案 · ${clues} 条线索${shortest?` · ${shortest.steps} 步`:''}`;
  }

  function showMinimumProgress(session,status) {
    proofProgress.textContent=[session.improvement,status].filter(Boolean).join('。');
  }

  function publishPreview(session,result,preserveReading=false,keepPin=false,onShown) {
    const weak=session.mode==='focus';
    const superseded=()=>session.result!==result && (
      result.batchPending && session.minimumSettled ||
      result.move?.provisional && (session.minimumVerified || session.minimumSettled));
    if(superseded()) return;
    function commit(prepared) {
      display(result,weak,preserveReading,prepared,keepPin);
      publishShownStep(session,result);
      onShown?.();
    }
    const proof=result.move?.shortest;
    if(proof && !result.move.provisional && state.proofStyle==='chain' && state.renderedProof?.move && state.renderedProof!==result) {
      // 已有可读的推导时，等核验结果的链就绪再一起替换公式、结论和应用范围。
      const pending=prepareChain(result,weak);
      if(pending) {
        const job=state.chainJob;
        if(result.batchPending) session.primaryChain=job;
        return pending.then(()=>{
          if(session.primaryChain===job) session.primaryChain=undefined;
          if(currentPreview(session)) return publishPreview(session,result,preserveReading,keepPin,onShown);
        });
      }
    }
    if(!reasonView.prepare || !proof || weak ||
      (session.visible.length<512 && proof.rows.length<=16 && proof.steps<=16 && proof.conclusions.length<=8)) {
      commit();
      return;
    }
    const style=state.proofStyle;
    return new Promise((resolve,reject)=>{
      let traces, work;
      function frame() {
        if(!currentPreview(session) || superseded()) { resolve(); return; }
        try {
          // 切换模式后重新检查新公式是否需要等待后台推导链。
          if(state.proofStyle!==style) {
            resolve(publishPreview(session,result,preserveReading,keepPin,onShown));
            return;
          }
          const latestTraces=chainTraces.get(proof);
          if(!work || latestTraces!==traces) {
            traces=latestTraces;
            work=reasonView.prepare(session.game,result,weak,style,traces);
          }
          // Build offscreen and yield before the next group of formula rows.
          const deadline=performance.now()+6;
          do {
            const step=work.next();
            if(step.done) { commit(step.value); resolve(); return; }
          } while(performance.now()<deadline);
          requestAnimationFrame(frame);
        } catch(error) { reject(error); }
      }
      requestAnimationFrame(frame);
    });
  }

  async function previewNextProof(mode) {
    const session=state.activePreview=state.proofRequest={game:getGame(),visible:getGame().visible,mode};
    const updates=[];
    let updating=false;
    async function drain() {
      updating=true;
      try {
        while(updates.length && currentPreview(session)) {
          try {
            const waiting=updates.shift()();
            if(waiting) await waiting;
          } catch {
            // 候选显示失败后，继续处理已经到达的核验结果。
            if(currentPreview(session)) proofProgress.textContent='推导显示失败。关闭并重新打开推导可重试。';
          }
        }
      } finally {
        updating=false;
      }
    }
    session.enqueue=update=>{
      updates.push(update);
      if(!updating) void drain();
    };
    try {
      const cached=cachedMinimumProof(session.game);
      if(cached) {
        const proof=cached.move.shortest;
        if(mode==='hint' && chainTraces.get(proof)===null) chainTraces.delete(proof);
        session.enqueue(()=>publishPreview(session,cached));
        if(cached.move.provisional || cached.batchPending) void previewShortestProof(session,cached);
        return;
      }
      // 求解等待的是候选发布，异步渲染期间也算候选仍在计算。
      session.quick=new Promise(resolve=>{
        session.finishQuick=()=>{
          session.finishQuick=undefined;
          resolve();
        };
      });
      void previewShortestProof(session);
      const result=await previewNext();
      if(result && currentPreview(session) && (isEditing() || ready())) {
        session.enqueue(async()=>{
          try {
            const previous=session.result;
            if(session.minimumSettled || session.minimumVerified || previous?.move?.shortest && !previous.move.provisional) return;
            if(!result.move) {
              if(!previous && ['confirmed','invalid'].includes(result.status)) await publishPreview(session,result);
              return;
            }
            const difference=compareProofs(result,previous);
            if(previous?.move && (difference===null || difference>=0)) return;
            const candidate={...result,move:{...result.move,provisional:true}};
            rememberQuickProof(session.game,candidate);
            await publishPreview(session,candidate,!!previous,false,()=>{
              if(session.result!==candidate) return;
              announceImprovement(session,candidate,difference);
              showMinimumProgress(session,session.minimumError || minimumPending);
            });
          } finally { session.finishQuick?.(); }
        });
      } else session.finishQuick?.();
    } catch {
      session.finishQuick?.();
      if(currentPreview(session)) proofProgress.textContent='推导显示失败。关闭并重新打开推导可重试。';
    } finally {
      if(state.proofRequest===session) {
        state.proofRequest=undefined;
        controls();
      }
    }
  }

  async function previewShortestProof(session,cached) {
    const {game:g}=session;
    showMinimumProgress(session,cached?.batchPending?batchPending:minimumPending);
    function publishVerified(result) {
      if(result.batchPending && session.minimumSettled) return;
      const previous=session.result;
      const difference=compareProofs(result,previous);
      const done=()=>{
        if(result.batchPending && session.minimumSettled) return;
        publishVerification(session);
        showMinimumProgress(session,result.batchPending?batchPending:null);
      };
      const shortest=previous?.move?.shortest;
      // 核验标记对应本次后台搜索的候选，面板也可能显示的是缓存中的另一份证明。
      const sameCertificate=result.verifiedCandidate && shortest && difference===0 && sameProof(shortest,result.move.shortest);
      if(sameCertificate) {
        const traces=chainTraces.get(result.move.shortest);
        if(session.mode==='focus' || state.proofStyle==='core' || traces && state.renderedTraces===traces) {
          state.renderedProof=result;
          reasonView.updateCaption(result.move);
          publishShownStep(session,result);
          updateShownProofClues(result);
          renderProof({atomic:true});
          done();
          return;
        }
      }
      announceImprovement(session,result,difference);
      const nextProof=result.move.shortest;
      // 完整结果可能直接补齐候选的同组结论，中间的已核验主证明未必单独显示。
      const extendsCandidate=state.proofStyle==='chain' && previous?.move?.provisional && difference===0 &&
        shortest?.conclusions.length===1 && nextProof?.conclusions.length>1 &&
        sameProof(shortest,{...nextProof,conclusions:nextProof.conclusions.slice(0,1)});
      const keepPin=sameCertificate || extendsCandidate || previous?.batchPending && !result.batchPending && difference===0;
      return publishPreview(session,result,true,keepPin,done);
    }
    session.onCandidate=candidate=>{
      if(!currentPreview(session)) return;
      // 主证明已经核验，快速提示无法再改善结果。
      if(candidate.batchPending) {
        session.minimumVerified=true;
        if(state.proofRequest===session) shortestRequests.cancel();
      }
      session.enqueue(()=>{
        if(candidate===session.result) return;
        if(candidate.batchPending) return publishVerified(candidate);
        if(session.minimumVerified || session.minimumSettled) return;
        const difference=compareProofs(candidate,session.result);
        if(difference!==null && difference>=0) {
          publishVerification(session);
          return;
        }
        return publishPreview(session,candidate,true,false,()=>{
          publishVerification(session);
          announceImprovement(session,candidate,difference);
          showMinimumProgress(session,minimumPending);
        });
      });
    };
    const result=await findMinimumProof(g,session.onCandidate);
    if(!currentPreview(session) || !result) return;
    if(result.status!=='error') {
      session.minimumSettled=true;
      if(state.proofRequest===session) shortestRequests.cancel();
      // 完整证明若沿用同一证书，也沿用正在计算的链。
      const primaryChain=session.primaryChain;
      if(primaryChain && state.chainJob===primaryChain &&
        !(result.verifiedCandidate && sameProof(primaryChain.proof,result.move?.shortest))) cancelChain();
    }
    session.enqueue(()=>{
      if(result.status==='error') {
        session.minimumError=session.result?.batchPending
          ? '最短方案已验证，未能补齐同组结论。' : '最短推导核验失败。关闭并重新打开推导可重试。';
        showMinimumProgress(session,session.minimumError);
        if(!session.result) return publishPreview(session,result,true);
        return;
      }
      if(result.move) return publishVerified(result);
      const noMove=result.position?.status==='blocked' ? {...result,status:'blocked'} : result;
      return publishPreview(session,noMove,true,false,()=>{
        publishVerification(session);
        proofProgress.textContent='';
      });
    });
  }

  return {minimumPending,batchPending,announceImprovement,showMinimumProgress,publishPreview,previewNextProof,previewShortestProof};
}

if(typeof module!=='undefined') module.exports=makeProofPreview;
