'use strict';

const generationWorkerCode=`
onmessage = async ({data:{p,seed,originalTarget}}) => {
  try {
    let updated = -Infinity, sentCandidate, questionQueue=Promise.resolve();
    const engine=makeMinesEngine(), prepared=new WeakMap();
    const withQuestions=async candidate=>{
      if(!candidate?.board) return candidate;
      if(!prepared.has(candidate.board)) prepared.set(candidate.board,questionQueue=questionQueue.then(()=>engine.prepareQuestions(candidate.board,p)));
      const question=await prepared.get(candidate.board);
      // 只能交出严格认证通过的局面；准备失败时保留生成器原有候选，不伪造新报告。
      return question.report.status==='passed' ? {...candidate,...question} : candidate;
    };
    const sendQuestion=async(candidate,final=false)=>postMessage({question:await withQuestions(candidate),final});
    const sendProgress=({candidate,...progress})=>{
      if(candidate!==sentCandidate) {
        postMessage({progress,candidate});
        sendQuestion(candidate).catch(error=>postMessage({error:error.message}));
      } else postMessage({progress});
      sentCandidate=candidate;
      updated=performance.now();
    };
    for (const result of engine.generate(p,seed,sendProgress,{originalTarget})) {
      if (result.board) {
        // 任意尺寸、档位均在交出前优化问号，保留已有连接问号。
        postMessage({result});
        sendQuestion(result,true).catch(error=>postMessage({error:error.message}));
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
