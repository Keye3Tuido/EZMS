'use strict';

// 对局接口：面向界面的提示、可玩性验证、公开局面还原与无猜枚举。
function makeInferencePlayable(deps) {
  const {range,adj,reveal,opening,equivalentGroups,constraints,classify,transfer,classifyRows,eachSubset,shortest,isWideFrontier,hint,proofDepth,confirmationTargets,multiSets,verify}=deps;

  function exactDeductions(visible,context) {
    const judgment=classifyRows(visible,context,180000,true);
    if(judgment.status!=='complete') return {status:judgment.status};
    const safe=[], mines=[];
    for(const v of context.unknown) {
      if(judgment.state[v]==='safe') safe.push(v);
      if(judgment.state[v]==='mine') mines.push(v);
    }
    return {status:'complete',safe,mines};
  }

  function shortestHint(p,visible,proven,flags,{confirmed=[],onCandidate,onVerified}={}) {
    const known=new Map(confirmed);
    for(const cell of proven) known.set(cell,'mine');
    const judged=classify(p,visible,{nodeBudget:Infinity});
    if(judged.status!=='complete') return {status:judged.status,prior:[]};
    const mines=new Set(),safe=new Set();
    for(const [cell,value] of known) if(judged.state[cell]===value) (value==='mine'?mines:safe).add(cell);
    const ns=adj(p.w,p.h), context=constraints(p,visible,mines,ns,safe);
    const flagged=new Set(flags);
    const available=confirmationTargets(judged.state,flagged);
    const pending=[...available].filter(([cell])=>!safe.has(cell) && !mines.has(cell));
    const position={status:pending.length?'deducible':available.size?'confirmed':'blocked',
      safe:pending.filter(([,kind])=>kind==='safe').length,mines:pending.filter(([,kind])=>kind==='mine').length};
    const targets=[];
    const eligible=cell=>judged.state[cell]==='safe' || judged.state[cell]==='mine' && !flagged.has(cell);
    function groups(rows) {
      const members=equivalentGroups(rows);
      const covered=new Set(members.flat());
      return [...members,context.unknown.filter(cell=>!covered.has(cell))];
    }
    for(const group of groups(context.rows)) {
      const cell=group.find(eligible);
      if(cell!==undefined) targets.push({cell,value:Number(judged.state[cell]==='mine')});
    }
    if(!targets.length) return {status:position.status==='confirmed'?'confirmed':'stuck',prior:[],position};
    const publicView=visible.map((value,cell)=>safe.has(cell)||mines.has(cell)?0:value);
    function primaryResult(proof,provisional) {
      const {rows,cell,value,tree}=proof;
      const group=groups(rows).find(group=>group.includes(cell));
      const cells=group.filter(eligible);
      return {status:'move',prior:[],position,move:{safe:value?[]:cells,mines:value?cells:[],
        sources:rows.map(row=>row.source),multiSets:multiSets(rows.map(row=>row.source),publicView,new Set(),ns),shortest:{...proof,conclusions:[{cell,cells,value,tree}]},provisional}};
    }

    function result(proof) {
      const {rows}=proof;
      const local=rows.filter(row=>row.source!==-1);
      const frontier=new Set(local.flatMap(row=>row.vs));
      const deduced=classifyRows(publicView,{rows,local,frontier,unknown:context.unknown},Infinity,true);
      const conclusions=[];
      const batch={safe:[],mines:[]};
      for(const group of groups(rows)) {
        const cells=group.filter(cell=>eligible(cell) && deduced.state[cell]===judged.state[cell]);
        if(!cells.length) continue;
        const primary=cells.includes(proof.cell);
        const cell=primary ? proof.cell : cells[0];
        const value=Number(deduced.state[cell]==='mine');
        const tree=primary ? proof.tree : shortest.shortestTree(rows,cell,value);
        conclusions.push({cell,cells,value,tree});
        batch[value?'mines':'safe'].push(...cells);
      }
      conclusions.sort((a,b)=>Number(b.cell===proof.cell)-Number(a.cell===proof.cell));
      return {status:'move',prior:[],position,move:{...batch,sources:rows.map(row=>row.source),
        multiSets:multiSets(rows.map(row=>row.source),publicView,new Set(),ns),shortest:{...proof,conclusions},provisional:false}};
    }

    let candidateProof;
    const {proof}=shortest.optimize(context.rows,targets,publicView,onCandidate && (proof=>{
      candidateProof=proof;
      onCandidate(primaryResult(proof,true));
    }));
    if(!proof) return {status:'error',prior:[]};
    // 已核验主证明可以先显示，其他结论的证明不参与最短性比较。
    const publishVerified=onVerified && proof.rows.length>1;
    if(publishVerified) onVerified({...primaryResult(proof,false),batchPending:true,verifiedCandidate:proof===candidateProof});
    const complete=result(proof);
    return complete.move.shortest.conclusions.length===1 && (publishVerified || proof===candidateProof)
      ? {...complete,verifiedCandidate:true} : complete;
  }

  function playableHint(p,visible,proven,flags,options={}) {
    const ns=adj(p.w,p.h), context=constraints(p,visible,new Set(),ns);
    const {exactRound,initialVisible}=options;
    const compactOnly=isWideFrontier(context.frontier.size);
    const findProof=()=>hint(p,visible,proven,flags,{...options,compactOnly});
    // 本步多集合数：本步所用线索中，被至少 3 条线索共同覆盖的未知区域数；已确认的格不计。
    const withSets=proof=>{
      if(!proof.move || proof.move.exact) return proof;
      const known=new Set([...proven,...new Map(options.confirmed).keys(),...(proof.marks??[])]);
      return {...proof,move:{...proof.move,multiSets:multiSets(proof.move.sources,visible,known,ns)}};
    };
    if(!exactRound) {
      const proof=withSets(findProof());
      if(proof.move || proof.status==='invalid') return proof;
      // A wide opening can still need exact deductions after its frontier shrinks.
      if(!compactOnly && (!initialVisible || !isWideFrontier(constraints(p,initialVisible,new Set(),ns).frontier.size))) return proof;
    }
    const exact=exactDeductions(visible,context);
    if(exact.status==='budget' && exactRound) {
      const proof=withSets(findProof());
      if(proof.move || proof.status==='invalid') return proof;
    }
    if(exact.status!=='complete') return {status:exact.status};
    const confirmed=new Map(options.confirmed), flagged=new Set(flags);
    const safe=exact.safe.filter(v=>confirmed.get(v)!=='safe');
    const mines=exact.mines.filter(v=>!flagged.has(v) && confirmed.get(v)!=='mine');
    if(!safe.length && !mines.length) {
      const pending=exact.safe.length || exact.mines.some(v=>!flagged.has(v));
      return {status:pending?'confirmed':'stuck'};
    }
    return {status:'move',move:{safe,mines,exact:true,sources:context.rows.map(row=>row.source)},prior:[]};
  }

  function verifyPlayable(board,p,options={}) {
    const visible=options.visible??opening(board), {ns,mines}=board;
    p={...p,mines,...(board.hidden?.size?{hidden:board.hidden}:{})};
    let usedCompact=false;
    // 统计只算一次，证不出最少线索时放大预算重试。
    const proof=verify(board,p,{...options,visible,certify:true,escalate:true},context=>{
      const compact=isWideFrontier(context.frontier.size);
      if(compact) usedCompact=true;
      return compact;
    });
    if(proof.status==='passed' || proof.status==='invalid') return proof;
    // 最少线索数证不出时，按精确分类继续通关，统计改记下界。
    const bounded=()=>{
      const measured=verify(board,p,{...options,visible,certify:true,bounds:true});
      if(measured.status==='passed') return measured;
    };
    if(!usedCompact) return options.measureDifficulty!==false && bounded() || proof;

    const view=visible.slice(), marks=new Set();
    let context=constraints(p,view,marks,ns);
    let opened=view.filter(v=>v>=0).length;
    const report=status=>({status,opened});
    if(context.invalid) return report('invalid');
    while(opened<view.length-mines) {
      const {status,safe,mines:fixedMines}=exactDeductions(view,context);
      if(status!=='complete') return report(status);
      if(fixedMines.some(v=>!board.bombs[v]) || safe.some(v=>board.bombs[v])) return report('invalid');
      if(!safe.length) return report('stuck');
      for(const v of fixedMines) marks.add(v);
      for(const v of safe) opened+=reveal(board,view,v,marks);
      context=constraints(p,view,marks,ns);
    }
    if(options.measureDifficulty!==false) {
      // Exact cell classification proves playability, but does not measure each deduction's minimum support.
      // 下界模式在每步都证出最少线索时与完整认证的统计相同，只需回放一次。
      const lower=bounded();
      if(lower) return lower;
    }
    return report('passed');
  }

  function publicBoard(p,visible,nodeBudget=150000) {
    const ns=adj(p.w,p.h);
    const result=classifyRows(visible,constraints(p,visible,new Set(),ns),nodeBudget,true,true);
    if(!result.bombs) return {status:result.status};
    const {bombs}=result, opening=visible.flatMap((x,i)=>x>=0?[i]:[]);
    const clues=ns.map(row=>row.reduce((s,v)=>s+Number(bombs[v]),0));
    return {status:'complete',board:{w:p.w,h:p.h,mines:p.mines,ns,bombs,clues,opening,first:opening[0]??0,seed:0,...(p.hidden?.size?{hidden:new Set(p.hidden)}:{})}};
  }

  function materialize(p,visible) {
    const result=publicBoard(p,visible);
    if(!result.board) return result;
    const {board}=result;
    const certify=model=>verifyPlayable(model,p,{visible,opening:true,allowEmpty:true});
    const report=certify(board);
    // 没开出新数字就已卡住时，任何兼容雷图都会遇到相同的公开约束。
    if(report.status!=='stuck' || report.opened===board.opening.length) return {...result,report};
    const context=constraints(p,visible,new Set(),board.ns);
    const groups=[...equivalentGroups(context.local),context.unknown.filter(v=>!context.frontier.has(v))];
    let remaining=4;
    for(const cells of groups) {
      const mines=cells.filter(v=>board.bombs[v]), safe=cells.filter(v=>!board.bombs[v]);
      for(const a of mines) for(const b of safe) {
        // 两格属于相同的公开线索邻域，交换雷位保持开局数字及总雷数。
        const bombs=board.bombs.slice();
        bombs[a]=false; bombs[b]=true;
        const alternative={...board,bombs,clues:board.ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0))};
        const verification=certify(alternative);
        if(verification.status==='passed') return {status:'complete',board:alternative,report:verification};
        if(--remaining===0) return {...result,report};
      }
    }
    return {...result,report};
  }

  function inspect(p,visible,proven=[],flags=proven,{opening=true,confirmed=[]}={}) {
    flags=new Set(flags);
    const ns=adj(p.w,p.h), context=constraints(p,visible,new Set(),ns);
    const judged=classifyRows(visible,context,150000,true);
    if(judged.status==='invalid') return {status:'invalid'};
    const targets=confirmationTargets(judged.state,flags);
    // 插旗只影响待确认目标，已核实的雷仍是推导前提。
    const known=new Map([...confirmed].filter(([v,kind])=>judged.state[v]===kind));
    const fixed=[...targets.keys()].filter(v=>!known.has(v));
    if(visible.filter(v=>v>=0).length===visible.length-p.mines) return {status:'finished'};
    if(!fixed.length) return judged.status==='complete'?
      {status:targets.size?'confirmed':'blocked',safe:0,mines:0}:{status:'budget'};
    const marks=[...proven].filter(v=>flags.has(v));
    const a=hint(p,visible,marks,flags,{opening,confirmed:known,compactOnly:isWideFrontier(context.frontier.size)});
    // 前置推导中才证实的旗子不能作为当前盘面的已知条件。
    const minimum=a.prior?.length ? undefined : a.move;
    // 证不出最少线索时，基础检查已排除一两条线索的推导，本步至少需要 3 条线索。
    const cluesAtLeast=!a.prior?.length && a.status==='minimum-unavailable' ? Math.max(3,a.cluesAtLeast??0) : undefined;
    const sets=minimum && !minimum.exact ? multiSets(minimum.sources,visible,new Set([...marks,...known.keys()]),ns) : undefined;
    return {status:'deducible',safe:fixed.filter(v=>judged.state[v]==='safe').length, mines:fixed.filter(v=>judged.state[v]==='mine').length,
      clues:minimum?.sources.length,...(sets!==undefined?{multiSets:sets}:{}),...(cluesAtLeast?{cluesAtLeast}:{}),depth:minimum?proofDepth(minimum):undefined,proofStatus:a.status,partial:judged.status!=='complete'};
  }

  function expand(board,visible,flags=[],budget=1000000) {
    flags=new Set(flags);
    const ns=board.ns;
    const check=view=>{
      const context=constraints(board,view,new Set(),ns);
      const result=classifyRows(view,context,Math.max(0,Math.min(150000,budget)),true);
      budget-=Math.max(1,result.nodes);
      if(confirmationTargets(result.state,flags).size) return true;
      return result.status==='complete'?false:null;
    };
    const initial=check(visible);
    if(initial!==false) return {status:initial?'not-blocked':'budget'};
    const choices=visible.flatMap((x,i)=>x<0&&!board.bombs[i]&&!flags.has(i)?[i]:[]);
    const safeLeft=visible.filter(v=>v<0).length-board.mines;
    let best=null, bestCost=Infinity, unresolvedCost=Infinity;
    // Each chosen cell opens, so the subset size is a lower bound on disclosures.
    for(let size=1;size<=choices.length && size<bestCost && size<=unresolvedCost;size++) {
      const stop=eachSubset(choices,size,cells=>{
        if(budget--<=0) return {status:'budget'};
        const view=visible.slice();
        for(const v of cells) reveal(board,view,v,flags);
        const opened=view.flatMap((value,index)=>visible[index]<0&&value>=0?[index]:[]);
        const cost=opened.length;
        if(cost>=bestCost || cost>unresolvedCost) return null;
        const next=cost===safeLeft || check(view);
        if(next===null) unresolvedCost=Math.min(unresolvedCost,cost);
        if(next) {
          best={status:'expanded',cells:opened,visible:view};
          bestCost=cost;
          if(cost===size) return best;
        }
        return null;
      });
      if(stop) return stop;
    }
    if(unresolvedCost<bestCost) return {status:'budget'};
    return best??{status:'not-blocked'};
  }

  function* enumerateNoGuess({w,h,mines},{accept=()=>true}={}) {
    const ns=adj(w,h), size=ns.length, cells=range(size);
    if(mines!==undefined && (!Number.isInteger(mines) || mines<0 || mines>=size)) return;
    function* combinations(count) {
      const indices=range(count);
      for(;;) {
        yield indices;
        let i=count-1;
        while(i>=0 && indices[i]===size-count+i) i--;
        if(i<0) return;
        indices[i]++;
        for(let j=i+1;j<count;j++) indices[j]=indices[j-1]+1;
      }
    }
    const bits=cells.map(v=>1n<<BigInt(v));
    for(let count=mines??0;count<=(mines??size-1);count++) for(const layout of combinations(count)) {
      const bombs=Array(size).fill(false);
      for(const v of layout) bombs[v]=true;
      const clues=ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0));
      const safe=cells.filter(v=>!bombs[v]);
      const full=safe.reduce((mask,v)=>mask|bits[v],0n);
      const pending=[full], reached=new Set(pending), proofs=new Map();
      while(pending.length) {
        const open=pending.pop(), givens=safe.filter(v=>open&bits[v]);
        // 实际开局的零格会自动展开。中间状态可逐格逆推，交付的开局必须已经展开。
        if(givens.every(v=>clues[v]!==0 || ns[v].every(u=>open&bits[u]))) {
          const board={w,h,ns:ns.map(row=>row.slice()),mines:count,bombs:bombs.slice(),clues:clues.slice(),
            opening:givens.slice(),first:givens[0]};
          if(accept(board)) yield board;
        }
        for(const v of givens) {
          const previous=open^bits[v];
          if(!previous || reached.has(previous)) continue;
          if(!proofs.has(previous)) {
            const visible=cells.map(u=>previous&bits[u]?clues[u]:-1);
            const {state}=transfer({w,h,mines:count},visible,{nodeBudget:Infinity});
            const proven=state.reduce((mask,status,u)=>status==='safe'?mask|bits[u]:mask,0n);
            proofs.set(previous,proven);
          }
          if(proofs.get(previous)&bits[v]) {
            proofs.delete(previous);
            reached.add(previous);
            pending.push(previous);
          }
        }
      }
    }
  }

  return {exactDeductions,shortestHint,playableHint,verifyPlayable,publicBoard,materialize,inspect,expand,enumerateNoGuess};
}

if(typeof module!=='undefined') module.exports=makeInferencePlayable;
