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
    const engine=makeMinesEngine();
    for (const result of engine.generate(p,seed,sendProgress,{originalTarget})) {
      if (result.board) {
        // 开局删线索：在无猜前提下把尽量多的数字改成问号，只影响呈现与游玩。
        const hidden=engine.hideClues(result.board,p);
        postMessage({result:{...result,board:{...result.board,hidden}}});
        return;
      }
      if (performance.now() - updated >= 100) sendProgress(result);
      // 原目标线程在轮次之间让出事件循环。
      if(originalTarget) await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  catch (error) { postMessage({error:error.message}); }
};
`;

if(typeof module!=='undefined') module.exports=generationWorkerCode;
