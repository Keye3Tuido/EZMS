'use strict';

// 开局生长：把线索布局补成可认证的开局，并给出继续扩张与紧凑开局的候选。
function makeGenerationGrowth(deps) {
  const {range,random,candidate,opening,constraints,transferRows,transferCounts,classifyRows,elementary,analyze,openingProof,growWithin,pickGrowthNode,sharedGrowthRegions,usesAllClues,beginGrowth,growClues,growLayout,topologyOf,branchedTopology}=deps;

  // 直接在开局以外抽取精确数量的雷，避免大盘因任一开局格含雷而整盘丢弃。
  function openingWitness(p,ns,cells,seed,mines) {
    const open=new Set(cells), pool=range(ns.length).filter(v=>!open.has(v)), draw=random(seed);
    if(!Number.isInteger(mines) || mines<0 || mines>pool.length) return;
    const bombs=Array(ns.length).fill(false);
    for(let i=0;i<mines;i++) {
      const j=i+draw(pool.length-i);[pool[i],pool[j]]=[pool[j],pool[i]];
      bombs[pool[i]]=true;
    }
    return {w:p.w,h:p.h,ns,mines,seed,bombs,first:cells[0],opening:cells.slice(),
      clues:ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0))};
  }

  function constrainedDualSharedOpening(p,ns,count,seed,mines,opening,clues) {
    const cells=opening??[], visible=Array(ns.length).fill(-1);
    if(!cells.length || new Set(cells).size!==cells.length ||
      cells.some(v=>!Number.isInteger(v)||v<0||v>=ns.length) ||
      !Number.isInteger(mines) || mines<0 || mines>ns.length-cells.length) return;
    if(!clues) clues=openingWitness(p,ns,cells,seed^Math.imul(1,0x27d4eb2d),mines)?.clues;
    if(!clues) return;
    for(const v of cells) {
      if(!Number.isInteger(clues[v]) || clues[v]<0 || clues[v]>ns[v].filter(u=>!cells.includes(u)).length) return;
      visible[v]=clues[v];
    }
    const rows=cells.map(v=>({source:v,rhs:clues[v],vs:ns[v].filter(u=>!cells.includes(u)).sort((a,b)=>a-b)}));
    const base=constraints({...p,mines},visible,new Set(),ns);
    if(base.invalid) return;
    const baseUnknown=base.unknown.filter(v=>!cells.includes(v)), draw=random(seed^0x29c71);
    const fits=report=>report.averageClues>=(p.minAverage??1.5) &&
      report.advancedDensity>=(p.minMultiPercent??8)/100 && report.clues>=(p.minPeakClues??5) &&
      (p.level && p.level!=='normal' || report.stepFacts?.every(fact=>(fact.layer??0)===0));
    for(let trial=0;trial<48;trial++) {
      const unknown=baseUnknown.slice();
      for(let i=unknown.length-1;i>0;i--) {const j=draw(i+1);[unknown[i],unknown[j]]=[unknown[j],unknown[i]];}
      const local=rows.slice();
      for(let i=local.length-1;i>0;i--) {const j=draw(i+1);[local[i],local[j]]=[local[j],local[i]];}
      const context={...base,rows:[...local,{source:-1,rhs:mines,vs:unknown}],local,unknown,invalid:false};
      const solved=transferCounts(visible,context,200000,'witness');
      if(solved.status==='budget') continue;
      if(solved.status!=='complete' || !solved.bombs) break;
      const bombs=Array.from(solved.bombs,Boolean);
      if(bombs.length!==ns.length || bombs.filter(Boolean).length!==mines ||
        cells.some(v=>bombs[v] || ns[v].reduce((sum,u)=>sum+Number(bombs[u]),0)!==clues[v])) continue;
      const board={w:p.w,h:p.h,ns,mines,bombs,first:cells[0],opening:cells,clues:ns.map(row=>row.reduce((sum,u)=>sum+Number(bombs[u]),0))};
      const report=deps.verify?.(board,p,{certify:true,traceFacts:true});
      if(report?.status==='passed' && fits(report)) return board;
    }
  }

  function jointWitnessOpening(p,ns,count,seed,mines) {
    return dualSharedOpening(p,ns,count,seed,mines,{shapeTrials:48,pairLimit:Infinity,makeBoard:(cells,openingSeed)=>{
      for(let sample=0;sample<12;sample++) {
        const witness=openingWitness(p,ns,cells,openingSeed^Math.imul(sample+1,0x27d4eb2d),mines);
        if(!witness) continue;
        const board=constrainedDualSharedOpening(p,ns,count,openingSeed^sample,mines,cells,witness.clues);
        if(board) return board;
      }
    }});
  }

  function dualSharedOpening(p,ns,count,seed,mines,options={}) {
    const {shapeTrials=48,pairLimit=Infinity,makeBoard=(cells,openingSeed)=>{
      for(let trial=0;trial<160;trial++) {
        const board=candidate({...p,mines,start:'random'},openingSeed^Math.imul(trial+1,0x45d9f3b),ns);
        if(!board || cells.some(v=>board.bombs[v])) continue;
        board.opening=cells;
        const report=deps.verify?.(board,p,{certify:true,traceFacts:true});
        if(report?.status==='passed' && new Set((report.stepFacts??[]).map(f=>f.round)).size>=2) return board;
      }
    }}=options;
    const shapes=[];
    for(let i=0;i<shapeTrials;i++) {
      const shape=sharedOpening(p,ns,count,seed^Math.imul(i+1,0x9e3779b9),mines);
      if(shape) shapes.push(shape.givens);
    }
    let triedPairs=0;
    for(let i=0;i<shapes.length;i++) for(let j=i+1;j<shapes.length;j++) {
      if(triedPairs++>=pairLimit) return;
      const opening=[...new Set([...shapes[i],...shapes[j]])];
      if(opening.length<count+4) continue;
      const board=makeBoard(opening,seed^Math.imul(i+1,j+1));
      if(board) return board;
    }
  }

  function dualSharedGeometry(p,ns,count,seed,mines,makeBoard=(cells,seed,trial)=>{
    const board=candidate({...p,mines,start:'random'},seed^Math.imul(trial+1,0x45d9f3b),ns);
    if(!board || cells.some(v=>board.bombs[v])) return;
    board.opening=cells;
    return board;
  }) {
    const shapes=[];
    for(let i=0;i<48;i++) {
      const shape=sharedOpening(p,ns,count,seed^Math.imul(i+1,0x9e3779b9),mines);
      if(shape) shapes.push(shape.givens);
    }
    for(let i=0;i<shapes.length;i++) for(let j=i+1;j<shapes.length;j++) {
      const opening=[...new Set([...shapes[i],...shapes[j]])];
      if(opening.length<count+4) continue;
      for(let trial=0;trial<64;trial++) {
        const board=makeBoard(opening,seed^Math.imul(i+1,trial+1),trial);
        if(board) return board;
      }
    }
  }

  function sharedOpening(p,ns,count,seed,mines) {
    const growth=beginGrowth(ns), shape=growClues(p,ns,count,seed,3,{onPlace:growth.add});
    if(!shape) return;
    const [start]=finishGrowth(p,ns,seed,mines,{...growth,route:shape.route});
    return start;
  }

  function finishGrowth(p,ns,seed,preferredMines,{givens,frontier,map:partial,route},flexible=false) {
    if(!preferredMines || givens.length>=ns.length-preferredMines) return [];
    const outside=ns.length-givens.length-frontier.size;
    const r=random(seed^0xbc1);
    for(let attempt=0;attempt<4;attempt++) {
      r(givens.length); // Preserve the existing growth seed’s mine-placement draw order.
      const map=partial.slice(), view=Array(ns.length).fill(-1);
      const joints=new Map();
      let forced=0, safe=0;
      for(const [v,{coefficient,owners}] of frontier) {
        if(coefficient) {
          if(attempt%2) map[v]=1-map[v];
          forced+=map[v];
          safe+=1-map[v];
        } else {
          const key=owners.join(',');
          if(!joints.has(key)) joints.set(key,[]);
          joints.get(key).push(v);
        }
      }
      if(!forced || !safe) continue;
      const adjustable=[];
      for(const cells of joints.values()) {
        const first=r(cells.length);
        if(cells.length>1) {
          map[cells[first]]=1;
          map[cells[(first+1)%cells.length]]=0;
          forced++;
        }
        adjustable.push(...cells.filter(v=>map[v]<0));
      }
      // 图外保留雷和空位，减少公开总雷数引入的短解。
      const margin=Number(outside>=2);
      let mines=preferredMines;
      if(flexible && (mines<forced+margin || mines>forced+adjustable.length+outside-margin)) {
        // 大线索网固定了更多雷位与空格，按尚可分配的位置估算总雷数。
        mines=forced+Math.floor(adjustable.length*(.30+r(21)/100))+Math.max(margin,Math.floor(outside*.30));
      }
      const config={...p,mines};
      const min=Math.max(0,mines-forced-outside+margin), max=Math.min(adjustable.length,mines-forced-margin);
      if(min>max) continue;
      const extra=min+r(max-min+1);
      for(let i=0;i<extra;i++) {
        const j=i+r(adjustable.length-i);
        [adjustable[i],adjustable[j]]=[adjustable[j],adjustable[i]];
      }
      for(const [i,v] of adjustable.entries()) map[v]=Number(i<extra);
      for(const v of givens) view[v]=ns[v].filter(u=>map[u]===1).length;
      if(givens.some(v=>view[v]===0)) continue;
      const context=constraints(config,view,new Set(),ns);
      if(context.invalid || elementary(context.rows,()=>true)) continue;
      const judgment=transferRows(view,context,flexible?40000:16000);
      if(judgment.status!=='complete') continue;
      const move=analyze(config,view,new Set(),{ns}).move;
      if(!move) continue;
      const proof=openingProof(config,view,move,ns,judgment,{minimumBudget:flexible?40000:24000});
      if(proof.positionMinimum && usesAllClues(proof.sources,givens)) return [{map,view,judgment,givens,frontier,route,mines}];
    }
    return [];
  }

  function growthSafeCells({frontier,map,judgment}) {
    return [...frontier.keys()].filter(v=>map[v]===0 && judgment.state[v]==='safe').sort((a,b)=>a-b);
  }

  function hasShortGrowthProof(ns,visible,v) {
    const cells=ns[v].filter(cell=>visible[cell]<0);
    const mines=visible[v];
    if(!mines || cells.length===mines) return true;
    // 同等交汇时，用便宜的局部推理估计整局认证的成本。
    const overlaps=new Map();
    for(const cell of cells) for(const u of ns[cell]) {
      if(u!==v && visible[u]>=0) overlaps.set(u,(overlaps.get(u)??0)+1);
    }
    for(const [u,shared] of overlaps) {
      const extra=cells.length-shared;
      const other=ns[u].filter(cell=>visible[cell]<0).length, otherExtra=other-shared;
      const low=Math.max(0,mines-extra,visible[u]-otherExtra);
      const high=Math.min(shared,mines,visible[u]);
      if(low===shared || high===0 || extra && (mines===low || mines-high===extra) ||
        otherExtra && (visible[u]===low || visible[u]-high===otherExtra)) return true;
    }
    return false;
  }

  function* growthDirections(ns,growable,opening,w,draw,canOpen,{baseSize=opening.length,touch=false,limit=Infinity}={}) {
    const open=new Set(opening), choices=new Map();
    const isOpen=v=>open.has(v);
    const eligible=new Set(growable);
    for(let i=baseSize;i<opening.length;i++) {
      for(const cell of ns[opening[i]]) for(const v of ns[cell]) eligible.add(v);
    }
    for(const v of eligible) {
      if(isOpen(v) || !canOpen(v)) continue;
      const contacts=new Set();
      for(const cell of ns[v]) {
        if(isOpen(cell)) {
          // 数字边接和角接都可以提供延伸方向。
          if(touch) contacts.add(cell);
        } else for(const u of ns[cell]) {
          if(isOpen(u)) contacts.add(u);
        }
      }
      if(!contacts.size) continue;
      const regions=sharedGrowthRegions(v,ns,isOpen,touch?1:2);
      choices.set(v,{v,contacts:[...contacts],regions});
    }
    for(let sampled=0;choices.size && sampled<limit;sampled++) {
      // 数字和实际共享区各占一次抽签，推理难度交由整局认证判定。
      const {v}=pickGrowthNode([],draw,ns,isOpen,w,choices.values());
      choices.delete(v);
      yield v;
    }
  }

  function sharedGrowthDirections(ns,growable,board,baseSize,draw) {
    return growthDirections(ns,growable,board.opening,board.w,draw,v=>!board.bombs[v] && !!board.clues[v],{baseSize});
  }

  function branchedOpenings(ns,w,start,seed,edgeFloor) {
    const {map,givens}=start;
    const base=branchedTopology(ns,givens,w).geometry;
    const draw=random(seed^0xc2e75), seen=new Set(), variants=[];
    const eligible=[...new Set(givens.flatMap(v=>ns[v].flatMap(cell=>ns[cell])))];
    // 在补齐外圈雷位前，保留局部雷图已经确定的安全格和数字邻域。
    const canOpen=v=>map[v]===0 && ns[v].some(u=>map[u]===1);
    const compare=(a,b)=>b.geometry.score-a.geometry.score || b.geometry.contactKinds-a.geometry.contactKinds ||
      b.extraEdges-a.extraEdges;
    let frontier=[{givens,geometry:base}];
    for(let depth=0;depth<3 && frontier.length;depth++) {
      const next=[];
      for(const current of frontier) {
        const options=growthDirections(ns,eligible,current.givens,w,draw,canOpen,{baseSize:givens.length,touch:true,limit:24});
        for(const v of options) {
          const grown=[...current.givens,v];
          const key=grown.slice(givens.length).sort((a,b)=>a-b).join(',');
          if(seen.has(key)) continue;
          seen.add(key);
          const {connected,extraEdges,geometry}=branchedTopology(ns,grown,w);
          if(!connected || extraEdges<edgeFloor || !geometry.contactKinds) continue;
          const previous=current.geometry;
          // 保留原有的多格交汇数量，避免把四线索接缝换成三线索接缝。
          if(geometry.multi<base.multi || geometry.multiFour<base.multiFour) continue;
          if(geometry.skew<=previous.skew && geometry.multi<=previous.multi && geometry.straight<=previous.straight) continue;
          next.push({givens:grown,geometry,extraEdges});
        }
      }
      next.sort(compare);
      frontier=next.slice(0,3);
      variants.push(...frontier);
    }
    return variants.sort(compare);
  }

  function growthOptions(ns,growable,current,baseSize,draw,edgeFloor,limit=16) {
    const options=[], visible=Array(ns.length).fill(-1);
    for(const v of current.opening) visible[v]=current.clues[v];
    for(const v of sharedGrowthDirections(ns,growable,current,baseSize,draw)) {
      const board={...current,opening:[...current.opening,v]};
      const graph=topologyOf(ns,board.opening);
      if(graph.components!==1 || graph.extraEdges<edgeFloor) continue;
      const regions=[...graph.regions.values()].filter(({owners,cells})=>
        (owners.length===3 || owners.length===4) && cells.length>=2).length;
      visible[v]=current.clues[v];
      const quick=hasShortGrowthProof(ns,visible,v);
      visible[v]=-1;
      options.push({board,regions,quick,added:1});
      if(options.length>=limit) break;
    }
    return options.sort(compareGrowthOptions);
  }

  function compareGrowthOptions(a,b) {
    return Number(b.quick)-Number(a.quick) || b.regions-a.regions || a.added-b.added;
  }

  function seedOpening(p,ns,seed,mines,peak) {
    const draw=random(seed), size=Math.max(3,Math.min(peak,7));
    for(let i=0;i<10;i++) {
      const count=size+draw(3);
      const id=draw(4294967296);
      const growth=growLayout(p,ns,count,id);
      if(!growth) continue;
      const starts=finishGrowth(p,ns,id,mines,growth);
      if(starts.length) return starts;
    }
    return [];
  }

  function seedCompact(p,ns,near,seed,mines) {
    const n=ns.length, r=random(seed), config={...p,mines}, marks=new Set();
    const map=new Int8Array(n).fill(-1), view=Array(n).fill(-1), givens=[];
    const first=r(n);
    // Keep old clues fixed and assign only the newly exposed neighborhood.
    while(givens.length<Math.min(7,n-mines-1)) {
      let v=first;
      if(givens.length) {
        const choices=new Map();
        for(const owner of givens) for(const v of near[owner]) {
          if(view[v]>=0 || map[v]===1) continue;
          if(!choices.has(v)) choices.set(v,{v,contacts:[]});
          choices.get(v).contacts.push(owner);
        }
        const fresh=[...choices.values()].filter(({v})=>ns[v].some(u=>map[u]<0));
        const step=pickGrowthNode(fresh.length?fresh:choices.values(),r,ns,v=>view[v]>=0,p.w);
        if(!step) break;
        v=step.v;
      }
      const ring=ns[v].filter(u=>map[u]<0);
      map[v]=0;
      let free=0, remaining=mines;
      for(const x of map) {free+=Number(x<0);remaining-=Number(x===1);}
      if(remaining<0 || remaining>free) break;
      const lo=Math.max(0,remaining-free+ring.length), hi=Math.min(remaining,ring.length);
      const count=lo+r(hi-lo+1);
      for(let i=0;i<count;i++) map[ring.splice(r(ring.length),1)[0]]=1;
      for(const u of ring) map[u]=0;
      view[v]=ns[v].filter(u=>map[u]===1).length;
      givens.push(v);
      const move=analyze(config,view,marks,{ns}).move;
      if(!move) continue;
      const judgment=classifyRows(view,constraints(config,view,marks,ns),120000);
      if(judgment.status!=='complete') break;
      const proof=openingProof(config,view,move,ns,judgment);
      if(proof.positionMinimum) return [{map,view,givens,judgment}];
      break;
    }
    return [];
  }

  function compactOverlap(p,ns,near,seed,mines,hard) {
    const n=ns.length, r=random(seed), config={...p,mines}, marks=new Set();
    const starts=[];
    for(let trial=0;trial<(hard?64:5);trial++) {
      const size=hard?4+r(5):3+r(3), signs=[], byClue=new Map();
      if(size>=n-mines) continue;
      const givens=growWithin(near,range(n),size,r,{ns,width:p.w,onPlace(v,parent) {
        const sign=parent===undefined?1:hard && r(4)?-byClue.get(parent):r(2)?1:-1;
        signs.push(sign);
        byClue.set(v,sign);
      }});
      if(!givens || signs.every(s=>s===1)) continue;
      const weights=new Int8Array(n), map=new Int8Array(n).fill(-1), view=Array(n).fill(-1);
      const ring=[...new Set(givens.flatMap(v=>ns[v]))].filter(v=>!givens.includes(v));
      for(const [i,v] of givens.entries()) {
        map[v]=0;
        for(const u of ns[v]) weights[u]+=signs[i];
      }
      const sign=r(2)?1:-1, variable=ring.filter(v=>weights[v]===0);
      let forced=0;
      for(const v of ring) if(weights[v]!==0) forced+=(map[v]=Number(sign*weights[v]<0));
      // Spending one unit of slack keeps coefficients of magnitude two or
      // more forced, without forcing every cell in the uncancelled region.
      if(hard && r(2) && ring.some(v=>Math.abs(weights[v])>=2)) {
        const unit=ring.filter(v=>Math.abs(weights[v])===1);
        if(unit.length) {
          const v=unit[r(unit.length)];
          forced+=1-2*map[v];
          map[v]=1-map[v];
        }
      }
      const free=n-givens.length-ring.length;
      const lo=Math.max(0,mines-forced-free), hi=Math.min(variable.length,mines-forced);
      if(lo>hi) continue;
      const fill=lo+r(hi-lo+1);
      for(let i=0;i<fill;i++) map[variable.splice(r(variable.length),1)[0]]=1;
      for(const v of variable) map[v]=0;
      for(const v of givens) view[v]=ns[v].filter(u=>map[u]===1).length;
      const context=constraints(config,view,marks,ns);
      if(context.invalid || elementary(context.rows,()=>true)) continue;
      const move=analyze(config,view,marks,{ns}).move;
      if(!move) continue;
      const judgment=classifyRows(view,context,120000);
      if(judgment.status!=='complete') continue;
      const proof=openingProof(config,view,move,ns,judgment);
      if(proof.positionMinimum) starts.push({map,view,givens,judgment,clues:proof.sources.length});
    }
    return hard ? starts.sort((a,b)=>b.clues-a.clues || b.judgment.depth-a.judgment.depth).slice(0,3) : starts;
  }

  return {constrainedDualSharedOpening,jointWitnessOpening,dualSharedOpening,dualSharedGeometry,sharedOpening,finishGrowth,growthSafeCells,hasShortGrowthProof,growthDirections,sharedGrowthDirections,branchedOpenings,growthOptions,compareGrowthOptions,seedOpening,seedCompact,compactOverlap};
}

if(typeof module!=='undefined') module.exports=makeGenerationGrowth;
