'use strict';

// 回放验证：按轮次回放整局推导，统计难度并判定是否无猜。
function makeInferenceVerify(deps) {
  const {range,random,reveal,opening,constraints,classifyRows,analyze,isWideFrontier,openingProof,hint}=deps;

  // Classify the current public position, independently of the hidden witness.
  function compareDifficulty(a,b) {
    const spread=r=>r.sections.filter(s=>s.advanced>0).length;
    return b.averageClues-a.averageClues || b.advancedDensity-a.advancedDensity || spread(b)-spread(a) || b.clues-a.clues ||
      b.multiSteps-a.multiSteps || a.longestShallowRun-b.longestShallowRun;
  }

  // The caller has proved all targets safe, either by techniques or by gate().
  function advance(board,p,visible,cells,marks,{allowUnsolved=false,exact=false,flags=marks}={}) {
    const {unknown,frontier}=constraints(p,visible,new Set(),board.ns);
    const wideFrontier=isWideFrontier(frontier.size);
    const show=witness=>{
      const next=visible.slice();
      let opened=0;
      for(const v of cells) opened+=reveal(witness,next,v,flags);
      const openedCells=next.flatMap((value,index)=>visible[index]<0&&value>=0?[index]:[]);
      return {board:witness,visible:next,opened:openedCells.length,cells:openedCells,wideFrontier};
    };
    const fallback=show(board);
    // Generated layouts were certified with these exact mine positions.
    if(board.fixedLayout) return cells.every(v=>fallback.visible[v]>=0) ? fallback : null;
    const base=verify(board,p,{visible:fallback.visible,marks,flags,certify:true});
    const unchanged=base.status==='passed' || (allowUnsolved && base.status!=='invalid') ? fallback : null;
    // Swap cells outside the frontier to preserve every public equation.
    const targets=new Set(cells), near=new Set(cells.flatMap(v=>board.ns[v]));
    const pool=unknown.filter(v=>!frontier.has(v) && !targets.has(v) && !marks?.has(v));
    const mined=pool.filter(v=>board.bombs[v]), empty=pool.filter(v=>!board.bombs[v]);
    if(!mined.length || !empty.length) return unchanged;
    const nearby=pool.filter(v=>near.has(v) && (board.bombs[v]?empty:mined).some(i=>!near.has(i)));
    if(!nearby.length) return unchanged;
    const randomize=random(board.seed+visible.filter(v=>v>=0).length*31+cells[0]);
    const attempts=Math.min(nearby.length,4);
    for(let j=0;j<attempts;j++) {
      const a=nearby.splice(randomize(nearby.length),1)[0];
      const opposite=(board.bombs[a]?empty:mined).filter(v=>!near.has(v));
      const b=opposite[randomize(opposite.length)];
      const bombs=board.bombs.slice();
      [bombs[a],bombs[b]]=[bombs[b],bombs[a]];
      const changed={...board,bombs,clues:board.ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0))};
      const next=show(changed);
      const report=verify(changed,p,{visible:next.visible,marks,flags,certify:true});
      if(report.status==='passed' && (base.status!=='passed' || compareDifficulty(base,report)>=0)) return next;
    }
    return unchanged;
  }

  function proofDepth(m) {
    if(m.kind==='count') return 0;
    if(m.kind==='difference') return 1;
    const depth=r=>r.row ? 0 : 1+Math.max(depth(r.a),r.b ? depth(r.b) : 0);
    return m.depth??depth(m.inequality);
  }

  function confirmationTargets(state,flags) {
    return new Map(state.flatMap((kind,v)=>kind==='safe' || kind==='mine' && !flags.has(v)?[[v,kind]]:[]));
  }

  // 一步推导所用的数字中，至少三条共同覆盖的未知格按覆盖它的数字分组，每组算一个多集合。
  function multiSets(sources,visible,marks,ns) {
    const owners=new Map();
    for(const source of sources) if(source>=0) for(const v of ns[source]) {
      if(visible[v]<0 && !marks.has(v)) owners.set(v,(owners.get(v)??[]).concat(source));
    }
    return new Set([...owners.values()].filter(group=>group.length>=3).map(group=>group.join(','))).size;
  }

  function summarizeSupports(supports) {
    const multiSteps=supports.filter(count=>count>=3).length;
    let shallowRun=0, longestShallowRun=0;
    for(const count of supports) {
      shallowRun=count>=3?0:shallowRun+1;
      longestShallowRun=Math.max(longestShallowRun,shallowRun);
    }
    return {multiSteps,longestShallowRun,averageClues:supports.reduce((sum,count)=>sum+count,0)/supports.length,
      advancedDensity:multiSteps/supports.length,sections:range(3).map(i=>{
        const steps=supports.slice(Math.ceil(i*supports.length/3),Math.ceil((i+1)*supports.length/3));
        return {steps:steps.length,advanced:steps.filter(count=>count>=3).length};
      })};
  }

  function verify(board,p,options={},compactForRound) {
    p={...p,mines:board.mines};
    const visible=options.visible?.slice()??opening(board), marks=new Set(options.marks), {ns}=board;
    const flags=new Set(options.flags??marks);
    const report={steps:0,openingMinimum:true,trace:[]};
    const measureDifficulty=options.measureDifficulty!==false;
    if(measureDifficulty) Object.assign(report,{openingClues:0,openingDepth:0,clues:0,
      averageClues:0,advancedDensity:0,multiSteps:0,multiSets:0,longestShallowRun:0,sections:[]});
    let opened=visible.filter(v=>v>=0).length;
    const firstOpened=opened;
    if(measureDifficulty) report.firstOpened=firstOpened;
    if(!opened && !options.allowEmpty) return {...report,status:'invalid'};
    let point, openingPoint, shallowRun=0, peak=0, boundedUpper=0;
    const supports=[];
    const checkpoint=(cells)=>({visible:visible.slice(),marks:[...marks],cells});
    let round;
    let openingMemo=options.certify && !compactForRound ? options.openingMemo : undefined;
    const initialConfirmed=new Map(options.confirmed);
    const commitRound=()=>{
      const cells=kind=>[...round.targets].filter(([,state])=>state===kind).map(([v])=>v);
      const commit={safe:cells('safe'),mines:cells('mine')};
      for(const v of commit.mines) {marks.add(v);flags.add(v);}
      for(const v of commit.safe) {
        flags.delete(v);
        opened+=reveal(board,visible,v,flags);
      }
      round=undefined;
      openingMemo=undefined;
      return commit;
    };
    while(opened<visible.length-p.mines) {
      if(options.certify && !round) {
        let publicState=openingMemo?.publicState, compactOnly;
        if(!publicState) {
          const context=constraints(p,visible,new Set(),ns);
          compactOnly=compactForRound?.(context);
          publicState=classifyRows(visible,context,120000,true);
          if(openingMemo) openingMemo.publicState=publicState;
        }
        if(publicState.status!=='complete') return {...report,status:publicState.status,opened};
        options.observeRound?.(visible,flags,publicState.state);
        const targets=confirmationTargets(publicState.state,flags);
        const confirmed=new Map([...initialConfirmed].filter(([v,kind])=>targets.get(v)===kind));
        initialConfirmed.clear();
        round={targets,confirmed,compactOnly};
        if(confirmed.size && confirmed.size===targets.size) {commitRound();continue;}
      }
      let a=openingMemo?.hints[report.steps];
      if(!a) {
        a=options.certify ? hint(p,visible,[...marks].filter(v=>flags.has(v)),flags,{partialBatch:true,
          opening:(options.opening??!options.visible) && opened===firstOpened,
          useTotal:options.useTotal,
          compactOnly:round.compactOnly,
          confirmed:round.confirmed,preview:options.bounds,escalate:options.escalate,ns}) : analyze(p,visible,marks,{ns,useTotal:options.useTotal});
        if(openingMemo) openingMemo.hints[report.steps]=a;
      }
      if(!a.move && options.bounds && a.status!=='invalid') {
        // 下界模式：找不到推导时，本轮其余格已由精确分类固定，作为一步揭开，最少线索数只记下界。
        const rest=[...round.targets].filter(([v])=>!round.confirmed.has(v));
        const cells=kind=>rest.filter(([,state])=>state===kind).map(([v])=>v);
        if(rest.length) a={...a,move:{safe:cells('safe'),mines:cells('mine'),vs:[],sources:[]}};
      }
      if(!a.move) {
        const {frontier,unknown}=constraints(p,visible,marks,ns);
        if(options.points) point=checkpoint(frontier.size?[...frontier]:unknown);
        return {...report,status:a.status,opened,...(point?{point}:{}),...(openingPoint?{openingPoint}:{})};
      }
      let m=a.move;
      const used=options.certify?new Set(a.marks):marks;
      if(!report.steps) {
        if(!options.certify && !options.visible) {
          m=openingProof(p,visible,m,ns);
        }
        if(options.certify && !m.positionMinimum && !options.bounds) return {...report,status:'minimum-unavailable',opened};
        if(measureDifficulty) {
          report.openingClues=m.sources.length;
          report.openingDepth=m.kind?proofDepth(m):0;
        }
        report.openingMinimum=m.openingMinimum??m.sources.length<=2;
        if(options.points && m.level>=2) openingPoint=checkpoint([...constraints(p,visible,marks,ns).frontier]);
      }
      const safe=m.safe??(m.value?[]:m.vs), mines=m.mines??(m.value?m.vs:[]);
      if(safe.some(v=>visible[v]>=0||used.has(v)||board.bombs[v]) ||
        mines.some(v=>visible[v]>=0||used.has(v)||!board.bombs[v]) ||
        (a.prior??[]).some(move=>move.mines.some(v=>!board.bombs[v]))) return {...report,status:'invalid',opened};
      report.steps++;
      // 未证出最少线索时没有一两条线索的推导（基础检查会先找到），所以至少需要 3 条。
      const exact=!options.bounds || m.positionMinimum;
      // 未证出最少线索时，按冲突集下界计数，至少为 3（一两条线索的推导已由基础检查排除）。
      const count=exact?m.sources.length:Math.max(3,m.lowerBound??0);
      if(!exact) boundedUpper=Math.max(boundedUpper,m.sources.length||Infinity);
      if(measureDifficulty || options.points) peak=Math.max(peak,count);
      if(measureDifficulty) report.clues=peak;
      if(measureDifficulty && m.sources.length) report.multiSets=Math.max(report.multiSets,multiSets(m.sources,visible,used,ns));
      if(measureDifficulty && options.certify) {
        supports.push(count);
        report.multiSteps+=Number(count>=3);
        shallowRun=count>=3?0:shallowRun+1;
        report.longestShallowRun=Math.max(report.longestShallowRun,shallowRun);
      }
      if(m.level>=2 && options.points && (!point || m.sources.length>=peak)) {
        point=checkpoint([...new Set(m.sources.flatMap(s=>s<0?m.vs:ns[s]).filter(v=>visible[v]<0 && !marks.has(v)))]);
      }
      let commit;
      if(round) {
        if(safe.some(v=>round.targets.get(v)!=='safe') ||
          mines.some(v=>!flags.has(v) && round.targets.get(v)!=='mine')) return {...report,status:'invalid',opened};
        const fresh=[...safe,...mines].filter(v=>round.targets.has(v) && !round.confirmed.has(v));
        if(!fresh.length) return {...report,status:'batch-unavailable',opened};
        for(const v of fresh) round.confirmed.set(v,round.targets.get(v));
        if(round.confirmed.size===round.targets.size) commit=commitRound();
      } else {
        for(const v of mines) marks.add(v);
        for(const v of safe) opened+=reveal(board,visible,v);
      }
      if(options.trace) report.trace.push({...m,...(commit?{commit}:{})});
    }
    if(supports.length) Object.assign(report,summarizeSupports(supports));
    // 下界步骤的实际线索数可能更多。平均值随之只是下界；峰值在下界步骤可能更高时也是下界。
    if(boundedUpper && measureDifficulty) report.atLeast={averageClues:true,clues:boundedUpper>report.clues};
    return {...report,status:'passed',opened,...(point?{point}:{}),...(openingPoint?{openingPoint}:{})};
  }

  return {compareDifficulty,advance,proofDepth,confirmationTargets,multiSets,summarizeSupports,verify};
}

if(typeof module!=='undefined') module.exports=makeInferenceVerify;
