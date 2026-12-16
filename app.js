(() => {
  'use strict';
  // /anm 动画页（scripts/mode-pages.py 生成）或 index.html?anm：只显示棋盘，循环播放自动求解。
  if(new URLSearchParams(location.search).has('anm')) document.documentElement.setAttribute('data-animation','');
  const animation=document.documentElement.hasAttribute('data-animation');
  // /pure 页（弹幕扫雷基础互动版）或 index.html?pure：一局接一局地玩，标齐与通关后自动倒计时。
  if(new URLSearchParams(location.search).has('pure')) document.documentElement.setAttribute('data-pure','');
  const pure=!animation && document.documentElement.hasAttribute('data-pure');
  mountGamePage(document,[generationMarkup,editorMarkup,gameMarkup,selectionMarkup,proofMarkup,markingMarkup,seedMarkup]);
  const engine = makeMinesEngine();
  const format = makeProofFormat();
  const regionSelection=makeRegionSelection(engine.adj,makeSelectionExpression());
  const seeds = makePositionSeeds(engine.adj);
  const $ = id => document.getElementById(id);
  const readDimensions=makeDimensionsReader({$,dimensionsOk:seeds.dimensionsOk});
  const viewport = $('gameViewport');
  const fullscreen = makeGameFullscreen(viewport, $('fullscreenToggle'), $('fullscreenStatus'));
  const feedback = makeGameFeedback($('soundToggle'));
  const fields = ['width', 'height', 'levelNormal', 'levelNetwork', 'levelWeighted', 'levelInteger', 'levelDense'];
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
  const boardOverlays=makeBoardOverlays({$,contour,inkComponents,inkTrails,inkPath});
  const boardView=makeBoardView({$,format,icon,element,feedback,overlays:boardOverlays,inkGlyph,selectBoardRectangle:(...rect)=>selectBoardRectangle(...rect)});
  const coord = i => format.coordinate(i,game.board.w);

  function controls() {
    const auto=round.auto, busy=gameRequests.busy, searching=generation.searching;
    const locked=searching || auto || busy, live=game?.state==='playing';
    const draftMinesValid=canUseDraftTotal(), draftTotals=editor.totals;
    $('gameMode').disabled=$('editMode').disabled=locked;
    $('board').setAttribute('aria-busy',String(busy));
    // 搜索中和预览候选时棋盘灰白，表示不可游玩。
    $('board').classList.toggle('inactive',searching || !!game?.preview);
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
    // 搜索中同尺寸的候选依次替换时保留视图位置和缩放，棋盘不随每个候选跳动。
    const keepView=game?.preview && position?.preview && game.board.w===position.board.w && game.board.h===position.board.h;
    game=position;
    resetDraftTotals();
    selection.reset(game?.selection);
    input.reset(editing); showReason(false);
    clearHint();
    scheduleVerification({keepMinimum:true});
    boardView.mount(game);
    if(!game) {controls();return;}
    render(); controls();
    if(keepView) return;
    boardView.scrollToFocus(game);
    feedback.visual('board',$('board'));
  }

  function time() {
    boardView.time(game);
    if(pure) updatePureTime();
  }
  // pure 信息栏的用时：分:秒，满一小时为时:分:秒。
  function updatePureTime() {
    const seconds=game?.started==null ? 0 : Math.floor(((game.ended ?? Date.now())-game.started)/1000);
    const pad=n=>String(n).padStart(2,'0'), h=Math.floor(seconds/3600), m=Math.floor(seconds/60)%60, s=seconds%60;
    const text=h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
    if($('pureTime').textContent!==text) $('pureTime').textContent=text;
  }

  // 缩放过程中（data-zooming）推迟重画覆盖层，停下后按新尺寸画一次。
  const paintOverlays=()=>{
    if('zooming' in $('board').dataset) return;
    boardOverlays.paintInk(game,editing);
    boardOverlays.paintProofAreas(game,proof.areaPreview);
  };
  new ResizeObserver(paintOverlays).observe($('board'));
  new MutationObserver(paintOverlays).observe($('board'),{attributes:true,attributeFilter:['data-zooming']});

  function render() {
    batchControls();
    boardView.render(game,editing,proof.highlight,proof.selectionClues,canUseDraftTotal());
    if(selection.hasTerms) {
      updateSelectionReadout();
      updateProofPreview();
    }
    if(pure) updatePurePanel();
  }

  // pure 信息栏：棋盘规格与雷数、开局种子、剩余雷数、错误点击次数和本轮进度，随每次重画更新；用时由计时器每 0.25 秒更新。
  // 本局开局种子：按开局的雷图和已开格编码，可在游戏的「导入」里复现这一局；每局只算一次。
  const pureSeed=g=>g.pureSeed??=seeds.encode({board:g.original,visible:g.originalVisible,flags:[],notes:[]});
  function updatePurePanel() {
    if(!game) return;
    const {board,flags,manual,state}=game;
    const marked=manual?.marked.size??0, total=manual?.total;
    const texts={pureSize:`${board.w} × ${board.h} · ${board.mines} 雷`,pureSeed:pureSeed(game),
      pureRemaining:String(state==='won'?0:board.mines-flags.size),pureWrong:String(game.wrongClicks??0),
      pureRoundText:`${marked} / ${total??'—'} 格`};
    for(const [id,text] of Object.entries(texts)) if($(id).textContent!==text) $(id).textContent=text;
    if($('pureSeed').title!==texts.pureSeed) $('pureSeed').title=texts.pureSeed;
    $('pureProgress').max=total || 1;
    $('pureProgress').value=marked;
    $('pureProgress').toggleAttribute('data-complete',!!manual?.done);
    updatePureTime();
  }

  function renderProof(options) {
    batchControls();
    boardView.renderProof(game,proof.highlight,proof.selectionClues,options);
  }

  function ready() { return !editing && game?.state === 'playing' && !game.preview && !generation.searching; }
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

  const input = makeBoardInput({$,icon,inkGlyph,say,sound:feedback.sound,canAct:()=>!!game && !generation.searching && !gameRequests.busy && !round.auto && (editing || ready()),getGame:()=>game,changed:(cells,kind)=>{
    if(game) {
      dismissSearchResult();
      render();
      if(cells.length) feedback.tile(editing?'ink':'blue',boardView.buttons[cells.at(-1)]);
      if(kind) feedback.sound(kind,cells.length || 1);
    }
  },
    confirmationChanged:effect=>{
      clearHint();
      showMarks(game,[],false);
      feedback.sound(effect);
    },menu:setRadial,closeReason:()=>showReason(false)});
  bindProofLauncher({$,showReason,onReset:()=>{
    if(game) game.answers=false;
    clearHint(false);
    showReason(false);
    controls(); render();
  }});
  $('markHistory').addEventListener('click',e=>{
    if(e.target.closest('button:not(:disabled)')) dismissSearchResult();
  },{capture:true});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape' || e.defaultPrevented || $('seedDialog').open) return;
    if(!$('proofPane').inert) closeProof();
    else if(!$('reasonFlower').inert) showReason(false,true);
    else if(!$('selectionFlower').inert) {setRadial('selection',false);$('selectionMenu').focus({preventScroll:true});}
    else if(!$('markFlower').inert || input.writing) {input.close();$('markMenu').focus({preventScroll:true});}
    else fullscreen.escape();
  });

  const getGame=()=>game, isEditing=()=>editing, isAuto=()=>round.auto, isProofVisible=()=>proof.visible;
  const verification=makeVerificationController({getGame,isEditing,minimumRequests,
    canUseDraftTotal:()=>editor.canUseDraftTotal(),getDraftTotals:()=>editor.totals,
    calculateDraftTotals:g=>editor.calculateDraftTotals(g),showVerification:previous=>proof.showVerification(previous),controls,openWorker:openGameWorker,makeWorkerCode:makeVerificationWorkerCode});
  const {scheduleVerification,verificationSummary}=verification;
  const randomSeed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
  const coreShards=makeCoreShards({names:globalThis.coreShardNames??[]});
  const {generation,dismissSearchResult}=makeGenerationFlow({
    $,engine,readDimensions,getGame,isAuto,isProofVisible,openWorker:openGameWorker,onChange:controls,gameRequests,say,saySearch,
    makePool:makeGenerationController,logicalCores:()=>navigator.hardwareConcurrency,
    randomSeed,coreShards,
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
    sound:feedback.sound,onPreview:()=>proof.updateProofPreview(),dismissSearchResult,toggleMenu:()=>setRadial('selection',$('selectionFlower').inert)});
  const {updateSelectionReadout,clearSelection,selectBoardRectangle}=selection;
  bindSeedDialog({$,seeds,getGame,isEditing,controls,prepareGame,verifyDraftExport,positionGame,mount,mountDraft,say,gameRequests,cancelPlayRequest,waitForDraftCheck});
  bindEditorShortcuts({$,document,getGame,isEditing,isBusy:()=>gameRequests.busy,isWriting:()=>input.writing,dismissSearchResult,editCell});
  // pure 模式开格或通关换局期间，棋盘上的点击不生效；普通游戏和动画页不受影响。
  const handLocked=()=>!!pureMode?.locked();
  bindBoardInteraction({$,getGame,allowFlagKey:()=>!editing || game?.numbers,isAuto,gameRequests,input,ready,selection,
    viewport,element,icon,feedback,dismissSearchResult,
    activateCell:(...args)=>editing ? editor.activateCell(...args) : handLocked() ? undefined : round.play(...args),
    play:(...args)=>handLocked() ? undefined : round.play(...args),
    clearHint:()=>proof.clearHint(),recordManual:(...args)=>handLocked() ? undefined : round.recordManual(...args),boardView});
  const proof=makeProofController({$,element,viewport,reasonView,proofTargets,proofRows,boardView,boardOverlays,feedback,
    getGame,isEditing,canUseDraftTotal,isAuto,getRun:()=>round.run,getSelectionPreview:()=>selection.preview,
    getDefaultSelection:()=>selection.hasWeights?selection.selectionPreview():null,
    ready,gameRequests,shortestRequests,chainRequests,buildChain:buildProofChain,verification,next:()=>round.next(),
    previewNext:()=>round.next(false,shortestRequests.ask,true),stageStep:(a,latestProof)=>round.stageStep(a,latestProof),
    controls,render,renderProof,dismissSearchResult,clearSelection,closeReason:()=>showReason(false),closeInk:()=>input.close(),
    document,makeHoverView:makeProofHoverView,
    compactReason:matchMedia('(max-width: 760px), (pointer: coarse) and (max-width: 1000px)'),
    makeLayout:options=>makeGameToolLayout({...options,radialLayout:makeRadialLayout(),proofLayout:proofWindowLayout})});
  const {clearHint,updateProofPreview,closeProof}=proof;
  const round=makeRoundController({$,engine,gameModel,makeManualBatch,manualStepAction,gameRequests,getGame,isEditing,ready,generation,
    proof,feedback,boardView,boardOverlays,updateOperationCard,historyControls:input.history,controls,render,say,dismissSearchResult,
    scheduleVerification,clearSelection,discardOpenedMarks,resetDraftTotals,prepareGame,mount,coord,
    pacing:animation?{step:800,commit:800}:undefined,onFinish:()=>{boardView.celebrate(game);animationMode?.finished();pureMode?.finished();},
    onEvent:(type,detail)=>pureMode?.handle(type,detail)});
  const {stopAuto,batchControls,updateSolveControl,showMarks}=round;
  // 动画模式用游戏本身的生成线程、开局和自动求解；生成线程最多两路，嵌入页面时不占满处理器。
  const animationLevels=['normal','network','weighted','integer','dense'];
  // 每局重新抽一档难度和 6×6～10×10 的正方形尺寸。
  const pickAnimation=()=>{
    const n=6+Math.floor(Math.random()*5);
    return {w:n,h:n,level:animationLevels[Math.floor(Math.random()*animationLevels.length)]};
  };
  const animationMode=animation ? makeAnimationMode({makePool:makeGenerationController,coreShards,positionGame,verificationSummary,mount,
    pick:pickAnimation,levels:animationLevels,
    poolOptions:{rank:engine.generationRanking,scheduleFor:engine.generationSchedule,randomSeed,openWorker:openGameWorker,
      logicalCores:()=>Math.min(2,navigator.hardwareConcurrency||2)},
    getGame,isAuto,solve:()=>round.solve()}) : undefined;
  // pure 模式：生成线程同动画最多两路；倒计时盖在棋盘上显示环形进度和秒数。
  const pureMode=pure ? makePureMode({
    prefetch:makeGamePrefetch({makePool:makeGenerationController,coreShards,pick:()=>pureMode.pick(),
      poolOptions:{rank:engine.generationRanking,scheduleFor:engine.generationSchedule,randomSeed,openWorker:openGameWorker,
        logicalCores:()=>Math.min(2,navigator.hardwareConcurrency||2)}}),
    positionGame,verificationSummary,mount,getGame,round,boardView,ready,say,busy:()=>gameRequests.busy || round.auto,
    moves:makeMoves({engine,makeManualBatch}),
    // 接口点击直接派发到棋格上，与手点的左键（click）和右键（contextmenu）走同一个处理函数。
    click:(i,right)=>boardView.buttons[i]?.dispatchEvent(right ?
      new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}) : new MouseEvent('click',{bubbles:true})),
    highlightTotal:on=>$('pureSize').classList.toggle('clue-total',on),refresh:()=>updatePurePanel(),seedOf:pureSeed,
    countdown:makeCountdown({root:$('pureCountdown')})}) : undefined;
  if(pureMode) {
    window.ezmsPure=pureMode.api;
    // 点错原因等操作提示移到 pure 状态栏，其余游戏界面不显示。
    $('pureStatus').append($('operationText'));
    say('');
    $('pureHint').onclick=()=>{void pureMode.api.hint();};
    $('pureSolveOne').onclick=()=>{void pureMode.api.solveOne();};
    // 倒计时、换局等不可操作时按钮显示为禁用。
    setInterval(()=>{
      const s=pureMode.api.state(), locked=s.status!=='playing' || s.countdown!==null;
      $('pureHint').disabled=$('pureSolveOne').disabled=locked;
    },100);
  }
  setInterval(time,250);
  controls();
  animationMode?.start();
  pureMode?.start();
})();
