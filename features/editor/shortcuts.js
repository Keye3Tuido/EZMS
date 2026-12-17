'use strict';

function bindEditorShortcuts({$,document,getGame,isEditing,isBusy,isWriting,dismissSearchResult,editCell}) {
  const board=$('board');
  const editorShortcutTools=new Map([['m','mine'],['o','open'],['f','flag']]);
  document.addEventListener('keydown',e=>{
    if(!getGame() || !isEditing() || isBusy() || $('seedDialog').open || e.defaultPrevented || e.isComposing ||
       e.ctrlKey || e.metaKey || e.altKey || e.target.isContentEditable || e.target.closest('input,textarea,select')) return;
    let tool, value;
    if(getGame().numbers) {
      if(e.key==='?') value='?';
      else if(/^[0-8]$/.test(e.key)) value=Number(e.key);
      else if(e.key==='Delete' || e.key==='Backspace') value=-1;
      else return;
      tool='number';
    } else {
      if(isWriting()) return;
      tool=e.key==='?'?'question':editorShortcutTools.get(e.key.toLowerCase());
      if(!tool) return;
    }
    const cell=board.querySelector('[data-cell]:hover') ?? e.target.closest('[data-cell]');
    if(!cell || !board.contains(cell)) return;
    e.preventDefault();
    if(e.repeat) return;
    dismissSearchResult();
    editCell(Number(cell.dataset.cell),tool,value);
  });
}
