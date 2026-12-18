'use strict';

// 搜索会话：记录已试过的布局，认证候选，保留最接近目标的棋局，并管理续局改进。
function makeGenerationSession(deps) {
  const {exactSharedRegions,extendContinuations,usesAllClues,verify,refineLayouts}=deps;

  function startSession({p,seed,onCandidate,ranking:{target,fits,compareClosest,compareCandidates,primary,atLeast:rankAtLeast},multi,linkRounds,denseDefault}) {
    const seen=new Set(), leveled=!!p.level;
    // 设有档位时，局面筛选都比本档难度（docs/difficulty-model.md）；自定义下限时沿用峰值与下限进度。
    const atLeast=(a,b)=>rankAtLeast?.(a,b) ?? (!b || primary(a)>=primary(b));
    const progressScore=report=>leveled ? primary(report) : Math.min(1,report.averageClues/target.average)+
      (multi ? Math.min(1,report.advancedDensity/multi) : 0);
    const continuationScore=({report,depth,linkedRounds})=>progressScore(report)+
      .008*Math.min(depth,5)+.006*Math.min(linkedRounds,5);
    let passed=0, constructed=0, closest, closestMetrics;
    let continuation, continuationAnchor, bestContinuation, exhaustedAnchor;
    let seamAnchor, seamContinuation, layoutAnchor, layoutRefinement, layoutExhausted=false;
    const layoutKey=board=>board.opening.slice().sort((a,b)=>a-b)+':'+board.bombs.map(Number).join('')+
      ':'+[...(board.hidden??[])].sort((a,b)=>a-b).join(',');
    function duplicate(board) {
      const key=layoutKey(board);
      if(seen.has(key)) return true;
      if(seen.size>=4096) seen.delete(seen.values().next().value);
      seen.add(key);
      return false;
    }
    const progress=tried=>({target,tried,passed,constructed,closest:closestMetrics,candidate:closest});
    let openingMemos;
    function certify(board,tried,trace=false,requiredGivens,extension) {
      let openingMemo;
      if(openingMemos) {
        const key=board.mines+':'+board.opening.map(v=>`${v}=${board.clues[v]}`).join(',');
        // 零格可能按具体雷图展开。普通数字开局仅依赖数字位置、数值和总雷数。
        if(!board.hidden?.size && board.opening.every(v=>board.clues[v]>0)) {
          openingMemo=openingMemos.get(key);
          if(!openingMemo) openingMemos.set(key,openingMemo={hints:[]});
        }
      }
      const report=verify(board,p,{certify:true,trace:trace || !!requiredGivens,openingMemo});
      if(requiredGivens && !usesAllClues(report.trace[0]?.sources,requiredGivens)) return;
      if(report.status==='passed' && report.steps) {
        board.fixedLayout=true;
        passed++;
        if(!layoutRefinement && (!layoutAnchor || compareCandidates({board,report},layoutAnchor)<0)) layoutAnchor={board,report};
        if(report.openingMinimum && (leveled || report.clues>=target.peak) && !fits(report) &&
          (!bestContinuation || (leveled ? !atLeast(bestContinuation.report,report) : progressScore(report)>progressScore(bestContinuation.report)))) {
          bestContinuation={board,report};
        }
        if(linkRounds && extension && atLeast(report,closest?.report) &&
          (!seamAnchor || compareClosest(report,seamAnchor.report)<0) && exactSharedRegions(board.ns,board.opening,4)>=2) {
          seamAnchor={board,report,steps:extension.steps};
          seamContinuation=undefined;
        }
        const sharedGrowth=extension?.steps??0;
        const entry={board,report,sharedGrowth};
        if(report.openingMinimum && !fits(report) && (!closest || compareCandidates(entry,closest)<0)) {
          closest={...entry,report:{...report,trace:[]}};
          closestMetrics={average:report.averageClues,multiPercent:report.advancedDensity*100,peak:report.clues};
          onCandidate?.(progress(tried));
        }
      }
      return report;
    }
    function improveLaterRounds(tried) {
      if(p.level && layoutAnchor && refineLayouts && !layoutExhausted) {
        layoutRefinement??=refineLayouts(p,layoutAnchor.board,seed^0x51a7,target);
        for(let i=0;i<8;i++) {
          const next=layoutRefinement.next();
          if(next.done) {layoutExhausted=true;break;}
          if(!next.value || duplicate(next.value.board)) continue;
          const {board}=next.value;
          constructed++;
          const report=certify(board,tried);
          if(report?.status==='passed' && report.steps && fits(report))
            return {board,report,target,tried,passed,constructed,route:'refined-layout'};
        }
      }
      if(!(linkRounds || denseDefault) || !bestContinuation) return;
      if(!continuation && exhaustedAnchor===bestContinuation.board) return;
      if(!continuation || continuationAnchor.mines!==bestContinuation.board.mines ||
        continuationAnchor.opening!==bestContinuation.board.opening) {
        continuationAnchor=bestContinuation.board;
        const anchor=bestContinuation.report;
        continuation=extendContinuations(p,continuationAnchor,seed^tried,
          leveled ? report=>atLeast(report,anchor) : report=>report.clues>=target.peak,
          board=>seen.has(layoutKey(board)),continuationScore);
      }
      if(!continuation) return;
      // 续局先改善剩余难度差距，再用与新棋局相同的完整验证放行。
      const budget=denseDefault ? (p.w*p.h>=2500?240:(progressScore(bestContinuation.report)>1.88?36:8)) : 40;
      for(let i=0;i<budget;i++) {
        const {value,done}=continuation.next();
        if(done) {exhaustedAnchor=bestContinuation.board;continuation=undefined;break;}
        if(!value || !fits(value.report) && progressScore(value.report)<=progressScore(bestContinuation.report)) continue;
        const {board}=value;
        if(duplicate(board)) continue;
        constructed++;
        const report=certify(board,tried);
        if(report.status==='passed' && report.steps && fits(report)) {
          return {board,report,target,tried,passed,constructed,route:'linked-rounds'};
        }
      }
    }
    function improveSeamRounds(tried) {
      if(!seamAnchor || !atLeast(seamAnchor.report,closest?.report)) return;
      const anchor=seamAnchor.report;
      seamContinuation??=extendContinuations(p,seamAnchor.board,seed^tried,
        leveled ? report=>atLeast(report,anchor) : report=>report.clues>=anchor.clues,
        board=>seen.has(layoutKey(board)),
        leveled ? ({report})=>primary(report) : ({report})=>report.advancedDensity+report.averageClues/100+(report.multiSets??0)*.05);
      const active=seamContinuation;
      for(let i=0;i<(p.level==='dense'?12:6) && seamContinuation===active;i++) {
        const {value,done}=active.next();
        if(done) {seamAnchor=seamContinuation=undefined;return;}
        if(!value || !fits(value.report) && closest && compareClosest(value.report,closest.report)>=0) continue;
        const {board}=value;
        if(duplicate(board)) continue;
        constructed++;
        const report=certify(board,tried,false,undefined,{steps:seamAnchor.steps});
        if(report.status==='passed' && report.steps && fits(report)) {
          return {board,report,target,tried,passed,constructed,route:'linked-rounds'};
        }
      }
    }
    return {duplicate,certify,progress,improveLaterRounds,improveSeamRounds,atLeast,
      get passed() {return passed;}, get constructed() {return constructed;}, set constructed(value) {constructed=value;},
      get refining() {return !!layoutRefinement && !layoutExhausted;},
      get closest() {return closest;}, set openingMemos(value) {openingMemos=value;}};
  }

  return {startSession};
}

if(typeof module!=='undefined') module.exports=makeGenerationSession;
