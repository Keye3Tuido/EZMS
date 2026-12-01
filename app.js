(() => {
  'use strict';
  mountGamePage(document);
  const engine = makeMinesEngine();
  const format = makeProofFormat();
  const regionSelection=makeRegionSelection(engine.adj,makeSelectionExpression());
  const seeds = makePositionSeeds(engine.adj);
  const $ = id => document.getElementById(id);
  const readDimensions=makeDimensionsReader({$,dimensionsOk:seeds.dimensionsOk});
  const viewport = $('gameViewport');
  const fullscreen = makeGameFullscreen(viewport, $('fullscreenToggle'), $('fullscreenStatus'));
  const feedback = makeGameFeedback($('soundToggle'), $('vibrationToggle'));
  const fields = ['width', 'height', 'minAverage', 'minMultiPercent', 'minPeakClues'];
  let game;
  let editing=false;
  const proofTargets=new WeakMap(), proofRows=new WeakMap();
  const {chip,steps,prepareShortestSteps,regionChips,proofPreview}=makeProofRenderer({
    element,format,equivalentGroups:engine.equivalentGroups,proofTargets,proofRows,
    scrollToTotal:()=>$('totalMines')?.scrollIntoView({block:'nearest'}),
    focusBoardCell:target=>focusBoardCell(game,boardView.buttons,target)
  });
  const reasonView=makeReasonView({$,element,format,chip,steps,prepareShortestSteps,regionChips});
  const icon = id => `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
  const gameView=makeGameControls({$});
  const generationView=makeGenerationView({$,fields});
  const editorView=makeEditorView({$});
  const seedView=makeSeedView({$});
  const {updateOperationCard,say}=gameView;
  const {saySearch}=generationView;
  const gameModel=makeGameModel({engine,seeds,makeMarkHistory,makeSelectionHistory:regionSelection.history});
  const editorModel=makeEditorModel({engine,seeds,gameModel});
  const {positionGame,copyPosition}=gameModel;
  const boardOverlays=makeBoardOverlays({$,contour,inkTrails,inkPath});
  const boardView=makeBoardView({$,format,icon,element,feedback,overlays:boardOverlays,inkGlyph,selectBoardRectangle:(...rect)=>selectBoardRectangle(...rect)});
  const coord = i => format.coordinate(i,game.board.w);

  function controls() {
    const auto=round.auto, busy=gameRequests.busy, searching=generation.searching;
    const locked=searching || auto || busy, live=game?.state==='playing';
    const draftMinesValid=canUseDraftTotal(), draftTotals=editor.totals;
    $('gameMode').disabled=$('editMode').disabled=locked;
    $('board').setAttribute('aria-busy',String(busy));
    generationView.controls({searching,busy,auto,candidate:generation.candidate});
    editorView.controls({game,editing,locked,hasParkedGame:!!editorModel.parkedGame,draftMinesValid,draftTotals});
    seedView.controls({game,locked,draftMinesValid,draftTotals});
    gameView.controls({game,editing,searching,busy,auto});
    selection.controls({game,editing,locked});
    proof.controls({game,editing,searching,auto,busy,locked,live});
    input.controls({game,searching,busy,auto,editing,live});
    batchControls();
    updateSolveControl(live);
  }

  const gameRequests=makeGameRequests({openWorker:openGameWorker,onBusyChange:controls});
  const {ask,cancel:cancelPlayRequest}=gameRequests;
  const shortestRequests=makeGameRequests({openWorker:openGameWorker,onBusyChange:()=>{}});
  const minimumRequests=makeGameRequests({openWorker:openGameWorker,onBusyChange:()=>{}});
  const chainRequests=makeGameRequests({openWorker:openWorkerSource,onBusyChange:()=>{},code:proofChainWorkerCode});

  function mount(position) {
    stopAuto();
    dismissSearchResult();
    game=position;
    resetDraftTotals();
    selection.reset(game?.selection);
    input.reset(editing); showReason(false);
    clearHint();
    scheduleVerification({keepMinimum:true});
    boardView.mount(game);
    if(!game) {controls();return;}
    render(); controls();
    boardView.scrollToFocus(game);
    feedback.visual('board',$('board'));
  }

  function time() {boardView.time(game);}

  new ResizeObserver(()=>{
    boardOverlays.paintInk(game,editing);
    boardOverlays.paintProofAreas(game,proof.areaPreview);
  }).observe($('board'));

  function render() {
    batchControls();
    boardView.render(game,editing,proof.highlight,proof.selectionClues,canUseDraftTotal());
    if(selection.hasTerms) {
      updateSelectionReadout();
      updateProofPreview();
    }
  }

  function renderProof() {
    batchControls();
    boardView.renderProof(game,proof.highlight,proof.selectionClues);
  }

  function ready() { return !editing && game?.state === 'playing' && !generation.searching; }
  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const {showReason,setRadial}=makeToolDock({$,document,closeInk:()=>input.close(),stopSelecting:()=>selection.setSelectionMode(),
    clearSelection:()=>selection.clearSelection(),layoutRadial:name=>proof.layoutRadial(name),positionProofWindow:()=>proof.positionProofWindow()});

  function setMode(next) {
    editing=next;
    $('gameMode').setAttribute('aria-pressed',String(!next));
    $('editMode').setAttribute('aria-pressed',String(next));
    generationView.showMode(next);
    editorView.showMode(next);
    if(next) setRadial('selection',false);
    selection.showMode(next);
    proof.showMode(next);
  }

  function discardOpenedMarks(g,cells) {
    if(!cells.length) return;
    input.endStroke();
    gameModel.discardOpenedMarks(g,cells);
    input.history();
  }

  const input = makeBoardInput({$,icon,inkGlyph,say,sound:feedback.sound,longPress:feedback.longPress,canAct:()=>!!game && !generation.searching && !gameRequests.busy && !round.auto && (editing || ready()),getGame:()=>game,changed:(cells,kind)=>{
    if(game) {
      dismissSearchResult();
      render();
      if(cells.length) feedback.tile(editing?'ink':'blue',boardView.buttons[cells.at(-1)]);
      feedback.sound(kind,cells.length || 1);
    }
  },
    confirmationChanged:effect=>{
      clearHint();
      showMarks(game,[],false);
      feedback.sound(effect);
    },menu:setRadial,closeReason:()=>showReason(false)});
  bindProofLauncher({$,showReason,longPress:feedback.longPress,onReset:()=>{
    const changed=game?.answers || proof.visible || proof.pending || !!proof.highlight || !$('reasonFlower').inert;
    if(game) game.answers=false;
    clearHint(false);
    showReason(false);
    controls(); render();
    return changed;
  }});
  $('markHistory').addEventListener('click',e=>{
    if(e.target.closest('button:not(:disabled)')) dismissSearchResult();
  },{capture:true});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape' || e.defaultPrevented || $('seedDialog').open) return;
    if(!$('proofPane').inert) closeProof();
    else if(!$('difficultyOptions').inert) {setDifficultyOpen(false);$('difficultyToggle').focus({preventScroll:true});}
    else if(!$('reasonFlower').inert) showReason(false,true);
    else if(!$('selectionFlower').inert) {setRadial('selection',false);$('selectionMenu').focus({preventScroll:true});}
    else if(!$('markFlower').inert || input.writing) {input.close();$('markMenu').focus({preventScroll:true});}
    else fullscreen.escape();
  });

  const getGame=()=>game, isEditing=()=>editing, isAuto=()=>round.auto, isProofVisible=()=>proof.visible;
  const verification=makeVerificationController({getGame,isEditing,minimumRequests,
    canUseDraftTotal:()=>editor.canUseDraftTotal(),getDraftTotals:()=>editor.totals,
    calculateDraftTotals:g=>editor.calculateDraftTotals(g),showVerification:()=>proof.showVerification(),controls,openWorker:openGameWorker,makeWorkerCode:makeVerificationWorkerCode});
  const {scheduleVerification,verificationSummary}=verification;
  const {generation,showDifficultyDefaults,dismissSearchResult,setDifficultyOpen}=makeGenerationFlow({
    $,engine,readDimensions,getGame,isAuto,isProofVisible,openWorker:openGameWorker,onChange:controls,gameRequests,say,saySearch,
    document,makePool:makeGenerationController,logicalCores:()=>navigator.hardwareConcurrency,
    randomSeed:()=>crypto.getRandomValues(new Uint32Array(1))[0],
    stopAuto:()=>round.stopAuto(),clearHint:()=>proof.clearHint(),render,positionGame,verificationSummary,mount});
  const {prepareGame,verifyDraftExport}=makePositionLoader({ask,format,checkPositionMarks,positionGame,restoreManualMarks,confirmationTargets:engine.confirmationTargets});
  const waitForDraftCheck=bindDraftCheck({$,controls,say,gameRequests,cancelPlayRequest});
  const editor=makeEditorController({$,element,icon,editorModel,gameModel,view:editorView,seeds,getGame,isEditing,isAuto,
    isProofVisible,generation,gameRequests,say,feedback,boardView,positionGame,copyPosition,readDimensions,mount,
    setMode,render,controls,clearHint:()=>proof.clearHint(),discardOpenedMarks,scheduleVerification,
    openWorker:openGameWorker,totalsCode:draftTotalsWorkerCode,closeProof:()=>proof.closeProof(),
    requestHint:(...args)=>proof.requestHint(...args),prepareGame,waitForDraftCheck});
  const {mountDraft,editCell,canUseDraftTotal,resetDraftTotals}=editor;
  const selection=makeSelectionController({$,element,proofPreview,makeView:makeSelectionView,openWorker:openGameWorker,
    totalsWorkerCode:selectionTotalsWorkerCode,expressionWorkerCode:makeSelectionExpressionWorkerCode(makeSelectionExpression,makeProofFormat),
    regionSelection,format,getGame,isEditing,ready,updateAxes:boardView.updateAxes,boardButtons:()=>boardView.buttons,
    sound:feedback.sound,longPress:feedback.longPress,onPreview:()=>proof.updateProofPreview(),dismissSearchResult,toggleMenu:()=>setRadial('selection',$('selectionFlower').inert)});
  const {updateSelectionReadout,clearSelection,selectBoardRectangle}=selection;
  bindSeedDialog({$,seeds,getGame,isEditing,controls,prepareGame,verifyDraftExport,positionGame,mount,mountDraft,say,gameRequests,cancelPlayRequest,waitForDraftCheck});
  bindEditorShortcuts({$,document,getGame,isEditing,isBusy:()=>gameRequests.busy,isWriting:()=>input.writing,dismissSearchResult,editCell});
  bindBoardInteraction({$,getGame,allowFlagKey:()=>!editing || game?.numbers,isAuto,gameRequests,input,ready,selection,
    viewport,element,icon,feedback,dismissSearchResult,
    activateCell:(...args)=>editing ? editor.activateCell(...args) : round.play(...args),play:(...args)=>round.play(...args),
    clearHint:()=>proof.clearHint(),recordManual:(...args)=>round.recordManual(...args),boardView});
  const proof=makeProofController({$,element,viewport,reasonView,proofTargets,proofRows,boardView,boardOverlays,feedback,
    getGame,isEditing,canUseDraftTotal,isAuto,getRun:()=>round.run,getSelectionPreview:()=>selection.preview,
    getDefaultSelection:()=>selection.hasWeights?selection.selectionPreview():null,
    ready,gameRequests,shortestRequests,chainRequests,verification,next:()=>round.next(),
    previewNext:()=>round.next(false,shortestRequests.ask,true),stageStep:a=>round.stageStep(a),
    controls,render,renderProof,dismissSearchResult,clearSelection,closeReason:()=>showReason(false),closeInk:()=>input.close(),
    document,makeHoverView:makeProofHoverView,
    compactReason:matchMedia('(max-width: 760px), (pointer: coarse) and (max-width: 1000px)'),
    makeLayout:options=>makeGameToolLayout({...options,radialLayout:makeRadialLayout(),proofLayout:proofWindowLayout})});
  const {clearHint,updateProofPreview,closeProof}=proof;
  const round=makeRoundController({$,engine,gameModel,makeManualBatch,manualStepAction,gameRequests,getGame,isEditing,ready,generation,
    proof,feedback,boardView,boardOverlays,updateOperationCard,historyControls:input.history,controls,render,say,dismissSearchResult,
    scheduleVerification,clearSelection,discardOpenedMarks,resetDraftTotals,prepareGame,mount,coord});
  const {stopAuto,batchControls,updateSolveControl,showMarks}=round;
  showDifficultyDefaults();
  setInterval(time,250);
  controls();
})();
