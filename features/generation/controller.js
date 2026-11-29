'use strict';

function makeGenerationFlow({$,engine,readDimensions,getGame,isAuto,isProofVisible,openWorker,onChange,gameRequests,say,saySearch,stopAuto,clearHint,render,positionGame,verificationSummary,mount,document,makePool,logicalCores,randomSeed}) {
  function dismissSearchResult() {
    if(generation.searching) return;
    if(generation.discardCandidate()) {
      $('useCandidate').disabled=true;
    }
    if(!$('searchCard').hidden) saySearch('');
  }
  function showDifficultyDefaults() {
    for (const [id,value] of Object.entries(engine.difficultyDefaults())) {
      $(id).placeholder=`默认 ${value}${id==='minMultiPercent'?'%':''}`;
    }
  }

  function generationProgress({tried,passed,closest,target},report) {
    const progress=`已搜索 ${tried} 轮 · ${passed} 局通过技巧验证`;
    if(!closest) return {text:progress};
    const {average,multiPercent,peak}=closest;
    const metrics=[
      ['平均线索',average,target.average,'',average<target.average],
      ['多线索步骤占比',multiPercent,target.multiPercent,'%',report.advancedDensity<target.multiPercent/100],
      ['峰值线索',peak,target.peak,'',peak<target.peak]
    ];
    const summary=metrics.map(([name,actual,goal,suffix,miss])=>{
      const value=`${name} ${Number(actual.toFixed(2))}${suffix}`;
      return miss?`${value}（需 ≥ ${goal}${suffix}）`:value;
    }).join('、');
    const missing=metrics.filter(([, , , ,miss])=>miss).map(([name])=>name);
    return {text:`${progress}。最接近候选：${summary}。`,shortfall:missing.length?`未达标：${missing.join('、')}`:''};
  }

  function readSettings() {
    const optional = (id, condition, error) => {
      const input = $(id), v = input.valueAsNumber;
      if (input.value === '' && !input.validity.badInput) return undefined;
      if (Number.isFinite(v) && condition(v)) return v;
      setDifficultyOpen(true);
      input.focus(); throw Error(error);
    };
    const {w,h}=readDimensions('width','height');
    const minAverage = optional('minAverage', v=>v>=1, '平均最少线索下限须至少为 1。');
    const minMultiPercent = optional('minMultiPercent', v=>v>=0 && v<=100, '多线索步骤占比须为 0–100%。');
    const minPeakClues = optional('minPeakClues', v=>Number.isSafeInteger(v) && v>=1, '峰值线索数下限须为正整数。');
    return {w,h,minAverage,minMultiPercent,minPeakClues};
  }

  const generation=makePool({
    rank:engine.generationRanking,scheduleFor:engine.generationSchedule,
    logicalCores,randomSeed,openWorker,
    onChange,
    onStart:()=>saySearch('正在构造开局'),
    onCandidate:()=>{$('useCandidate').disabled=false;},
    onProgress(progress,report) {
      const {text,shortfall}=generationProgress(progress,report);
      saySearch(text,'',shortfall);
    },
    onFailure(kind,detail,candidate) {
      const message=kind==='startup' ? '浏览器无法启动生成任务。请用 Edge 或 Chrome 打开本页。' :
        kind==='search' ? `本次生成中止：${detail}` : `生成任务无法运行。${getGame() ? '当前棋局已保留。' : ''}`;
      if(candidate) {
        const {text,shortfall}=generationProgress(candidate.progress,candidate.report);
        saySearch(`${message} ${text}`,'error',shortfall);
      } else saySearch(message,'error');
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
    generation.start(p);
  }

  function mountGenerated({board,report},p,message,shortfall) {
    if(!report.openingMinimum) {saySearch('没有通过首步最少线索验证，未发放该局。','error'); return;}
    const position=positionGame({board},p);
    position.openingVerification=verificationSummary(report);
    mount(position);
    saySearch(message,'success',shortfall);
  }

  $('settings').addEventListener('submit',generate);
  const difficulty=$('difficultySettings');
  const difficultyToggle=$('difficultyToggle'), difficultyOptions=$('difficultyOptions');
  function setDifficultyOpen(open) {
    difficultyToggle.setAttribute('aria-expanded',String(open));
    difficultyOptions.inert=!open;
  }
  difficultyToggle.onclick=()=>setDifficultyOpen(difficultyOptions.inert);
  document.addEventListener('pointerdown',e=>{
    if(!difficultyOptions.inert && !difficulty.contains(e.target)) {
      if(difficultyOptions.contains(document.activeElement)) difficultyToggle.focus({preventScroll:true});
      setDifficultyOpen(false);
    }
  });
  $('cancel').onclick = () => { generation.stop(); saySearch(`已取消生成。${getGame() ? '当前棋局已保留。' : ''}`); };
  $('useCandidate').onclick = () => {
    if(!generation.candidate) return;
    const candidate=generation.candidate, wasSearching=generation.searching;
    generation.stop();
    const {text,shortfall}=generationProgress(candidate.progress,candidate.report);
    const message=wasSearching?'已停止搜索并采用候选。':'已采用候选。';
    mountGenerated(candidate,candidate.p,`${message}${text}`,shortfall);
    $('board').querySelector('[tabindex="0"]')?.focus({preventScroll:true});
  };
  return {generation,showDifficultyDefaults,dismissSearchResult,setDifficultyOpen};
}

if(typeof module!=='undefined') module.exports=makeGenerationFlow;
