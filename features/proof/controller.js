'use strict';

function makeProofController({$,element,viewport,reasonView,proofTargets,proofRows,boardView,boardOverlays,feedback,
  getGame,isEditing,canUseDraftTotal,isAuto,getRun,getSelectionPreview,getDefaultSelection,ready,gameRequests,shortestRequests,chainRequests,buildChain,
  verification,next,previewNext,stageStep,controls,render,renderProof=render,dismissSearchResult,clearSelection,closeReason,closeInk,document,compactReason,makeLayout,makeHoverView}) {
  const {findMinimumProof,cachedMinimumProof,detachMinimumProof,rememberQuickProof,proofClueCount,compareProofs,sameProof}=verification;
  let shownProofClues, proofHighlight=null;
  function showVerification(previous) {
    const game=getGame(), session=activePreview;
    const previewing=currentPreview(session);
    if(previewing && previous && (!previous.waitForFirstProof || !session.result?.move)) {
      session.previousCurrent??=previous;
    }
    const displayGame=previewing && session.previousCurrent
      ? {...game,current:session.previousCurrent.current} : game;
    reasonView.showVerification(displayGame,isEditing(),shownProofClues);
  }

  function publishVerification(session) {
    if(!session.previousCurrent) return;
    session.previousCurrent=undefined;
    showVerification();
  }

  const proofPanel=$('proof'), proofContent=$('proofContent'), proofProgress=$('proofProgress');
  const reasonSlot=proofPanel.closest('.reason-slot');
  const reasonLayout=reasonSlot.parentElement;
  const reasonContent=reasonSlot.querySelector('.reason-content');
  const proofPane=$('proofPane'), reasonStatus=$('reasonStatus');
  const openReasonPanel=$('openReasonPanel');
  const header=viewport.querySelector('header');
  let proofVisible=false, reasonCollapsed=false, proofReturn, proofMode, proofRequest, activePreview;
  let proofStyle='core', renderedProof, renderedStyle, renderedTraces, chainJob;
  const chainTraces=new WeakMap();
  const chainTimeout=5000;
  const {layoutRadial,positionProofWindow,syncProofLayout,observe:observeToolLayout}=makeLayout({
    $,
    viewport,header,reasonSlot,proofPane,reasonContent,reasonStatus,openReasonPanel,
    compactReason,isProofVisible:()=>proofVisible,isReasonCollapsed:()=>reasonCollapsed,isEditing,
    collapseTools:name=>name==='mark' ? closeInk() : closeReason()
  });
  syncProofLayout();
  const hover=makeHoverView({$,document,proofPanel,boardView,boardOverlays,feedback,proofTargets,proofRows,
    getGame,getProofHighlight:()=>proofHighlight,getSelectionPreview,getDefaultSelection});
  const {updateProofPreview,clearProofHover}=hover;

  function cancelProofRequest() {
    if(activePreview?.onCandidate) detachMinimumProof(activePreview.game,activePreview.onCandidate);
    const previousCurrent=activePreview?.previousCurrent;
    activePreview=undefined;
    if(previousCurrent) showVerification();
    proofProgress.textContent='';
    shortestRequests.cancel();
    cancelChain();
    if(!proofRequest) return;
    proofRequest=undefined;
    controls();
  }

  function clearHint(keepProof=false) {
    cancelProofRequest();
    renderedProof=undefined;
    if(getGame()) {
      proofHighlight = null;
      if(shownProofClues!==undefined) {
        shownProofClues=undefined;
        showVerification();
      }
    }
    clearProofHover();
    setProofVisible(keepProof);
    if(keepProof) proofContent.replaceChildren(element('p','proof-pending','正在推理…'));
  }

  function showPendingProof() {
    clearHint(true);
    renderProof();
  }
  function canPreviewProof() {
    if(!isEditing()) return ready();
    const game=getGame(), current=game?.current;
    if(!game || !canUseDraftTotal()) return false;
    if(current?.status==='deducible') return true;
    if(current && current.status!=='budget') return false;
    return current?.minimumStatus==='error' || !!cachedMinimumProof(game);
  }

  function updateShownProofClues(a) {
    const selectedClues=a.move?.exact || a.move?.provisional || a.prior?.length?undefined:a.move?.sources.length;
    if(shownProofClues!==selectedClues) {
      shownProofClues=selectedClues;
      showVerification();
    }
  }

  function cancelChain() {
    if(!chainJob) return;
    clearTimeout(chainJob.timer);
    chainJob=undefined;
    chainRequests.cancel();
  }

  function prepareChain(result,weak) {
    const proof=!weak && proofStyle==='chain' ? result.move?.shortest : undefined;
    if(chainJob && chainJob.proof===proof) return chainJob.ready;
    cancelChain();
    if(!proof || !chainRequests || chainTraces.has(proof)) return;
    const job=chainJob={proof};
    const {rows,conclusions}=proof;
    const complete=traces=>Array.isArray(traces) && traces.length===conclusions.length;
    async function computeTraces() {
      for(let attempt=0;attempt<2;attempt++) {
        job.timer=setTimeout(()=>{
          if(chainJob===job) chainRequests.cancel();
        },chainTimeout);
        const reply=await chainRequests.ask('proof-chain',{rows,conclusions});
        if(chainJob!==job) return;
        clearTimeout(job.timer);
        if(complete(reply?.traces)) return reply.traces;
        try {
          const traces=buildChain(rows,conclusions);
          if(complete(traces)) return traces;
        } catch {
          // 后台与本地计算都失败时，再发起一次请求。
        }
      }
      return null; // 本次计算失败，关闭再打开可重试。
    }
    job.ready=computeTraces().then(traces=>{
      if(chainJob!==job) return;
      chainJob=undefined;
      chainTraces.set(proof,traces);
      if(renderedProof?.move?.shortest!==proof) return;
      const session=activePreview;
      function refresh() {
        if(!proofVisible || proofMode!=='hint' || proofStyle!=='chain' ||
          renderedProof?.move?.shortest!==proof || renderedTraces===traces) return;
        if(currentPreview(session)) return publishPreview(session,renderedProof,true,true);
        display(renderedProof,false,true,undefined,true);
      }
      if(currentPreview(session)) session.enqueue(refresh);
      else refresh();
    });
    return job.ready;
  }

  function display(a, weak, preserveReading=false, prepared, keepPin=false) {
    if(!proofVisible) return;
    const traces=chainTraces.get(a.move?.shortest);
    const replace=()=>prepared ? reasonView.showPrepared(prepared,preserveReading) :
      reasonView.display(getGame(),a,weak,{preserveReading,style:proofStyle,traces});
    if(keepPin) proofHighlight=hover.replaceKeepingPin(replace,proofStyle==='chain');
    else {
      clearProofHover();
      proofHighlight=replace();
    }
    renderedProof=a;
    renderedStyle=proofStyle;
    renderedTraces=traces;
    proofMode=weak?'focus':'hint';
    updateProofButtons();
    updateShownProofClues(a);
    renderProof({atomic:!a.move?.provisional});
    prepareChain(a,weak);
  }

  function displayAutoStep(result) {
    const weak=proofMode==='focus';
    if(result===renderedProof && renderedStyle===proofStyle && renderedTraces===chainTraces.get(result.move?.shortest)) {
      // 核验窗口已停止订阅；如推导链曾被取消，继续生成同一份证明的链。
      prepareChain(result,weak);
    } else display(result,weak);
  }

  function toggleHint(mode) {
    if(!ready() || isAuto() || gameRequests.busy && !proofVisible) return;
    if(proofVisible && proofMode===mode) {
      closeProof();
      return;
    }
    void requestHint($(mode),mode);
  }

  function currentPreview(session) {
    return session && activePreview===session && session.game===getGame() &&
      session.visible===getGame().visible && proofVisible;
  }

  function currentShownStep(session=activePreview) {
    const result=currentPreview(session) && session.result;
    return result?.move ? result : undefined;
  }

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
      session.result=result;
      onShown?.();
    }
    const proof=result.move?.shortest;
    if(proof && !result.move.provisional && proofStyle==='chain' && renderedProof?.move && renderedProof!==result) {
      // 已有可读的推导时，等核验结果的链就绪再一起替换公式、结论和应用范围。
      const pending=prepareChain(result,weak);
      if(pending) {
        const job=chainJob;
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
    const style=proofStyle;
    return new Promise((resolve,reject)=>{
      let traces, work;
      function frame() {
        if(!currentPreview(session) || superseded()) { resolve(); return; }
        try {
          // 切换模式后重新检查新公式是否需要等待后台推导链。
          if(proofStyle!==style) {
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
    const session=activePreview=proofRequest={game:getGame(),visible:getGame().visible,mode};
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
      // Quick hints and exact certificates can arrive in either order.
      void previewShortestProof(session);
      const result=await previewNext();
      if(result && currentPreview(session) && (isEditing() || ready())) {
        session.enqueue(()=>{
          const previous=session.result;
          if(session.minimumSettled || session.minimumVerified || previous?.move?.shortest && !previous.move.provisional) return;
          if(!result.move) {
            if(!previous && ['confirmed','invalid'].includes(result.status)) return publishPreview(session,result);
            return;
          }
          const difference=compareProofs(result,previous);
          if(previous?.move && (difference===null || difference>=0)) return;
          const candidate={...result,move:{...result.move,provisional:true}};
          rememberQuickProof(session.game,candidate);
          return publishPreview(session,candidate,!!previous,false,()=>{
            if(session.result!==candidate) return;
            announceImprovement(session,candidate,difference);
            showMinimumProgress(session,session.minimumError || minimumPending);
          });
        });
      }
    } catch {
      if(currentPreview(session)) proofProgress.textContent='推导显示失败。关闭并重新打开推导可重试。';
    } finally {
      if(proofRequest===session) {
        proofRequest=undefined;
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
        if(session.mode==='focus' || proofStyle==='core' || traces && renderedTraces===traces) {
          session.result=renderedProof=result;
          reasonView.updateCaption(result.move);
          updateShownProofClues(result);
          renderProof({atomic:true});
          done();
          return;
        }
      }
      announceImprovement(session,result,difference);
      const nextProof=result.move.shortest;
      // 完整结果可能直接补齐候选的同组结论，中间的已核验主证明未必单独显示。
      const extendsCandidate=proofStyle==='chain' && previous?.move?.provisional && difference===0 &&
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
        if(proofRequest===session) shortestRequests.cancel();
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
      if(proofRequest===session) shortestRequests.cancel();
      // 完整证明若沿用同一证书，也沿用正在计算的链。
      const primaryChain=session.primaryChain;
      if(primaryChain && chainJob===primaryChain &&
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

  async function requestHint(trigger,mode) {
    // 线索和推导走独立的请求通道，答案核对期间仍可切换已打开的面板。
    const switching=mode && proofVisible && !isEditing();
    if(!(mode?canPreviewProof():ready()) || isAuto() || gameRequests.busy && !switching) return;
    dismissSearchResult();
    clearSelection();
    const preview=mode ? undefined : activePreview;
    const previewing=currentPreview(preview);
    const shown=previewing ? currentShownStep() : undefined;
    if(mode) {
      if(!compactReason.matches && reasonCollapsed) setReasonCollapsed(false);
      proofMode=mode;
      proofReturn=trigger;
    }
    if(!previewing) {
      clearHint(!!mode || proofVisible);
      renderProof();
    }
    if(mode && compactReason.matches) {
      const split=viewport.classList.contains('mobile-proof-split');
      if(split) closeReason();
      if(split || mode==='hint') $('closeProof').focus({preventScroll:true});
    }
    if(mode) return previewNextProof(mode);
    const g=getGame(), task=getRun();
    let a=shown ?? await next();
    if(task!==getRun() || g!==getGame() || !ready() || !a) return;
    // 普通求解等待期间，同一个推导窗口可能已经展示了可用证明。
    if(!a.move && previewing && currentPreview(preview)) a=currentShownStep() ?? a;
    // 棋盘核对期间，同一窗口可能已完整展示更晚的核验结果。
    const latestProof=previewing?()=>currentShownStep(preview):undefined;
    const staged=await stageStep(a,latestProof);
    if(task!==getRun() || g!==getGame() || !ready() || !proofVisible) return;
    if(!staged) {
      if(!previewing && !currentPreview(activePreview)) display(a,proofMode==='focus');
      return;
    }
    if(activePreview) {
      clearHint(true);
      renderProof();
    }
    if(g.manual.done) { display({status:'confirmed'},proofMode==='focus'); return; }
    return previewNextProof(proofMode);
  }

  observeToolLayout();

  function setProofStyle(style) {
    if(style===proofStyle || !proofVisible || proofMode!=='hint') return;
    proofStyle=style;
    if(style==='core') cancelChain();
    if(!renderedProof) {
      updateProofButtons();
      return;
    }
    updateProofButtons();
    const session=activePreview;
    if(session?.enqueue) session.enqueue(()=>publishPreview(session,renderedProof));
    else display(renderedProof,false);
  }

  $('proofCore').onclick=()=>setProofStyle('core');
  $('proofChain').onclick=()=>setProofStyle('chain');

  function updateProofButtons() {
    $('proofStyles').hidden=!proofVisible || proofMode!=='hint';
    $('proofCore').setAttribute('aria-pressed',String(proofStyle==='core'));
    $('proofChain').setAttribute('aria-pressed',String(proofStyle==='chain'));
    const draftShown=isEditing() && proofVisible;
    const draftButton=$('draftProof');
    draftButton.setAttribute('aria-pressed',String(draftShown));
    draftButton.title=draftShown?'隐藏推导':'显示推导';
    draftButton.setAttribute('aria-label',draftButton.title);
    for(const [id,name] of [['focus','线索'],['hint','推导']]) {
      const button=$(id), shown=proofVisible && proofMode===id;
      button.setAttribute('aria-pressed',String(shown));
      const label=button.querySelector('span');
      const text=`${shown?'隐藏':'显示'}${name}`;
      if(label.textContent!==text) label.textContent=text;
    }
  }

  function setProofVisible(visible) {
    if(!visible && proofPane.contains(document.activeElement)) focusProofReturn();
    proofVisible=visible;
    if(!visible) proofMode=undefined;
    updateProofButtons();
    proofPane.classList.toggle('is-open',visible);
    reasonLayout.classList.toggle('show-proof',visible);
    syncProofLayout();
  }

  function setReasonCollapsed(collapsed, focus=false) {
    if(collapsed && !compactReason.matches) clearProofHover();
    reasonCollapsed=collapsed;
    reasonLayout.classList.toggle('reason-collapsed',collapsed);
    openReasonPanel.inert=!collapsed;
    openReasonPanel.setAttribute('aria-expanded',String(!collapsed));
    syncProofLayout();
    if(focus) {
      const section=proofVisible && !compactReason.matches?proofPane:reasonStatus;
      (collapsed?openReasonPanel:section.querySelector('[data-collapse-reason]')).focus({preventScroll:true});
    }
  }

  function focusProofReturn() {
    (proofReturn?.isConnected && !proofReturn.disabled && !proofReturn.closest('[hidden], [inert]')
      ? proofReturn : $(isEditing()?'draftProof':'reasonMenu')).focus({preventScroll:true});
  }

  function closeProof() {
    clearHint();
    controls();
    renderProof();
    focusProofReturn();
  }

  function showAutoStopped() {
    if(proofVisible && proofContent.querySelector('.proof-pending'))
      proofContent.replaceChildren(element('p','proof-pending','自动求解已停止。'));
  }

  $('focus').onclick = () => toggleHint('focus');
  $('hint').onclick = () => toggleHint('hint');
  $('closeProof').onclick = closeProof;
  openReasonPanel.onclick = () => setReasonCollapsed(false,true);
  for(const button of document.querySelectorAll('[data-collapse-reason]')) {
    button.onclick = () => setReasonCollapsed(true,true);
  }
  function refreshControls({game,editing,searching,auto,busy,locked,live}) {
    $('draftProof').disabled=!editing || locked || !(proofVisible || canPreviewProof());
    $('expandPosition').disabled=locked;
    $('answers').disabled=locked || !live;
    for(const id of ['focus','hint']) $(id).disabled=searching || auto || !live || busy && !proofVisible;
    $('reasonMenu').disabled=editing || !game || searching;
    $('answers').setAttribute('aria-pressed',String(!!game?.answers));
    $('answers').querySelector('span').textContent=game?.answers ? '隐藏答案' : '展示答案';
  }
  function showMode(editing) { $('reasonMenu').hidden=editing; }

  return {controls:refreshControls,showMode,showVerification,updateProofPreview,cancelProofRequest,clearHint,showPendingProof,showAutoStopped,displayAutoStep,currentShownStep,
    requestHint,previewNextProof,closeProof,layoutRadial,positionProofWindow,
    get visible(){return proofVisible;},get mode(){return proofMode;},get pending(){return !!proofRequest;},
    get previewing(){return !!currentPreview(activePreview);},
    get highlight(){return proofHighlight;},get areaPreview(){return hover.areaPreview;},get selectionClues(){return hover.selectionClues;}};
}

if(typeof module!=='undefined') module.exports=makeProofController;
