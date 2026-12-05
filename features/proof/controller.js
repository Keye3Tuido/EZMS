'use strict';

function makeProofController({$,element,viewport,reasonView,proofTargets,proofRows,boardView,boardOverlays,feedback,
  getGame,isEditing,canUseDraftTotal,isAuto,getRun,getSelectionPreview,getDefaultSelection,ready,gameRequests,shortestRequests,chainRequests,buildChain,
  verification,next,previewNext,stageStep,controls,render,renderProof=render,dismissSearchResult,clearSelection,closeReason,closeInk,document,compactReason,makeLayout,makeHoverView,makePreview=makeProofPreview}) {
  const {findMinimumProof,cachedMinimumProof,detachMinimumProof,rememberQuickProof,proofClueCount,compareProofs,sameProof}=verification;
  let shownProofClues, shownProofSets, proofHighlight=null;
  function showVerification(previous) {
    const game=getGame(), session=activePreview;
    const previewing=currentPreview(session);
    if(previewing && previous && (!previous.waitForFirstProof || !session.result?.move)) {
      session.previousCurrent??=previous;
    }
    const displayGame=previewing && session.previousCurrent
      ? {...game,current:session.previousCurrent.current} : game;
    reasonView.showVerification(displayGame,isEditing(),shownProofClues,shownProofSets);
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
  let shownStep, finishStepWait;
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
    activePreview?.finishQuick?.();
    activePreview=undefined;
    if(previousCurrent) showVerification();
    proofProgress.textContent='';
    shortestRequests.cancel();
    cancelChain();
    if(!proofRequest) return;
    proofRequest=undefined;
    controls();
  }

  function cancelStepWait() {
    if(!finishStepWait) return;
    const finish=finishStepWait;
    finishStepWait=undefined;
    finish(null);
    controls();
  }

  function clearHint(keepProof=false,preserveShown=false) {
    if(!preserveShown) {
      shownStep=undefined;
      cancelStepWait();
    }
    cancelProofRequest();
    renderedProof=undefined;
    if(getGame()) {
      proofHighlight = null;
      if(shownProofClues!==undefined || shownProofSets!==undefined) {
        shownProofClues=shownProofSets=undefined;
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
    const selectedSets=selectedClues===undefined?undefined:a.move.multiSets;
    if(shownProofClues!==selectedClues || shownProofSets!==selectedSets) {
      shownProofClues=selectedClues;
      shownProofSets=selectedSets;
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

  function publishShownStep(session,result) {
    session.result=result;
    if(isEditing()) return;
    const {game,visible}=session;
    shownStep=result.move ? {game,visible,confirmed:game.manual?.marked.size,result} : undefined;
    if(result.move) finishStepWait?.(result);
  }

  function lastShownStep() {
    const game=getGame();
    if(shownStep && shownStep.game===game && shownStep.visible===game.visible &&
      shownStep.confirmed===game.manual?.marked.size) return shownStep.result;
  }

  async function waitForStep(game,{requestOrdinary,acceptOrdinary=false}={}) {
    const cached=cachedMinimumProof(game);
    if(cached && !cached.move.provisional && !cached.batchPending) return cached;
    let finish;
    const shown=new Promise(resolve=>{finish=resolve;});
    finishStepWait=finish;
    controls();
    try {
      let ordinaryPending=!!requestOrdinary;
      const ordinary=requestOrdinary?.().then(result=>{
        ordinaryPending=false;
        return result;
      });
      async function fromMinimum() {
        const result=await findMinimumProof(game);
        if(result?.move) return result;
        // 核验失败时，仍在生成或渲染的面板候选可以完成本步。
        while(result?.status==='error' && finishStepWait===finish && currentPreview(activePreview) && activePreview.finishQuick) {
          await activePreview.quick;
        }
        return cachedMinimumProof(game) ?? await ordinary ?? result;
      }
      const results=[shown,fromMinimum()];
      if(acceptOrdinary && ordinary) results.push(ordinary.then(result=>result?.move ? result : shown));
      const result=await Promise.race(results);
      if(finishStepWait!==finish) return null;
      // 已取得可用证明，把对局通道交给棋盘核对。
      if(result?.move && ordinaryPending) gameRequests.cancel();
      return result;
    } finally {
      // 取消后可以立即发起新求解，旧请求退出时不得解除新的等待。
      if(finishStepWait===finish) {
        finishStepWait=undefined;
        finish(null);
        controls();
      }
    }
  }

  // 预览流程读写的控制器状态。
  const previewState={get proofStyle() {return proofStyle;}, get renderedProof() {return renderedProof;}, set renderedProof(value) {renderedProof=value;}, get renderedTraces() {return renderedTraces;}, get chainJob() {return chainJob;}, get proofRequest() {return proofRequest;}, set proofRequest(value) {proofRequest=value;}, get activePreview() {return activePreview;}, set activePreview(value) {activePreview=value;}};
  const {minimumPending,batchPending,announceImprovement,showMinimumProgress,publishPreview,previewNextProof,previewShortestProof}=makePreview({state:previewState,$,reasonView,getGame,isEditing,ready,shortestRequests,previewNext,controls,renderProof,publishVerification,chainTraces,updateShownProofClues,cancelChain,prepareChain,display,currentPreview,publishShownStep,findMinimumProof,cachedMinimumProof,rememberQuickProof,proofClueCount,compareProofs,sameProof,proofProgress});

  async function requestHint(trigger,mode) {
    // 线索和推导走独立的请求通道，答案核对期间仍可切换已打开的面板。
    const switching=mode && proofVisible && !isEditing();
    if(!(mode?canPreviewProof():ready()) || isAuto() || (!mode && finishStepWait) || gameRequests.busy && !switching) return;
    dismissSearchResult();
    clearSelection();
    const previewing=!mode && currentPreview(activePreview);
    if(mode) {
      if(!compactReason.matches && reasonCollapsed) setReasonCollapsed(false);
      proofMode=mode;
      proofReturn=trigger;
    }
    if(!previewing) {
      clearHint(!!mode || proofVisible,true);
      renderProof();
    }
    if(mode && compactReason.matches) {
      const split=viewport.classList.contains('mobile-proof-split');
      if(split) closeReason();
      if(split || mode==='hint') $('closeProof').focus({preventScroll:true});
    }
    if(mode) return previewNextProof(mode);
    const g=getGame(), task=getRun(), visible=g.visible, confirmed=g.manual?.marked.size;
    const stillCurrent=()=>task===getRun() && g===getGame() && visible===g.visible && confirmed===g.manual?.marked.size && ready();
    let a=lastShownStep();
    if(!a) {
      // 面板仍在计算时并行取普通提示，以最后发布的推导为准。
      const result=await waitForStep(g,{requestOrdinary:previewing?next:undefined});
      if(!result || !stillCurrent()) return;
      a=lastShownStep()??result;
      if(!a.move && !previewing) {
        if(gameRequests.busy) return;
        a=await next();
      }
    }
    if(!stillCurrent() || !a) return;
    // 核对期间以最后展示的推导为准，包括已经关窗的情况。
    const staged=await stageStep(a,lastShownStep);
    if(task!==getRun() || g!==getGame() || !ready()) return;
    if(staged) shownStep=undefined;
    if(!proofVisible) return;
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
    clearHint(false,true);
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

  return {controls:refreshControls,showMode,showVerification,updateProofPreview,cancelProofRequest,cancelStepWait,clearHint,showPendingProof,showAutoStopped,displayAutoStep,currentShownStep,
    requestHint,waitForStep,previewNextProof,closeProof,layoutRadial,positionProofWindow,
    get visible(){return proofVisible;},get mode(){return proofMode;},get pending(){return !!proofRequest;},
    get previewing(){return !!currentPreview(activePreview);},get applying(){return !!finishStepWait;},
    get highlight(){return proofHighlight;},get areaPreview(){return hover.areaPreview;},get selectionClues(){return hover.selectionClues;}};
}

if(typeof module!=='undefined') module.exports=options=>makeProofController({makePreview:require('./preview'),...options});
