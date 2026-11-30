'use strict';

const gameWorkerCode=`
const engine = makeMinesEngine();
onmessage = ({data:{kind,board,p,visible,proven,flags,cells,opening,allowUnsolved,exact,confirmed,exactRound,initialVisible,preview}}) => {
  try { postMessage(kind==='classify' ? engine.classify(p,visible,{nodeBudget:Infinity})
    : kind==='advance' ? engine.advance(board,p,visible,cells,proven,{allowUnsolved,exact,flags})
    : kind==='expand' ? engine.expand(board,visible,flags)
    : kind==='materialize' ? engine.materialize(p,visible)
    : kind==='shortest' ? engine.shortestHint(p,visible,proven,flags,{confirmed,
      onCandidate:result=>postMessage({progress:result}),onVerified:result=>postMessage({progress:result})})
    : engine.playableHint(p,visible,proven,flags,{opening,confirmed,exactRound,initialVisible,preview})); }
  catch { postMessage({status:'error'}); }
};
`;

if(typeof module!=='undefined') module.exports=gameWorkerCode;
