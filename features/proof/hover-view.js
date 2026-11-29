'use strict';

function makeProofHoverView({$,document,proofPanel,boardView,boardOverlays,feedback,proofTargets,proofRows,
  getGame,getProofHighlight,getSelectionPreview,getDefaultSelection}) {
  let hoveredProof, focusedProof, pinnedProof;
  let activeProofRow;
  let activeAreaPreview = null, activeSelectionClues=[];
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
    const next=proof??token?.preview??getDefaultSelection();
    if(next===activeAreaPreview) return;
    for(const v of activeAreaPreview?.cells??[]) boardView.buttons[v]?.classList.remove('proof-preview');
    activeAreaPreview=next;
    for(const v of next?.cells??[]) boardView.buttons[v]?.classList.add('proof-preview');
    $('totalMines')?.classList.toggle('proof-hover',!!next?.total);
    boardOverlays.paintProofAreas(getGame(),activeAreaPreview);
  }

  function clearProofHover() {
    pinnedProof?.setAttribute('aria-pressed','false');
    hoveredProof=focusedProof=pinnedProof=undefined;
    updateProofPreview();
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
    if(pinnedProof?.classList.contains('cancellation-chip')) pinnedProof.setAttribute('aria-pressed','false');
    pinnedProof=pinnedProof===target?undefined:target;
    if(pinnedProof?.classList.contains('cancellation-chip')) pinnedProof.setAttribute('aria-pressed','true');
    updateProofPreview();
  },true);

  return {updateProofPreview,clearProofHover,get areaPreview(){return activeAreaPreview;},
    get selectionClues(){return activeSelectionClues;}};
}

if(typeof module!=='undefined') module.exports=makeProofHoverView;
