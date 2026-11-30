'use strict';

function makeProofHoverView({$,document,proofPanel,boardView,boardOverlays,feedback,proofTargets,proofRows,
  getGame,getProofHighlight,getSelectionPreview,getDefaultSelection}) {
  let hoveredProof, focusedProof, pinnedProof;
  let activeProofRow;
  let activeAreaPreview=null, paintedAreaPreview=null, activeSelectionClues=[];
  let previewButtons, previewGame, previewPaint=0;
  const paintedCells=new Set();

  function paintPreview(next) {
    const buttons=boardView.buttons, game=getGame();
    if(next===activeAreaPreview && game===previewGame && buttons===previewButtons) return;
    if(buttons!==previewButtons) {
      previewButtons=buttons;
      paintedCells.clear();
    }
    activeAreaPreview=next;
    previewGame=game;
    const draw=++previewPaint, cells=next?.cells??new Set();
    const changes=[...paintedCells].filter(cell=>!cells.has(cell));
    for(const cell of cells) if(!paintedCells.has(cell)) changes.push(cell);
    const batched=changes.length>48 || cells.size>48 || paintedCells.size>48;
    const current=()=>draw===previewPaint && buttons===boardView.buttons && game===getGame();
    let index=0;
    function paintCells() {
      if(!current()) return;
      const end=batched?Math.min(index+32,changes.length):changes.length;
      for(;index<end;index++) {
        const cell=changes[index], selected=cells.has(cell);
        buttons[cell]?.classList.toggle('proof-preview',selected);
        if(selected) paintedCells.add(cell); else paintedCells.delete(cell);
      }
      if(index<changes.length) requestAnimationFrame(paintCells);
    }
    function paintOutline() {
      if(!current()) return;
      // Read board geometry before changing cell classes, so the contour does not force their layout.
      boardOverlays.paintProofAreas(game,next);
      paintedAreaPreview=next;
      $('totalMines')?.classList.toggle('proof-hover',!!next?.total);
      if(batched && changes.length) requestAnimationFrame(paintCells);
      else paintCells();
    }
    if(batched) requestAnimationFrame(paintOutline);
    else paintOutline();
  }
  function updateProofPreview() {
    const target=hoveredProof??focusedProof??pinnedProof;
    const row=target?.closest('.proof-line');
    if(row!==activeProofRow) {
      activeProofRow?.classList.remove('proof-active');
      row?.classList.add('proof-active');
      activeProofRow=row;
    }
    const proof=proofTargets.get(target)??proofRows.get(target);
    const token=getSelectionPreview();
    const clues=proof?[]:token?.clues??[];
    if(clues!==activeSelectionClues) {
      const hintClues=new Set(getProofHighlight()?.sources);
      for(const cell of activeSelectionClues) {
        if(!hintClues.has(cell)) boardView.buttons[cell]?.classList.remove('clue');
      }
      for(const cell of clues) boardView.buttons[cell]?.classList.add('clue');
      activeSelectionClues=clues;
    }
    paintPreview(proof??token?.preview??getDefaultSelection());
  }

  function clearProofHover() {
    pin();
    hoveredProof=focusedProof=undefined;
    updateProofPreview();
  }

  function pin(target) {
    if(pinnedProof?.classList.contains('cancellation-chip')) pinnedProof.setAttribute('aria-pressed','false');
    pinnedProof=target;
    if(target?.classList.contains('cancellation-chip')) target.setAttribute('aria-pressed','true');
  }

  function replaceKeepingPin(replace) {
    const old=pinnedProof;
    if(!old) {
      clearProofHover();
      return replace();
    }
    const token=proofTargets.has(old), previews=token?proofTargets:proofRows;
    const before=previews.get(old);
    hoveredProof=focusedProof=undefined;
    const result=replace();
    const matching=[...proofPanel.querySelectorAll(token?'.proof-cell':'.proof-line')].find(node=>{
      const after=previews.get(node);
      if(!after || before.total!==after.total || before.areas.length!==after.areas.length ||
        (before.weights?.size??0)!==(after.weights?.size??0)) return false;
      if(token && (old.textContent!==node.textContent ||
        old.classList.contains('cancellation-chip')!==node.classList.contains('cancellation-chip'))) return false;
      return before.areas.every((area,i)=>area.size===after.areas[i].size && [...area].every(cell=>after.areas[i].has(cell))) &&
        (!before.weights || [...before.weights].every(([cell,weight])=>after.weights?.get(cell)===weight));
    });
    pin(matching);
    updateProofPreview();
    return result;
  }

  let touchProof=false;
  function proofAt(target,includeRow) {
    if(!proofPanel.contains(target)) return;
    const token=target?.closest?.('.proof-cell');
    if(proofTargets.has(token)) return token;
    if(!includeRow) return;
    const row=target?.closest?.('.proof-line');
    if(proofRows.has(row)) return row;
  }
  function hoverProof(e,target) {
    if(e.pointerType!=='mouse') return;
    hoveredProof=proofAt(target,true);
    updateProofPreview();
  }
  proofPanel.addEventListener('pointerover',e=>hoverProof(e,e.target));
  proofPanel.addEventListener('pointerout',e=>hoverProof(e,e.relatedTarget));
  proofPanel.addEventListener('focusin',e=>{
    focusedProof=e.target.matches(':focus-visible')?proofAt(e.target,false):undefined;
    updateProofPreview();
  });
  proofPanel.addEventListener('focusout',()=>{focusedProof=undefined;updateProofPreview();});
  document.addEventListener('pointerdown',e=>{
    touchProof=e.pointerType==='touch' || e.pointerType==='pen';
  });
  document.addEventListener('click',e=>{
    if(e.defaultPrevented) return;
    if(pinnedProof && !proofAt(e.target,true)) clearProofHover();
  },true);
  proofPanel.addEventListener('click',e=>{
    const direct=e.detail!==0 && touchProof;
    const target=proofAt(e.target,direct);
    if(!target || (!direct && !target.classList.contains('cancellation-chip'))) return;
    if(direct) {
      // A tap previews in place; it must not move focus to the board.
      e.preventDefault();e.stopPropagation();
      if(!e.target.closest('button')) feedback.sound('click');
      hoveredProof=focusedProof=undefined;
    }
    pin(pinnedProof===target?undefined:target);
    updateProofPreview();
  },true);

  return {updateProofPreview,clearProofHover,replaceKeepingPin,
    get areaPreview(){return previewGame===getGame() && previewButtons===boardView.buttons?paintedAreaPreview:null;},
    get selectionClues(){return activeSelectionClues;}};
}

if(typeof module!=='undefined') module.exports=makeProofHoverView;
