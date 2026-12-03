'use strict';

// 难度评估（docs/difficulty-model.md）：由回放记录的每步事实求各轮代价，再用幂平均汇总成整局难度。
// 纯计算，不依赖其他引擎模块；生成层的排序与页面显示共用。
function makeMinesDifficulty() {
  // 单步代价的权重与简单阈值都是初始值，待用时数据标定（设计文档 §7）。
  const weights={layer:1,sets:.5,total:1}, easy=2;
  // 饱和点 q*：按 D_q 与按 D_∞ 选出的棋局在 95% 以上种子相同的最小 q（设计文档 §4）。
  // 实测（极难档，种子 21-30，8s/种子）：6×6、8×8、11×11 为 3，12×12、16×16、20×20 为 2；
  // 最难候选的难轮数中位为 1～3，q*≈ln n 的估计与此相符。取各尺寸的最大值 3。
  const qStar=3;

  function stepCost({clues,layer=0,sets=0,total=false}) {
    return clues+weights.layer*layer+weights.sets*sets+weights.total*Number(total);
  }

  // 一轮的代价取本轮最贵的一步。引擎每步取已知格下的最少线索，研究样本中这一峰值都等于轮瓶颈值（定理 35、49）。
  function roundCosts(stepFacts=[]) {
    const rounds=[];
    for(const fact of stepFacts) {
      const r=fact.round, cost=stepCost(fact);
      if(!rounds[r]) rounds[r]={cost,exact:fact.exact!==false,steps:0};
      rounds[r].cost=Math.max(rounds[r].cost,cost);
      rounds[r].exact&&=fact.exact!==false;
      rounds[r].steps++;
    }
    return rounds.filter(Boolean);
  }

  // D_q=(Σ e_r^q)^{1/q}，e_r 为本轮代价超出简单阈值的部分；q=Infinity 时为最难一轮。
  function power(excess,q) {
    if(!excess.length) return 0;
    if(q===Infinity) return Math.max(...excess);
    if(q===1) return excess.reduce((s,e)=>s+e,0);
    const top=Math.max(...excess);
    if(!top) return 0;
    // 先除以最大值再取幂，避免 q 较大时溢出。
    return top*excess.reduce((s,e)=>s+(e/top)**q,0)**(1/q);
  }

  function assess(stepFacts) {
    const rounds=roundCosts(stepFacts);
    const excess=rounds.map(r=>Math.max(0,r.cost-easy));
    const hard=excess.filter(e=>e>0);
    return {rounds,excess,hardRounds:hard.length,exact:rounds.every(r=>r.exact),
      at:q=>power(hard,q),D1:power(hard,1),Dmax:power(hard,Infinity)};
  }

  // 困难档的 q：1+(q*-1)·B，B 为三个均匀随机数的中位数，服从 Beta(2,2)，中点概率最大、两端最小。
  function sampleQ(draw,top=qStar) {
    const u=[draw(),draw(),draw()].sort((a,b)=>a-b);
    return 1+(top-1)*u[1];
  }

  // 三档的汇总指数：普通为各轮总和，极难为最难一轮，困难取本局抽到的 q。
  function levelExponent({level,q}) {
    if(level==='extreme') return Infinity;
    if(level==='hard') return q??(1+qStar)/2;
    return 1;
  }

  return {weights,easy,qStar,stepCost,roundCosts,assess,sampleQ,levelExponent};
}

if(typeof module!=='undefined') module.exports=makeMinesDifficulty;
