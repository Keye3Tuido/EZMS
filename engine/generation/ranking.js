'use strict';

// 难度排序：五档难度的目标、候选比较与持续搜索的线程计划。
function makeGenerationRanking(deps) {
  const {compareDifficulty,countSharedIntersections,exactSharedRegions,assess,structureScore,levelContent,levelTiebreak}=deps;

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

  // 五档共用按轮的代价（docs/difficulty-model.md）：普通比各轮超出代价之和 D_1，其余各档比最难一轮 D_∞；
  // 并列时再比另一种汇总。
  function levelExponents(p) {
    return !p.level || p.level==='normal' ? [1,Infinity] : [Infinity,1];
  }

  // 普通档与网络档的会话目标线索数：页面每次生成抽取一个（见 features/generation/worker-pool.js），
  // 候选按与目标的距离比较，开局规模随会话散开。未抽取时返回 undefined，沿用原比较顺序。
  function levelPeakTarget(p) {
    return p?.variant?.peak;
  }

  function levelTargets({w,h,level}) {
    // 普通以外的四档把峰值目标设为棋盘上限，搜索持续改进候选，直到玩家开局。
    if(!level || level==='normal') return;
    const area=w*h, {minAverage,minMultiPercent}=difficultyDefaults();
    return {average:minAverage,multiPercent:minMultiPercent,peak:area<=2 || w===2 && h===2 ? 1 : area-1};
  }

  function generationRanking(p) {
    const defaults=difficultyDefaults();
    const target=levelTargets(p)??{average:p.minAverage??defaults.minAverage,multiPercent:p.minMultiPercent??defaults.minMultiPercent,
      peak:p.minPeakClues??defaults.minPeakClues};
    const multi=target.multiPercent/100;
    // 走群岛的大棋盘（峰值目标不超过 9）零格超过 25% 的候选不算达标（zeroShare 由回放验证写入）。
    const fits=report=>report.averageClues>=target.average && report.advancedDensity>=multi && report.clues>=target.peak && !(target.peak<=9 && report.zeroShare>.25);
    const exponents=p.level ? levelExponents(p) : null, scores=new WeakMap();
    const sessionPeak=levelPeakTarget(p);
    const score=report=>{
      if(!scores.has(report)) {
        const a=assess(report.stepFacts);
        // 先比是否达到本档的推理结构（普通、网络、密排只含 ±1，权解含加权线性，数推含整数推导；网络另要求纯二部），
        // 再在每个汇总指数下按层次从高到低逐层比较。
        // 结构之后先比本档的含量：网络比峰值线索数，权解比加权线性步数，密排比单步多集合数，数推比整数推导步数；
        // 权解与数推档第三比峰值线索数，第四比最难一轮。标量形式按位进位：含量与峰值各占三位十进制，汇总值在 1e10 以下。
        const structure=structureScore(a,p.level), content=levelContent(a,p.level), tiebreak=levelTiebreak(a,p.level);
        // 普通档与网络档的会话目标线索数（ranking 上方 levelPeakTarget）：贴近目标的候选优先，
        // 开局规模随会话变化，不再都收敛到同一难度上限。未设目标时该层恒为 0，比较顺序与原来一致。
        const near=sessionPeak==null?0:-Math.abs(a.peakClues-sessionPeak)/Math.max(1,sessionPeak);
        scores.set(report,{levels:[structure,near,content,tiebreak,...exponents.flatMap(q=>a.levels(q).slice().reverse())],
          primary:((structure*1000+content)*1000+tiebreak)*1e10+a.at(exponents[0]),structure});
      }
      return scores.get(report);
    };
    const comparePriority=exponents ? (a,b)=>{
      const x=score(a).levels, y=score(b).levels;
      for(let i=0;i<x.length;i++) if(Math.abs(y[i]-x[i])>1e-9) return y[i]-x[i];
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
    // 开局删线索后的问号比例：候选带 hidden（引擎比较前或生成线程交出前写入），达标局写在 board.hidden。
    const hiddenShare=a=>{const set=a?.hidden??a?.board?.hidden, b=a?.board; return set&&b ? set.size/Math.max(1,b.bombs.length-b.mines) : undefined;};
    // 难度相近：分档时结构、会话目标、本档含量与次序完全相同，且首个汇总指数相差不超过 10%；
    // 未分档时峰值相差不超过 1、多线索占比不超过 1 个百分点、平均线索不超过 0.05。
    function close(a,b) {
      if(exponents) {
        const x=score(a).levels, y=score(b).levels;
        for(let i=0;i<4;i++) if(Math.abs(x[i]-y[i])>1e-9) return false;
        return Math.abs(x[4]-y[4])<=.1*Math.max(Math.abs(x[4]),Math.abs(y[4]),1e-9);
      }
      return Math.abs(a.clues-b.clues)<=1 && Math.abs(a.advancedDensity-b.advancedDensity)<=.01 &&
        Math.abs(a.averageClues-b.averageClues)<=.05;
    }
    function compareCandidates(a,b) {
      // 难度相近时候选按问号比例高的优先，不要求达标：很多时候搜不到达标局；难度差得多时仍按难度。
      if(close(a.report,b.report)) {
        const x=hiddenShare(a), y=hiddenShare(b);
        if(x!==undefined && y!==undefined && Math.abs(y-x)>1e-9) return y-x;
      }
      const priority=comparePriority(a.report,b.report);
      if(priority) return priority;
      if(a.report.clues===b.report.clues && a.report.clues<target.peak) {
        // 密排档同分时用 exactSharedRegions 细化拓扑选择，不限于大棋盘。
        const order=(highTopology||p.level==='dense') ? exactCount(b.board)-exactCount(a.board) : intersections(b.board)-intersections(a.board);
        if(order) return order;
      }
      return compareClosest(a.report,b.report);
    }
    // 本档的标量难度：设有档位时为本档的打包分数，否则为峰值线索数。打包后超出双精度的有效位时会丢掉低位差别，
    // 所以只作续局的启发式评分；「是否不低于」的筛选用 atLeast 逐项精确比较。
    const primary=report=>!report ? -Infinity : exponents ? score(report).primary : report.clues;
    const atLeast=(a,b)=>!b || (exponents ? comparePriority(a,b)<=0 : a.clues>=b.clues);
    // 是否达到本档的推理结构；未设档位时总为真。
    const structured=report=>!exponents || !!report?.stepFacts && score(report).structure===0;
    return {target,fits,compare,compareClosest,compareCandidates,primary,atLeast,structured};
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

  return {compareOpening,standardDifficulty,difficultyDefaults,usesLargeTopology,levelExponents,levelTargets,generationRanking,generationSchedule};
}

if(typeof module!=='undefined') module.exports=makeGenerationRanking;
