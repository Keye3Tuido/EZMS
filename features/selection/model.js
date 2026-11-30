function makeRegionSelection(adj,{addWeight,unknown,regionTerms,singleClue,readout}) {
  function history() {
    const weights=new Map(), clueWeights=new Map(), rectangleWeights=new Map();
    const past=[], future=[];

    function write(change,direction) {
      for(const [layer,cell,amount] of change) addWeight(layer,cell,amount*direction);
    }

    function record(change,adding) {
      if(!change.length) return false;
      write(change,1);
      past.push({change,adding});
      future.length=0;
      return true;
    }

    function move(from,to,undo,onChange) {
      if(!from.length) return false;
      const entry=from.pop();
      write(entry.change,undo?-1:1);
      to.push(entry);
      onChange?.(undo?!entry.adding:entry.adding);
      return true;
    }

    return {
      weights,clueWeights,rectangleWeights,
      select(cells,clue,amount,rectangle) {
        const change=cells.map(cell=>[weights,cell,amount]);
        if(clue!==undefined) change.push([clueWeights,clue,amount]);
        if(rectangle && cells.length) change.push([rectangleWeights,rectangle.join(','),amount]);
        return record(change,amount>0);
      },
      clear() {
        const change=[weights,clueWeights,rectangleWeights].flatMap(layer=>
          [...layer].map(([cell,amount])=>[layer,cell,-amount]));
        return record(change,false);
      },
      reset() {
        weights.clear();
        clueWeights.clear();
        rectangleWeights.clear();
        past.length=0;
        future.length=0;
      },
      get canUndo() {return past.length>0;},
      get canRedo() {return future.length>0;},
      undo(onChange) {return move(past,future,true,onChange);},
      redo(onChange) {return move(future,past,false,onChange);}
    };
  }

  function bounds(weights, known) {
    let min=0,max=0;
    for(const [cell,coefficient] of weights) {
      if(known.has(cell)) {
        min+=coefficient*known.get(cell);
        max+=coefficient*known.get(cell);
      } else {
        min+=Math.min(0,coefficient);
        max+=Math.max(0,coefficient);
      }
    }
    return {min,max,positive:[...weights].filter(([,n])=>n>0).map(([i])=>i),
      negative:[...weights].filter(([,n])=>n<0).map(([i])=>i)};
  }

  function knownCells({visible,flags,proven,manual,red}) {
    const known=new Map();
    for(let cell=0;cell<visible.length;cell++) if(visible[cell]>=0) known.set(cell,0);
    for(const cell of flags) known.set(cell,1);
    for(const cell of proven) known.set(cell,1);
    for(const [cell,kind] of manual) known.set(cell,kind==='mine'?1:0);
    for(const [cell,mark] of red) known.set(cell,mark.symbol==='x'?1:0);
    return known;
  }

  return {history,bounds,singleClue,readout,regionTerms,unknown,knownCells,area:(cell,opened,width)=>opened[cell]>=0?adj(width,opened.length/width)[cell]:[cell]};
}

if(typeof module!=='undefined') {
  const makeSelectionExpression=require('./expression');
  module.exports=adj=>makeRegionSelection(adj,makeSelectionExpression());
}
