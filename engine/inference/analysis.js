'use strict';

// 推导分析：在当前公开条件下按技巧顺序寻找下一步推导，并提供边界与分量的基础判断。
function makeInferenceAnalysis(deps) {
  const {adj,constraints,weightedProof,resolution,elementary,overlapProof,totalProof,certificateProof}=deps;

  // 最少线索证明的放大预算。实测错位交汇局面在 100 万节点内可证。
  const escalatedBudget=1000000;

  function analyze(p,visible,marks,options={}) {
    const ns=options.ns??adj(p.w,p.h);
    const context=constraints(p,visible,marks,ns,options.knownSafe);
    const {rows,local,frontier,invalid}=context;
    const result=(status,move=null)=>({status,move,frontier:frontier.size});
    const step=(vs,value,level,proof)=>vs.some(v=>!options.skip?.has(v)) ? result('move',{vs,value,level,...proof}) : null;
    if(invalid) return result('invalid');
    const compact=options.compactOnly && isWideFrontier(frontier.size);
    const simple=elementary(rows,step);
    if(simple) return simple;
    if(!compact && Math.min(p.w,p.h)>=32 && local.length>=12 && hasIndependentFrontier(context)) {
      const components=clueComponents(local);
      let best;
      if(components.length>1) for(const {rows} of components) {
        const found=overlapProof(rows,step) || weightedProof(rows,step) || overlapProof(rows,step,true) ||
          resolution(rows,step,{budget:9000});
        if(found && (!best || found.move.sources.length<best.move.sources.length)) best=found;
      }
      if(best) return best;
    }
    const move=overlapProof(local,step) || (!compact && (
      weightedProof(local,step) || overlapProof(local,step,true) || resolution(local,step,{budget:9000}) ||
      (options.useTotal && totalProof(rows,step))));
    return move || result('stuck');
  }

  function targetProof(rows,target,value) {
    const step=(vs,v,level,proof)=>v===value && vs.includes(target)?{vs,value,level,...proof}:null;
    const local=rows.filter(row=>row.source!==-1);
    return elementary(rows,step) || overlapProof(local,step) || weightedProof(rows,step) ||
      totalProof(rows,step,target) || overlapProof(local,step,true) || resolution(rows,step,{target,budget:120000}) ||
      // 技巧都找不到时，用证书规划直接求单个加权和推导（定理 21、22、38）。
      certificateProof(rows,target,value);
  }

  function hasIndependentFrontier({rows,unknown,frontier}) {
    const total=rows.at(-1);
    // 无论边界怎样摆雷，图外都还能调整总雷数并给任一图外格保留两种取值。
    return total?.source!==-1 || total.rhs>frontier.size && total.rhs<unknown.length-frontier.size;
  }

  function clueComponents(local) {
    const byCell=new Map();
    for(const row of local) for(const cell of row.vs) {
      if(!byCell.has(cell)) byCell.set(cell,[]);
      byCell.get(cell).push(row);
    }
    const remaining=new Set(local), components=[];
    for(const row of remaining) {
      remaining.delete(row);
      const rows=[row], cells=new Set();
      for(const member of rows) for(const cell of member.vs) if(!cells.has(cell)) {
        cells.add(cell);
        for(const neighbor of byCell.get(cell)) if(remaining.delete(neighbor)) rows.push(neighbor);
      }
      components.push({rows,cells:[...cells]});
    }
    return components;
  }

  const isWideFrontier=size=>size>128;

  return {escalatedBudget,analyze,targetProof,hasIndependentFrontier,clueComponents,isWideFrontier};
}

if(typeof module!=='undefined') module.exports=makeInferenceAnalysis;
