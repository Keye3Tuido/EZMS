'use strict';

// 难度评估（docs/difficulty-model.md）：由回放记录的每步事实求各轮代价，再用幂平均汇总成整局难度。
// 推理层次优先：±1 加减最简单，加权线性次之，整数推导最难；同层次再比线索数与其余各项。
// 纯计算，不依赖其他引擎模块；生成层的排序与页面显示共用。
function makeMinesDifficulty() {
  // 同层次内的权重与简单阈值都是初始值，待用时数据标定（设计文档 §7）。
  const weights={sets:.5,total:1}, easy=2, layerNames=['±1 加减','加权线性','整数推导'], top=layerNames.length-1;
  // 同层次内的代价：线索数加交汇数与总雷数两项。层次单独比较，不折算成线索数。
  function stepCost({clues,sets=0,total=false}) {
    return clues+weights.sets*sets+weights.total*Number(total);
  }

  // 一轮的代价取本轮最贵的一步：先比层次，再比同层次代价（定理 35、49）。
  function roundCosts(stepFacts=[]) {
    const rounds=[];
    for(const fact of stepFacts) {
      const r=fact.round, cost=stepCost(fact), layer=fact.layer??0;
      const current=rounds[r];
      if(!current) rounds[r]={layer,cost,exact:fact.exact!==false,steps:0};
      else if(layer>current.layer || layer===current.layer && cost>current.cost) Object.assign(current,{layer,cost});
      rounds[r].exact&&=fact.exact!==false;
      rounds[r].steps++;
    }
    return rounds.filter(Boolean);
  }

  // 超出部分：±1 加减且代价不超过简单阈值的轮（计数与两条线索作差）不计入；加权线性与整数推导的轮全部计入。
  const excessOf=round=>round.layer>0 ? round.cost : Math.max(0,round.cost-easy);

  // D_q=(Σ e_r^q)^{1/q}；q=Infinity 时为最难一轮。
  function power(excess,q) {
    if(!excess.length) return 0;
    if(q===Infinity) return Math.max(...excess);
    if(q===1) return excess.reduce((s,e)=>s+e,0);
    const peak=Math.max(...excess);
    if(!peak) return 0;
    // 先除以最大值再取幂，避免 q 较大时溢出。
    return peak*excess.reduce((s,e)=>s+(e/peak)**q,0)**(1/q);
  }

  // 两组分层汇总值按层次从高到低逐层比较：a 更难时为正。
  function compareLevels(a,b) {
    for(let layer=top;layer>=0;layer--) if(Math.abs(a[layer]-b[layer])>1e-9) return a[layer]-b[layer];
    return 0;
  }

  function assess(stepFacts) {
    const rounds=roundCosts(stepFacts);
    const excess=rounds.map(excessOf);
    const byLayer=layerNames.map((_,layer)=>rounds.flatMap((r,i)=>r.layer===layer && excess[i]>0 ? [excess[i]] : []));
    const levels=q=>byLayer.map(list=>power(list,q));
    // 本局在汇总指数 q 下的最高层次及该层的汇总值，用于显示。
    const highest=q=>{
      const d=levels(q);
      for(let layer=top;layer>0;layer--) if(d[layer]>0) return {layer,name:layerNames[layer],value:d[layer]};
      return {layer:0,name:layerNames[0],value:d[0]};
    };
    // 标量形式：高层次按进位压过低层次，只用于搜索中的取舍；精确比较用 compareLevels。
    const at=q=>levels(q).reduce((s,d,layer)=>s+d*1e4**layer,0);
    // 各档的含量：整数推导步数、加权线性步数、单步多集合数的最大值。
    const facts=stepFacts??[];
    const integerSteps=facts.filter(f=>f.layer===2).length, weightedSteps=facts.filter(f=>f.layer===1).length;
    const maxSets=Math.max(0,...facts.map(f=>f.sets??0)), peakClues=Math.max(0,...facts.map(f=>f.clues??0));
    // 开局的整个公开局面与每步所用数字都是二部结构：没有三条以上数字共同覆盖的格，共有格不成奇环。
    // 后续轮新开的数字彼此相邻，整个公开局面几乎总有三数字共有格，所以开局之后只看每步所用的数字。
    const bipartite=facts[0]?.opening!==false && facts.every(f=>!(f.sets>0) && f.bipartite!==false);
    return {rounds,excess,hardRounds:byLayer.reduce((n,list)=>n+list.length,0),exact:rounds.every(r=>r.exact),
      integerSteps,weightedSteps,maxSets,peakClues,bipartite,levels,highest,at};
  }

  // 五档：普通只含 ±1、比各轮之和；网络只含 ±1 且每步为二部结构、比峰值线索数；
  // 权解含加权线性；密排只含 ±1、比单步多集合数；数推含整数推导。除普通外都先比本档的含量，再比最难一轮。
  const levels=['normal','network','weighted','dense','integer'];
  function levelLayer(level) {
    return level==='integer' ? 2 : level==='weighted' ? 1 : 0;
  }

  // 是否达到本档结构：0 为达到；未达到时层次差距越小越接近，差距相同时取较低的层次；网络档另要求纯二部。
  function structureScore(a,level) {
    const want=levelLayer(level), have=Math.max(0,...a.rounds.map(r=>r.layer));
    return -(2*Math.abs(have-want)+Number(have>want)+Number(level==='network' && !a.bipartite))||0;
  }

  // 本档的含量：网络为峰值线索数，权解为加权线性步数，密排为单步多集合数，数推为整数推导步数；普通为 0。
  function levelContent(a,level) {
    return {network:a.peakClues,weighted:a.weightedSteps,dense:a.maxSets,integer:a.integerSteps}[level]??0;
  }

  // 含量之后的第三优先：权解与数推档比峰值线索数，第四比最难一轮（levelExponent 为无穷）；其余各档为 0。
  function levelTiebreak(a,level) {
    return level==='integer' || level==='weighted' ? a.peakClues : 0;
  }

  // 汇总指数：普通为各轮之和，其余各档取最难一轮。
  function levelExponent({level}) {
    return !level || level==='normal' ? 1 : Infinity;
  }

  return {weights,easy,layerNames,levels,stepCost,roundCosts,assess,compareLevels,levelExponent,levelLayer,structureScore,levelContent,levelTiebreak};
}

if(typeof module!=='undefined') module.exports=makeMinesDifficulty;
