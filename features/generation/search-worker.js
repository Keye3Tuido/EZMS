'use strict';

const generationWorkerCode=`
const options={};
onmessage = async ({data:{p,seed,originalTarget,candidateFallback}}) => {
  options.candidateFallback=candidateFallback;
  if(!p) return;
  options.originalTarget=originalTarget;
  try {
    let updated = -Infinity, sentCandidate;
    const sendProgress=({candidate,...progress})=>{
      postMessage(candidate!==sentCandidate ? {progress,candidate} : {progress});
      sentCandidate=candidate;
      updated=performance.now();
    };
    for (const result of makeMinesEngine().generate(p,seed,sendProgress,options)) {
      if (result.board) { postMessage({result}); return; }
      if (performance.now() - updated >= 100) sendProgress(result);
      // 原目标线程在轮次之间接收实际并发变化。
      if(originalTarget) await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  catch (error) { postMessage({error:error.message}); }
};
`;

if(typeof module!=='undefined') module.exports=generationWorkerCode;
