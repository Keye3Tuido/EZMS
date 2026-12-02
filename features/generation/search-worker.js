'use strict';

const generationWorkerCode=`
onmessage = async ({data:{p,seed,originalTarget}}) => {
  try {
    let updated = -Infinity, sentCandidate;
    const sendProgress=({candidate,...progress})=>{
      postMessage(candidate!==sentCandidate ? {progress,candidate} : {progress});
      sentCandidate=candidate;
      updated=performance.now();
    };
    for (const result of makeMinesEngine().generate(p,seed,sendProgress,{originalTarget})) {
      if (result.board) { postMessage({result}); return; }
      if (performance.now() - updated >= 100) sendProgress(result);
      // 原目标线程在轮次之间让出事件循环。
      if(originalTarget) await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  catch (error) { postMessage({error:error.message}); }
};
`;

if(typeof module!=='undefined') module.exports=generationWorkerCode;
