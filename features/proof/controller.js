'use strict';

function makeProofController({$,element,viewport,reasonView,proofTargets,proofRows,boardView,boardOverlays,feedback,
  getGame,isEditing,canUseDraftTotal,isAuto,getRun,getSelectionPreview,getDefaultSelection,ready,gameRequests,shortestRequests,chainRequests,buildChain,
  verification,next,previewNext,stageStep,controls,render,renderProof=render,dismissSearchResult,clearSelection,closeReason,closeInk,document,compactReason,makeLayout,makeHoverView}) {
  const {findMinimumProof,cachedMinimumProof,detachMinimumProof,rememberQuickProof,proofClueCount,compareProofs}=verification;
  let shownProofClues, proofHighlight=null;
  function showVerification() {reasonView.showVerification(getGame(),isEditing(),shownProofClues);}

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
    activePreview=undefined;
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
    if(keepProof) showPendingProof();
  }

  function showPendingProof() {
    cancelChain();
    renderedProof=undefined;
    proofContent.replaceChildren(element('p','proof-pending','正在推理…'));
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
    // 超时取消后台请求，保留当前任务以便用同一份证明恢复计算。
    job.timer=setTimeout(()=>{
      if(chainJob===job) chainRequests.cancel();
    },chainTimeout);
    job.ready=chainRequests.ask('proof-chain',{rows,conclusions}).then(reply=>{
      if(chainJob!==job) return;
      clearTimeout(job.timer);
      chainJob=undefined;
      let traces=reply?.traces;
      if(!Array.isArray(traces) || traces.length!==conclusions.length) {
        try { traces=buildChain(rows,conclusions); }
        catch { traces=[]; } // The checked certificate still provides the derivation.
      }
      chainTraces.set(proof,traces);
      if(renderedProof?.move?.shortest!==proof) return;
      const session=activePreview;
      function refresh() {
        if(!proofVisible || proofMode!=='hint' || proofStyle!=='chain' || renderedProof?.move?.shortest!==proof) return;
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
    if(keepPin) proofHighlight=hover.replaceKeepingPin(replace);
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
    renderProof();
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
    if(!ready() || isAuto() || gameRequests.busy && !proofRequest) return;
    if(proofVisible && proofMode===mode) {
      closeProof();
      return;
    }
    cancelProofRequest();
    void requestHint($(mode),mode);
  }

  function currentPreview(session) {
    return session && activePreview===session && session.run===getRun() && session.game===getGame() &&
      session.visible===getGame().visible && proofVisible;
  }

  function currentShownStep() {
    const result=currentPreview(activePreview) && activePreview.result;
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

  function publishPreview(session,result,preserveReading=false,keepPin=false) {
    const weak=session.mode==='focus';
    function commit(prepared) {
      display(result,weak,preserveReading,prepared,keepPin);
      session.result=result;
    }
    const proof=result.move?.shortest;
    if(keepPin && renderedStyle==='chain' && renderedTraces && proofStyle==='chain') {
      // 补齐期间保留已展示的公式和应用范围，等新链就绪后一起更新。
      const pending=prepareChain(result,weak);
      if(pending) return pending.then(()=>{
        if(currentPreview(session)) return publishPreview(session,result,preserveReading,keepPin);
      });
    }
    if(!reasonView.prepare || !proof || weak ||
      (session.visible.length<512 && proof.rows.length<=16 && proof.steps<=16 && proof.conclusions.length<=8)) {
      commit();
      return;
    }
    return new Promise((resolve,reject)=>{
      let style, traces, work;
      function frame() {
        if(!currentPreview(session)) { resolve(); return; }
        try {
          const latestTraces=chainTraces.get(proof);
          if(!work || proofStyle!==style || latestTraces!==traces) {
            style=proofStyle;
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
    const session=activePreview=proofRequest={game:getGame(),visible:getGame().visible,run:getRun(),mode};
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
          if(session.minimumSettled || previous?.move?.shortest && !previous.move.provisional) return;
          if(!result.move) {
            if(!previous && ['confirmed','invalid'].includes(result.status)) return publishPreview(session,result);
            return;
          }
          const difference=compareProofs(result,previous);
          if(previous?.move && (difference===null || difference>=0)) return;
          const candidate={...result,move:{...result.move,provisional:true}};
          rememberQuickProof(session.game,candidate);
          announceImprovement(session,candidate,difference);
          return afterPresentation(session,publishPreview(session,candidate,!!previous),()=>{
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

  function afterPresentation(session,presentation,callback) {
    if(presentation) return presentation.then(()=>{if(currentPreview(session)) callback();});
    callback();
  }

  async function previewShortestProof(session,cached) {
    const {game:g}=session;
    showMinimumProgress(session,cached?.batchPending?batchPending:minimumPending);
    function publishVerified(result) {
      const previous=session.result;
      const difference=compareProofs(result,previous);
      const done=()=>showMinimumProgress(session,result.batchPending?batchPending:null);
      if(result.verifiedCandidate && previous?.move?.shortest && difference===0) {
        const shortest=previous.move.shortest;
        session.result=renderedProof={...result,move:{...result.move,shortest}};
        reasonView.updateCaption(result.move);
        updateShownProofClues(result);
        done();
        return;
      }
      announceImprovement(session,result,difference);
      const supplementOnly=previous?.batchPending && !result.batchPending && difference===0;
      return afterPresentation(session,publishPreview(session,result,true,supplementOnly),done);
    }
    session.onCandidate=candidate=>{
      if(!currentPreview(session)) return;
      // 主证明已经核验，快速提示无法再改善结果。
      if(candidate.batchPending && proofRequest===session) shortestRequests.cancel();
      session.enqueue(()=>{
        if(candidate===session.result) return;
        if(candidate.batchPending) return publishVerified(candidate);
        const difference=compareProofs(candidate,session.result);
        if(difference!==null && difference>=0) return;
        announceImprovement(session,candidate,difference);
        return afterPresentation(session,publishPreview(session,candidate,true),()=>showMinimumProgress(session,minimumPending));
      });
    };
    const result=await findMinimumProof(g,session.onCandidate);
    if(!currentPreview(session) || !result) return;
    if(result.status!=='error' && proofRequest===session) shortestRequests.cancel();
    session.enqueue(()=>{
      if(result.status==='error') {
        session.minimumError=session.result?.batchPending
          ? '最短方案已验证，未能补齐同组结论。' : '最短推导核验失败。关闭并重新打开推导可重试。';
        showMinimumProgress(session,session.minimumError);
        if(!session.result) return publishPreview(session,result,true);
        return;
      }
      session.minimumSettled=true;
      if(result.move) return publishVerified(result);
      proofProgress.textContent='';
      return publishPreview(session,result.position?.status==='blocked' ? {...result,status:'blocked'} : result,true);
    });
  }

  async function requestHint(trigger,mode) {
    if(!(mode?canPreviewProof():ready()) || isAuto() || gameRequests.busy) return;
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
    const staged=await stageStep(a);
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
    if(isEditing()) controls();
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
    for(const id of ['focus','hint']) $(id).disabled=searching || auto || !live || busy && !proofRequest;
    $('reasonMenu').disabled=editing || !game || searching;
    $('answers').setAttribute('aria-pressed',String(!!game?.answers));
    $('answers').querySelector('span').textContent=game?.answers ? '隐藏答案' : '展示答案';
  }
  function showMode(editing) { $('reasonMenu').hidden=editing; }

  return {controls:refreshControls,showMode,showVerification,updateProofPreview,cancelProofRequest,clearHint,showPendingProof,showAutoStopped,displayAutoStep,currentShownStep,
    requestHint,previewNextProof,closeProof,layoutRadial,positionProofWindow,
    get visible(){return proofVisible;},get mode(){return proofMode;},get pending(){return !!proofRequest;},
    get highlight(){return proofHighlight;},get areaPreview(){return hover.areaPreview;},get selectionClues(){return hover.selectionClues;}};
}

if(typeof module!=='undefined') module.exports=makeProofController;
