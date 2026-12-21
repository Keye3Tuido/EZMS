'use strict';

// 布雷构造：按开局补全雷图，生成形状化补全，并在认证后局部改进。
function makeGenerationConstruct(deps) {
  const {range,random,candidate,reveal,opening,equivalentGroups,constraints,classifyRows,analyze,minimizeMove,openingProof,batchMove}=deps;
  const {transferCounts,hint,certificateLayer}=deps;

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

  function construct(p,seed,ns,mines,openingSeed,continuation,hard,options={}) {
    let furthest;
    const observe=state=>{if(!furthest || state.opened>furthest.opened) furthest=state;};
    if(options.simple || options.roundCsp) options={...options,observe};
    const result=grow(p,seed,ns,mines,openingSeed,continuation,hard,options);
    if(result || options.fastSimple) return result;
    if(options.roundCsp) {
      if(furthest) for(let attempt=0;attempt<2;attempt++) {
        const joined=joinRemainder(p,seed^Math.imul(attempt,0x9e3779b9),ns,mines,openingSeed,furthest);
        if(joined) return joined;
      }
      return null;
    }
    if(!options.simple) return result;
    // 保留原生长序列；只在失败后以密度备选重新接合，不增加开局格。
    const density=grow(p,seed,ns,mines,openingSeed,continuation,hard,{...options,densityBranches:true});
    if(density) return density;
    const shallow=grow(p,seed,ns,mines,openingSeed,continuation,hard,{...options,densityBranches:true,shallow:true});
    if(shallow) return shallow;

    if(furthest && furthest.opened>openingSeed.givens.length) for(let attempt=0;attempt<8;attempt++) {
      const joined=joinRemainder(p,seed^Math.imul(attempt,0x9e3779b9),ns,mines,openingSeed,furthest);
      if(joined) return joined;
    }
    return null;
  }

  function joinRemainder(p,seed,ns,mines,start,partial) {
    const r=random(seed^0x57ab), map=partial.map.slice(), free=range(ns.length).filter(v=>map[v]<0);
    const remaining=mines-map.reduce((sum,v)=>sum+Number(v===1),0);
    if(remaining<0 || remaining>free.length) return null;
    for(let i=free.length-1;i>0;i--) {const j=r(i+1);[free[i],free[j]]=[free[j],free[i]];}
    const bombs=Array.from(map,v=>v===1);
    for(const v of free.slice(0,remaining)) bombs[v]=true;
    const clues=ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0));
    const hidden=new Set(), givens=start.givens.slice();
    const board={w:p.w,h:p.h,ns,mines,seed,first:givens[0],opening:givens,bombs,clues,hidden};
    // partial.view/marks 来自公开推理，不是读取真实雷图；固定 map 保证这些数字在接合后不变。
    const view=partial.view.slice(), marks=new Set(partial.marks), q={...p,mines,hidden};
    while(view.some((v,i)=>v<0 && !bombs[i])) {
      const context=constraints(q,view,marks,ns), judged=classifyRows(view,context,120000,true);
      if(judged.status!=='complete') return null;
      const safe=context.unknown.filter(v=>judged.state[v]==='safe');
      for(const v of context.unknown) if(judged.state[v]==='mine') marks.add(v);
      if(safe.length) {for(const v of safe) reveal(board,view,v,marks);continue;}
      // 仅在无法推进的接合处挖安全问号，优先确实解锁下一条公开推导的格。
      const sites=context.unknown.filter(v=>!bombs[v]);
      let best, score=-1;
      for(const v of sites) {
        const test=view.slice();test[v]=clues[v];hidden.add(v);
        // 接缝选择只需公共可行域的固定格，不必先搜索加权/消元技巧。
        const after=classifyRows(test,constraints(q,test,marks,ns),24000,true);
        const fixed=after.status==='complete' ? context.unknown.filter(u=>u!==v && !marks.has(u) && (after.state[u]==='safe'||after.state[u]==='mine')).length : 0;
        hidden.delete(v);
        if(fixed>0 && fixed>score) {best=v;score=fixed;}
      }
      if(best===undefined) {
        // 只在未解接缝求安全条件的包含极小集；至少保留一格由线索/总雷数推出。
        const chosen=[];
        const unlock=cells=>{
          const test=view.slice();for(const v of cells) {test[v]=clues[v];hidden.add(v);}
          const after=classifyRows(test,constraints(q,test,marks,ns),24000,true);
          for(const v of cells) hidden.delete(v);
          return after.status==='complete' && context.unknown.some(u=>!cells.includes(u) && !marks.has(u) &&
            (after.state[u]==='safe'||after.state[u]==='mine'));
        };
        for(const v of sites) {chosen.push(v);if(unlock(chosen)) break;}
        if(!chosen.length || chosen.length===sites.length || !unlock(chosen)) {
          // 无法用安全条件接合时保留一条真正的数字桥，必须解锁其它安全格。
          let bridge;
          for(const v of sites.filter(v=>clues[v]>0)) {
            const test=view.slice();test[v]=clues[v];
            const after=classifyRows(test,constraints(q,test,marks,ns),24000,true);
            if(after.status==='complete' && sites.some(u=>u!==v && after.state[u]==='safe')) {bridge=v;break;}
          }
          if(bridge===undefined) return null;
          givens.push(bridge);view[bridge]=clues[bridge];continue;
        }
        for(let i=chosen.length-1;i>=0;i--) {const trial=chosen.filter((_,j)=>j!==i);if(unlock(trial)) chosen.splice(i,1);}
        for(const v of chosen) {hidden.add(v);givens.push(v);view[v]=clues[v];}
      } else {hidden.add(best);givens.push(best);view[best]=clues[best];}
    }
    if(start.route && start.view) {
      // 安全问号也会减少未知变量；固定雷图并不足以保留首岛必要性。
      const initial=opening(board), context=constraints(q,initial,new Set(),ns);
      for(const source of start.givens) {
        const rows=context.rows.filter(row=>row.source!==source), local=rows.filter(row=>row.source!==-1);
        const without=classifyRows(initial,{...context,rows,local,frontier:new Set(local.flatMap(row=>row.vs))},120000,true);
        if(without.status!=='complete' || context.unknown.some(v=>without.state[v]==='safe' || without.state[v]==='mine')) return null;
      }
    }
    return board;
  }

  function grow(p,seed,ns,mines,openingSeed,continuation,hard,options={}) {
    const simple=options.simple===true, densityBranches=options.densityBranches===true, roundCsp=options.roundCsp===true;
    // 可选整轮评分：只在 roundCsp 下替代局部启发分，原局部分保留为小权重的同分区分。
    const roundQuality=!roundCsp ? undefined : typeof options.roundQuality==='function' ? options.roundQuality :
      options.roundQuality===true ? measureRound : undefined;
    const r=random(seed), n=ns.length;
    const config={...p,mines};
    const number=(state,v)=>ns[v].reduce((a,i)=>a+Number(state[i]===1),0);
    const amountOpen=view=>view.reduce((a,v)=>a+Number(v>=0),0);
    const {givens}=openingSeed;
    let {map,view:visible}=continuation??openingSeed, marks=new Set(continuation?.marks);
    const frozen=roundCsp?new Set(range(n).filter(v=>openingSeed.map[v]>=0)):new Set();
    if(simple && !visible) {
      if(!map || !givens?.length || givens.some(v=>map[v]!==0 || ns[v].some(u=>map[u]<0))) return null;
      visible=Array(n).fill(-1);
      for(const v of givens) visible[v]=number(map,v);
    }
    const forks=[];
    let retries=simple?64:hard?16:10;
    const analyses=new Map();
    let analysisBudget=simple?4096:Infinity;
    function nextMove(view,known) {
      // Different tentative layouts can publish the same clues.
      const key=view.join(',')+':'+[...known].sort((a,b)=>a-b).join(',');
      if(!analyses.has(key)) {
        if(--analysisBudget<0) return null;
        if(analyses.size>=512) analyses.delete(analyses.keys().next().value);
        analyses.set(key,analyze(config,view,known,{ns}).move);
      }
      return analyses.get(key);
    }

    function commitRing(state,ring,scale,spread=false,counts) {
      let [free,remaining]=counts??[0,mines];
      if(!counts) for(const v of state) {free+=Number(v<0);remaining-=Number(v===1);}
      if(remaining<0||remaining>free) return false;
      const max=Math.min(remaining,ring.length), min=Math.max(0,remaining-free+ring.length);
      // 简单外扩一次至多引入一个新雷，必要时由全局剩余雷数强制更多。
      const desired=Math.round(ring.length*remaining/Math.max(1,free)*scale);
      const count=Math.max(min,Math.min(max,simple && !spread?Math.min(1,desired):desired));
      if(simple) {
        // 新数字外圈联合布雷：先让尚无邻雷的安全前沿得到约束，
        // 不再因随机抽样漏雷而主动制造零格。仅操作未固定的 ring。
        const fresh=[...new Set(ring.flatMap(v=>ns[v]))].sort((a,b)=>a-b)
          .filter(v=>state[v]===0 && !ns[v].some(u=>state[u]===1));
        for(let k=0;k<count;k++) {
          const scores=ring.map(v=>fresh.reduce((sum,u)=>sum+Number(ns[u].includes(v) && !ns[u].some(x=>state[x]===1)),0));
          const best=Math.max(...scores), choices=range(ring.length).filter(j=>scores[j]===best);
          const at=choices[r(choices.length)];
          state[ring.splice(at,1)[0]]=1;
        }
      } else for(let k=0;k<count;k++) state[ring.splice(r(ring.length),1)[0]]=1;
      for(const v of ring) state[v]=0;
      return true;
    }

    function directedRings(fixed,view,known,targets,edge,swaps) {
      const fresh=new Set(targets), free=new Set(edge);
      const uncovered=v=>view[v]<0 && !fresh.has(v) && !known.has(v);
      const rows=range(n).filter(v=>view[v]>=0 || fresh.has(v)).map(v=>({v,vs:ns[v].filter(uncovered)}))
        .filter(({vs})=>vs.length>=2);
      const byCell=new Map();
      for(const row of rows) for(const v of row.vs) {
        if(!byCell.has(v)) byCell.set(v,[]);
        byCell.get(v).push(row);
      }
      for(const row of rows) row.links=[...new Set(row.vs.flatMap(v=>byCell.get(v)))];
      const options=new Map(), seen=new Set();
      let budget=hard?900:300;
      const maxSize=hard?6:4;
      // 至多 32 条线索的三进制权重向量精确落在安全整数内；同一组合与遍历顺序无关，免去排序和字符串分配。
      const codes=rows.length<=32 ? new Map(rows.map((row,i)=>[row,3**i])) : null;
      // Search clue combinations, then force only the free cells required to reach their bound.
      function expand(group,weights,code=0) {
        if(!budget) return;
        const key=codes ? code : group.map((row,i)=>[row.v,weights[i]]).sort(([a],[b])=>a-b).join(';');
        if(seen.has(key)) return;
        seen.add(key);
        budget--;
        if(group.length>=3) {
          const terms=new Map();
          for(const [i,row] of group.entries()) for(const v of row.vs) terms.set(v,(terms.get(v)??0)+weights[i]);
          const force=[];
          for(const [v,c] of terms) if(c) {
            const value=Number(c<0);
            if(swaps.has(v) || free.has(v)) force.push([v,value]);
            else if(fixed[v]>=0 && fixed[v]!==value) {force.length=0;break;}
          }
          if(force.some(([v,value])=>fixed[v]!==value) && canPlant(fixed,force,swaps)) {
            const id=force.sort(([a],[b])=>a-b).join(';');
            if((options.get(id)?.rank??0)<group.length) options.set(id,{force,rank:group.length});
          }
        }
        if(group.length>=maxSize) return;
        const next=new Set(group.flatMap(row=>row.links));
        for(const row of next) if(!group.includes(row)) {
          if(!budget) break;
          for(const sign of [1,-1]) expand([...group,row],[...weights,sign],code+(codes?.get(row)??0)*(sign>0?1:2));
        }
      }
      const starts=rows.filter(row=>fresh.has(row.v));
      if(hard) starts.sort((a,b)=>b.vs.filter(v=>free.has(v)).length-a.vs.filter(v=>free.has(v)).length);
      for(const row of starts) for(const sign of [1,-1]) expand([row],[sign],(codes?.get(row)??0)*(sign>0?1:2));
      return [...options.values()].sort((a,b)=>b.rank-a.rank).slice(0,hard?16:8).map(o=>o.force);
    }

    function canPlant(state,force,swaps,plant=false) {
      // Within a group every cell belongs to exactly the same public clues.
      // Preserve its mine count while satisfying the new signed bound.
      const required=new Map(), groups=new Map();
      for(const [v,value] of force) {
        const group=swaps.get(v);
        if(group) groups.set(group,(groups.get(group)??0)+value-state[v]);
        required.set(v,value);
      }
      for(const [group,delta] of groups) if(delta) {
        const eligible=group.filter(v=>!required.has(v) && state[v]===Number(delta>0));
        if(eligible.length<Math.abs(delta)) return false;
        if(plant) for(const v of eligible.slice(0,Math.abs(delta))) state[v]=Number(delta<0);
      }
      if(plant) for(const [v,value] of force) state[v]=value;
      return true;
    }

    function propose(base,view,known,targets,limit,directed=false) {
      const fixed=base.slice();
      for(const v of targets) {
        if(fixed[v]===1) return null;
        fixed[v]=0;
      }
      const edge=[...new Set(targets.flatMap(v=>ns[v]))].filter(v=>fixed[v]<0);
      const options=[], seen=new Set();
      const swaps=new Map();
      if(hard && directed) {
        const exposed=new Set(targets.flatMap(v=>ns[v])), fresh=new Set(targets);
        const rows=constraints(config,view,known,ns).local;
        for(const group of equivalentGroups(rows.map(row=>({vs:row.vs.filter(v=>!fresh.has(v) && !frozen.has(v))})))) {
          if(!group.some(v=>exposed.has(v)) || !group.some(v=>fixed[v]===1) || !group.some(v=>fixed[v]===0)) continue;
          for(const v of group) swaps.set(v,group);
        }
      }
      const patterns=directed && (edge.length || swaps.size)?directedRings(fixed,view,known,targets,edge,swaps):[];
      const enumerate=roundCsp && directed && edge.length>0 && edge.length<=8;
      const samples=enumerate?2**edge.length:edge.length || swaps.size?limit:1;
      const trials=samples+patterns.length;
      const counts=simple ? [fixed.reduce((sum,v)=>sum+Number(v<0),0),mines-fixed.reduce((sum,v)=>sum+Number(v===1),0)] : undefined;
      for(let i=0;i<trials;i++) {
        const state=fixed.slice(), next=view.slice();
        const force=patterns[i-samples]??[];
        if(force.length) canPlant(state,force,swaps,true);
        else if(i && swaps.size) {
          const groups=[...new Set(swaps.values())];
          const group=groups[r(groups.length)], a=group[r(group.length)], b=group.find(v=>state[v]!==state[a]);
          [state[a],state[b]]=[state[b],state[a]];
        }
        const scale=i===0 ? 1 : !simple && i===limit-1 ? 0 : .4+r(161)/100;
        if(enumerate && i<samples) {
          for(let j=0;j<edge.length;j++) state[edge[j]]=i>>j&1;
          const free=state.filter(v=>v<0).length, placed=state.filter(v=>v===1).length;
          if(placed>mines || placed+free<mines) continue;
        } else if(!commitRing(state,edge.filter(v=>state[v]<0),scale,simple && densityBranches && i%3===2,counts)) continue;
        for(const v of targets) next[v]=number(state,v);
        const key=state.join(',');
        if(seen.has(key)) continue;
        seen.add(key);
        const done=amountOpen(next)===n-mines;
        const move=done?null:nextMove(next,known);
        if(!done && !move) continue;
        const rows=roundCsp?constraints(config,next,known,ns).rows:[];
        const easy=new Set(rows.filter(row=>row.rhs===0 || row.rhs===row.vs.length).flatMap(row=>row.vs)).size;
        options.push({state,next,move,easy,zeros:targets.reduce((sum,v)=>sum+Number(next[v]===0),0)});
      }
      return options;
    }

    function preview(option,known,depth) {
      const {next,state}=option;
      const {move}=option;
      if(!move) return 0;
      const count=move.sources.length;
      const score=simple ? move.vs.length/Math.max(1,count) : (count-1)*(count-1);
      if(depth===1) return score;
      if(move.value) {
        known=new Set([...known,...move.vs]);
        const after=nextMove(next,known);
        return after ? score+.85*preview({next,state,move:after},known,depth-1) : score-4;
      }
      const candidates=propose(state,next,known,move.vs,3)??[];
      return candidates.length ? score+.85*Math.max(...candidates.map(c=>preview(c,known,depth-1))) : score-4;
    }

    function rateOption(option,known) {
      if(!option.move) return {score:0};
      const {next,state}=option;
      const judgment=option.move.sources.length>=3 ? classifyRows(next,constraints(config,next,known,ns),16000,true) : undefined;
      if(judgment && judgment.status!=='complete') return {score:-12};
      const proof=minimizeMove(config,next,known,option.move,ns,judgment,{minimumBudget:24000});
      const move=proof.positionMinimum && batchMove(config,next,known,proof,ns,24000);
      if(!move) return {score:-12};
      const added=new Set([...known,...move.mines]);
      const count=move.sources.length;
      const score=2*(count-1)+Number(count>=3)*hard.multi+Math.max(0,count-2)*hard.peak;
      const future=move.safe.length ? propose(state,next,added,move.safe,3) :
        [{move:nextMove(next,added)}].filter(c=>c.move);
      const follow=future?.length ? Math.max(...future.map(c=>c.move?.sources.length??2))-1 : -2;
      if(roundQuality) return {score:roundQuality(config,next,known,ns,state)+.05*(score+follow),verifiedMove:move};
      return {score:score+follow-(roundCsp ? .25*option.easy : 0),verifiedMove:move};
    }

    // Backtrack only tentative continuation rings. The public opening and
    // its verified proof are shared by every continuation.
    let planned;
    for(let step=0;step<n*3;step++) {
      if(options.observe && (simple || roundCsp)) options.observe({opened:amountOpen(visible),map:map.slice(),view:visible.slice(),marks:[...marks]});
      if(analysisBudget<0) return null;
      if(amountOpen(visible)===n-mines) {
        // Every remaining cell must be a mine by the public total.
        const bombs=Array.from(map,v=>v!==0);
        if(bombs.filter(Boolean).length!==mines) return null;
        return {w:p.w,h:p.h,ns,mines,seed:openingSeed.seed??seed,first:givens[0],opening:givens,bombs,
          clues:ns.map(row=>row.reduce((a,v)=>a+Number(bombs[v]),0))};
      }
      let move=roundCsp?null:planned??nextMove(visible,marks);
      if(roundCsp) {
        const context=constraints(config,visible,marks,ns), judged=classifyRows(visible,context,120000,true);
        move=judged.status==='complete'?{safe:context.unknown.filter(v=>judged.state[v]==='safe'),
          mines:context.unknown.filter(v=>judged.state[v]==='mine')}:null;
        if(move && !move.safe.length && !move.mines.length) move=null;
      } else if(simple && move) {
        // analyze proves targets from public clues, never from the tentative mine map.
        move={safe:move.value?[]:move.vs,mines:move.value?move.vs:[]};
      } else if(move && !planned) {
        const first=!continuation && step===0;
        const proof=first?openingProof(config,visible,move,ns,openingSeed.judgment):minimizeMove(config,visible,marks,move,ns);
        move=proof.positionMinimum?batchMove(config,visible,marks,proof,ns):null;
      }
      planned=undefined;
      if(move) {
        for(const v of move.mines) marks.add(v);
        if(!move.safe.length) continue;
        const candidates=propose(map,visible,marks,move.safe,simple?12:hard?10:7,!simple)??[];
        // A simple continuation needs a next deduction, not a minimum-clue proof.
        const ranked=simple ? candidates.map(c=>({...c,score:preview(c,marks,options.shallow?1:2)})) : hard ? candidates.sort((a,b)=>(b.move?.sources.length??2)-(a.move?.sources.length??2))
          .slice(0,7).map(c=>({...c,...rateOption(c,marks)})) :
          candidates.map(c=>({...c,score:preview(c,marks,3)}));
        const [next,...alternatives]=ranked.sort((a,b)=>(simple?a.zeros-b.zeros:0) || b.score-a.score);
        if(next) {
          if(alternatives.length && retries) forks.push({alternatives,marks:new Set(marks)});
          map=next.state;visible=next.next;planned=next.verifiedMove;
          continue;
        }
      }
      if(!forks.length || !retries) return null;
      retries--;
      const fork=forks.at(-1), next=fork.alternatives.shift();
      if(!fork.alternatives.length) forks.pop();
      map=next.state;visible=next.next;marks=new Set(fork.marks);planned=next.verifiedMove;
    }
    return null;
  }

  // 从原开局反复求解；卡点附近只调整首岛尚未固定的雷位，每次从头重验。
  function perturbCompletion(p,ns,mines,start,seed) {
    const r=random(seed^0x6dc), free=range(ns.length).filter(v=>start.map[v]<0);
    const left=mines-start.map.reduce((sum,v)=>sum+Number(v===1),0);
    if(left<0 || left>free.length) return null;
    for(let i=free.length-1;i>0;i--) {const j=r(i+1);[free[i],free[j]]=[free[j],free[i]];}
    const bombs=Array.from(start.map,v=>v===1);
    for(const v of free.slice(0,left)) bombs[v]=true;
    const evaluate=bombs=>{
      const clues=ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0));
      const board={w:p.w,h:p.h,ns,mines,seed,bombs,clues,opening:start.givens.slice(),first:start.givens[0]};
      const view=opening(board), marks=new Set(), config={...p,mines};
      let initialBudget=false;
      while(view.some((v,i)=>v<0 && !bombs[i])) {
        const context=constraints(config,view,marks,ns), judged=classifyRows(view,context,24000,true);
        if(judged.status!=='complete') {initialBudget=view.every((v,i)=>v<0 || start.givens.includes(i)) && !marks.size;break;}
        const safe=context.unknown.filter(v=>judged.state[v]==='safe');
        for(const v of context.unknown) if(judged.state[v]==='mine') marks.add(v);
        if(!safe.length) break;
        for(const v of safe) reveal(board,view,v,marks);
      }
      const opened=amount=>amount.reduce((sum,v)=>sum+Number(v>=0),0);
      return {board,view,marks,initialBudget,score:opened(view),done:opened(view)===ns.length-mines};
    };
    // 相交数字的差集给出布雷候选；不把局部调整当作推理依据，仍完整重放。
    const difference=(best)=>{
      const rows=constraints({...p,mines},best.view,best.marks,ns).local;
      const mutable=new Set(free.filter(v=>best.view[v]<0 && !best.marks.has(v)));
      const boundary=new Set(rows.flatMap(row=>row.vs)), plans=[];
      for(let i=0;i<rows.length;i++) for(let j=i+1;j<rows.length;j++) {
        const A=rows[i],B=rows[j],a=new Set(A.vs),b=new Set(B.vs);
        if(!A.vs.some(v=>b.has(v))) continue;
        for(const side of [A.vs.filter(v=>!b.has(v)),B.vs.filter(v=>!a.has(v))]) for(const value of [0,1]) {
          const changes=side.filter(v=>Number(best.board.bombs[v])!==value);
          if(changes.length && changes.every(v=>mutable.has(v))) plans.push({changes,value});
        }
      }
      while(plans.length) {
        const {changes,value}=plans.splice(r(plans.length),1)[0], changed=best.board.bombs.slice();
        const delta=changes.reduce((sum,v)=>sum+value-Number(changed[v]),0);
        const reservoir=[...mutable].filter(v=>!boundary.has(v) && Number(changed[v])===Number(delta>0));
        if(reservoir.length<Math.abs(delta)) continue;
        for(const v of changes) changed[v]=!!value;
        for(let k=0;k<Math.abs(delta);k++) changed[reservoir.splice(r(reservoir.length),1)[0]]=delta<0;
        if(rows.some(row=>{
          const before=row.vs.reduce((sum,v)=>sum+Number(best.board.bombs[v]),0);
          const after=row.vs.reduce((sum,v)=>sum+Number(changed[v]),0);
          return before>0 && before<row.vs.length && (after===0 || after===row.vs.length);
        })) continue;
        return changed;
      }
    };
    let best=evaluate(bombs);
    // 首岛外交换不改变原开局数字或总雷数，无法消除同一公开问题的分类预算失败。
    if(best.initialBudget) return null;
    for(let round=0;round<32 && !best.done && free.length;round++) {
      const near=new Set(range(ns.length).filter(v=>best.view[v]>=0).flatMap(v=>ns[v]));
      const edge=free.filter(v=>near.has(v)), pool=edge.length?edge:free;
      let next;
      for(let trial=0;trial<8;trial++) {
        const a=pool[r(pool.length)], opposite=free.filter(v=>best.board.bombs[v]!==best.board.bombs[a]);
        if(!opposite.length) break;
        const b=opposite[r(opposite.length)];
        const pair=trial%2 ? difference(best) : null, changed=pair??best.board.bombs.slice();
        if(!pair) [changed[a],changed[b]]=[changed[b],changed[a]];
        const tested=evaluate(changed);
        if(!next || tested.score>next.score) next=tested;
        if(tested.done) break;
      }
      if(!next || next.score<best.score) break;
      best=next;
    }
    return best.board;
  }

  // 共同入口不再返回角落雷堆；外围失败时用求解器指导未固定区扰动。
  function* rectangularCompletions(p,ns,mines,start,seed) {
    yield* shapedCompletions(p,ns,mines,start,seed,2);
  }

  // 大盘普通档用整轮 CSP 补全余区：单次更慢，但实测平均线索与多线索占比明显更高。
  // 整轮评分在不同种子上有好有坏，按种子奇偶交替开启；其他档位和小盘保持简单补全。
  function completionOptions(p,seed) {
    if(p.level==='normal' && p.w*p.h>=2500) return {roundCsp:true,roundQuality:(seed&1)===1};
    return {simple:true,fastSimple:p.level&&p.w*p.h>=2500};
  }

  function* shapedCompletions(p,ns,mines,start,seed,limit=8) {
    // 大棋盘每轮换用新的首岛；同一首岛只保留一次简单补全，避免把失败回溯重复两遍。
    const attempts=Math.min(limit,p.level&&p.w*p.h>=2500?1:2);
    for(let attempt=0;attempt<attempts;attempt++) {
      const branch=(seed^Math.imul(attempt,0x9e3779b9))>>>0;
      const options=completionOptions(p,branch);
      const board=construct(p,branch,ns,mines,start,undefined,options.roundCsp?{multi:.32,peak:.75}:null,options);
      if(board) yield board;
      // 网络档优先使用公开推理外扩；扰动会对大盘重复完整回放，交给后续搜索轮处理。
      if(p.level==='network') continue;
      const trial=perturbCompletion(p,ns,mines,start,branch);
      if(trial) yield trial;
    }
  }

  function refine(p,board,report,start,compare,fits,hard,evaluate,maxTrials=5) {
    const {ns,mines,seed}=board, r=random(seed^0x579a);
    let best={board,report};
    for(let trial=0;trial<maxTrials && !fits(best.report);trial++) {
      const view=opening(best.board), marks=new Set(), checkpoints=[];
      let run=0;
      for(const move of best.report.trace) {
        run=move.sources.length>=3?0:run+1;
        if(run>=2 && move.commit?.safe.length) {
          const map=new Int8Array(ns.length).fill(-1);
          for(const v of marks) map[v]=1;
          for(let v=0;v<ns.length;v++) if(view[v]>=0) {
            map[v]=0;
            for(const u of ns[v]) map[u]=Number(best.board.bombs[u]);
          }
          const free=map.filter(v=>v<0).length;
          if(free>=4 && move.commit.safe.some(v=>ns[v].some(u=>map[u]<0))) {
            checkpoints.push({view:view.slice(),marks:[...marks],map,weight:run*Math.min(free,24)});
          }
        }
        for(const v of move.commit?.mines??[]) marks.add(v);
        for(const v of move.commit?.safe??[]) reveal(best.board,view,v,marks);
      }
      if(!checkpoints.length) break;
      checkpoints.sort((a,b)=>b.weight-a.weight);
      const point=checkpoints[r(Math.min(5,checkpoints.length))];
      const candidate=construct(p,r(4294967296),ns,mines,{...start,seed},point,hard);
      if(!candidate) continue;
      const next=evaluate(candidate);
      if(next?.status==='passed' && compare(next,best.report)<0) best={board:candidate,report:next};
    }
    return best;
  }

  return {construct,measureRound,completionOptions,rectangularCompletions,shapedCompletions,refine};
}

if(typeof module!=='undefined') module.exports=makeGenerationConstruct;
