'use strict';

function makeProofHoverView({$,document,proofPanel,boardView,boardOverlays,feedback,proofTargets,proofRows,
  getGame,getProofHighlight,getSelectionPreview,getDefaultSelection}) {
  let hoveredProof, focusedProof, pinnedProof, pinnedPreview, chainAnchor;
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
    const transient=hoveredProof??focusedProof;
    const target=transient??pinnedProof;
    const row=target?.closest('.proof-line');
    if(row!==activeProofRow) {
      activeProofRow?.classList.remove('proof-active');
      row?.classList.add('proof-active');
      activeProofRow=row;
    }
    const proof=transient ? proofTargets.get(transient)??proofRows.get(transient) : pinnedPreview;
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

  const previewFor=target=>proofTargets.get(target)??proofRows.get(target);
  function attachPin(target) {
    if(pinnedProof?.classList.contains('cancellation-chip')) pinnedProof.setAttribute('aria-pressed','false');
    pinnedProof=target;
    if(target?.classList.contains('cancellation-chip')) target.setAttribute('aria-pressed','true');
  }
  function pin(target,preview=previewFor(target)) {
    attachPin(target);
    pinnedPreview=preview;
    chainAnchor=undefined;
  }

  const includesCells=(outer,inner)=>[...inner].every(cell=>outer.has(cell));
  function sameAreas(before,after) {
    return before && after && before.total===after.total && before.areas.length===after.areas.length &&
      before.areas.every((area,i)=>area.size===after.areas[i].size && includesCells(after.areas[i],area));
  }
  function sameWeights(before,after) {
    return (before.weights?.size??0)===(after.weights?.size??0) &&
      (!before.weights || [...before.weights].every(([cell,weight])=>after.weights?.get(cell)===weight));
  }

  const rowOf=node=>node.closest('.proof-line');
  const formulaOf=row=>row?.querySelector('.formula')?.textContent;
  const section=node=>['.formula','.proof-note','.proof-top','.proof-body'].find(selector=>node.closest(selector));
  const conclusionKinds=['conclusion-safe','conclusion-mine'];

  function describeAnchor(node) {
    const row=rowOf(node), part=section(node), token=proofTargets.has(node);
    const container=part && node.closest(part);
    return {
      preview:previewFor(node), rowPreview:proofRows.get(row), token, part,
      cancellation:node.classList.contains('cancellation-chip'), label:token?node.textContent:undefined,
      formula:formulaOf(row), note:row?.querySelector('.proof-note')?.textContent,
      kind:conclusionKinds.filter(kind=>row?.classList.contains(kind)).join(' '),
      previous:formulaOf(row?.previousElementSibling), next:formulaOf(row?.nextElementSibling),
      rowIndex:row?.parentElement ? Array.from(row.parentElement.children).indexOf(row) : -1,
      operandIndex:token && container ? Array.from(container.querySelectorAll('.proof-cell')).indexOf(node) : -1,
    };
  }

  function sameProjection(before,after) {
    const roles=Math.max(before.areas.length,after.areas.length);
    for(const cell of before.cells) {
      if(Math.abs(before.weights?.get(cell)??1)!==Math.abs(after.weights?.get(cell)??1)) return false;
      for(let i=0;i<roles;i++) {
        if(!!before.areas[i]?.has(cell)!==!!after.areas[i]?.has(cell)) return false;
      }
    }
    return true;
  }

  function canAttach(anchor,candidate) {
    const {preview}=candidate;
    if(!preview || candidate.token!==anchor.token || candidate.cancellation!==anchor.cancellation) return false;
    if(anchor.cancellation) return sameAreas(anchor.preview,preview) && sameWeights(anchor.preview,preview);
    if(anchor.token) {
      return sameAreas(pinnedPreview,preview) &&
        (anchor.label===candidate.label || anchor.part==='.formula' && candidate.part==='.formula');
    }
    if(pinnedPreview.total!==preview.total || !includesCells(preview.cells,pinnedPreview.cells)) return false;
    const sameInk=sameProjection(pinnedPreview,preview);
    if(preview.cells.size===pinnedPreview.cells.size) return sameInk;
    if(!preview.conclusionCells || !pinnedPreview.cells.size) return false;
    // 结论扩大时，保留原运算范围，或保留已确实并入这个结论的区域。
    return sameInk || includesCells(preview.conclusionCells,pinnedPreview.cells);
  }

  function resolveAnchor(anchor) {
    const selector=anchor.token?'.proof-cell':'.proof-line';
    let options=Array.from(proofPanel.querySelectorAll(selector))
      .filter(node=>!node.closest('[hidden],[inert]'))
      .map(node=>({node,...describeAnchor(node)})).filter(candidate=>canAttach(anchor,candidate));
    function prefer(test) {
      if(options.length<=1) return;
      const preferred=options.filter(test);
      if(preferred.length) options=preferred;
    }
    // 先贴回原式。式子被改写时，用途比区域的显示名称更可靠。
    prefer(candidate=>candidate.part===anchor.part && candidate.formula===anchor.formula);
    prefer(candidate=>candidate.part===anchor.part);
    prefer(candidate=>sameAreas(pinnedPreview,candidate.preview));
    prefer(candidate=>candidate.kind===anchor.kind);
    if(anchor.token) prefer(candidate=>sameAreas(anchor.rowPreview,candidate.rowPreview));
    prefer(candidate=>candidate.label===anchor.label);
    prefer(candidate=>sameWeights(anchor.preview,candidate.preview));
    // 同一式子可以在另一条推导路径再次出现。用原来的上下文和位置辨别。
    prefer(candidate=>candidate.formula===anchor.formula && candidate.note===anchor.note);
    prefer(candidate=>candidate.formula===anchor.formula && candidate.previous===anchor.previous && candidate.next===anchor.next);
    prefer(candidate=>candidate.formula===anchor.formula && candidate.rowIndex===anchor.rowIndex);
    if(anchor.token) prefer(candidate=>candidate.formula===anchor.formula && candidate.operandIndex===anchor.operandIndex);
    return options.length===1 ? options[0].node : undefined;
  }

  function replaceChainKeepingPin(replace) {
    // 临时并入更大的式子时，下一阶段仍优先找回用户点按的原式。
    chainAnchor??=describeAnchor(pinnedProof);
    hoveredProof=focusedProof=undefined;
    const result=replace();
    attachPin(resolveAnchor(chainAnchor));
    updateProofPreview();
    return result;
  }

  function replaceKeepingPin(replace, chain=false) {
    if(chain && pinnedPreview) return replaceChainKeepingPin(replace);
    const old=pinnedProof;
    if(!old) {
      clearProofHover();
      return replace();
    }
    const token=proofTargets.has(old), previews=token?proofTargets:proofRows;
    const selected=pinnedPreview, previous=previews.get(old);
    const cancellation=old.classList.contains('cancellation-chip');
    const row=rowOf(old);
    const formulaText=row?.querySelector('.formula')?.textContent;
    const oldSection=section(old);
    const selector=token?'.proof-cell':'.proof-line';
    function matchesArea(node) {
      const preview=previews.get(node);
      if(!sameAreas(previous,preview)) return false;
      if(!token) return true;
      return old.textContent===node.textContent && cancellation===node.classList.contains('cancellation-chip') &&
        (!cancellation || sameWeights(previous,preview));
    }
    const samePosition=node=>section(node)===oldSection && rowOf(node)?.querySelector('.formula')?.textContent===formulaText;
    const previousPositions=[...proofPanel.querySelectorAll(selector)].filter(node=>matchesArea(node) && samePosition(node));
    hoveredProof=focusedProof=undefined;
    const result=replace();
    const candidates=[...proofPanel.querySelectorAll(selector)];
    const matches=candidates.filter(matchesArea);
    const positions=matches.filter(samePosition);
    // 重复出现的同一区域跟随原公式及出现次序，绘制权重只用于消除歧义。
    let matching=positions.length===previousPositions.length ? positions[previousPositions.indexOf(old)] : undefined;
    if(!matching) {
      const sameSection=matches.filter(node=>section(node)===oldSection);
      const sameRowArea=token ? sameSection.filter(node=>sameAreas(proofRows.get(row),proofRows.get(rowOf(node)))) : [];
      const alternatives=[positions,sameRowArea,sameSection,matches].find(group=>group.length)??[];
      const weighted=alternatives.filter(node=>sameWeights(previous,previews.get(node)));
      if(alternatives.length===1) matching=alternatives[0];
      else if(weighted.length===1) matching=weighted[0];
    }
    if(!matching && !token && !matches.length && selected.cells.size) {
      const kinds=conclusionKinds.filter(kind=>row.classList.contains(kind));
      if(kinds.length) {
        const covering=candidates.filter(node=>{
          const preview=proofRows.get(node);
          return preview && kinds.every(kind=>node.classList.contains(kind)) &&
            selected.total===preview.total && includesCells(preview.cells,selected.cells);
        });
        if(covering.length===1) matching=covering[0];
      }
    }
    pin(matching,matching?selected:undefined);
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
    if(pinnedPreview && !proofAt(e.target,true)) clearProofHover();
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
    let cancelsPin=pinnedProof===target;
    if(!pinnedProof && chainAnchor) {
      // 补齐后可能有多个同一区域。由用户点按确认要取消的区域，不自动选中某一行。
      const candidate=describeAnchor(target);
      cancelsPin=candidate.part===chainAnchor.part && canAttach(chainAnchor,candidate);
    }
    pin(cancelsPin?undefined:target);
    updateProofPreview();
  },true);

  return {updateProofPreview,clearProofHover,replaceKeepingPin,
    get areaPreview(){return previewGame===getGame() && previewButtons===boardView.buttons?paintedAreaPreview:null;},
    get selectionClues(){return activeSelectionClues;}};
}

if(typeof module!=='undefined') module.exports=makeProofHoverView;
