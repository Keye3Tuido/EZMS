'use strict';

function makeProofController({$,element,viewport,reasonView,proofTargets,proofRows,boardView,boardOverlays,feedback,
  getGame,isEditing,isAuto,getRun,getSelectionPreview,getDefaultSelection,ready,gameRequests,shortestRequests,
  cancelPlayRequest,next,stageStep,controls,render,dismissSearchResult,clearSelection,closeReason,closeInk,document,compactReason,makeLayout,makeHoverView}) {
  let shownProofClues, proofHighlight=null;
  function showVerification() {reasonView.showVerification(getGame(),isEditing(),shownProofClues);}

  const proofPanel=$('proof');
  const reasonSlot=proofPanel.closest('.reason-slot');
  const reasonLayout=reasonSlot.parentElement;
  const reasonContent=reasonSlot.querySelector('.reason-content');
  const proofPane=$('proofPane'), reasonStatus=$('reasonStatus');
  const openReasonPanel=$('openReasonPanel');
  const header=viewport.querySelector('header');
  let proofVisible=false, reasonCollapsed=false, proofReturn, proofMode, proofRequest, activePreview;
  let proofStyle='core', renderedProof;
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
    activePreview=undefined;
    shortestRequests.cancel();
    if(!proofRequest) return;
    proofRequest=undefined;
    cancelPlayRequest();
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
    renderedProof=undefined;
    proofPanel.replaceChildren(element('p','proof-pending','正在推理…'));
  }
  function canPreviewProof() { return isEditing() ? getGame()?.current?.status==='deducible' : ready(); }

  function updateShownProofClues(a) {
    const selectedClues=a.move?.exact || a.move?.provisional?undefined:a.move?.sources.length;
    if(shownProofClues!==selectedClues) {
      shownProofClues=selectedClues;
      showVerification();
    }
  }

  function display(a, weak, preserveReading=false) {
    if(!proofVisible) return;
    renderedProof=a;
    proofMode=weak?'focus':'hint';
    updateProofButtons();
    updateShownProofClues(a);
    clearProofHover();
    proofHighlight=reasonView.display(getGame(),a,weak,{preserveReading,style:proofStyle});
    render();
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

  function publishPreview(session,result,preserveReading=false) {
    session.result=result;
    display(result,session.mode==='focus',preserveReading);
  }

  async function previewNextProof(mode) {
    const session=activePreview=proofRequest={game:getGame(),visible:getGame().visible,run:getRun(),mode};
    try {
      const result=await next();
      if(result && currentPreview(session) && canPreviewProof()) {
        publishPreview(session,result);
        if(result.move || ['stuck','minimum-unavailable','batch-unavailable','budget'].includes(result.status)) {
          void previewShortestProof(session);
        }
      }
    } finally {
      if(proofRequest===session) {
        proofRequest=undefined;
        controls();
      }
    }
  }

  async function previewShortestProof(session) {
    const {game:g,visible}=session;
    const status=element('p','proof-pending proof-verification-status','正在验证最少线索和最短推导…');
    proofPanel.append(status);
    const result=await shortestRequests.ask('shortest',{
      p:g.p,visible,proven:isEditing()?[]:[...g.proven].filter(cell=>g.flags.has(cell)),
      flags:isEditing()?[]:[...g.flags],confirmed:isEditing()?[]:[...(g.manual?.marked??[])],
    },candidate=>{
      if(!currentPreview(session)) return;
      publishPreview(session,candidate,true);
      proofPanel.append(status);
    });
    if(!currentPreview(session) || !result) return;
    if(result.status==='error') {
      status.textContent='最短推导计算失败。关闭并重新打开推导可重试。';
    } else if(result.verifiedCandidate && session.result?.move?.provisional) {
      session.result=renderedProof=result;
      reasonView.updateCaption(result.move,proofMode==='hint'?proofStyle:'core');
      status.remove();
      updateShownProofClues(result);
    } else publishPreview(session,result,true);
  }

  async function requestHint(trigger,mode) {
    if(!(mode?canPreviewProof():ready()) || isAuto() || gameRequests.busy) return;
    dismissSearchResult();
    clearSelection();
    const shown=mode ? undefined : currentShownStep();
    if(mode) {
      if(!compactReason.matches && reasonCollapsed) setReasonCollapsed(false);
      proofMode=mode;
      proofReturn=trigger;
    }
    clearHint(!!mode || proofVisible);
    render();
    if(mode && compactReason.matches) {
      const split=viewport.classList.contains('mobile-proof-split');
      if(split) closeReason();
      if(split || mode==='hint') $('closeProof').focus({preventScroll:true});
    }
    if(mode) return previewNextProof(mode);
    const g=getGame(), task=getRun(), a=shown ?? await next();
    if(task!==getRun() || g!==getGame() || !ready() || !a) return;
    const staged=await stageStep(a);
    if(task!==getRun() || g!==getGame() || !ready() || !proofVisible) return;
    if(!staged) { display(a,proofMode==='focus'); return; }
    if(g.manual.done) { display({status:'confirmed'},proofMode==='focus'); return; }
    return previewNextProof(proofMode);
  }

  observeToolLayout();

  function setProofStyle(style) {
    if(style===proofStyle || !proofVisible || proofMode!=='hint') return;
    proofStyle=style;
    if(!renderedProof) {
      updateProofButtons();
      return;
    }
    const status=proofPanel.querySelector('.proof-verification-status');
    display(renderedProof,false);
    if(status) proofPanel.append(status);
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
    clearHint(); render();
    focusProofReturn();
  }

  function showAutoStopped() {
    if(proofVisible && proofPanel.querySelector('.proof-pending'))
      proofPanel.replaceChildren(element('p','proof-pending','自动求解已停止。'));
  }

  $('focus').onclick = () => toggleHint('focus');
  $('hint').onclick = () => toggleHint('hint');
  $('closeProof').onclick = closeProof;
  openReasonPanel.onclick = () => setReasonCollapsed(false,true);
  for(const button of document.querySelectorAll('[data-collapse-reason]')) {
    button.onclick = () => setReasonCollapsed(true,true);
  }
  function refreshControls({game,editing,searching,auto,busy,locked,live}) {
    $('expandPosition').disabled=locked;
    $('answers').disabled=locked || !live;
    for(const id of ['focus','hint']) $(id).disabled=searching || auto || !live || busy && !proofRequest;
    $('reasonMenu').disabled=editing || !game || searching;
    $('answers').setAttribute('aria-pressed',String(!!game?.answers));
    $('answers').querySelector('span').textContent=game?.answers ? '隐藏答案' : '展示答案';
  }
  function showMode(editing) { $('reasonMenu').hidden=editing; }

  return {controls:refreshControls,showMode,showVerification,updateProofPreview,cancelProofRequest,clearHint,showPendingProof,showAutoStopped,display,currentShownStep,
    requestHint,previewNextProof,closeProof,layoutRadial,positionProofWindow,
    get visible(){return proofVisible;},get mode(){return proofMode;},get pending(){return !!proofRequest;},
    get highlight(){return proofHighlight;},get areaPreview(){return hover.areaPreview;},get selectionClues(){return hover.selectionClues;}};
}

if(typeof module!=='undefined') module.exports=makeProofController;
