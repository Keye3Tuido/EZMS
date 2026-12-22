'use strict';

function makeGenerationFlow({$,engine,readDimensions,getGame,isAuto,isProofVisible,openWorker,onChange,gameRequests,say,saySearch,stopAuto,clearHint,render,positionGame,verificationSummary,mount,makePool,logicalCores,randomSeed,coreShards}) {
  // 权解档每次搜索随机换一片核心分片，生成线程启动时把它加入核心块（engine/cores/shards）。
  let shardCode='', loadingShard=false;
  const openSearchWorker=code=>openWorker(shardCode+code);
  function dismissSearchResult() {
    if(generation.searching) return;
    if(!$('searchCard').hidden) saySearch('');
  }
  // 当前最难一局的各项指标，每项一行（docs/difficulty-model.md）：先报本档结构，再按本档的比较顺序报指标，其余指标在后。
  const structures={normal:'全部 ±1 推理',network:'纯二部，全部 ±1 推理',weighted:'含加权线性',integer:'含整数推理',dense:'全部 ±1 推理'};
  const orders={normal:['sum','top','rounds','peak'],network:['peak','top','sum','rounds'],weighted:['weighted','peak','top','sum'],
    integer:['integer','peak','top','sum'],dense:['sets','top','peak','sum']};
  const layerNames=['±1','加权线性','整数推理'];
  function difficultyLines(report,p) {
    const a=engine.assessDifficulty(report.stepFacts), n=x=>Number(x.toFixed(1)), level=p?.level??'normal';
    const shown=q=>{const {layer,value}=a.highest(q);return `${n(value)}（${layerNames[layer]}）`;};
    const lines={sum:`各轮难度总和：${shown(1)}`,top:`最难一轮：${shown(Infinity)}`,rounds:`难轮数：${a.hardRounds}`,
      peak:`峰值线索数：${a.peakClues||report.clues}`,weighted:`加权线性步数：${a.weightedSteps}`,integer:`整数推理步数：${a.integerSteps}`,
      sets:`单步多集合数：${a.maxSets}`};
    const first=orders[level]??orders.normal;
    return [`本档结构：${engine.structureScore(a,level)===0?'已达标':'未达标'}（${structures[level]}）`,
      ...first.map(k=>lines[k]),...Object.keys(lines).filter(k=>!first.includes(k)).map(k=>lines[k])];
  }
  function generationProgress({tried,passed}) {
    return `已搜索 ${tried} 轮，${passed} 局无猜验证通过`;
  }

  function readSettings() {
    // 生成棋局的边长下限：更小的棋盘无法稳定构造需要推理且互不重复的局面。
    const {w,h}=readDimensions('width','height',6);
    const level=$('settings').querySelector('input[name="level"]:checked')?.value??'normal';
    return {w,h,level};
  }

  const generation=makePool({
    rank:engine.generationRanking,scheduleFor:engine.generationSchedule,
    logicalCores,randomSeed,openWorker:openSearchWorker,
    onChange,
    onStart:()=>saySearch('正在构造开局'),
    onProgress(progress) {
      saySearch(generationProgress(progress));
    },
    onFailure(kind,detail) {
      const message=kind==='startup' ? '浏览器无法启动生成任务。请用 Edge 或 Chrome 打开本页。' :
        kind==='search' ? `本次生成中止：${detail}` : `生成任务无法运行。${getGame() ? '当前棋局已保留。' : ''}`;
      saySearch(message,'error');
    },
    // 成功后照常显示难度统计，只供参考，不作为生成条件。
    onResult:(result,p,tried)=>mountGenerated(result,p,[`已开局 · 共搜索 ${tried} 轮，无猜验证通过`,...difficultyLines(result.report,p)].join('\n'))
  });

  function generate(e) {
    e?.preventDefault();
    if (loadingShard || generation.searching || gameRequests.busy && !isAuto()) return;
    let p;
    try { p = readSettings(); } catch (error) { saySearch(error.message, 'error'); return; }
    shardCode='';
    if(p.level!=='weighted' || !coreShards?.count()) {startSearch(p);return;}
    loadingShard=true;
    saySearch('正在载入权解核心');
    coreShards.pick().then(block=>{
      loadingShard=false;
      if(block) shardCode=`coreBlocks.push(${JSON.stringify(block)});\n`;
      startSearch(p);
    });
  }

  function startSearch(p) {
    stopAuto();
    if(isProofVisible()) {
      clearHint();
      render();
    }
    say('');
    generation.start(p);
  }

  function mountGenerated({board,report},p,message) {
    if(!report.openingMinimum) {saySearch('首步最少线索验证未通过，放弃该局，请重新生成。','error'); return;}
    const position=positionGame({board},p);
    position.openingVerification=verificationSummary(report);
    mount(position);
    saySearch(message,'success');
  }

  $('settings').addEventListener('submit',generate);
  $('cancel').onclick = () => {
    generation.stop();
    saySearch(`已取消生成。${getGame() ? '当前棋局已保留。' : ''}`);
  };
  return {generation,dismissSearchResult};
}

if(typeof module!=='undefined') module.exports=makeGenerationFlow;
