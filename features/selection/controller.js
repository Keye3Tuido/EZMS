'use strict';

function makeSelectionController({$,element,proofPreview,makeView,openWorker,totalsWorkerCode,expressionWorkerCode,regionSelection,format,getGame,isEditing,ready,updateAxes,boardButtons,sound,onPreview,dismissSearchResult,toggleMenu}) {
  const selectionReadout=$('selectionReadout');
  let selectionHistory=regionSelection.history();
  const selectionView=makeView({$,element,proofPreview});
  let hoveredSelection, focusedSelection, selectionReadoutKey;
  let selectionCountWorker, selectionCountKey, selectionCountTimer;
  let selectionExpressionWorker, selectionExpressionJob;
  const selectionCountCache=new Map();
  let selectionMode='';

  function selectionPreview() {
    const weights=selectionUnknownWeights();
    const {positive,negative}=regionSelection.bounds(weights,new Map());
    return proofPreview([[],[],[],[],positive,negative],false,weights);
  }

  function selectionKnown() {
    return regionSelection.knownCells({visible:getGame().visible,flags:getGame().flags,proven:getGame().proven,
      manual:getGame().manual?.marked??[],red:getGame().notes.layers.red});
  }

  function selectionUnknownWeights(known=selectionKnown()) {
    return new Map([...selectionHistory.weights].filter(([cell])=>!known.has(cell)));
  }

  function updateSelectionHover(event,target) {
    if(event.pointerType!=='mouse') return;
    hoveredSelection=selectionView.tokenAt(target);
    onPreview();
  }

  function cancelSelectionCount() {
    if(selectionCountTimer===undefined) return;
    clearTimeout(selectionCountTimer);
    selectionCountTimer=undefined;
    selectionCountWorker?.terminate();
    selectionCountWorker=undefined;
  }

  function updateSelectionCount(known,weights) {
    const {w,h,mines}=getGame().board;
    const p={w,h,mines}, visible=getGame().visible;
    const key=JSON.stringify([p,visible,[...known],[...weights]]);
    if(key===selectionCountKey) return;
    selectionCountKey=key;
    cancelSelectionCount();
    const output=$('selectionBounds');
    if(selectionCountCache.has(key)) {
      output.textContent=selectionCountCache.get(key);
      return;
    }
    output.textContent='';
    let task;
    try {
      task=selectionCountWorker??=openWorker(totalsWorkerCode);
    } catch {
      output.textContent='无法统计';
      return;
    }
    selectionCountTimer=setTimeout(()=>{output.textContent='正在统计…';},100);
    function show(text) {
      clearTimeout(selectionCountTimer);
      selectionCountTimer=undefined;
      output.textContent=text;
    }
    task.onmessage=({data:{status,values}})=>{
      if(selectionCountWorker!==task) return;
      if(status==='invalid') {show('线索与标记矛盾');return;}
      const text=values.join(', ');
      if(text.length<2048) {
        if(selectionCountCache.size>=24) selectionCountCache.delete(selectionCountCache.keys().next().value);
        selectionCountCache.set(key,text);
      }
      show(text);
    };
    task.onerror=()=>{
      if(selectionCountWorker!==task) return;
      task.terminate();
      selectionCountWorker=undefined;
      show('无法统计');
    };
    task.postMessage({p,visible,known,weights});
  }

  function cancelSelectionExpression() {
    if(!selectionExpressionJob) return;
    const {timer,worker}=selectionExpressionJob;
    clearTimeout(timer);
    if(worker) {
      worker.terminate();
      selectionExpressionWorker=undefined;
    }
    selectionExpressionJob=undefined;
  }

  function updateSelectionExpression(data) {
    const job=selectionExpressionJob={};
    // 合并短时间内连续触发的操作，只整理最新选区。
    job.timer=setTimeout(()=>{
      function fail() {
        if(selectionExpressionJob!==job) return;
        cancelSelectionExpression();
        $('selectionTerms').textContent='无法整理选区';
      }
      try {
        const worker=job.worker=selectionExpressionWorker??=openWorker(expressionWorkerCode);
        worker.onmessage=({data:terms})=>{
          if(selectionExpressionJob!==job) return;
          selectionExpressionJob=undefined;
          selectionView.render(terms);
        };
        worker.onerror=worker.onmessageerror=fail;
        worker.postMessage(data);
      } catch { fail(); }
    },0);
  }

  function updateSelectionReadout() {
    const known=getGame() && selectionHistory.weights.size?selectionKnown():null;
    const {w,h,mines,ns}=getGame()?.board??{};
    // 问号格不当线索：传给线索拟合的局面里记为未开，已知格仍由 selectionKnown 按已开计入。
    const hidden=getGame()?.board.hidden, visible=hidden?.size ? getGame().visible.map((n,i)=>hidden.has(i)?-1:n) : getGame()?.visible;
    const {clueWeights,rectangleWeights}=selectionHistory;
    const key=known?JSON.stringify([w,h,mines,visible,[...known],
      [...selectionHistory.weights],[...clueWeights],[...rectangleWeights]]):null;
    if(key===selectionReadoutKey) return;
    selectionReadoutKey=key;
    const weights=known?selectionUnknownWeights(known):null;
    selectionReadout.hidden=!weights?.size;
    hoveredSelection=focusedSelection=undefined;
    cancelSelectionExpression();
    $('selectionTerms').replaceChildren();
    if(!weights?.size) {
      selectionCountKey=undefined;
      cancelSelectionCount();
      return;
    }
    // 进入游戏的局面已有可行布雷，同时满足公开线索和已确认标记。
    const clue=!isEditing()?regionSelection.singleClue(weights,clueWeights,visible,ns,known):undefined;
    if(clue) {
      selectionCountKey=undefined;
      cancelSelectionCount();
      $('selectionBounds').textContent=String(clue.total);
      if(!rectangleWeights.size) {
        selectionView.render([{...clue,label:format.coordinate(clue.clue,w)}]);
        return;
      }
    } else updateSelectionCount(known,weights);
    updateSelectionExpression({w,h,visible,known,weights,clueWeights,rectangleWeights});
  }

  function setSelectionMode(mode='') {
    selectionMode=mode;
    $('selectionAdd').ariaPressed=String(mode==='add');
    $('selectionSubtract').ariaPressed=String(mode==='subtract');
    updateSelectionAxes();
  }

  function updateSelectionAxes() {
    const active=!!selectionMode && !isEditing() && getGame()?.state==='playing';
    const disabled=!active || $('selectionMenu').disabled;
    updateAxes(active,disabled);
  }

  function selectionHistoryControls() {
    const locked=$('selectionMenu').disabled;
    $('selectionUndo').disabled=locked || !selectionHistory.canUndo;
    $('selectionRedo').disabled=locked || !selectionHistory.canRedo;
  }

  function refreshSelection() {
    selectionHistoryControls();
    updateSelectionReadout();
    onPreview();
  }

  function clearSelection(remember=false) {
    if(remember) selectionHistory.clear();
    else selectionHistory.reset();
    setSelectionMode();
    refreshSelection();
  }

  function applySelection(cells,{clue,focus,rectangle}={}) {
    const unknown=regionSelection.unknown(cells,selectionKnown());
    const sign=selectionMode==='add'?1:-1;
    if(!selectionHistory.select(unknown,clue,sign,rectangle)) return;
    if(focus!==undefined) {
      boardButtons()[getGame().focus].tabIndex=-1;
      getGame().focus=focus;
      boardButtons()[focus].tabIndex=0;
    }
    refreshSelection();
    sound(sign>0?'selectionAdd':'selectionSubtract');
  }

  function selectBoardCell(i) {
    if(!selectionMode || !getGame() || isEditing() || getGame().state!=='playing') return false;
    if($('selectionMenu').disabled) return true;
    // 问号格不是线索：点它只选它本身（已开，不进选区）。
    const clue=getGame().visible[i]>=0 && !getGame().board.hidden?.has(i)?i:undefined;
    applySelection(clue===undefined?[i]:getGame().board.ns[clue],{clue,focus:i});
    return true;
  }

  function selectBoardRectangle(left,top,right,bottom) {
    if(!selectionMode || !ready() || $('selectionMenu').disabled) return;
    const {w}=getGame().board;
    const cells=[];
    for(let y=top;y<bottom;y++) {
      for(let x=left;x<right;x++) cells.push(y*w+x);
    }
    dismissSearchResult();
    applySelection(cells,{rectangle:[left,top,right,bottom]});
  }

  selectionReadout.addEventListener('pointerover',e=>updateSelectionHover(e,e.target));
  selectionReadout.addEventListener('pointerout',e=>updateSelectionHover(e,e.relatedTarget));
  selectionReadout.addEventListener('focusin',e=>{
    focusedSelection=selectionView.tokenAt(e.target);
    onPreview();
  });
  selectionReadout.addEventListener('focusout',e=>{
    focusedSelection=selectionView.tokenAt(e.relatedTarget);
    onPreview();
  });
  const selectionLauncher=$('selectionMenu');
  for(const id of ['selectionMenu','selectionUndo','selectionRedo']) $(id).dataset.soundHandled='';
  let selectionHold, suppressSelectionClick=false;
  function stopSelectionHold() {
    clearTimeout(selectionHold?.timer);
    selectionHold=undefined;
    selectionLauncher.classList.remove('holding');
  }
  selectionLauncher.onpointerdown=e=>{
    if(e.button!==0 || !e.isPrimary || selectionLauncher.disabled) return;
    suppressSelectionClick=false;
    const timer=setTimeout(()=>{
      suppressSelectionClick=true;
      stopSelectionHold();
      if(!selectionLauncher.disabled && (selectionHistory.weights.size || selectionHistory.clueWeights.size)) {
        dismissSearchResult();
        clearSelection(true);
        sound('selectionSubtract');
      }
    },500);
    selectionHold={timer,id:e.pointerId,x:e.clientX,y:e.clientY};
    selectionLauncher.classList.add('holding');
    selectionLauncher.setPointerCapture(e.pointerId);
  };
  selectionLauncher.onpointermove=e=>{
    if(selectionHold?.id===e.pointerId && Math.hypot(e.clientX-selectionHold.x,e.clientY-selectionHold.y)>9) {
      suppressSelectionClick=true;
      stopSelectionHold();
    }
  };
  selectionLauncher.onpointerup=selectionLauncher.onpointercancel=selectionLauncher.onlostpointercapture=stopSelectionHold;
  selectionLauncher.oncontextmenu=e=>e.preventDefault();
  selectionLauncher.onclick=e=>{
    const blocked=e.detail!==0 && suppressSelectionClick;
    suppressSelectionClick=false;
    if(!blocked && !selectionLauncher.disabled) {
      sound('click');
      toggleMenu();
    }
  };
  $('selectionAdd').onclick=()=>setSelectionMode(selectionMode==='add'?'':'add');
  $('selectionSubtract').onclick=()=>setSelectionMode(selectionMode==='subtract'?'':'subtract');
  function moveSelectionHistory(action) {
    selectionHistory[action](adding=>{
      dismissSearchResult();
      refreshSelection();
      sound(adding?'selectionAdd':'selectionSubtract');
    });
  }
  $('selectionUndo').onclick=()=>moveSelectionHistory('undo');
  $('selectionRedo').onclick=()=>moveSelectionHistory('redo');
  function reset(history) {
    selectionHistory=history??regionSelection.history();
    setSelectionMode();
    hoveredSelection=focusedSelection=undefined;
    selectionReadoutKey=undefined;
    updateSelectionReadout();
  }
  function controls({game,editing,locked}) {
    $('selectionMenu').disabled=editing || !game || locked;
    updateSelectionAxes();
    selectionHistoryControls();
  }
  function showMode(editing) { $('selectionMenu').hidden=editing; }

  return {controls,showMode,reset,setSelectionMode,updateSelectionReadout,updateSelectionAxes,selectionHistoryControls,clearSelection,selectBoardCell,selectBoardRectangle,
    get active(){return !!selectionMode;},get hasWeights(){return !!selectionHistory.weights.size;},
    get hasTerms(){return !!(selectionHistory.weights.size || selectionHistory.clueWeights.size);},
    get preview(){return selectionView.preview(hoveredSelection??focusedSelection);},selectionPreview};
}

if(typeof module!=='undefined') module.exports=makeSelectionController;
