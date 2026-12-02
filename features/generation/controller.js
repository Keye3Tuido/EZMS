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
  function generationProgress({tried,passed},report) {
    const progress=`已搜索 ${tried} 轮 · ${passed} 局通过技巧验证`;
    if(!report) return progress;
    // 单步多集合数紧跟峰值线索数。
    return `${progress}。当前最优：峰值线索 ${report.clues}、单步多集合数 ${report.multiSets??0}、`+
      `多线索推理回合 ${report.multiSteps??0}、多线索推理占比 ${Number((report.advancedDensity*100).toFixed(2))}%、平均线索 ${Number(report.averageClues.toFixed(2))}。`;
  }

  function readSettings() {
    const {w,h}=readDimensions('width','height');
    return {w,h,level:$('settings').querySelector('input[name="level"]:checked')?.value??'normal'};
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
      saySearch(generationProgress(progress,report));
    },
    onFailure(kind,detail,candidate) {
      const message=kind==='startup' ? '浏览器无法启动生成任务。请用 Edge 或 Chrome 打开本页。' :
        kind==='search' ? `本次生成中止：${detail}` : `生成任务无法运行。${getGame() ? '当前棋局已保留。' : ''}`;
      if(candidate) saySearch(`${message} ${generationProgress(candidate.progress,candidate.report)}`,'error');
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
    mountGenerated(candidate,candidate.p,`已开局。${generationProgress(candidate.progress,candidate.report)}`);
    $('board').querySelector('[tabindex="0"]')?.focus({preventScroll:true});
  };
  return {generation,dismissSearchResult};
}

if(typeof module!=='undefined') module.exports=makeGenerationFlow;
