'use strict';

function makeMinesGeneration(board,model,inference,makeGrowth=makeClueGrowth,makeCompact=makeCompactCancellation) {
  const {range,adj,random,candidate,reveal,opening}=board;
  const {equivalentGroups,constraints,transferRows,classifyRows}=model;
  const {elementary,overlapProof,analyze,minimizeMove,openingProof,batchMove,
    compareDifficulty,summarizeSupports,verify}=inference;

  function compareOpening(a,b) {
    return compareDifficulty(a,b) ||
      b.openingClues-a.openingClues || Number(b.openingMinimum)-Number(a.openingMinimum) ||
      b.openingDepth-a.openingDepth || a.firstOpened-b.firstOpened;
  }

  function nearbyClues(ns) {
    return ns.map((row,v)=>[...new Set(row.flatMap(u=>ns[u]))].filter(u=>u!==v));
  }

  const {growClues,growDenseClues,growWithin,pickGrowthNode,sharedGrowthRegions,countSharedIntersections}=makeGrowth({random});
  const compactCancellation=makeCompact(board,model,inference);

  function usesAllClues(sources,givens) {
    return sources?.length===givens.length && givens.every(v=>sources.includes(v));
  }

  function beginGrowth(ns) {
    const givens=[], frontier=new Map();
    const map=new Int8Array(ns.length).fill(-1);
    const opened=new Uint8Array(ns.length);
    function add(v,weight) {
      const owner=givens.length;
      givens.push(v);
      opened[v]=1;
      map[v]=0;
      frontier.delete(v);
      for(const cell of ns[v]) if(!opened[cell]) {
        let entry=frontier.get(cell);
        if(!entry) frontier.set(cell,entry={owners:[],coefficient:0});
        entry.owners.push(owner);
        entry.coefficient+=weight;
        // A new clue can cancel or reinforce the provisional value of a covered cell.
        map[cell]=entry.coefficient ? Number(entry.coefficient<0) : -1;
      }
    }
    return {givens,frontier,map,add};
  }

  function growLayout(p,ns,count,seed,options) {
    const growth=beginGrowth(ns);
    const shape=growClues(p,ns,count,seed,0,{junctions:true,preserveCancellation:true,...options,onPlace:growth.add});
    if(shape) return {...growth,route:shape.route,weights:shape.weights};
  }

  function overlapGraph(regions,count) {
    const neighbors=Array.from({length:count},()=>new Set());
    for(const owners of regions) {
      for(const [i,owner] of owners.entries()) for(let j=i+1;j<owners.length;j++) {
        neighbors[owner].add(owners[j]);
        neighbors[owners[j]].add(owner);
      }
    }
    let components=0;
    const seen=new Set();
    for(let i=0;i<count;i++) {
      if(seen.has(i)) continue;
      components++;
      const connected=new Set([i]);
      for(const owner of connected) for(const other of neighbors[owner]) connected.add(other);
      for(const owner of connected) seen.add(owner);
    }
    const edges=neighbors.reduce((sum,row)=>sum+row.size,0)/2;
    return {edges,components,extraEdges:edges-count+components,neighbors};
  }

  function topologyOf(ns,givens) {
    const ids=new Map(givens.map((v,i)=>[v,i]));
    const covered=new Set(givens.flatMap(v=>ns[v]));
    const regions=new Map();
    for(const v of covered) {
      if(ids.has(v)) continue;
      const owners=ns[v].filter(u=>ids.has(u)).map(u=>ids.get(u));
      const key=owners.join(',');
      if(!regions.has(key)) regions.set(key,{owners,cells:[]});
      regions.get(key).cells.push(v);
    }
    return {...overlapGraph([...regions.values()].map(region=>region.owners),givens.length),regions};
  }

  function branchedTopology(ns,givens,w) {
    const graph=topologyOf(ns,givens);
    const ids=new Map(givens.map((v,i)=>[v,i]));
    const contacts=[];
    let edge=0, corner=0;
    for(const [i,v] of givens.entries()) for(const u of ns[v]) {
      const j=ids.get(u);
      if(j===undefined || j<=i) continue;
      const kind=v%w===u%w || Math.floor(v/w)===Math.floor(u/w) ? 'edge' : 'corner';
      contacts.push([i,j]);
      if(kind==='edge') edge++;
      else corner++;
    }
    let groups=0, multi=0, skew=0, straight=0, multiFour=0;
    for(const {owners,cells} of graph.regions.values()) {
      if(owners.length===4 && cells.length>=2) multiFour++;
      if(owners.length!==3) continue;
      groups++;
      const x=new Set(), y=new Set();
      for(const owner of owners) {
        const cell=givens[owner];
        x.add(cell%w);
        y.add(Math.floor(cell/w));
      }
      if(x.size>1 && y.size>1 && (x.size===3 || y.size===3)) skew++;
      if(cells.length>=2) {
        multi++;
        if(x.size===1 || y.size===1) straight++;
      }
    }
    const score=4*multi+4*straight+2*skew+3*multiFour+.25*groups;
    // 数字直接相接可以连通两个分支。难度下限只使用盖格交叠图的额外边。
    const connected=graph.components===1 || contacts.length>0 && overlapGraph([
      ...contacts,...[...graph.regions.values()].map(({owners})=>owners),
    ],givens.length).components===1;
    return {connected,extraEdges:graph.extraEdges,geometry:{multi,skew,straight,multiFour,score,
      contactKinds:Number(edge>0)+Number(corner>0)}};
  }

  function topologyTrials(candidates,multiPercent) {
    const ordered=candidates.slice().sort((a,b)=>b.extraEdges-a.extraEdges);
    const maximum=ordered[0]?.extraEdges??0;
    const minimum=Math.ceil(maximum*multiPercent/100);
    return {minimum,ordered:ordered.filter(candidate=>candidate.extraEdges>=minimum)};
  }

  function* pruneTopology(ns,givens,seed,minimum) {
    const last=givens.length-1, occupied=new Set(givens);
    let graph=topologyOf(ns,givens);
    if(graph.components!==1 || graph.extraEdges<=minimum) return;
    const draw=random(seed^0xaa71);
    function locations(index) {
      return [...new Set([...graph.neighbors[index]].filter(i=>i<index)
        .flatMap(i=>ns[givens[i]].flatMap(cell=>ns[cell])))];
    }
    function move(index,v) {
      if(occupied.has(v)) return;
      const alternative=givens.slice();
      alternative[index]=v;
      const next=topologyOf(ns,alternative);
      if(next.components!==1 || next.extraEdges<minimum || next.extraEdges>=graph.extraEdges) return;
      if(next.neighbors.some((row,id)=>[...row].some(other=>!graph.neighbors[id].has(other)))) return;
      // 完整图中连向更早线索的边，在各个生长前缀中同样存在。
      if(index<last && next.neighbors.some((row,i)=>i>0 && ![...row].some(j=>j<i))) return;
      return {givens:alternative,extraEdges:next.extraEdges,graph:next};
    }

    const tail=locations(last);
    let reduced=false;
    for(let i=0;i<12 && tail.length && graph.extraEdges>minimum;i++) {
      const next=move(last,tail.splice(draw(tail.length),1)[0]);
      if(!next) continue;
      graph=next.graph;
      reduced=true;
      yield {givens:next.givens,extraEdges:next.extraEdges};
    }
    if(reduced || graph.extraEdges<=minimum) return;

    // 末点可能位于树枝末端。它无法删环时，重试较早的分支落点。
    const indices=Array.from({length:Math.max(0,last-1)},(_,i)=>i+1);
    let remaining=96;
    while(indices.length && remaining>0) {
      const index=indices.splice(draw(indices.length),1)[0];
      const points=locations(index).filter(v=>!occupied.has(v));
      for(let i=0;i<12 && points.length && remaining>0;i++,remaining--) {
        const next=move(index,points.splice(draw(points.length),1)[0]);
        if(next) {
          yield {givens:next.givens,extraEdges:next.extraEdges};
          return;
        }
      }
    }
  }

  function* reduceTopology(ns,{givens,weights,route},seed,minimum) {
    for(const alternative of pruneTopology(ns,givens,seed,minimum)) {
      const growth=beginGrowth(ns);
      for(const [id,point] of alternative.givens.entries()) growth.add(point,weights[id]);
      yield {...growth,route,weights,extraEdges:alternative.extraEdges};
    }
  }

  function* topologyVariants(ns,givens,seed,multiPercent) {
    const {components,extraEdges}=topologyOf(ns,givens);
    if(components!==1) return;
    yield {givens,extraEdges};
    yield* pruneTopology(ns,givens,seed,Math.ceil(extraEdges*multiPercent/100));
  }

  function growTopologyLayout(p,ns,count,seed,options) {
    const {w,h}=p;
    const shape=growClues(p,ns,count,seed,0,{junctions:true,preserveCancellation:true,...options});
    if(shape?.route!=='junction-transfer') return;

    function project(givens) {
      const layout=beginGrowth(ns);
      for(const [i,v] of givens.entries()) layout.add(v,shape.weights[i]);
      return {...layout,route:shape.route,weights:shape.weights};
    }
    function sharedCells(layout) {
      const areas=new Map();
      for(const {owners} of layout.frontier.values()) {
        const key=owners.join(',');
        areas.set(key,(areas.get(key)??0)+1);
      }
      return areas;
    }
    // 在线索落盘前记录所有盖格归属，保留多方覆盖和相消系数。
    const source=project(shape.givens), topology=sharedCells(source);
    const {components,extraEdges}=overlapGraph([...source.frontier.values()].map(entry=>entry.owners),count);
    if(components!==1) return;

    const draw=random(seed^0xe18fa), direction=draw(w===h?8:4);
    const givens=shape.givens.map(v=>{
      let x=v%w, y=Math.floor(v/w);
      if(direction&4) [x,y]=[y,x];
      if(direction&1) x=w-1-x;
      if(direction&2) y=h-1-y;
      return y*w+x;
    });
    const xs=givens.map(v=>v%w), ys=givens.map(v=>Math.floor(v/w));
    const dx=draw(w-Math.max(...xs)+Math.min(...xs))-Math.min(...xs);
    const dy=draw(h-Math.max(...ys)+Math.min(...ys))-Math.min(...ys);
    if(dx || dy) {
      const moved=project(givens.map(v=>v+dx+dy*w)), overlaps=sharedCells(moved);
      if(overlaps.size===topology.size && [...topology].every(([key,cells])=>overlaps.get(key)===cells)) {
        return {...moved,extraEdges};
      }
    }
    return {...project(givens),extraEdges};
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

  function construct(p,seed,ns,mines,openingSeed,continuation,hard) {
    const r=random(seed), n=ns.length;
    const config={...p,mines};
    const number=(state,v)=>ns[v].reduce((a,i)=>a+Number(state[i]===1),0);
    const amountOpen=view=>view.reduce((a,v)=>a+Number(v>=0),0);
    const {givens}=openingSeed;
    let {map,view:visible}=continuation??openingSeed, marks=new Set(continuation?.marks);
    const forks=[];
    let retries=hard?16:10;
    const analyses=new Map();
    function nextMove(view,known) {
      // Different tentative layouts can publish the same clues.
      const key=view.join(',')+':'+[...known].sort((a,b)=>a-b).join(',');
      if(!analyses.has(key)) {
        if(analyses.size>=512) analyses.delete(analyses.keys().next().value);
        analyses.set(key,analyze(config,view,known,{ns}).move);
      }
      return analyses.get(key);
    }

    function commitRing(state,ring,scale) {
      let free=0, remaining=mines;
      for(const v of state) {free+=Number(v<0);remaining-=Number(v===1);}
      if(remaining<0||remaining>free) return false;
      const max=Math.min(remaining,ring.length), min=Math.max(0,remaining-free+ring.length);
      const count=Math.max(min,Math.min(max,Math.round(ring.length*remaining/Math.max(1,free)*scale)));
      for(let k=0;k<count;k++) state[ring.splice(r(ring.length),1)[0]]=1;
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
      // Search clue combinations, then force only the free cells required to reach their bound.
      function expand(group,weights) {
        const key=group.map((row,i)=>[row.v,weights[i]]).sort(([a],[b])=>a-b).join(';');
        if(!budget || seen.has(key)) return;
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
          for(const sign of [1,-1]) expand([...group,row],[...weights,sign]);
        }
      }
      const starts=rows.filter(row=>fresh.has(row.v));
      if(hard) starts.sort((a,b)=>b.vs.filter(v=>free.has(v)).length-a.vs.filter(v=>free.has(v)).length);
      for(const row of starts) for(const sign of [1,-1]) expand([row],[sign]);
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
        for(const group of equivalentGroups(rows.map(row=>({vs:row.vs.filter(v=>!fresh.has(v))})))) {
          if(!group.some(v=>exposed.has(v)) || !group.some(v=>fixed[v]===1) || !group.some(v=>fixed[v]===0)) continue;
          for(const v of group) swaps.set(v,group);
        }
      }
      const patterns=directed && (edge.length || swaps.size)?directedRings(fixed,view,known,targets,edge,swaps):[];
      const samples=edge.length || swaps.size?limit:1;
      const trials=samples+patterns.length;
      for(let i=0;i<trials;i++) {
        const state=fixed.slice(), next=view.slice();
        const force=patterns[i-samples]??[];
        if(force.length) canPlant(state,force,swaps,true);
        else if(i && swaps.size) {
          const groups=[...new Set(swaps.values())];
          const group=groups[r(groups.length)], a=group[r(group.length)], b=group.find(v=>state[v]!==state[a]);
          [state[a],state[b]]=[state[b],state[a]];
        }
        const scale=i===0 ? 1 : i===limit-1 ? 0 : .4+r(161)/100;
        if(!commitRing(state,edge.filter(v=>state[v]<0),scale)) continue;
        for(const v of targets) next[v]=number(state,v);
        const key=state.join(',');
        if(seen.has(key)) continue;
        seen.add(key);
        const done=amountOpen(next)===n-mines;
        const move=done?null:nextMove(next,known);
        if(!done && !move) continue;
        options.push({state,next,move});
      }
      return options;
    }

    function preview(option,known,depth) {
      const {next,state}=option;
      const {move}=option;
      if(!move) return 0;
      const count=move.sources.length;
      const score=(count-1)*(count-1);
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
      return {score:score+follow,verifiedMove:move};
    }

    // Backtrack only tentative continuation rings. The public opening and
    // its verified proof are shared by every continuation.
    let planned;
    for(let step=0;step<n*3;step++) {
      if(amountOpen(visible)===n-mines) {
        // Every remaining cell must be a mine by the public total.
        const bombs=Array.from(map,v=>v!==0);
        if(bombs.filter(Boolean).length!==mines) return null;
        return {w:p.w,h:p.h,ns,mines,seed:openingSeed.seed??seed,first:givens[0],opening:givens,bombs,
          clues:ns.map(row=>row.reduce((a,v)=>a+Number(bombs[v]),0))};
      }
      let move=planned??nextMove(visible,marks);
      if(move && !planned) {
        const first=!continuation && step===0;
        const proof=first?openingProof(config,visible,move,ns,openingSeed.judgment):minimizeMove(config,visible,marks,move,ns);
        move=proof.positionMinimum?batchMove(config,visible,marks,proof,ns):null;
      }
      planned=undefined;
      if(move) {
        for(const v of move.mines) marks.add(v);
        if(!move.safe.length) continue;
        const candidates=propose(map,visible,marks,move.safe,hard?10:7,true);
        const ranked=hard ? candidates.sort((a,b)=>(b.move?.sources.length??2)-(a.move?.sources.length??2))
          .slice(0,7).map(c=>({...c,...rateOption(c,marks)})) :
          candidates.map(c=>({...c,score:preview(c,marks,3)}));
        const [next,...alternatives]=ranked.sort((a,b)=>b.score-a.score);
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

  // 完整矩形的边界可成批推理，避免余区的锯齿边缘稀释开局难度。
  function* rectangularCompletions(p,ns,mines,{map,givens},seed) {
    if(p.mines!=null) return;
    const {w,h}=p, n=ns.length;
    const local=map.reduce((sum,v)=>sum+Number(v===1),0);
    const wanted=mines-local;
    const min=Math.round(n*.16), max=Math.round(n*.31);
    const xs=givens.map(v=>v%w), ys=givens.map(v=>Math.floor(v/w));
    const horizontal=[Math.min(...xs),w-1-Math.max(...xs)];
    const vertical=[Math.min(...ys),h-1-Math.max(...ys)];
    const options=[];
    for(const transpose of [false,true]) for(const reverse of [false,true]) {
      const room=(transpose?horizontal:vertical)[Number(reverse)]-2;
      const breadth=transpose?h:w;
      for(let depth=1;depth<=room;depth++) {
        const length=Math.min(breadth,Math.round(wanted/depth));
        const total=local+length*depth;
        if(length>1 && total>=min && total<=max) options.push({transpose,reverse,depth,length,ratio:Math.abs(total-mines)+.25*(breadth-length)});
      }
    }
    const draw=random(seed^0x47b1);
    for(const option of options) option.ratio+=draw(5);
    options.sort((a,b)=>a.ratio-b.ratio);
    const tried=new Set();
    for(const {transpose,reverse,depth,length} of options) {
      const key=Number(transpose)+2*Number(reverse);
      if(tried.has(key)) continue;
      tried.add(key);
      const breadth=transpose?h:w, height=transpose?w:h;
      const offset=draw(2)?0:breadth-length;
      const bombs=Array.from(map,v=>v===1);
      for(let d=0;d<depth;d++) for(let b=offset;b<offset+length;b++) {
        const row=reverse?height-1-d:d;
        bombs[transpose?row+b*w:b+row*w]=true;
      }
      const clues=ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0));
      yield {w,h,ns,mines:local+depth*length,seed,bombs,clues,opening:givens,first:givens[0]};
      if(tried.size===2) return;
    }
  }

  // 在线索图外尝试可通过零格连片展开的续局。已有线索的邻域保持原样。
  function* shapedCompletions(p,ns,mines,{map,givens,dense},seed,limit=8) {
    const {w,h}=p;
    const free=range(ns.length).filter(v=>map[v]<0);
    const remaining=mines-map.reduce((sum,v)=>sum+Number(v===1),0);
    if(remaining<=0 || remaining>=free.length) return;
    const r=random(seed^0x6dc);
    const corners=[0,w-1,(h-1)*w,ns.length-1], first=r(corners.length);
    const seen=new Set();
    const order=range(corners.length).map(i=>corners[(i+first)%corners.length]);
    if(dense) {
      const gx=givens[0]%w, gy=Math.floor(givens[0]/w);
      const distance=v=>Math.abs(v%w-gx)+Math.abs(Math.floor(v/w)-gy);
      order.sort((a,b)=>distance(a)-distance(b));
    }
    // 连续铺满边带通常只有一处不平整边界，减少外围的重复基础推理。
    const bands=dense ? order.slice(0,2).flatMap(corner=>[[corner,'rows'],[corner,'columns']]) : [];
    const cornersFirst=[false,true].flatMap(rectangular=>order.map(corner=>[corner,rectangular?'square':'diagonal']));
    const variants=dense ? [...cornersFirst,...bands] : cornersFirst;
    for(const [corner,kind] of variants.slice(0,limit)) {
      const x=corner%w, y=Math.floor(corner/w), buckets=new Map();
      for(const v of free) {
        const dx=Math.abs(v%w-x),dy=Math.abs(Math.floor(v/w)-y);
        const distance=kind==='rows'?dy*w+dx:kind==='columns'?dx*h+dy:
          kind==='square'?Math.max(dx,dy)*(w+h)+dx+dy:dx+dy;
        if(!buckets.has(distance)) buckets.set(distance,[]);
        buckets.get(distance).push(v);
      }
      // 同一距离内保留格子编号顺序，只排序距离档位。
      const extra=[];
      for(const distance of [...buckets.keys()].sort((a,b)=>a-b)) {
        const cells=buckets.get(distance);
        extra.push(...cells.slice(0,remaining-extra.length));
        if(extra.length===remaining) break;
      }
      const key=extra.slice().sort((a,b)=>a-b).join(',');
      if(seen.has(key)) continue;
      seen.add(key);
      const bombs=Array.from(map,v=>v===1);
      for(const v of extra) bombs[v]=true;
      const clues=ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0));
      yield {w,h,ns,mines,seed,bombs,clues,opening:givens,first:givens[0]};
    }
  }

  function exactSharedRegions(ns,givens,largest=3) {
    const open=new Set(givens), covered=new Set(givens.flatMap(v=>ns[v]));
    const counts=new Map();
    let regions=0;
    for(const cell of covered) {
      if(open.has(cell)) continue;
      const owners=ns[cell].filter(v=>open.has(v));
      if(owners.length<3 || owners.length>largest) continue;
      const key=owners.join(',');
      const count=(counts.get(key)??0)+1;
      counts.set(key,count);
      if(count===2) regions++;
    }
    return regions;
  }

  function sharedSeamTotals(rows,cells) {
    if(!rows.length) return;
    const common=new Set(cells), indices=new Map();
    const local=rows.map(({vs,rhs},source)=>({source,rhs,vs:vs.filter(v=>!common.has(v)).map(v=>{
      if(!indices.has(v)) indices.set(v,indices.size);
      return indices.get(v);
    }).sort((a,b)=>a-b)}));
    const unknown=range(indices.size), visible=unknown.map(()=>-1);
    const totals=[];
    for(let mines=0;mines<=cells.length;mines++) {
      const residual=local.map(row=>({...row,rhs:row.rhs-mines}));
      if(residual.some(row=>row.rhs<0 || row.rhs>row.vs.length)) continue;
      const active=residual.filter(row=>row.vs.length);
      const judgment=transferRows(visible,{rows:active,local:active,unknown},1800,true);
      if(judgment.status==='budget') return;
      if(judgment.status==='complete') totals.push(mines);
    }
    return totals;
  }

  function* seamPlacements(ns,start,graph,seed) {
    const {givens,map,weights}=start;
    const open=new Set(givens), draw=random(seed^0xc41);
    const sites=[...graph.regions.values()].filter(({owners,cells})=>
      (owners.length===3 || owners.length===4) && cells.length>=2);
    // 抽到的拓扑已经长完。只改接缝和邻接区域的雷数，用原布局继续兜底。
    for(let region=0;region<3 && sites.length;region++) {
      const {owners,cells}=sites.splice(draw(sites.length),1)[0];
      const positions=owners.map(i=>givens[i]);
      const {length}=owners;
      const rowCells=positions.map(v=>ns[v].filter(c=>!open.has(c)));
      const around=[...new Set(rowCells.flat())].filter(v=>!cells.includes(v));
      const choices=Array.from({length},(_,i)=>owners.map((_,j)=>length===3 ? (i===j?-2:1) : (i===j || j===0?1:-1)))
        .filter((_,i)=>length===3 || i>0);
      const polarities=[...choices,...choices.map(choice=>choice.map(n=>-n))];
      const cost=choice=>choice.reduce((sum,n,i)=>sum+Math.abs(n-weights[owners[i]]),0);
      polarities.sort((a,b)=>cost(a)-cost(b));
      const tried=new Set();
      for(let attempt=0;attempt<12;attempt++) {
        const choice=polarities[attempt%polarities.length], next=map.slice();
        const first=draw(cells.length);
        for(const [i,v] of cells.entries()) next[v]=Number(i===first);
        for(const v of around) {
          let sum=0;
          for(let i=0;i<length;i++) if(rowCells[i].includes(v)) sum+=choice[i];
          if(sum && draw(4)===0) next[v]=Number(sum<0);
          else if(draw(5)===0) next[v]=1-next[v];
        }
        const rows=rowCells.map(vs=>({vs,rhs:vs.reduce((sum,v)=>sum+next[v],0)}));
        const key=rows.map(row=>row.rhs).join(',');
        if(tried.has(key)) continue;
        tried.add(key);
        const totals=sharedSeamTotals(rows,cells);
        if(totals?.length!==1 || totals[0]!==1 || !rows.every((_,i)=>
          sharedSeamTotals(rows.filter((_,j)=>i!==j),cells)?.length>1)) continue;
        if(givens.some(v=>!ns[v].some(u=>next[u]===1))) continue;
        yield {...start,map:next};
        break;
      }
    }
  }

  // 将从全盘随机一格生长的线索转换为可相消的局部雷图。
  function seedLargeOpening(p,ns,seed,count,tight,cross) {
    const r=random(seed^0x2e71);
    const shape=growDenseClues(p,count,r,{tight,cross,ns});
    if(!shape) return;
    return projectDenseOpening(ns,shape,r);
  }

  function projectDenseOpening(ns,{givens,weights},r) {
    const open=new Set(givens), coefficients=new Int8Array(ns.length), owners=new Map();
    for(const [i,point] of givens.entries()) {
      for(const v of ns[point]) if(!open.has(v)) {
        coefficients[v]+=weights[i];
        if(!owners.has(v)) owners.set(v,[]);
        owners.get(v).push(i);
      }
    }
    const map=new Int8Array(ns.length).fill(-1), polarity=r(2)?-1:1, joints=new Map();
    for(const v of givens) map[v]=0;
    for(const [v,ids] of owners) {
      if(coefficients[v]) map[v]=Number(coefficients[v]*polarity<0);
      else {
        const key=ids.join(',');
        if(!joints.has(key)) joints.set(key,[]);
        joints.get(key).push(v);
      }
    }
    for(const cells of joints.values()) {
      if(cells.length===2) {
        const first=r(2);
        map[cells[first]]=0;
        map[cells[1-first]]=1;
      } else for(const v of cells) map[v]=Number(r(100)<40+r(15));
    }
    if(givens.some(v=>!ns[v].some(u=>map[u]===1))) return;
    return {map,givens,weights,dense:true};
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

  function standardDifficulty(w,h) {
    const minMultiPercent=Math.min(w,h)<5?0:w*h<=64?10:5;
    return {minAverage:1.2,minMultiPercent,minPeakClues:2};
  }

  // 开局从全盘随机一格长出，已有线索的接缝交替加减。
  function denseOpeningSearch(p,ns,near,seed,peak,targetPeak,multiPercent,tight=true) {
    const r=random(seed), cells=range(ns.length), marks=new Set();
    function geometry() {
      const shape=growDenseClues(p,peak,r,{tight,ns});
      if(!shape) return;
      const {givens,weights:signs}=shape;
      if(r(5)===0) {
        const last=givens.at(-1);
        const neighbors=ns[last].filter(v=>!givens.includes(v) && near[v].some(u=>u!==last && givens.includes(u)));
        if(neighbors.length) givens[givens.length-1]=neighbors[r(neighbors.length)];
      }
      return {givens,signs};
    }
    function project(givens,signs) {
      const open=new Set(givens), coefficients=new Int8Array(ns.length);
      const memberships=cells.map(()=>[]);
      for(const [i,v] of givens.entries()) for(const u of ns[v]) {
        coefficients[u]+=signs[i];
        memberships[u].push(i);
      }
      const joints=new Map();
      for(const v of cells) if(!open.has(v) && coefficients[v]===0) {
        const key=memberships[v].join(',');
        if(!joints.has(key)) joints.set(key,[]);
        joints.get(key).push(v);
      }
      const groups=[...joints.values()];
      return {givens,open,coefficients,joints:groups,free:groups.flat()};
    }
    function sample(shape,draw=r) {
      const {open,coefficients,joints,free}=shape, sign=draw(2)?1:-1;
      const bombs=cells.map(v=>!open.has(v) && coefficients[v]*sign<0);
      const fixed=bombs.filter(Boolean).length;
      const density=36+draw(19);
      for(const group of joints) {
        if(group.length===2 && draw(4)) bombs[group[draw(2)]]=true;
        else for(const v of group) bombs[v]=draw(100)<density;
      }
      if(p.mines!=null) {
        if(p.mines<fixed || p.mines>fixed+free.length) return;
        let count=bombs.filter(Boolean).length;
        while(count!==p.mines) {
          const add=count<p.mines, available=free.filter(v=>bombs[v]!==add);
          bombs[available[draw(available.length)]]=add;
          count+=add?1:-1;
        }
      }
      return bombs;
    }
    function makeCandidate(shape,bombs) {
      const {givens,open,coefficients}=shape;
      const mines=bombs.filter(Boolean).length;
      if(!mines || mines>=ns.length-givens.length) return;
      const clues=ns.map(row=>row.filter(v=>bombs[v]).length);
      if(givens.some(v=>!clues[v])) return;
      const board={w:p.w,h:p.h,ns,mines,seed,first:givens[0],opening:givens,bombs,clues};
      const visible=clues.map((clue,v)=>open.has(v)?clue:-1);
      const rows=constraints({mines},visible,marks,ns);
      if(rows.invalid || elementary(rows.rows,()=>true)) return;
      const move=analyze({...p,mines},visible,marks,{ns}).move;
      if(!move || move.sources.length<peak-1) return;
      // 先跳过造局时已知的极值步骤，廉价检查后继能否继续。
      // 即使筛选通过，发放前也必须从实际开局重新验证。
      const initialVisible=visible.slice(), proven=new Set();
      for(const v of cells) if(!open.has(v) && coefficients[v] && bombs[v]) proven.add(v);
      for(const v of cells) if(!open.has(v) && coefficients[v] && !bombs[v]) reveal(board,visible,v,proven);
      const replay=verify(board,p,{visible,marks:proven,measureDifficulty:false,useTotal:true});
      return {board,replay,visible:initialVisible,local:rows.local,unknown:rows.unknown};
    }
    function hasShortOpening({visible,local,unknown}) {
      // 删去一条数字并排除总雷数。如果仍有定解，首步可以少用线索。
      // 先检查覆盖较广的数字，预算耗尽时仍送交完整认证。
      const probes=local.slice().sort((a,b)=>b.vs.length-a.vs.length).slice(0,8);
      for(const removed of probes) {
        const remaining=local.filter(row=>row!==removed);
        const result=transferRows(visible,{local:remaining,rows:remaining,unknown},20000);
        if(result.status==='complete' && unknown.some(v=>result.state[v]==='safe' || result.state[v]==='mine')) return true;
      }
      return false;
    }
    const roundsPerShape=tight?4:2, trials=tight?24:40;
    let shape, source, best, fallback, round=0;
    const previews=new Map();
    const fraction=({board,replay})=>replay.opened/(ns.length-board.mines);
    function* candidates() {
      if(round++%roundsPerShape===0) {
        source=undefined;
        for(let i=0;i<4 && !source;i++) {
          const proposal=geometry();
          if(proposal && topologyOf(ns,proposal.givens).components===1) source=proposal;
        }
        shape=source && project(source.givens,source.signs);
        best=fallback=undefined;
        previews.clear();
      }
      if(!shape) return;
      for(let i=0;i<trials;i++) {
        let bombs;
        if(best && i%3!==0) {
          bombs=best.board.bombs.slice();
          const pool=shape.free;
          if(!pool.length) continue;
          const first=pool[r(pool.length)];
          if(p.mines!=null) {
            const other=pool.filter(v=>bombs[v]!==bombs[first]);
            if(!other.length) continue;
            const second=other[r(other.length)];
            [bombs[first],bombs[second]]=[bombs[second],bombs[first]];
          } else {
            bombs[first]=!bombs[first];
            if(r(3)===0) {const second=pool[r(pool.length)];bombs[second]=!bombs[second];}
          }
        } else bombs=sample(shape);
        if(!bombs) continue;
        const key=bombs.map(Number).join('');
        const cached=previews.has(key);
        if(!cached) previews.set(key,makeCandidate(shape,bombs));
        const trial=previews.get(key);
        if(!trial) continue;
        if(!best || fraction(trial)>fraction(best) || fraction(trial)===fraction(best) && r(2)===0) best=trial;
        if(cached || trial.replay.status!=='passed') continue;
        if(targetPeak<peak || !hasShortOpening(trial)) yield trial;
        else fallback??=trial;
      }
      // 保留首步较短但后面可能出现峰值的候选，每种开局结构给它一次完整认证机会。
      if(round%roundsPerShape===0) {
        if(fallback) yield fallback;
        if(best?.replay.status!=='passed') {
          const branchSeed=(seed^Math.imul(round,0xed7f))>>>0, draw=random(branchSeed);
          const alternatives=topologyVariants(ns,source.givens,branchSeed,multiPercent);
          alternatives.next(); // 最大拓扑已用完整的试探额度搜索。
          for(const {givens} of alternatives) {
            const reduced=project(givens,source.signs);
            for(let i=0;i<3;i++) {
              const bombs=sample(reduced,draw);
              const trial=bombs && makeCandidate(reduced,bombs);
              if(trial?.replay.status==='passed') yield trial;
            }
          }
        }
      }
    }
    return candidates;
  }

  function difficultyDefaults() {
    return {minAverage:1.5,minMultiPercent:8,minPeakClues:5};
  }

  function continuationReplay(p,board,previous,point) {
    const rounds=[], prefix=[];
    let start;
    if(point) {
      const visible=point.visible.slice(), flags=new Set(point.flags);
      for(const v of point.commit.mines) flags.add(v);
      for(const v of point.commit.safe) {
        flags.delete(v);
        reveal(board,visible,v,flags);
      }
      start={visible,marks:flags};
      // 交换保持检查点的公开数字和已确定格，因此到该轮提交为止可以复用原证明。
      prefix.push(...previous.report.trace.slice(0,point.end));
      for(const round of previous.rounds) {
        rounds.push({...round});
        if(round===point) break;
      }
    }
    const replay=verify(board,p,{certify:true,trace:true,measureDifficulty:!point,...start,
      observeRound:(visible,flags,state)=>rounds.push({visible:visible.slice(),flags:new Set(flags),state})});
    if(replay.status!=='passed') return;
    const trace=[...prefix,...replay.trace];
    let roundIndex=0, stepStart=0, depth=0, linkedRounds=0, linked=false, currentLinks=new Map(), priorLinks=new Map();
    let clues=0;
    for(const [step,move] of trace.entries()) {
      const round=rounds[roundIndex], prior=rounds[roundIndex-1], count=move.sources.length;
      clues=Math.max(clues,count);
      if(count>=3) {
        for(const v of move.safe) {
          let length=1;
          // 只有上一轮尚不确定的格，才计入新数字解锁的下一层。
          if(prior?.state[v]==='either') for(const source of move.sources) {
            const previous=priorLinks.get(source);
            if(previous && prior.visible[source]<0 && round.visible[source]>=0) length=Math.max(length,previous+1);
          }
          currentLinks.set(v,Math.max(currentLinks.get(v)??0,length));
          linked||=length>1;
          depth=Math.max(depth,length);
        }
      }
      if(move.commit) {
        Object.assign(round,{start:stepStart,end:step+1,commit:move.commit});
        linkedRounds+=Number(linked);
        priorLinks=currentLinks;
        currentLinks=new Map();
        linked=false;
        stepStart=step+1;
        roundIndex++;
      }
    }
    const report=point?{...previous.report,trace,clues,steps:trace.length,
      ...summarizeSupports(trace.map(move=>move.sources.length))}:replay;
    return {board,report,rounds,depth,linkedRounds};
  }

  function continuationSwaps(board,{visible,flags,state}) {
    const near=new Set(), groups=new Map(), signatures=[], mines=[], safe=[];
    for(const [v,kind] of state.entries()) if(kind==='safe') for(const u of board.ns[v]) near.add(u);
    for(const [v,kind] of state.entries()) {
      if(kind!=='either' || flags.has(v)) continue;
      // 每条线索占两位。两格相加不会进位，可查找互相抵消的两组交换。
      const signature=board.ns[v].reduce((key,u)=>visible[u]>=0?key+(1n<<(2n*BigInt(u))):key,0n);
      if(!groups.has(signature)) groups.set(signature,{mines:[],safe:[]});
      const side=board.bombs[v]?'mines':'safe';
      groups.get(signature)[side].push(v);
      (board.bombs[v]?mines:safe).push(v);
      signatures[v]=signature;
    }
    const singles=[...groups.values()].filter(g=>g.mines.length && g.safe.length);
    const around=singles.filter(g=>g.mines.some(v=>near.has(v)) || g.safe.some(v=>near.has(v)));
    const nearMines=mines.filter(v=>near.has(v)), nearSafe=safe.filter(v=>near.has(v));
    return r=>{
      const pick=list=>list[r(list.length)];
      if(mines.length>=2 && safe.length>=2 && (!singles.length || r(3)===0)) {
        for(let i=0;i<12;i++) {
          const a=pick(nearMines.length && r(3)?nearMines:mines);
          const b=pick(nearSafe.length && r(3)?nearSafe:safe);
          const delta=signatures[a]-signatures[b];
          if(!delta) continue;
          // 小池遍历全部雷格，大池只抽样，限制单次交换成本。
          const offset=r(mines.length);
          for(let j=0;j<Math.min(24,mines.length);j++) {
            const c=mines[(offset+j)%mines.length];
            if(c===a) continue;
            const other=groups.get(signatures[c]+delta)?.safe;
            if(!other?.length || other.length===1 && other[0]===b) continue;
            const index=r(other.length);
            const d=other[index]===b?other[(index+1)%other.length]:other[index];
            return [a,b,c,d];
          }
        }
      }
      if(!singles.length) return;
      const group=pick(around.length && r(5)?around:singles);
      const localMines=group.mines.filter(v=>near.has(v)), localSafe=group.safe.filter(v=>near.has(v));
      if(localMines.length && (!localSafe.length || r(2))) return [pick(localMines),pick(group.safe)];
      return [pick(group.mines),pick(localSafe.length?localSafe:group.safe)];
    };
  }

  function* extendContinuations(p,board,seed,peak,known,scoreByDifficulty) {
    const r=random(seed), base=continuationReplay(p,board);
    if(!base) return;
    const score=scoreByDifficulty??(({report,depth,linkedRounds})=>5*report.advancedDensity+report.averageClues/2+
      .26*Math.max(0,depth-1)+.08*Math.min(linkedRounds,6));
    let current=base, currentScore=score(base);
    const baseScore=currentScore;
    const swaps=new WeakMap(), tried=new Set();
    // 保留若干早期检查点，给开局解出来的第一批数字和后续数字都留出调整机会。
    for(let trial=0;trial<240;trial++) {
      const rounds=current.rounds.filter(round=>round.start<=current.report.steps*.65 && round.commit?.safe.length);
      if(!rounds.length) return;
      const count=trial%5===0?rounds.length:Math.min(rounds.length,6);
      const point=rounds[trial%4===0?0:r(count)];
      if(!swaps.has(point)) swaps.set(point,continuationSwaps(current.board,point));
      const swap=swaps.get(point)(r);
      if(!swap) {yield;continue;}
      const bombs=current.board.bombs.slice(), clues=current.board.clues.slice();
      for(const v of swap) {
        bombs[v]=!bombs[v];
        for(const u of board.ns[v]) clues[u]+=bombs[v]?1:-1;
      }
      const candidate={...current.board,bombs,clues};
      const key=bombs.map(Number).join('');
      if(tried.has(key) || known(candidate)) {yield;continue;}
      tried.add(key);
      const next=continuationReplay(p,candidate,current,point);
      if(!next || next.report.clues<peak) {yield;continue;}
      const nextScore=score(next);
      if(nextScore>currentScore || trial%7===6 && nextScore>=currentScore-.12) {
        current=next;
        currentScore=nextScore;
      }
      if(trial%36===35 && currentScore<baseScore) {current=base;currentScore=baseScore;}
      yield next;
    }
  }

  function usesLargeTopology({w,h},target) {
    return Math.min(w,h)>=20 && target>(Math.floor(w/2)+1)*Math.floor(h/2);
  }

  // 三档难度依次衡量普通推理、长推理和复杂交汇推理：普通比多线索推理回合数，
  // 困难依次比峰值线索数、单步多集合数、多线索推理回合数，极难依次比单步多集合数、峰值线索数、多线索推理回合数。
  const levelOrders={normal:['multiSteps'],hard:['clues','multiSets','multiSteps'],
    extreme:['multiSets','clues','multiSteps']};

  function levelTargets({w,h,level}) {
    // 困难和极难把峰值目标设为棋盘上限，搜索沿高峰路径持续改进候选。
    if(level!=='hard' && level!=='extreme') return;
    const area=w*h, {minAverage,minMultiPercent}=difficultyDefaults();
    return {average:minAverage,multiPercent:minMultiPercent,peak:area<=2 || w===2 && h===2 ? 1 : area-1};
  }

  function generationRanking(p) {
    const defaults=difficultyDefaults();
    const target=levelTargets(p)??{average:p.minAverage??defaults.minAverage,multiPercent:p.minMultiPercent??defaults.minMultiPercent,
      peak:p.minPeakClues??defaults.minPeakClues};
    const multi=target.multiPercent/100;
    const fits=report=>report.averageClues>=target.average && report.advancedDensity>=multi && report.clues>=target.peak;
    const order=levelOrders[p.level];
    const comparePriority=order ? (a,b)=>{
      for(const key of order) if((b[key]??0)!==(a[key]??0)) return (b[key]??0)-(a[key]??0);
      return 0;
    } : (a,b)=>Math.min(target.peak,b.clues)-Math.min(target.peak,a.clues) ||
      Math.min(multi,b.advancedDensity)-Math.min(multi,a.advancedDensity) ||
      Math.min(target.average,b.averageClues)-Math.min(target.average,a.averageClues);
    const compareClosest=(a,b)=>comparePriority(a,b) || b.advancedDensity-a.advancedDensity ||
      b.averageClues-a.averageClues || compareOpening(a,b);
    const compare=compareClosest;
    const intersectionCounts=new WeakMap(), exactCounts=new WeakMap();
    const highTopology=usesLargeTopology(p,target.peak);
    function exactCount(board) {
      if(!board) return 0;
      if(!exactCounts.has(board)) exactCounts.set(board,exactSharedRegions(board.ns,board.opening,4));
      return exactCounts.get(board);
    }
    function intersections(board) {
      if(!board) return 0;
      if(!intersectionCounts.has(board)) intersectionCounts.set(board,countSharedIntersections(board));
      return intersectionCounts.get(board);
    }
    function compareCandidates(a,b) {
      const priority=comparePriority(a.report,b.report);
      if(priority) return priority;
      if(a.report.clues===b.report.clues && a.report.clues<target.peak) {
        const order=highTopology ? exactCount(b.board)-exactCount(a.board) : intersections(b.board)-intersections(a.board);
        if(order) return order;
      }
      return compareClosest(a.report,b.report);
    }
    return {target,fits,compare,compareClosest,compareCandidates};
  }

  function generationSchedule(p,logicalCores=2) {
    const area=p.w*p.h;
    if(area<=2 || p.w===2 && p.h===2) return {initial:1,limit:1,lanesAt:()=>1,continuous:false};
    const {target}=generationRanking(p);
    const effort=target.average-1+target.multiPercent/30+(target.peak-1)/4;
    const base=area<=64 && Math.min(p.w,p.h)>=5 ? 3 : 2;
    const boardLimit=area<=64 ? 12 : area<=256 ? 10 : 8;
    // 设备有多个可用逻辑核心时，为页面留出一个。
    const limit=Math.max(1,Math.min(boardLimit,Math.floor(logicalCores||2)-1));
    const initial=Math.min(limit,base+Math.min(4,Math.floor(effort)));
    // 大棋盘的单轮搜索通常更耗时，因此更早增加搜索路数。
    const roundsPerSeed=area<=64 ? 32 : area<=256 ? 16 : 8;
    const lanesAt=rounds=>Math.min(limit,initial+Math.floor(rounds/roundsPerSeed));
    // 设有难度档时持续搜索，线程找到达标局后换新种子继续，由玩家决定何时开局。
    return {initial,limit,lanesAt,continuous:!!p.level};
  }

  function* generate(p,seed,onCandidate,options={}) {
    const {originalTarget=false}=options;
    const {target,fits,compare,compareClosest,compareCandidates}=generationRanking(p);
    const area=p.w*p.h, tiny=area===2 || p.w===2 && p.h===2;
    const required=Math.max(target.peak,Math.ceil(target.average),target.multiPercent>0?3:1);
    const maxClues=p.mines===0?1:area-(p.mines??1);
    if(area===1 || required>maxClues || tiny && (required>1 || p.mines>0))
      throw Error('该尺寸和难度下限无法构造需要推理的棋局。请调低难度或增大棋盘。');
    const ns=adj(p.w,p.h), r=random(seed), seen=new Set();
    if(tiny) {
      const board=candidate({...p,mines:0},seed,ns);
      board.opening=[board.first];
      board.fixedLayout=true;
      const report=verify(board,{...p,mines:0},{certify:true});
      if(report.status!=='passed') throw Error('未能验证最小棋盘的开局。');
      yield {board,report,target,tried:1,passed:1,constructed:1,route:'compact'};
      return;
    }
    let near;
    const compact=ns.length<=64 || Math.min(p.w,p.h)<5;
    const multi=target.multiPercent/100;
    const standard=standardDifficulty(p.w,p.h);
    const hard=target.average>standard.minAverage || target.multiPercent>standard.minMultiPercent || target.peak>standard.minPeakClues ?
      {multi:4*multi,peak:target.peak>standard.minPeakClues?.75:0} : null;
    const min=Math.max(1,Math.ceil(ns.length*.16)), max=Math.max(min,Math.floor(ns.length*.28));
    const densePeak=(Math.floor(p.w/2)+1)*Math.floor(p.h/2);
    const searchDense=p.w===10 && p.h===10 && target.peak>=18;
    const denseSearch=searchDense ? denseOpeningSearch(p,ns,near??=nearbyClues(ns),seed^0x53ce,densePeak,target.peak,target.multiPercent) : null;
    const denseVariations=searchDense ? denseOpeningSearch(p,ns,near,seed^0xd8f1,densePeak,target.peak,target.multiPercent,false) : null;
    const compactSearch=p.w===5 && p.h===5 && target.peak>=10 ? compactCancellation(p,ns,seed,growWithin,near??=nearbyClues(ns),
      (givens,id)=>topologyVariants(ns,givens,id,target.multiPercent)) : null;
    const randomTrials=Math.max(0,4-Math.max(target.peak,Math.ceil(target.average*2),2+Math.ceil(target.multiPercent/4)));
    const linkRounds=target.peak>=10 && (target.multiPercent>0 || target.average>1);
    const defaults=difficultyDefaults();
    const minSide=Math.min(p.w,p.h);
    const denseDefault=minSide>=16 && p.mines==null && target.average===defaults.minAverage &&
      target.multiPercent===defaults.minMultiPercent && target.peak===defaults.minPeakClues;
    const growLarge=Math.min(p.w,p.h)>=8 && target.peak>=10 && !searchDense;
    const junctionPeak=growLarge && target.peak>densePeak;
    const firstPeak=Math.min(36,densePeak,target.peak);
    const largeTopology=usesLargeTopology(p,target.peak);
    const topologyStart=Math.min(56,densePeak,target.peak);
    const widerTopologyStart=Math.min(64,densePeak,target.peak);
    let downsizing=0, topologyDownsizing=2, widerTopologyDownsizing=2;
    const progressScore=report=>Math.min(1,report.averageClues/target.average)+
      (multi ? Math.min(1,report.advancedDensity/multi) : 0);
    const continuationScore=({report,depth,linkedRounds})=>progressScore(report)+
      .008*Math.min(depth,5)+.006*Math.min(linkedRounds,5);
    let passed=0, constructed=0, closest, closestMetrics;
    let continuation, continuationAnchor, bestContinuation, exhaustedAnchor;
    let seamAnchor, seamContinuation;
    const layoutKey=board=>board.opening.slice().sort((a,b)=>a-b)+':'+board.bombs.map(Number).join('');
    function duplicate(board) {
      const key=layoutKey(board);
      if(seen.has(key)) return true;
      if(seen.size>=4096) seen.delete(seen.values().next().value);
      seen.add(key);
      return false;
    }
    const progress=tried=>({target,tried,passed,constructed,closest:closestMetrics,candidate:closest});
    let openingMemos;
    function certify(board,tried,trace=false,requiredGivens,extension) {
      let openingMemo;
      if(openingMemos) {
        const key=board.mines+':'+board.opening.map(v=>`${v}=${board.clues[v]}`).join(',');
        // 零格可能按具体雷图展开。普通数字开局仅依赖数字位置、数值和总雷数。
        if(board.opening.every(v=>board.clues[v]>0)) {
          openingMemo=openingMemos.get(key);
          if(!openingMemo) openingMemos.set(key,openingMemo={hints:[]});
        }
      }
      const report=verify(board,p,{certify:true,trace:trace || !!requiredGivens,openingMemo});
      if(requiredGivens && !usesAllClues(report.trace[0]?.sources,requiredGivens)) return;
      if(report.status==='passed' && report.steps) {
        board.fixedLayout=true;
        passed++;
        if(report.openingMinimum && report.clues>=target.peak && !fits(report) &&
          (!bestContinuation || progressScore(report)>progressScore(bestContinuation.report))) {
          bestContinuation={board,report};
        }
        if(linkRounds && extension && report.clues>=(closest?.report.clues??0) &&
          (!seamAnchor || compareClosest(report,seamAnchor.report)<0) && exactSharedRegions(board.ns,board.opening,4)>=2) {
          seamAnchor={board,report,steps:extension.steps};
          seamContinuation=undefined;
        }
        const sharedGrowth=extension?.steps??0;
        const entry={board,report,sharedGrowth};
        if(report.openingMinimum && !fits(report) && (!closest || compareCandidates(entry,closest)<0)) {
          closest={...entry,report:{...report,trace:[]}};
          closestMetrics={average:report.averageClues,multiPercent:report.advancedDensity*100,peak:report.clues};
          onCandidate?.(progress(tried));
        }
      }
      return report;
    }
    function improveLaterRounds(tried) {
      if(!(linkRounds || denseDefault) || !bestContinuation) return;
      if(!continuation && exhaustedAnchor===bestContinuation.board) return;
      if(!continuation || continuationAnchor.mines!==bestContinuation.board.mines ||
        continuationAnchor.opening!==bestContinuation.board.opening) {
        continuationAnchor=bestContinuation.board;
        continuation=extendContinuations(p,continuationAnchor,seed^tried,target.peak,
          board=>seen.has(layoutKey(board)),continuationScore);
      }
      if(!continuation) return;
      // 续局先改善剩余难度差距，再用与新棋局相同的完整验证放行。
      const budget=denseDefault ? (progressScore(bestContinuation.report)>1.88?36:8) : 40;
      for(let i=0;i<budget;i++) {
        const {value,done}=continuation.next();
        if(done) {exhaustedAnchor=bestContinuation.board;continuation=undefined;break;}
        if(!value || !fits(value.report) && progressScore(value.report)<=progressScore(bestContinuation.report)) continue;
        const {board}=value;
        if(duplicate(board)) continue;
        constructed++;
        const report=certify(board,tried);
        if(report.status==='passed' && report.steps && fits(report)) {
          return {board,report,target,tried,passed,constructed,route:'linked-rounds'};
        }
      }
    }
    function improveSeamRounds(tried) {
      if(!seamAnchor || seamAnchor.report.clues<(closest?.report.clues??0)) return;
      seamContinuation??=extendContinuations(p,seamAnchor.board,seed^tried,seamAnchor.report.clues,
        board=>seen.has(layoutKey(board)),({report})=>report.advancedDensity+report.averageClues/100);
      const active=seamContinuation;
      for(let i=0;i<6 && seamContinuation===active;i++) {
        const {value,done}=active.next();
        if(done) {seamAnchor=seamContinuation=undefined;return;}
        if(!value || !fits(value.report) && closest && compareClosest(value.report,closest.report)>=0) continue;
        const {board}=value;
        if(duplicate(board)) continue;
        constructed++;
        const report=certify(board,tried,false,undefined,{steps:seamAnchor.steps});
        if(report.status==='passed' && report.steps && fits(report)) {
          return {board,report,target,tried,passed,constructed,route:'linked-rounds'};
        }
      }
    }
    for(let k=1;;k++) {
      openingMemos=area>=100?new Map():undefined;
      const id=r(4294967296), natural=min+r(max-min+1);
      const freeSeed=randomTrials ? random(id^0x4c15) : null;
      for(let i=0;i<randomTrials;i++) {
        const board=candidate({...p,mines:p.mines??natural,start:'random',safe:'zero'},freeSeed(4294967296),ns);
        if(!board) continue;
        board.opening=[board.first];
        if(duplicate(board)) continue;
        constructed++;
        const report=certify(board,k);
        if(report.status==='passed' && report.steps && fits(report)) {
          yield {board,report,target,tried:k,passed,constructed,route:'random'};
          return;
        }
      }
      if(compactSearch) for(let i=0;i<512;i++) for(const board of compactSearch()) {
        if(duplicate(board)) continue;
        constructed++;
        const report=certify(board,k);
        if(report.status==='passed' && report.steps && fits(report)) {
          yield {board,report,target,tried:k,passed,constructed,route:'compact-cancellation'};
          return;
        }
      }
      const improved=improveLaterRounds(k);
      if(improved) {yield improved;return;}
      if(denseSearch && (closest?.report.clues??0)<=densePeak) {
        function* candidates() {
          yield* denseSearch();
          if(k%4===0) yield* denseVariations();
        }
        for(const {board} of candidates()) {
          if(duplicate(board)) continue;
          constructed++;
          const report=certify(board,k);
          if(report.status==='passed' && report.steps && fits(report)) {
            yield {board,report,target,tried:k,passed,constructed,route:'dense-transfer'};
            return;
          }
        }
        // 密排直接搜索目标档时，每四轮交替一次通用构造。
        if(target.peak<=densePeak && k%4!==0 && (closest?.report.clues??0)<target.peak) {
          yield progress(k);
          continue;
        }
      }
      const profile=((seed>>>0)+k-1)%4;
      const dense=random(id^0xd3ab);
      const denseRound=hard && k%4!==0 && k%3!==0;
      const density=target.peak>=6 ? .34+dense(41)/100 : .23+dense(26)/100;
      const sampledMines=denseRound?Math.round(ns.length*density):natural;
      // 紧凑生长与通用生长各自保留搜索轮次。
      const largeRound=(k-1)%8;
      const denseDefaultRound=denseDefault && largeRound!==(originalTarget?6:7);
      const mines=p.mines??(denseDefault ? Math.round(area*(.16+dense(k%4===0?16:8)/100)) : sampledMines);
      const directed=hard && k%4!==0 ? hard : null;
      const refineShaped=!linkRounds && directed && (target.average>1 || target.multiPercent>0);
      let shapedCandidate, shapedGrowthBudget=8, branchedBudget=5;
      function evaluateRefinement(refined,requiredGivens) {
        constructed++;
        if(!duplicate(refined)) return certify(refined,k,true,requiredGivens);
      }
      function evaluateShaped(start,mineCount,limit,sharedDraw,edgeFloor=0) {
        const requiredGivens=start.route?start.givens:undefined;
        const route=start.route??'connected-transfer';
        function* completions() {
          if(start.dense && (!denseDefault || k%2) && Math.min(p.w,p.h)>=16) yield* rectangularCompletions(p,ns,mineCount,start,id);
          yield* shapedCompletions(p,ns,mineCount,start,id,limit);
        }
        const growable=sharedDraw && shapedGrowthBudget ? growthSafeCells(start) : [];
        const branches=branchedBudget && denseDefaultRound && minSide<32 && start.dense
          ? branchedOpenings(ns,p.w,start,id,edgeFloor).slice(0,2).sort((a,b)=>b.extraEdges-a.extraEdges) : [];
        for(const board of completions()) {
          // 新增数字已由局部雷图保证安全，交给整局推导认证。
          for(const branch of branches) {
            if(!branchedBudget) break;
            const extended={...board,opening:branch.givens};
            if(duplicate(extended)) continue;
            branchedBudget--;
            constructed++;
            const report=certify(extended,k);
            if(report.status==='passed' && report.openingMinimum && report.steps && fits(report)) {
              return {board:extended,report,target,tried:k,passed,constructed,route};
            }
          }
          if(shapedGrowthBudget && growable.length) {
            // 试探已有数字和共享区能否继续扩张，再进入常规认证路径。
            const baseSize=board.opening.length;
            const first=growthOptions(ns,growable,board,baseSize,sharedDraw,edgeFloor);
            const extensions=[];
            for(const option of first.slice(0,4)) {
              const next=growthOptions(ns,growable,option.board,baseSize,sharedDraw,edgeFloor);
              extensions.push(...next.slice(0,2),option);
            }
            extensions.sort((a,b)=>b.regions-a.regions || compareGrowthOptions(a,b));
            for(const {board:extended} of extensions) {
              if(!shapedGrowthBudget) break;
              if(duplicate(extended)) continue;
              shapedGrowthBudget--;
              constructed++;
              const report=certify(extended,k);
              if(report.status==='passed' && report.steps && fits(report)) {
                return {board:extended,report,target,tried:k,passed,constructed,route};
              }
            }
          }
          if(duplicate(board)) continue;
          constructed++;
          const report=certify(board,k,!!refineShaped,requiredGivens);
          if(report?.status!=='passed' || !report.steps) continue;
          if(fits(report)) return {board,report:{...report,trace:[]},target,tried:k,passed,constructed,route};
          if(refineShaped && report.clues>=target.peak &&
            (!shapedCandidate || compareClosest(report,shapedCandidate.report)<0)) {
            shapedCandidate={board,report,start,route,requiredGivens};
          }
        }
      }
      if(junctionPeak) {
        const placeTopology=largeTopology && k>1;
        const offset=[0,-2,2,-4,0,4][(k-1)%6];
        const mineCounts=Array.from({length:12},(_,attempt)=>
          p.mines??Math.round(area*(attempt<8?.32:.24+dense(13)/100)));
        function tryScale(baseScale,grow,adaptMines=false) {
          const scale=Math.max(baseScale,closest?.report.clues??0);
          const count=Math.min(target.peak,Math.max(6,scale+offset));
          let extensionBudget=16;
          const trials=[];
          for(const [attempt,growthMines] of mineCounts.entries()) {
            const shapeId=id^Math.imul(attempt+1,0x9e3779b9);
            const growth=grow(p,ns,count,shapeId);
            if(growth?.route!=='junction-transfer') continue;
            const graph=growth.extraEdges==null ? topologyOf(ns,growth.givens) : growth;
            if(graph.components!=null && graph.components!==1) continue;
            const {extraEdges}=graph;
            trials.push({shapeId,growthMines,growth,extraEdges});
          }
          const {ordered,minimum}=topologyTrials(trials,target.multiPercent);
          // 同一批先走较密的图。合法的删边变体与其余实际布局共用下降顺序。
          const densest=ordered[0];
          if(densest) {
            for(const growth of reduceTopology(ns,densest.growth,densest.shapeId,minimum)) {
              ordered.push({...densest,growth,extraEdges:growth.extraEdges});
            }
            ordered.sort((a,b)=>b.extraEdges-a.extraEdges);
          }
          for(const {shapeId,growthMines,growth} of ordered) {
            const [start]=finishGrowth(p,ns,shapeId,growthMines,growth,adaptMines && count>=56);
            if(!start) continue;
            const draw=random(shapeId^0x139e);
            const growable=count>=15 ? growthSafeCells(start) : [];
            for(const board of shapedCompletions(p,ns,start.mines,start,shapeId,4)) {
              if(duplicate(board)) continue;
              constructed++;
              const report=certify(board,k);
              if(report.status==='passed' && report.steps && fits(report)) {
                return {board,report,target,tried:k,passed,constructed,route:growth.route};
              }
              if(!growable.length || !extensionBudget || report.status!=='passed' ||
                report.clues<(closest?.report.clues??0)) continue;
              const optionsFor=current=>growthOptions(ns,growable,current,start.givens.length,draw,minimum);
              let current=board, currentReport=report, sharedGrowth=0, localBudget=6;
              while(extensionBudget && localBudget) {
                const options=optionsFor(current);
                // 两个连续落点可以共同闭合支路。先检查每步的真实拓扑，再认证合成后的整局。
                if(!sharedGrowth) for(const {board,regions} of options.slice(0,4)) {
                  const next=optionsFor(board)[0];
                  if(next && next.regions>regions) options.push({...next,added:2});
                }
                options.sort(compareGrowthOptions);
                let best;
                for(const {board:extended,added} of options) {
                  if(duplicate(extended)) continue;
                  constructed++;
                  extensionBudget--;
                  localBudget--;
                  const steps=sharedGrowth+added;
                  const extension=certify(extended,k,false,undefined,{steps});
                  if(extension.status==='passed' && extension.steps && fits(extension)) {
                    return {board:extended,report:extension,target,tried:k,passed,constructed,route:growth.route};
                  }
                  if(extension.status==='passed' && extension.steps && extension.clues>=currentReport.clues) {
                    best={board:extended,report:extension,steps};
                    break;
                  }
                  if(!extensionBudget || !localBudget) break;
                }
                if(!best) break;
                current=best.board;
                currentReport=best.report;
                sharedGrowth=best.steps;
              }
            }
          }
        }

        // 先建立可采用的候选，再试探更大的拓扑，两档分别按可构造性调整规模。
        const before=constructed;
        const found=placeTopology
          ? tryScale(topologyStart-topologyDownsizing,growTopologyLayout)
          : tryScale(firstPeak-downsizing,growLayout);
        if(found) {yield found;return;}
        if(constructed===before) {
          if(placeTopology) topologyDownsizing=Math.min(topologyStart-6,topologyDownsizing+2);
          else downsizing=Math.min(firstPeak-6,downsizing+2);
        }
        if(placeTopology && p.mines==null && widerTopologyStart>topologyStart) {
          const beforeWider=constructed;
          const wider=tryScale(widerTopologyStart-widerTopologyDownsizing,growTopologyLayout,true);
          if(wider) {yield wider;return;}
          if(constructed===beforeWider) {
            widerTopologyDownsizing=Math.min(widerTopologyStart-topologyStart,widerTopologyDownsizing+2);
          }
        }
        const joined=improveSeamRounds(k);
        if(joined) {yield joined;return;}
        yield progress(k);
        continue;
      } else if(denseDefaultRound || growLarge && (multi>0 || target.average>1)) {
        const sizes=[16,18,20,20,24,24,30,36], count=denseDefaultRound?sizes[random(id^0x94ae)(sizes.length)]:target.peak+1+(k%3)*3;
        const growth=denseDefaultRound && k%3===1 && growLayout(p,ns,count,id);
        const [grown]=growth ? finishGrowth(p,ns,id,mines,growth) : [];
        const proposals=[];
        function addProposal(start) {
          if(!start) return;
          const graph=topologyOf(ns,start.givens);
          if(graph.components!==1) return;
          const triples=[...graph.regions.values()].filter(({owners,cells})=>owners.length===3 && cells.length>=2).length;
          proposals.push({start,graph,triples,extraEdges:graph.extraEdges});
        }
        const start=grown??seedLargeOpening(p,ns,id,count,k%3!==0,k%2===0);
        addProposal(start);
        if(denseDefaultRound && minSide<32 && (!start || countSharedIntersections({ns,opening:start.givens})<2)) {
          addProposal(seedLargeOpening(p,ns,id^0xcf73,count,k%3!==0,true));
        }
        if(denseDefaultRound && minSide<32 && k<=8) {
          let regions=Math.max(0,...proposals.map(({triples})=>triples));
          for(let i=0;i<5 && regions<2;i++) {
            const trial=seedLargeOpening(p,ns,id^Math.imul(i+2,0xbad5eed),count,i===1,true);
            addProposal(trial);
            regions=Math.max(regions,proposals.at(-1)?.triples??0);
          }
        }
        // 中等默认棋盘先采样自然长出了三线索接缝的几何，再在该批内比较真实边数。
        const minimumTriples=denseDefaultRound && minSide<32 ? Math.min(2,Math.max(0,...proposals.map(p=>p.triples))) : 0;
        const {ordered,minimum}=topologyTrials(proposals.filter(p=>p.triples>=minimumTriples),target.multiPercent);
        const densest=ordered[0];
        function* denseTrials() {
          if(!densest) return;
          yield densest;
          if(denseDefaultRound && minSide>=32) return;
          const draw=random(id^0x33dc), remaining=ordered.slice(1);
          if(densest.start.dense) {
            for(const alternative of pruneTopology(ns,densest.start.givens,id,minimum)) remaining.push(alternative);
          }
          remaining.sort((a,b)=>b.extraEdges-a.extraEdges);
          for(const trial of remaining) {
            const start=trial.start??projectDenseOpening(ns,{givens:trial.givens,weights:densest.start.weights},draw);
            if(start) yield {...trial,start};
          }
        }
        const tries=denseTrials(), primary=tries.next().value;
        if(primary?.start.dense && minSide<32) {
          const seams=seamPlacements(ns,primary.start,primary.graph,id);
          for(const seam of seams) {
            const result=evaluateShaped(seam,mines,2);
            if(result?.report.openingMinimum) {yield {...result,route:'connected-transfer'};return;}
            break;
          }
        }
        const result=primary && evaluateShaped(primary.start,mines,denseDefaultRound && minSide>=32?4:6,undefined,minimum);
        if(result?.report.openingMinimum) {yield {...result,route:'connected-transfer'};return;}
        for(let i=0;i<2;i++) {
          const alternative=tries.next().value;
          if(!alternative) break;
          const found=evaluateShaped(alternative.start,mines,alternative.graph?6:2,undefined,minimum);
          if(found?.report.openingMinimum) {yield {...found,route:'connected-transfer'};return;}
        }
        if(denseDefaultRound) {yield progress(k);continue;}
      }
      const maxGrowth=Math.min(area-(p.mines??natural)-1,Math.floor((area-1)/2));
      const cappedGrowth=Math.min(maxGrowth,target.peak);
      const tryIntermediate=target.peak>=10 && (k%3===0 || !originalTarget && k%3===1 || target.peak>maxGrowth);
      const growthSize=tryIntermediate ? Math.max(6,Math.floor(cappedGrowth*[.75,1,.6,.9,.5][(k-1)%5])) : target.peak;
      const grown=[];
      if(target.peak>=6 && growthSize>=6 && growthSize<=maxGrowth) {
        const growthDraw=random(id^0x2678);
        const growMore=compact && tryIntermediate;
        const testedSizes=[growthSize, Math.max(6,Math.ceil(cappedGrowth*.75)), Math.max(6,Math.floor(cappedGrowth/2))];
        const attempts=growMore?24:profile%2 && target.peak>=12 ? 4 : 2;
        const extraAttempts=growthSize>=10?3:0;
        const bySize=new Map();
        for(let attempt=-extraAttempts;attempt<attempts;attempt++) {
          const variant=attempt<2 ? growthSize : testedSizes[Math.floor(attempt/3)%testedSizes.length];
          const startCell=attempt<2?undefined:growthDraw(area);
          const shapeId=id^Math.imul(attempt+1,0x9e3779b9);
          const growth=growLayout(p,ns,variant,shapeId,{start:startCell});
          if(!growth) continue;
          const growthMines=p.mines??(attempt<2 ? (tryIntermediate?mines:natural) :
            Math.round(area*(.30+growthDraw(21)/100)));
          const graph=topologyOf(ns,growth.givens);
          if(graph.components!==1) continue;
          if(!bySize.has(variant)) bySize.set(variant,[]);
          bySize.get(variant).push({growth,growthMines,shapeId,placementSeed:attempt<2?id:shapeId,extraEdges:graph.extraEdges});
        }
        for(const [size,trials] of bySize) {
          const {ordered,minimum}=topologyTrials(trials,target.multiPercent);
          for(const {growth,growthMines,shapeId,placementSeed} of ordered) {
            const [start]=finishGrowth(p,ns,placementSeed,growthMines,growth);
            if(!start) continue;
            const share=size>=10 && !denseDefault && shapedGrowthBudget ? random(shapeId^0x139e) : undefined;
            const result=evaluateShaped(start,growthMines,undefined,share,minimum);
            if(result) {yield result;return;}
            if(growthMines===mines) grown.push(start);
          }
        }
      }
      near??=nearbyClues(ns);
      if(shapedCandidate) {
        const {board,report,start,route,requiredGivens}=shapedCandidate;
        const candidate=refine(p,board,report,start,(a,b)=>Number(fits(b))-Number(fits(a)) || compareClosest(a,b),
          fits,directed,refined=>evaluateRefinement(refined,requiredGivens),1);
        if(fits(candidate.report)) {
          yield {board:candidate.board,report:{...candidate.report,trace:[]},target,tried:k,passed,constructed,route};
          return;
        }
      }
      let starts=[];
      if(compact || directed && k%2===0) starts=compactOverlap(p,ns,near,id,mines,!!directed);
      if(!starts.length && (!compact || k%3===0 || directed)) starts=seedOpening(p,ns,id,mines,target.peak);
      if(compact && !starts.length) starts=seedCompact(p,ns,near,id,mines);
      const bySize=new Map();
      for(const start of [...grown,...starts]) {
        const graph=topologyOf(ns,start.givens);
        if(graph.components!==1) continue;
        const size=start.givens.length;
        if(!bySize.has(size)) bySize.set(size,[]);
        bySize.get(size).push({start,extraEdges:graph.extraEdges});
      }
      const candidates=[...bySize.values()].flatMap(trials=>topologyTrials(trials,target.multiPercent).ordered);
      for(const {start} of candidates) {
        const board=construct(p,id,ns,mines,start,undefined,directed);
        if(!board) continue;
        constructed++;
        if(duplicate(board) || start.givens.some(v=>start.view[v]!==board.clues[v])) continue;
        const report=certify(board,k,true);
        if(report.status==='passed' && report.steps) {
          const candidate=fits(report)?{board,report}:refine(p,board,report,start,compare,fits,directed,evaluateRefinement);
          if(fits(candidate.report)) {
            yield {board:candidate.board,report:{...candidate.report,trace:[]},target,tried:k,passed,constructed,route:start.route??(compact?'compact':'grown-transfer')};
            return;
          }
        }
      }
      yield progress(k);
    }
  }

  return {growClues,difficultyDefaults,generationRanking,generationSchedule,generate,topologyOf,topologyTrials,reduceTopology,sharedSeamTotals};
}

if(typeof module!=='undefined') module.exports=(board,model,inference)=>makeMinesGeneration(board,model,inference,require('./clue-growth'),require('./compact-generation'));
