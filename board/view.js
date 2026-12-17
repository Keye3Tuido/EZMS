// 棋盘节点、坐标轴、计时和格子渲染。
function makeBoardView({$,format,icon,element,feedback,overlays,inkGlyph,selectBoardRectangle}) {
  let buttons=[], selectionAxes=[], highlightedCells=new Set(), proofPaint=0;
  const {proofDrawing,inkDrawing,confirmedInk,coefficientDepth}=overlays;

  function mount(game) {
    selectionAxes=[];
    proofPaint++;
    highlightedCells.clear();
    const root = $('board');
    root.classList.remove('celebrating');
    root.parentElement.hidden = !game;
    root.hidden = !game;
    if(!game) {
      $('size').textContent='—'; $('remaining').textContent='—'; time(game);
      root.replaceChildren(); buttons=[]; return;
    }
    const {board}=game;
    showSize(game);
    // 换到不同尺寸的棋盘时恢复 1 倍缩放，同尺寸的新局和编辑器切换保留缩放。
    if(root.style.getPropertyValue('--cols')!==String(board.w) || root.style.getPropertyValue('--rows')!==String(board.h)) {
      root.style.removeProperty('--board-zoom');
    }
    root.style.setProperty('--cols',board.w);
    root.style.setProperty('--rows',board.h);
    root.style.setProperty('--row-digits',String(board.h).length);
    root.style.setProperty('--column-letters',format.column(board.w-1).length);
    buttons = Array.from({length:board.w*board.h}, (_,i) => {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.cell = i;
      return b;
    });
    function axis(text,label,left,top,right,bottom) {
      const button=element('button','axis',text);
      button.type='button';
      button.dataset.soundHandled='';
      button.setAttribute('aria-label',label);
      button.onclick=()=>selectBoardRectangle(left,top,right,bottom);
      selectionAxes.push(button);
      return button;
    }
    const grid=document.createDocumentFragment();
    const corner=axis('','选择全盘',0,0,board.w,board.h);
    corner.innerHTML=icon('selectBoardIcon');
    grid.append(corner);
    for(let x=0;x<board.w;x++) {
      const column=format.column(x);
      const heading=axis('',`选择 ${column} 列`,x,0,x+1,board.h);
      heading.append(element('span','column-label',column));
      grid.append(heading);
    }
    for(let y=0;y<board.h;y++) {
      grid.append(axis(y+1,`选择第 ${y+1} 行`,0,y,board.w,y+1));
      for(let x=0;x<board.w;x++) grid.append(buttons[y*board.w+x]);
    }
    root.replaceChildren(grid,proofDrawing,inkDrawing);
  }

  function scrollToFocus(game) {
    const scroller=$('board').parentElement;
    const cell=buttons[game.focus ?? game.board.first];
    if(!cell) {scroller.scrollTo(0,0);return;}
    const bounds=scroller.getBoundingClientRect(), target=cell.getBoundingClientRect();
    // 上一局的载入动画可能仍在平移棋盘，按动画结束后的位置计算。
    const [shiftX=0,shiftY=0]=getComputedStyle($('board')).translate.split(' ').map(parseFloat).map(v=>v||0);
    // Use content coordinates so the previous position's scroll offsets do not affect the new view.
    const right=target.right-shiftX-bounds.left-scroller.clientLeft+scroller.scrollLeft;
    const bottom=target.bottom-shiftY-bounds.top-scroller.clientTop+scroller.scrollTop;
    scroller.scrollTo(Math.max(0,Math.ceil(right-scroller.clientWidth)),
      Math.max(0,Math.ceil(bottom-scroller.clientHeight)));
  }

  function showSize(game) {
    const {board}=game;
    $('size').textContent = `${board.w} × ${board.h} · `;
    const total = document.createElement('span'); total.id = 'totalMines'; total.textContent = `${board.mines} 雷`;
    $('size').append(total);
  }

  function time(game) {
    const timer=$('time');
    const seconds=game?.started == null ? '0' : String(Math.floor(((game.ended ?? Date.now()) - game.started)/1000));
    if(timer.textContent!==seconds) timer.textContent=seconds;
  }

  function proofClasses(highlight,activeSelectionClues) {
    const clues=new Set(highlight?.sources);
    for(const cell of activeSelectionClues) clues.add(cell);
    const safe=new Set(highlight?.safe), mines=new Set(highlight?.mines);
    const cells=new Set([...clues,...safe,...mines,...(highlight?.weights?.keys()??[])]);
    cells.delete(-1);
    return {clues,safe,mines,cells};
  }

  function paintWeight(button,weight) {
    const depth=coefficientDepth(weight);
    const next=depth?`${depth*100}%`:'';
    if(button.style.getPropertyValue('--hint-depth')!==next) button.style.setProperty('--hint-depth',next);
  }

  function renderProof(game,highlight,activeSelectionClues,{atomic=false}={}) {
    const paint=++proofPaint;
    const {clues,safe,mines,cells}=proofClasses(highlight,activeSelectionClues);
    const changes=[...new Set([...highlightedCells,...cells])];
    // 核验发布和清除旧推导要与面板同步。候选提示允许分批绘制。
    const batchSize=!atomic && highlight && buttons.length>=512 && changes.length>48 ? 32 : changes.length;
    let index=0;
    function draw() {
      if(paint!==proofPaint) return;
      for(const end=Math.min(index+batchSize,changes.length);index<end;index++) {
        const cell=changes[index];
        const button=buttons[cell];
        if(!button) continue;
        const answer=game.answers && game.judgment?.state[cell];
        button.classList.toggle('clue',clues.has(cell));
        button.classList.toggle('target-safe',safe.has(cell) || answer==='safe');
        button.classList.toggle('target-mine',mines.has(cell) || answer==='mine');
        paintWeight(button,highlight?.weights?.get(cell));
        if(cells.has(cell)) highlightedCells.add(cell);
        else highlightedCells.delete(cell);
      }
      if(index<changes.length) requestAnimationFrame(draw);
    }
    $('totalMines').classList.toggle('clue-total',clues.has(-1));
    if(batchSize<changes.length) requestAnimationFrame(draw);
    else draw();
  }

  function render(game,editing,highlight,activeSelectionClues,hasTotal=true) {
    proofPaint++;
    const {board,visible,flags,state,focus} = game;
    const first=new Set(board.opening);
    const {clues,safe,mines,cells}=proofClasses(highlight,activeSelectionClues);
    highlightedCells=cells;
    let revealed=0;
    for (const [i,b] of buttons.entries()) {
      const n = visible[i], mine=editing && !game.numbers && board.bombs[i];
      // 问号格：已开、安全，数字不公开。
      const hiddenClue=n>=0 && board.hidden?.has(i);
      const marked = flags.has(i) || (!editing && state === 'won' && n < 0);
      const label = mine ? (marked?'雷，有旗':'雷') : hiddenClue ? (marked?'问号，安全，数字未知，有旗':'问号，安全，数字未知') : n >= 0 ? (n || '空白') : marked ? '旗' : '未开';
      const marks = ['cell', n >= 0 ? 'open' : 'covered'];
      if (first.has(i)) marks.push('first');
      if (hiddenClue) marks.push('hidden-clue');
      else if (n > 0) marks.push(`n${n}`);
      if (marked) marks.push('flagged');
      if (mine) marks.push('edit-mine');
      if (clues.has(i)) marks.push('clue');
      const answer=game.answers && game.judgment?.state[i];
      if (safe.has(i) || answer==='safe') marks.push('target-safe');
      if (mines.has(i) || answer==='mine') marks.push('target-mine');
      let body = mine ? icon('mine')+(marked?`<span class="edit-flag">${icon('flag')}</span>`:'') : marked ? icon('flag') : hiddenClue ? '<span class="cell-number">?</span>' : n > 0 || n===0 && editing && game.numbers ? `<span class="cell-number">${n}</span>` : '';
      const confirmed=game.manual?.marked.get(i);
      paintWeight(b,highlight?.weights?.get(i));
      const red=n<0?confirmedInk(game,i,editing):undefined;
      const blue=n<0?game.notes.layers.blue.get(i):undefined;
      const archived=n<0?game.notes.layers.archivedBlue.get(i):undefined;
      if(blue) {
        if(blue.symbol!=='x') body+=inkGlyph(blue.symbol);
        if(blue.level>1) body+=`<sub class="ink-rank" aria-hidden="true">${blue.level}</sub>`;
      }
      if(archived) body+=`<svg class="archived-note" viewBox="0 0 12 12" aria-hidden="true">${archived.symbol==='o'?'<circle cx="6" cy="6" r="4"/>':'<path d="M2 10L10 2"/>'}</svg>`;
      if (b.classList.contains('proof-preview')) marks.push('proof-preview');
      const opening=b.classList.contains('covered') && n>=0;
      const flagPlaced=b.classList.contains('cell') && marked && !b.classList.contains('flagged');
      if (b.className !== marks.join(' ')) b.className = marks.join(' ');
      if (b.dataset.body !== body) { b.innerHTML = body; b.dataset.body = body; }
      if(opening) feedback.tile('open',b,Math.min(revealed++*12,108));
      if(flagPlaced && !mine) {
        feedback.visual('flag',b.querySelector('.icon'),65);
        feedback.tile('flagSet',b,155);
      }
      const tabIndex=i===focus?0:-1;
      if(b.getAttribute('tabindex')!==String(tabIndex)) b.tabIndex=tabIndex;
      const accessibleLabel=`${format.coordinate(i,board.w)} ${label}${first.has(i) ? '，开局给出' : ''}${confirmed==='mine'?'，已确认有雷':confirmed==='safe'?'，已确认安全':red?`，红色笔记：${red.symbol==='x'?'雷':'安全'}`:''}${blue?`，蓝色 ${blue.symbol}${blue.level>1?` ${blue.level} 层`:''}`:''}${archived?`，绿色持久标${archived.symbol==='o'?'雷':'安全'}`:''}`;
      if(b.getAttribute('aria-label')!==accessibleLabel) b.setAttribute('aria-label',accessibleLabel);
    }
    const total=$('totalMines'), totalText=hasTotal?`${board.mines} 雷`:'— 雷';
    if(total.textContent!==totalText) total.textContent=totalText;
    const remaining=$('remaining'), remainingText=!hasTotal?'—':!editing && state==='won'?'0':String(board.mines-flags.size);
    if(remaining.textContent!==remainingText) remaining.textContent=remainingText;
    total.classList.toggle('clue-total', clues.has(-1));
    // 动画模式棋盘上方的图标计数：剩余雷数与当前旗数。
    const hudMines=$('hudMines'), hudFlags=$('hudFlags'), flagText=String(flags.size);
    if(hudMines.textContent!==remainingText) hudMines.textContent=remainingText;
    if(hudFlags.textContent!==flagText) hudFlags.textContent=flagText;
    overlays.paintInk(game,editing);
    time(game);
  }

  // 通关效果：整个棋盘作为目标，一圈由中心向四周扩散，数字和旗子依次放大再缩回，并带金色光环（styles/motion.css）。
  // 这里只给棋格写到中心的归一化距离 --d（0 为中心，1 为最远的角），换局时 mount 清除。
  function celebrate(game) {
    const {w,h}=game.board, cx=(w-1)/2, cy=(h-1)/2, far=Math.hypot(cx,cy)||1;
    for(const [i,b] of buttons.entries()) b.style.setProperty('--d',(Math.hypot(i%w-cx,Math.floor(i/w)-cy)/far).toFixed(3));
    const root=$('board');
    root.classList.remove('celebrating');
    void root.offsetWidth;
    root.classList.add('celebrating');
  }

  function updateAxes(active,disabled) {
    $('board').classList.toggle('selecting',active);
    for(const axis of selectionAxes) {
      axis.disabled=disabled;
      axis.setAttribute('aria-hidden',String(!active));
    }
  }

  return {mount,render,renderProof,celebrate,scrollToFocus,showSize,time,updateAxes,get buttons() {return buttons;}};
}
