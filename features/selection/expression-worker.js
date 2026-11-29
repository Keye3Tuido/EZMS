'use strict';

function makeSelectionExpressionWorkerCode(makeSelectionExpression,makeProofFormat) {
  return `
          ${makeSelectionExpression.toString()}
          ${makeProofFormat.toString()}
          const engine=makeMinesEngine();
          const selection=makeSelectionExpression();
          const format=makeProofFormat();
          onmessage=({data:{w,h,visible,known,weights,clueWeights,rectangleWeights}})=>{
            const regionVisible=visible.map((value,cell)=>known.has(cell)?0:value);
            const partition=cells=>format.regions(cells,w,h,regionVisible);
            const {terms}=selection.readout(weights,clueWeights,visible,engine.adj(w,h),known,
              rest=>selection.regionTerms(rest,w,known,partition),w,rectangleWeights);
            postMessage(terms.map(term=>({...term,label:term.rectangle?format.rectangleLabel(term.rectangle,w)
              :term.clue!==undefined?format.coordinate(term.clue,w):format.label(term.cells,w,h,regionVisible,{namedRegions:false})})));
          };`;
}
