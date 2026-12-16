'use strict';

// 提示：把一步推导扩展为同组结论的批量确认，并按轮次给出下一步提示。
function makeInferenceHint(deps) {
  const {adj,opening,equivalentGroups,constraints,classifyRows,analyze,targetProof,isWideFrontier,minimumProof,minimizeMove,openingProof,clueComponents,transferRows}=deps;

  function batchMove(p,visible,marks,move,ns,budget=120000,knownSafe,partial=false) {
    const context=constraints(p,visible,marks,ns,knownSafe);
    const rows=context.rows.filter(r=>move.sources.includes(r.source));
    const local=rows.filter(r=>r.source!==-1), frontier=new Set(local.flatMap(r=>r.vs));
    const {unknown}=context;
    // 宽边界局面保持整批确认：整批作废后由 playableHint 与 verifyPlayable 改走精确分类。
    partial&&=!isWideFrontier(context.frontier.size);
    const judged=classifyRows(visible,{rows,local,frontier,unknown},budget,true);
    if(judged.status!=='complete') return null;
    const safe=unknown.filter(v=>judged.state[v]==='safe'), mines=unknown.filter(v=>judged.state[v]==='mine');
    const groups=equivalentGroups(rows), equivalent=new Map(groups.flatMap(g=>g.map(v=>[v,g])));
    const symmetric=[...new Set(move.vs.flatMap(v=>equivalent.get(v)??[v]))].sort((a,b)=>a-b);
    const proofs=[{...move,symmetric}], covered=new Set(symmetric);
    // At its minimum, a linear sum fixes all its terms. The proof panel
    // shows the safe and mined cells together on that equation.
    function coverSaturatedSum(proof) {
      if(proof.kind!=='linear' || proof.slack!==0) return;
      for(const [v,c] of proof.inequality.terms) {
        if(judged.state[v]===(c<0?'mine':'safe')) covered.add(v);
      }
    }
    coverSaturatedSum(move);
    for(const group of groups) {
      const v=group[0], state=judged.state[v];
      if(state!=='safe' && state!=='mine' || group.every(i=>covered.has(i))) continue;
      const value=Number(state==='mine'), target=group.find(i=>!covered.has(i));
      // 穷举推导的线索组钉死的格，以同一组线索的穷举作为推导。
      const proof=targetProof(rows,target,value) ?? (move.kind==='enumeration' ? {...move,vs:[target],value} : null);
      // partial 时，只能靠整数推导、在本组线索上写不出证明的格留给后续步骤，不让整批作废。
      if(!proof) {if(partial) continue;return null;}
      const symmetric=[...new Set(proof.vs.flatMap(i=>equivalent.get(i)??[i]))].sort((a,b)=>a-b);
      for(const i of symmetric) covered.add(i);
      coverSaturatedSum(proof);
      proofs.push({...proof,symmetric});
    }
    if(covered.size===safe.length+mines.length) return {...move,safe,mines,proofs};
    const provenSafe=safe.filter(v=>covered.has(v)), provenMines=mines.filter(v=>covered.has(v));
    return partial && provenSafe.length+provenMines.length ? {...move,safe:provenSafe,mines:provenMines,proofs} : null;
  }

  function mirroredBatch(p,visible,marks,base,ns,skip) {
    const {w,h}=p;
    const reflections=[(x,y)=>[w-1-x,y],(x,y)=>[x,h-1-y],(x,y)=>[w-1-x,h-1-y]];
    if(w===h) reflections.push((x,y)=>[y,x],(x,y)=>[w-1-y,h-1-x],(x,y)=>[w-1-y,x],(x,y)=>[y,h-1-x]);
    const {rows}=constraints(p,visible,marks,ns);
    for(const reflect of reflections) {
      const map=v=>{
        if(v<0) return v;
        const [x,y]=reflect(v%w,Math.floor(v/w));
        return y*w+x;
      };
      if(!visible.every((n,v)=>n===visible[map(v)] && marks.has(v)===marks.has(map(v)))) continue;
      const sources=base.sources.map(map), subset=rows.filter(r=>sources.includes(r.source));
      if(subset.length!==sources.length) continue;
      for(const [cells,value] of [[base.safe,0],[base.mines,1]]) {
        const target=cells.map(map).find(v=>!skip.has(v));
        if(target===undefined) continue;
        const proof=targetProof(subset,target,value);
        if(proof && proof.sources.length===base.sources.length) {
          // A symmetry preserves the minimum clue count on this public position.
          const batch=batchMove(p,visible,marks,{...proof,minimum:true,positionMinimum:true},ns);
          if(batch) return batch;
        }
      }
    }
    return null;
  }

  function hint(p,visible,proven,flags,{opening=false,minimumBudget=120000,useTotal=true,confirmed,excluded,target,compactOnly=false,preview=false,escalate=false,partialBatch=false,ns=adj(p.w,p.h)}={}) {
    flags=flags instanceof Set?flags:new Set(flags);
    const used=new Set(proven), prior=[];
    const skip=new Set(excluded);
    if(skip.size) {
      const base=hint(p,visible,proven,flags,{opening,minimumBudget,useTotal,ns});
      if(!base.move) return base;
      const fresh=m=>m.safe.some(v=>!skip.has(v)) || m.mines.some(v=>!skip.has(v) && !flags.has(v));
      if(fresh(base.move)) return base;
      const marks=new Set(base.marks);
      const context=constraints(p,visible,marks,ns);
      const judgment=classifyRows(visible,context,minimumBudget,true);
      for(const v of flags) if(judgment.state[v]==='mine') skip.add(v);
      const reflected=mirroredBatch(p,visible,marks,base.move,ns,skip);
      if(reflected && fresh(reflected)) return {...base,move:reflected};
      const targets=context.unknown.filter(v=>!skip.has(v) && ['safe','mine'].includes(judgment.state[v]));
      if(!targets.length) return {...base,move:null,status:judgment.status==='complete'?'confirmed':'minimum-unavailable'};
      let move=analyze(p,visible,marks,{ns,useTotal,skip}).move;
      if(!move) for(const target of targets) {
        move=targetProof(context.rows,target,Number(judgment.state[target]==='mine'));
        if(move) break;
      }
      if(!move) return {...base,move:null,status:'stuck'};
      const best=minimizeMove(p,visible,marks,move,ns,judgment,{minimumBudget,skip});
      if(!best.positionMinimum) return {...base,move:null,status:'minimum-unavailable',cluesAtLeast:best.lowerBound};
      const batch=batchMove(p,visible,marks,best,ns);
      return batch && fresh(batch) ? {...base,move:batch} : {...base,move:null,status:'batch-unavailable'};
    }
    const knownSafe=new Set();
    for(const [v,kind] of confirmed??[]) {
      if(kind==='mine') used.add(v);
      if(kind==='safe') knownSafe.add(v);
    }
    if(target!==undefined) {
      const context=constraints(p,visible,used,ns,knownSafe);
      const result=(status,move=null,clues)=>({status,move,clues,marks:[...used],prior});
      if(context.invalid) return result('invalid');
      if(!context.unknown.includes(target)) return result('confirmed');
      const judgment=classifyRows(visible,context,minimumBudget,true);
      if(judgment.status==='invalid') return result('invalid');
      const state=judgment.state[target];
      if(state!=='safe' && state!=='mine') return result(judgment.status==='complete'?'target-unfixed':'minimum-unavailable');
      if(flags.has(target) && state==='mine') return result('confirmed');
      const value=Number(state==='mine');
      const move=targetProof(context.rows,target,value);
      if(!move) return result('stuck');
      const best=minimumProof(p,visible,used,move,{ns,target,value,budget:minimumBudget,knownSafe});
      if(!best.minimum) return result('minimum-unavailable');
      const batch=batchMove(p,visible,used,best,ns,minimumBudget,knownSafe);
      return result(batch?'move':'batch-unavailable',batch,best.sources.length);
    }
    while(true) {
      const a=analyze(p,visible,used,{ns,useTotal,knownSafe,compactOnly});
      let judgment;
      if(!a.move && !(compactOnly && isWideFrontier(a.frontier)) && a.status!=='invalid') {
        const context=constraints(p,visible,used,ns,knownSafe);
        judgment=classifyRows(visible,context,minimumBudget,true);
        const fixed=context.unknown.filter(v=>['safe','mine'].includes(judgment.state[v]));
        if(!fixed.length && judgment.status==='complete' && (confirmed?.size || confirmed?.length)) return {...a,status:'confirmed'};
        for(const target of fixed) {
          a.move=targetProof(context.rows,target,Number(judgment.state[target]==='mine'));
          if(a.move) break;
        }
        // 格已被精确分类钉死但现有技巧都写不出线性推导时，它属于整数推导层
        // （docs/junction-theory.md 定理 22、38）。以全部公开条件的分情况穷举作为推导，再由 minimizeMove 求最少线索。
        // 宽边界局面不走这条路：它们由 playableHint 与 verifyPlayable 的精确分类整轮推进。
        // 宽边界分成几片（群岛）时，某片线索单独钉死目标，就以该片全部线索的穷举作为推导，再由 minimizeMove 求最少线索。
        if(!a.move && fixed.length && judgment.status==='complete' && isWideFrontier(context.frontier.size)) {
          const parts=clueComponents(context.local);
          if(parts.length>1) for(const part of parts) {
            const target=fixed.find(v=>part.cells.includes(v));
            if(target===undefined) continue;
            const alone=transferRows(visible,{rows:part.rows,local:part.rows,unknown:part.cells},minimumBudget);
            if(alone.status!=='complete' || alone.state[target]!==judgment.state[target]) continue;
            a.move={vs:[target],value:Number(judgment.state[target]==='mine'),level:4,kind:'enumeration',exact:true,depth:2,
              sources:part.rows.map(row=>row.source)};
            break;
          }
        }
        if(!a.move && fixed.length && judgment.status==='complete' && !isWideFrontier(context.frontier.size)) {
          const target=fixed[0];
          a.move={vs:[target],value:Number(judgment.state[target]==='mine'),level:4,kind:'enumeration',exact:true,depth:2,
            sources:context.rows.map(row=>row.source)};
        }
      }
      if(!a.move) return a;
      const options={minimumBudget,knownSafe,escalate};
      const m=opening && !used.size && !knownSafe.size ? openingProof(p,visible,a.move,ns,undefined,options) :
        minimizeMove(p,visible,used,a.move,ns,judgment,options);
      const batch=m.positionMinimum ? batchMove(p,visible,used,m,ns,minimumBudget,knownSafe,partialBatch) : null;
      if(!batch) {
        const vs=m.value ? m.vs.filter(v=>!flags.has(v)) : m.vs;
        if(preview && vs.length) {
          const move={...m,safe:m.value?[]:vs,mines:m.value?vs:[],proofs:[{...m,symmetric:m.vs}],provisional:true};
          return {...a,move,marks:[...used],prior};
        }
        return {...a,move:null,status:m.positionMinimum?'batch-unavailable':'minimum-unavailable',
          ...(m.positionMinimum?{}:{cluesAtLeast:m.lowerBound})};
      }
      a.move=batch;
      if(batch.safe.length || batch.mines.some(v=>!flags.has(v))) return {...a,marks:[...used],prior};
      // Player flags may be wrong; use only flags proved from clues.
      prior.push(batch);
      for(const v of batch.mines) used.add(v);
    }
  }

  return {batchMove,mirroredBatch,hint};
}

if(typeof module!=='undefined') module.exports=makeInferenceHint;
