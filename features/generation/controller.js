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
  // 当前最好一局的各项指标，每项一行，用玩家能理解的说法（docs/difficulty-model.md）。
  const requirements={normal:'只靠数字相加相减就能解完',network:'没有被三个数字同时围住的格，只靠相加相减',
    weighted:'至少一步要把一个数字算两遍',integer:'至少一步要用到雷数只能是整数',dense:'只靠数字相加相减就能解完'};
  const ways=['相加相减','某个数字算两遍','雷数只能是整数'];
  function difficultyLines(report,p) {
    const a=engine.assessDifficulty(report.stepFacts), n=x=>Number(x.toFixed(1)), level=p?.level??'normal';
    const shown=q=>{const {layer,value}=a.highest(q);return `${n(value)}（${ways[layer]}）`;};
    const reached=engine.structureScore(a,level)===0;
    return [
      `${reached?'符合':'暂未符合'}本模式：${requirements[level]}`,
      `一步最多要同时看 ${a.peakClues||report.clues} 个数字`,
      `最难一轮的难度：${shown(Infinity)}`,
      `整局总难度：${shown(1)}`,
      `需要动脑的轮数：${a.hardRounds}`,
      `要把数字算两遍的步数：${a.weightedSteps}`,
      `要用到雷数为整数的步数：${a.integerSteps}`,
      `一步里被三个以上数字同时围住的格：${a.maxSets} 组`,
    ];
  }
  function generationProgress({tried,passed},report,p) {
    const progress=`已搜索 ${tried} 轮，${passed} 局可以不靠猜解完`;
    if(!report) return progress;
    return [`${progress}。目前最难的一局：`,...difficultyLines(report,p)].join('\n');
  }

  function readSettings() {
    const {w,h}=readDimensions('width','height');
    const level=$('settings').querySelector('input[name="level"]:checked')?.value??'normal';
    return {w,h,level};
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
    onResult:(result,p,tried)=>mountGenerated(result,p,`已开局 · 共搜索 ${tried} 轮，可以不靠猜解完`)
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
    if(!report.openingMinimum) {saySearch('这一局的第一步没能确认最省力的解法，已放弃，请重新生成。','error'); return;}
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
    mountGenerated(candidate,candidate.p,`已开局 · 共搜索 ${candidate.progress?.tried??0} 轮`);
    $('board').querySelector('[tabindex="0"]')?.focus({preventScroll:true});
  };
  return {generation,dismissSearchResult};
}

if(typeof module!=='undefined') module.exports=makeGenerationFlow;
