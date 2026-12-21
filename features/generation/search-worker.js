'use strict';

const generationWorkerCode=`
onmessage = async ({data:{p,seed,originalTarget}}) => {
  try {
    let updated = -Infinity, sentCandidate, questionQueue=Promise.resolve(), jointBusy=false;
    const engine=makeMinesEngine(), prepared=new WeakMap();
    const launchJointLane=tried=>{
      if(jointBusy || p.level || p.w*p.h<2500 || typeof engine.dualSharedOpening!=='function') return;
      jointBusy=true;
      setTimeout(async()=>{
        try {
          const ns=engine.adj(p.w,p.h), mines=p.mines??Math.round(p.w*p.h*.18);
          const count=16+(tried%3)*2, board=engine.dualSharedOpening(p,ns,count,(seed^Math.imul(tried+1,0x45d9f3b))>>>0,mines);
          if(!board) return;
          const report=engine.verify(board,{...p,mines},{certify:true,traceFacts:true});
          const multi=(report.stepFacts??[]).filter(f=>f.clues>=3).length;
          if(report.status==='passed' && report.clues>=6 && report.averageClues>=1.3 && multi>=2)
            sendQuestion({board,report,target:engine.generationRanking(p).target,tried,passed:0,constructed:1,route:'dual-shared'}).catch(error=>postMessage({error:error.message}));
        } finally { jointBusy=false; }
      },0);
    };
    const withQuestions=async candidate=>{
      if(!candidate?.board) return candidate;
      if(!prepared.has(candidate.board)) prepared.set(candidate.board,questionQueue=questionQueue.then(()=>engine.prepareQuestions(candidate.board,p)));
      const question=await prepared.get(candidate.board);
      // 只能交出严格认证通过的局面；准备失败时保留生成器原有候选，不伪造新报告。
      return question.report.status==='passed' ? {...candidate,...question} : candidate;
    };
    // 最终结果交出前再打磨一次：问号交换与局部换雷交替，预算有限；未认证通过时保留原问号结果。
    const polish=candidate=>{
      if(!candidate?.board || typeof engine.polishCandidate!=='function') return candidate;
      const out=engine.polishCandidate(p,candidate.board,{seed:seed>>>0,swapTrials:24,exchangeLimit:24,rounds:2});
      return out?.board && out.report?.status==='passed' ? {...candidate,board:out.board,report:out.report} : candidate;
    };
    // 持续搜索档位：结果交出前持续打磨，每轮换种子；每次改进都作为候选交出，
    // 达标或连续三轮无改进时停止。玩家开局时线程被终止，已交出的候选仍可用。
    const keepPolishing=async candidate=>{
      let best=await withQuestions(candidate), idle=0, round=0;
      const fits=engine.generationRanking(p)?.fits??(()=>false);
      while(best?.board && typeof engine.polishCandidate==='function' && !fits(best.report) && idle<3) {
        round++;
        const out=engine.polishCandidate(p,best.board,{seed:(seed+Math.imul(round,0x9e3779b9))>>>0,swapTrials:24,exchangeLimit:24,rounds:2});
        const better=out?.board && out.board!==best.board && out.report?.status==='passed' &&
          ((out.report.averageClues??0)>(best.report.averageClues??0) || (out.report.advancedDensity??0)>(best.report.advancedDensity??0));
        if(better) {best={...best,board:out.board,report:out.report};idle=0;postMessage({question:best,final:false});}
        else idle++;
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      return best;
    };
    // 搜索中打磨：设有难度档时，在两轮搜索之间对目前最好的候选打磨一小步，有改进即交出。
    // 出现更好的候选就改为打磨它；同一候选连续三次无改进或已达标后暂停，生成器照常继续。
    const better=(a,b)=>(a?.averageClues??0)>(b?.averageClues??0) || (a?.advancedDensity??0)>(b?.advancedDensity??0);
    let searchPolish, polishRound=0;
    const consider=question=>{
      if(!p.level || question?.report?.status!=='passed' || !question.board) return;
      if(!searchPolish || better(question.report,searchPolish.best.report)) searchPolish={best:question,idle:0};
    };
    const polishStep=()=>{
      if(!searchPolish || searchPolish.idle>=3 || typeof engine.polishCandidate!=='function') return;
      const fits=engine.generationRanking?.(p)?.fits??(()=>false);
      if(fits(searchPolish.best.report)) return;
      polishRound++;
      const {best}=searchPolish;
      const out=engine.polishCandidate(p,best.board,{seed:(seed^Math.imul(polishRound,0x85ebca6b))>>>0,swapTrials:12,exchangeLimit:12,rounds:1});
      if(out?.board && out.report?.status==='passed' && better(out.report,best.report)) {
        searchPolish={best:{...best,board:out.board,report:out.report},idle:0};
        postMessage({question:searchPolish.best,final:false});
      } else searchPolish.idle++;
    };
    const sendQuestion=async(candidate,final=false)=>{
      const question=await withQuestions(candidate);
      if(!final) consider(question);
      postMessage({question:final?polish(question):question,final});
    };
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
        if(p.level) {postMessage({result:{...result,...await keepPolishing(result)}});return;}
        // 任意尺寸、档位均在交出前优化问号，保留已有连接问号。
        postMessage({result});
        sendQuestion(result,true).catch(error=>postMessage({error:error.message}));
        return;
      }
      if (performance.now() - updated >= 100) { sendProgress(result); launchJointLane(result.tried??0); }
      // 原目标线程在轮次之间让出事件循环。
      if(originalTarget || (!p.level && p.w*p.h>=2500)) await new Promise(resolve=>setTimeout(resolve,0));
      if(p.level) {await new Promise(resolve=>setTimeout(resolve,0));polishStep();}
    }
  }
  catch (error) { postMessage({error:error.message}); }
};
`;

if(typeof module!=='undefined') module.exports=generationWorkerCode;
