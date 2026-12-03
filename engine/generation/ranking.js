'use strict';

// 难度排序：三档难度的目标、候选比较与持续搜索的线程计划。
function makeGenerationRanking(deps) {
  const {compareDifficulty,countSharedIntersections,exactSharedRegions}=deps;

  function compareOpening(a,b) {
    return compareDifficulty(a,b) ||
      b.openingClues-a.openingClues || Number(b.openingMinimum)-Number(a.openingMinimum) ||
      b.openingDepth-a.openingDepth || a.firstOpened-b.firstOpened;
  }

  function standardDifficulty(w,h) {
    const minMultiPercent=Math.min(w,h)<5?0:w*h<=64?10:5;
    return {minAverage:1.2,minMultiPercent,minPeakClues:2};
  }

  function difficultyDefaults() {
    return {minAverage:1.5,minMultiPercent:8,minPeakClues:5};
  }

  function usesLargeTopology({w,h},target) {
    return Math.min(w,h)>=20 && target>(Math.floor(w/2)+1)*Math.floor(h/2);
  }

  // 三档难度依次衡量普通推理、长推理和复杂交汇推理：普通先比多线索推理回合数，再依次比多线索推理占比、平均线索数、峰值线索数；
  // 困难依次比峰值线索数、单步多集合数、多线索推理回合数；极难先比多线索推理步数（每次单步=一次最少线索推理，
  // 计用到 ≥3 条线索的步数），再比单步多集合数、峰值线索数。
  const levelOrders={normal:['multiSteps','advancedDensity','averageClues','clues'],hard:['clues','multiSets','multiSteps'],
    extreme:['multiSteps','multiSets','clues']};

  function levelTargets({w,h,level}) {
    // 困难和极难把峰值目标设为棋盘上限，搜索沿高峰路径持续改进候选。
    if(level!=='hard' && level!=='extreme') return;
    const area=w*h, {minAverage,minMultiPercent}=difficultyDefaults();
    return {average:minAverage,multiPercent:minMultiPercent,peak:area<=2 || w===2 && h===2 ? 1 : area-1};
  }

  function generationRanking(p) {
    const defaults=difficultyDefaults();
    const target=levelTargets(p)??{average:p.minAverage??defaults.minAverage,multiPercent:p.minMultiPercent??defaults.minMultiPercent,
      peak:p.minPeakClues??defaults.minPeakClues};
    const multi=target.multiPercent/100;
    const fits=report=>report.averageClues>=target.average && report.advancedDensity>=multi && report.clues>=target.peak;
    const order=levelOrders[p.level];
    const comparePriority=order ? (a,b)=>{
      for(const key of order) if((b[key]??0)!==(a[key]??0)) return (b[key]??0)-(a[key]??0);
      return 0;
    } : (a,b)=>Math.min(target.peak,b.clues)-Math.min(target.peak,a.clues) ||
      Math.min(multi,b.advancedDensity)-Math.min(multi,a.advancedDensity) ||
      Math.min(target.average,b.averageClues)-Math.min(target.average,a.averageClues);
    const compareClosest=(a,b)=>comparePriority(a,b) || b.advancedDensity-a.advancedDensity ||
      b.averageClues-a.averageClues || compareOpening(a,b);
    const compare=compareClosest;
    const intersectionCounts=new WeakMap(), exactCounts=new WeakMap();
    const highTopology=usesLargeTopology(p,target.peak);
    function exactCount(board) {
      if(!board) return 0;
      if(!exactCounts.has(board)) exactCounts.set(board,exactSharedRegions(board.ns,board.opening,4));
      return exactCounts.get(board);
    }
    function intersections(board) {
      if(!board) return 0;
      if(!intersectionCounts.has(board)) intersectionCounts.set(board,countSharedIntersections(board));
      return intersectionCounts.get(board);
    }
    function compareCandidates(a,b) {
      const priority=comparePriority(a.report,b.report);
      if(priority) return priority;
      if(a.report.clues===b.report.clues && a.report.clues<target.peak) {
        // 极难档 multiSets 同分时用 exactSharedRegions 细化拓扑选择，不限于大棋盘。
        const order=(highTopology||p.level==='extreme') ? exactCount(b.board)-exactCount(a.board) : intersections(b.board)-intersections(a.board);
        if(order) return order;
      }
      return compareClosest(a.report,b.report);
    }
    return {target,fits,compare,compareClosest,compareCandidates};
  }

  function generationSchedule(p,logicalCores=2) {
    const area=p.w*p.h;
    if(area<=2 || p.w===2 && p.h===2) return {initial:1,limit:1,lanesAt:()=>1,continuous:false};
    const {target}=generationRanking(p);
    const effort=target.average-1+target.multiPercent/30+(target.peak-1)/4;
    const base=area<=64 && Math.min(p.w,p.h)>=5 ? 3 : 2;
    const boardLimit=area<=64 ? 12 : area<=256 ? 10 : 8;
    // 设备有多个可用逻辑核心时，为页面留出一个。
    const limit=Math.max(1,Math.min(boardLimit,Math.floor(logicalCores||2)-1));
    const initial=Math.min(limit,base+Math.min(4,Math.floor(effort)));
    // 大棋盘的单轮搜索通常更耗时，因此更早增加搜索路数。
    const roundsPerSeed=area<=64 ? 32 : area<=256 ? 16 : 8;
    const lanesAt=rounds=>Math.min(limit,initial+Math.floor(rounds/roundsPerSeed));
    // 设有难度档时持续搜索，线程找到达标局后换新种子继续，由玩家决定何时开局。
    return {initial,limit,lanesAt,continuous:!!p.level};
  }

  return {compareOpening,standardDifficulty,difficultyDefaults,usesLargeTopology,levelOrders,levelTargets,generationRanking,generationSchedule};
}

if(typeof module!=='undefined') module.exports=makeGenerationRanking;
