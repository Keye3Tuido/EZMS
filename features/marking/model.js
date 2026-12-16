// 红蓝标记历史、手动确认批次及草稿标记校验。
function makeMarkHistory() {
  const layers={red:new Map(),blue:new Map(),archivedBlue:new Map()}, past=[], future=[];
  const same=(a,b)=>a?.symbol===b?.symbol && a?.level===b?.level;
  function record(change) {
    if(Array.isArray(change) && !change.length) return false;
    past.push(change); future.length=0; return true;
  }
  function write(change,undo=false) {
    const confirmation=!Array.isArray(change);
    if(confirmation) change.apply(undo);
    const edits=confirmation?change.edits:change;
    for(const [color,cell,before,after] of edits) {
      const value=undo?before:after;
      if(value) layers[color].set(cell,value); else layers[color].delete(cell);
    }
    return confirmation?'confirmation':true;
  }
  function move(from,to,undo,onChange) {
    if(!from.length) return;
    const change=from.pop();
    to.push(change);
    const result=write(change,undo);
    if(!onChange) return result;
    if(result==='confirmation') {
      if(change.flagOnly) onChange('flag',undo);
      else onChange('confirmation',!undo);
    } else {
      // A red edit can also replace blue notes. Give the red edit its own feedback.
      const redEdits=change.filter(([color])=>color==='red');
      const edits=redEdits.length?redEdits:change;
      const adding=edits.some(([, ,before,after])=>undo?before:after);
      onChange(redEdits.length?'red':'blue',adding);
    }
    return result;
  }
  function removeNotesAt(cell) {
    const edits=[];
    for(const color of ['blue','archivedBlue']) {
      const before=layers[color].get(cell);
      if(before) edits.push([color,cell,before,undefined]);
    }
    return edits;
  }
  function cellEdits(color,cell,after) {
    if(color!=='red' && after && layers.red.has(cell)) return [];
    const before=layers[color].get(cell);
    if(same(before,after)) return [];
    const edits=[[color,cell,before,after]];
    if(color==='red' && after) edits.push(...removeNotesAt(cell));
    return edits;
  }
  function edit(color,entries) {
    const change=entries.flatMap(([cell,after])=>cellEdits(color,cell,after));
    write(change); return record(change);
  }
  return {
    layers,edit,
    recordConfirmation(apply,cells,flagOnly) {
      const edits=[...cells].flatMap(removeNotesAt);
      const change={apply,edits,flagOnly};
      write(change);
      record(change);
    },
    discardConfirmations() {
      for(const stack of [past,future]) for(let i=stack.length-1;i>=0;i--) {
        if(!Array.isArray(stack[i])) stack.splice(i,1);
      }
    },
    discardRedo() {future.length=0;},
    // 批量操作失败时整体回退：快照含三层标记和撤销、重做两个栈，restore 后与快照时完全一致。
    snapshot() {
      return {layers:Object.fromEntries(Object.entries(layers).map(([color,map])=>[color,new Map(map)])),past:[...past],future:[...future]};
    },
    restore(saved) {
      for(const [color,map] of Object.entries(layers)) {
        map.clear();
        for(const [cell,mark] of saved.layers[color]) map.set(cell,mark);
      }
      past.splice(0,past.length,...saved.past);
      future.splice(0,future.length,...saved.future);
    },
    stroke(color,start,mark) {
      const after=same(layers[color].get(start),mark)?undefined:mark;
      const seen=new Set(), change=[];
      let finished=false;
      return {
        visit(cell) {
          if(finished || seen.has(cell)) return false;
          seen.add(cell);
          const edits=cellEdits(color,cell,after);
          if(!edits.length) return false;
          change.push(...edits);
          write(edits);
          return true;
        },
        finish() {if(!finished) {finished=true;return record(change);}},
        // 放弃整笔：按相反顺序恢复各格原值，不记入撤销历史。
        cancel() {
          if(finished) return false;
          finished=true;
          write([...change].reverse(),true);
          return change.length>0;
        }
      };
    },
    discardRed(cells) {
      for(const cell of cells) layers.red.delete(cell);
    },
    discardCells(cells) {
      const discarded=new Set(cells);
      for(const layer of Object.values(layers)) for(const cell of discarded) layer.delete(cell);
      // Opening a cell must not bring its marks back through undo or redo.
      const retained=([,cell])=>!discarded.has(cell);
      for(const stack of [past,future]) for(let i=stack.length-1;i>=0;i--) {
        const change=stack[i];
        if(!Array.isArray(change)) {
          change.edits=change.edits.filter(retained);
          continue;
        }
        const edits=change.filter(retained);
        if(edits.length) stack[i]=edits; else stack.splice(i,1);
      }
    },
    clear(color) {return edit(color,[...layers[color].keys()].map(i=>[i]));},
    clearBlue() {
      const color=layers.blue.size?'blue':'archivedBlue';
      return edit(color,[...layers[color].keys()].map(i=>[i]));
    },
    archiveBlue(covered=()=>true) {
      const change=[];
      const initialize=![...layers.archivedBlue.keys()].some(covered);
      let archived=false;
      for(const [cell,mark] of layers.blue) {
        change.push(['blue',cell,mark,undefined]);
        if(!covered(cell)) continue;
        const symbol=['x','o'].includes(mark.symbol)?'o':['s','/'].includes(mark.symbol)?'/':null;
        if(!symbol) continue;
        const before=layers.archivedBlue.get(cell);
        if(!initialize && !before) continue;
        if(before?.symbol!==symbol) {
          change.push(['archivedBlue',cell,before,before?undefined:{symbol,level:0}]);
          archived=true;
        }
      }
      write(change);
      return record(change)?(archived?'archived':'cleared'):false;
    },
    clearDeductions(level) {
      const advanced=[...layers.blue].filter(([,m])=>m.level>1);
      const rank=level??advanced.reduce((n,[,m])=>Math.max(n,m.level),0);
      return edit('blue',advanced.filter(([,m])=>m.level===rank && ['o','/'].includes(m.symbol)).map(([i])=>[i]));
    },
    get canUndo() {return !!past.length;}, get canRedo() {return !!future.length;},
    undo(onChange) {return move(past,future,true,onChange);},
    redo(onChange) {return move(future,past,false,onChange);}
  };
}

function makeManualBatch(state,flags,selectTargets,history) {
  const marked=new Map();
  let targets;
  function refreshTargets() {targets=selectTargets(state,flags);}
  function done() {return targets.size>0 && marked.size===targets.size;}
  function record(entries,from) {
    const wrong=entries.find(([i,kind])=>state[i]!==kind);
    if(wrong) return {wrong:wrong[0],state:state[wrong[0]]};
    const additions=new Map(entries.filter(([i])=>targets.has(i) && !marked.has(i)));
    const movesFlag=from!==undefined && flags.has(from);
    if(additions.size || movesFlag) {
      const apply=undo=>{
        if(movesFlag) {
          if(undo) flags.add(from); else flags.delete(from);
          refreshTargets();
        }
        for(const [i,kind] of additions) {
          if(undo) marked.delete(i); else marked.set(i,kind);
        }
      };
      if(history) history.recordConfirmation(apply,additions.keys(),movesFlag && !additions.size); else apply(false);
    }
    return {done:done(),total:targets.size};
  }
  refreshTargets();
  return {
    marked,refreshTargets,
    get total() {return targets.size;},
    get done() {return done();},
    record(cells,kind,from) {return record(cells.map(i=>[i,kind]),from);},
    recordStep(safe,mines) {
      return record([...safe.map(i=>[i,'safe']),...mines.map(i=>[i,'mine'])]);
    },
    cells(kind) {return [...marked].filter(([,value])=>value===kind).map(([i])=>i).sort((a,b)=>a-b);}
  };
}

// A staged step has exactly two UI phases: collect every red mark, then commit the complete batch.
function manualStepAction(batch) {
  return batch?.done ? 'commit' : 'stage';
}

function checkPositionMarks(state,flags,red) {
  const issues=[];
  const check=(cell,expected,mark)=>{
    const actual=state[cell];
    if(actual===expected || expected==='safe' && actual==='open') return;
    issues.push({cell,mark,conflict:actual==='open' || actual==='safe' || actual==='mine'});
  };
  for(const cell of flags) check(cell,'mine','flag');
  for(const [cell,mark] of red) check(cell,mark.symbol==='x'?'mine':'safe',mark.symbol==='x'?'cross':'slash');
  return issues;
}

function restoreManualMarks(state,flags,selectTargets,notes) {
  const batch=makeManualBatch(state,flags,selectTargets,notes);
  for(const [cell,mark] of notes.layers.red) batch.record([cell],mark.symbol==='x'?'mine':'safe');
  notes.discardRed(notes.layers.red.keys());
  return batch.marked.size?batch:null;
}

if(typeof module!=='undefined') module.exports={makeMarkHistory,makeManualBatch,manualStepAction,checkPositionMarks,restoreManualMarks};
