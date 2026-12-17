'use strict';

// 回放验证：按轮次回放整局推导，统计难度并判定是否无猜。
function makeInferenceVerify(deps) {
  const {range,random,reveal,opening,constraints,classifyRows,analyze,isWideFrontier,openingProof,hint,certificateProof,certificateLayer,overlapProof,assess,compareLevels,levelExponent}=deps;

  // Classify the current public position, independently of the hidden witness.
  function compareDifficulty(a,b) {
    const spread=r=>r.sections.filter(s=>s.advanced>0).length;
    return b.averageClues-a.averageClues || b.advancedDensity-a.advancedDensity || spread(b)-spread(a) || b.clues-a.clues ||
      b.multiSteps-a.multiSteps || a.longestShallowRun-b.longestShallowRun;
  }

  // 余局难度不低于原雷图：先比本局档位的难度汇总值（docs/difficulty-model.md），相同再按原有指标。
  function notEasier(p,base,report) {
    if(assess && base.stepFacts && report.stepFacts) {
      const q=levelExponent(p), d=compareLevels(assess(report.stepFacts).levels(q),assess(base.stepFacts).levels(q));
      if(d) return d>0;
    }
    return compareDifficulty(base,report)>=0;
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
      if(report.status==='passed' && (base.status!=='passed' || notEasier(p,base,report))) return next;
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

  // 二部结构（docs/junction-theory.md §4.1）：一步所用数字之间只有一集合与二集合区域，
  // 且以数字为节点、以共有未知格为边的图没有奇环。
  function bipartiteSources(sources,visible,marks,ns) {
    const clues=sources.filter(s=>s>=0), owners=new Map(), edges=new Map(clues.map(s=>[s,new Set()]));
    for(const s of clues) for(const v of ns[s]) if(visible[v]<0 && !marks.has(v)) owners.set(v,(owners.get(v)??[]).concat(s));
    for(const group of owners.values()) {
      if(group.length>=3) return false;
      if(group.length===2) {edges.get(group[0]).add(group[1]);edges.get(group[1]).add(group[0]);}
    }
    const color=new Map();
    for(const s of clues) {
      if(color.has(s)) continue;
      color.set(s,0);
      const queue=[s];
      for(const a of queue) for(const b of edges.get(a)) {
        if(!color.has(b)) {color.set(b,1-color.get(a));queue.push(b);}
        else if(color.get(b)===color.get(a)) return false;
      }
    }
    return true;
  }

  // 推理层次（定理 22）：0 为 ±1 加减，1 为加权线性，2 为整数推导。按推导树中每条线索的累计权重判断，取整割属于整数推导。
  function weightLayer(inequality) {
    const weight=new Map();
    let floor=false;
    (function walk(node) {
      if(!node) return;
      if(node.kind==='floor') floor=true;
      if(node.kind==='equation') weight.set(node.row?.source,(weight.get(node.row?.source)??0)+(node.k??1));
      walk(node.a);walk(node.b);
    })(inequality);
    return floor ? 2 : [...weight.values()].some(k=>Math.abs(k)>1) ? 1 : 0;
  }

  // 一步推导在所用线索上的最低层次（定理 22）。计数与作差为 ±1；零松弛线性推导至多按其权重定层（定理 38）；
  // 其余写法可能只是引擎的选择，在同一组线索上按真实雷数查证书：有 ±1 证书为 0，只有实数证书为 1，都没有为 2。
  function proofLayer(move,rowsAt,mine) {
    if(move.kind==='count' || move.kind==='difference') return 0;
    const written=move.kind==='linear' && !(move.slack>0) ? weightLayer(move.inequality) : 2;
    if(!written || !move.vs?.length) return written;
    const rows=rowsAt().filter(row=>move.sources.includes(row.source));
    return Math.min(written,certificateLayer(rows,move.vs[0],move.value,mine)??2);
  }

  // 层次优先时，格的代价取最低层次的推导（docs/difficulty-model.md §3）。最少线索的推导在第 1、2 层时，
  // 再在全部公开条件上找 ±1 交替加减；找到则这一步按 ±1 计，线索数取该推导的线索数（是 ±1 最少线索数的上界）。
  // 最低层次：同组线索写不出线性证书（第 2 层）时，再在本分量的全部线索上查实数证书；
  // 仍是第 1、2 层时，再找 ±1 交替加减。返回降层所用的推导，没有降层时返回 null。
  function lowerAlternative(move,layer,rows,mine) {
    let found=null;
    if(layer===2 && move.vs?.length) {
      // 本分量的全部线索上查证书；不能降层时不改线索数（全局证书的线索数只是上界）。
      const local=rows.filter(row=>row.source!==-1);
      const lower=Math.min(certificateLayer(local,move.vs[0],move.value,mine)??2,certificateLayer(rows,move.vs[0],move.value,mine)??2);
      if(lower<2) {layer=lower;found={proof:{sources:move.sources},layer};}
    }
    if(layer>=1) {
      const plain=plainAlternative(move,rows);
      if(plain) found={proof:plain,layer:0};
      // 技巧找不到时，在本分量的全部线索上搜索 {0,±1} 证书；线索数不改（只知道存在）。
      else if(move.vs?.length && certificateLayer(rows.filter(row=>row.source!==-1),move.vs[0],move.value,mine)===0) {
        found={proof:{sources:move.sources},layer:0};
      }
    }
    return found;
  }

  function plainAlternative(move,rows) {
    const target=move.vs?.[0], value=move.value;
    if(target===undefined) return null;
    const step=(vs,v,level,proof)=>v===value && vs.includes(target) ? {vs,value,level,...proof} : null;
    const local=rows.filter(row=>row.source!==-1);
    for(const found of [overlapProof(local,step),overlapProof(local,step,true)]) {
      if(found?.kind==='linear' && !(found.slack>0) && weightLayer(found.inequality)===0) return found;
    }
    return null;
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

  const hintCache=new Map();
  function verify(board,p,options={},compactForRound) {
    p={...p,mines:board.mines,...(board.hidden?.size ? {hidden:board.hidden} : {})};
    const visible=options.visible?.slice()??opening(board), marks=new Set(options.marks), {ns}=board;
    const flags=new Set(options.flags??marks);
    const report={steps:0,openingMinimum:true,trace:[]};
    const measureDifficulty=options.measureDifficulty!==false;
    if(measureDifficulty) Object.assign(report,{openingClues:0,openingDepth:0,clues:0,
      averageClues:0,advancedDensity:0,multiSteps:0,multiSets:0,longestShallowRun:0,sections:[],stepFacts:[]});
    // 短边 16～30 时记下零格占比，生成筛选用它限制大片空白（docs/difficulty-model.md）。
    const side=Math.min(board.w??p.w,board.h??p.h);
    if(measureDifficulty && side>=16 && side<=30) {
      let zero=0;
      for(let v=0;v<board.bombs.length;v++) zero+=Number(!board.bombs[v] && board.clues[v]===0 && !board.hidden?.has(v));
      report.zeroShare=zero/board.bombs.length;
    }
    let opened=visible.filter(v=>v>=0).length;
    const firstOpened=opened;
    if(measureDifficulty) report.firstOpened=firstOpened;
    if(!opened && !options.allowEmpty) return {...report,status:'invalid'};
    let point, openingPoint, openingBipartite, shallowRun=0, peak=0, boundedUpper=0;
    const supports=[];
    const checkpoint=(cells)=>({visible:visible.slice(),marks:[...marks],cells});
    let round, roundIndex=0;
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
      roundIndex++;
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
      if(!a && options.certify) {
        // 提示只依赖公开信息与选项；缝隙开格与搜索会话会多次重放同一段局面，按完整输入复用。
        const proven=[...marks].filter(v=>flags.has(v)), opening=(options.opening??!options.visible) && opened===firstOpened;
        const key=[p.w,p.h,p.mines,[...p.hidden??[]].join('.'),visible.join(','),proven.sort((x,y)=>x-y).join(','),[...flags].sort((x,y)=>x-y).join(','),
          [...round.confirmed].map(([v,kind])=>v+kind).sort().join(','),opening,!!round.compactOnly,!!options.bounds,!!options.escalate,options.useTotal].join('|');
        a=hintCache.get(key);
        if(!a) {
          a=hint(p,visible,proven,flags,{partialBatch:true,opening,useTotal:options.useTotal,compactOnly:round.compactOnly,
            confirmed:round.confirmed,preview:options.bounds,escalate:options.escalate,ns});
          if(hintCache.size>=4096) hintCache.delete(hintCache.keys().next().value);
          hintCache.set(key,a);
        }
      }
      if(!a) {
        a=analyze(p,visible,marks,{ns,useTotal:options.useTotal});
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
        // 开局整个公开局面是否为二部结构（网络档要求），记在第一步的事实上。
        if(options.certify && !options.visible) openingBipartite=bipartiteSources(visible.flatMap((c,v)=>c>=0?[v]:[]),visible,used,ns);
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
      const recordFacts=options.certify && (measureDifficulty || options.traceFacts);
      const sets=(measureDifficulty || recordFacts) && m.sources.length ? multiSets(m.sources,visible,used,ns) : 0;
      if(measureDifficulty) report.multiSets=Math.max(report.multiSets,sets);
      // 难度评估（docs/difficulty-model.md）按轮读取每步的线索数、层次、交汇数与是否用到总雷数。
      // options.traceFacts 时另存与轨迹逐项对应的 traceFacts，续局拼接轨迹后据此重算难度。
      let fact;
      if(recordFacts) {
        const knownSafe=new Set([...round?.confirmed??[]].filter(([,kind])=>kind==='safe').map(([v])=>v));
        let rows;
        const rowsAt=()=>rows??=constraints(p,visible,used,ns,knownSafe).rows;
        const mine=v=>Number(board.bombs[v]);
        fact={round:roundIndex,clues:count,exact,sets,total:m.sources.includes(-1),layer:proofLayer(m,rowsAt,mine),
          bipartite:bipartiteSources(m.sources,visible,used,ns),...(report.steps===1 && openingBipartite!==undefined?{opening:openingBipartite}:{})};
        const lower=fact.layer>0 ? lowerAlternative(m,fact.layer,rowsAt(),mine) : null;
        if(lower) {
          const sources=lower.proof.sources.filter(s=>s!==undefined);
          fact={...fact,layer:lower.layer,clues:sources.length,exact:false,total:sources.includes(-1),
            sets:multiSets(sources,visible,used,ns),bipartite:bipartiteSources(sources,visible,used,ns),lowered:true};
        }
      }
      if(measureDifficulty && options.certify) {
        report.stepFacts.push(fact);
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
      if(options.trace) {
        report.trace.push({...m,...(commit?{commit}:{})});
        if(fact && options.traceFacts) (report.traceFacts??=[]).push(fact);
      }
    }
    if(supports.length) Object.assign(report,summarizeSupports(supports));
    // 下界步骤的实际线索数可能更多。平均值随之只是下界；峰值在下界步骤可能更高时也是下界。
    if(boundedUpper && measureDifficulty) report.atLeast={averageClues:true,clues:boundedUpper>report.clues};
    return {...report,status:'passed',opened,...(point?{point}:{}),...(openingPoint?{openingPoint}:{})};
  }

  return {compareDifficulty,advance,proofDepth,confirmationTargets,multiSets,weightLayer,proofLayer,plainAlternative,lowerAlternative,summarizeSupports,verify};
}

if(typeof module!=='undefined') module.exports=makeInferenceVerify;
