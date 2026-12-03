'use strict';

function makeGenerationFlow({$,engine,readDimensions,getGame,isAuto,isProofVisible,openWorker,onChange,gameRequests,say,saySearch,stopAuto,clearHint,render,positionGame,verificationSummary,mount,makePool,logicalCores,randomSeed}) {
  function dismissSearchResult() {
    // 预览棋局不可游玩，候选须保留给「开局」。
    if(generation.searching || getGame()?.preview) return;
    if(generation.discardCandidate()) {
      $('useCandidate').disabled=true;
    }
    if(!$('searchCard').hidden) saySearch('');
  }
  // 当前最优候选先报本档比较所用的难度汇总值（docs/difficulty-model.md），再报另一端与难轮数。
  function difficultyText(report,p) {
    const a=engine.assessDifficulty(report.stepFacts), n=x=>Number(x.toFixed(2));
    const sum=`各轮代价和 ${n(a.D1)}`, top=`最难一轮 ${n(a.Dmax)}`;
    const q=engine.levelExponent(p??{});
    const parts=p?.level==='hard' ? [`折中难度 ${n(a.at(q))}（q=${n(q)}）`,sum,top] : p?.level==='extreme' ? [top,sum] : [sum,top];
    return `${parts.join('、')}、难轮 ${a.hardRounds} 轮`;
  }
  function generationProgress({tried,passed},report,p) {
    const progress=`已搜索 ${tried} 轮 · ${passed} 局通过技巧验证`;
    if(!report) return progress;
    return `${progress}。当前最优：${difficultyText(report,p)}；峰值线索 ${report.clues}、单步多集合数 ${report.multiSets??0}。`;
  }

  function readSettings() {
    const {w,h}=readDimensions('width','height');
    const level=$('settings').querySelector('input[name="level"]:checked')?.value??'normal';
    // 困难档的汇总指数 q 每次搜索抽取一次，随设置发给全部线程，候选之间按同一个 q 比较。
    // 另取随机数，不占用线程种子的抽取次序。
    return {w,h,level,...(level==='hard'?{q:engine.hardExponent(Math.floor(Math.random()*2**32))}:{})};
  }

  function preview(candidate) {
    // 搜索期间棋盘不接受操作，最优候选以只读方式显示，数据栏随验证结果同步。
    const position=positionGame({board:candidate.board},candidate.p);
    position.openingVerification=verificationSummary(candidate.report);
    position.preview=true;
    mount(position);
  }
  // 取消搜索时恢复搜索前的棋局。
  let previousGame;

  const generation=makePool({
    rank:engine.generationRanking,scheduleFor:engine.generationSchedule,
    logicalCores,randomSeed,openWorker,
    onChange,
    onStart:()=>saySearch('正在构造开局'),
    onCandidate:()=>{
      $('useCandidate').disabled=false;
      preview(generation.candidate);
    },
    onProgress(progress,report) {
      saySearch(generationProgress(progress,report,generation.candidate?.p));
    },
    onFailure(kind,detail,candidate) {
      const message=kind==='startup' ? '浏览器无法启动生成任务。请用 Edge 或 Chrome 打开本页。' :
        kind==='search' ? `本次生成中止：${detail}` : `生成任务无法运行。${getGame() ? '当前棋局已保留。' : ''}`;
      if(candidate) saySearch(`${message} ${generationProgress(candidate.progress,candidate.report,candidate.p)}`,'error');
      else saySearch(message,'error');
    },
    onResult:(result,p,tried)=>mountGenerated(result,p,`三项难度达标 · 技巧通关验证通过 · 搜索 ${tried} 轮`)
  });

  function generate(e) {
    e?.preventDefault();
    if (generation.searching || gameRequests.busy && !isAuto()) return;
    let p;
    try { p = readSettings(); } catch (error) { saySearch(error.message, 'error'); return; }
    stopAuto();
    if(isProofVisible()) {
      clearHint();
      render();
    }
    say('');
    previousGame=getGame()?.preview ? previousGame : getGame();
    generation.start(p);
  }

  function mountGenerated({board,report},p,message) {
    if(!report.openingMinimum) {saySearch('没有通过首步最少线索验证，未发放该局。','error'); return;}
    const position=positionGame({board},p);
    position.openingVerification=verificationSummary(report);
    mount(position);
    saySearch(message,'success');
  }

  $('settings').addEventListener('submit',generate);
  $('cancel').onclick = () => {
    generation.stop();
    if(getGame()?.preview) mount(previousGame);
    saySearch(`已取消生成。${getGame() ? '当前棋局已保留。' : ''}`);
  };
  $('useCandidate').onclick = () => {
    if(!generation.candidate) return;
    const candidate=generation.candidate;
    generation.stop();
    mountGenerated(candidate,candidate.p,`已开局。${generationProgress(candidate.progress,candidate.report,candidate.p)}`);
    $('board').querySelector('[tabindex="0"]')?.focus({preventScroll:true});
  };
  return {generation,dismissSearchResult};
}

if(typeof module!=='undefined') module.exports=makeGenerationFlow;
