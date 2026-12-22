'use strict';

// 整轮评分：构造时按公开提示实测一轮的平均线索与多线索步，供 construct 的 roundQuality 使用。
function makeGenerationRoundQuality(deps) {
  const {constraints,classifyRows,transferCounts,hint,certificateLayer}=deps;

  // 整轮评分：按公开提示逐步打开本轮全部可证格，实测平均线索与多线索步。
  // 任一步需要高层证书、超出预算或无法完成本轮时返回负分。
  function measureRound(config,view,known,ns) {
    const context=constraints(config,view,known,ns), judged=classifyRows(view,context,24000,true);
    if(judged.status!=='complete') return -30;
    const witness=transferCounts(view,context,120000,'witness');
    if(witness.status!=='complete' || !witness.bombs) return -30;
    const mine=Array.from(witness.bombs,Boolean);
    for(const v of known) mine[v]=true;
    const targets=new Map(context.unknown.filter(v=>judged.state[v]==='safe' || judged.state[v]==='mine').map(v=>[v,judged.state[v]]));
    const confirmed=new Map();
    let sum=0,multi=0,count=0;
    while(confirmed.size<targets.size && count<48) {
      const answer=hint(config,view,known,new Set(known),{confirmed,partialBatch:true,minimumBudget:16000,ns});
      const move=answer?.move;
      if(!move) return -20;
      const safeKnown=new Set([...confirmed].filter(([,kind])=>kind==='safe').map(([v])=>v));
      const rows=constraints(config,view,new Set(answer.marks??known),ns,safeKnown).rows.filter(row=>move.sources.includes(row.source));
      for(const [cells,value] of [[move.safe,0],[move.mines,1]]) for(const v of (cells??[]).slice(0,1))
        if(certificateLayer(rows,v,value,u=>Number(mine[u]),{cap:24000})!==0) return -40;
      let fresh=0;
      for(const [cells,kind] of [[move.safe,'safe'],[move.mines,'mine']]) for(const v of cells??[])
        if(targets.get(v)===kind && !confirmed.has(v)) {confirmed.set(v,kind);fresh++;}
      if(!fresh) return -20;
      sum+=move.sources.length;multi+=Number(move.sources.length>=3);count++;
    }
    if(!count || confirmed.size!==targets.size) return -20;
    return (sum-1.5*count)+4*(multi-.08*count);
  }

  return {measureRound};
}

if(typeof module!=='undefined') module.exports=makeGenerationRoundQuality;
