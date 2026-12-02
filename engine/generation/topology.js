'use strict';

// 共有拓扑：线索覆盖关系的共有图、拓扑变体与按拓扑生长的线索布局。
function makeGenerationTopology(deps) {
  const {candidate,growClues,random}=deps;

  function nearbyClues(ns) {
    return ns.map((row,v)=>[...new Set(row.flatMap(u=>ns[u]))].filter(u=>u!==v));
  }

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

  return {nearbyClues,usesAllClues,beginGrowth,growLayout,overlapGraph,topologyOf,branchedTopology,topologyTrials,pruneTopology,reduceTopology,topologyVariants,growTopologyLayout};
}

if(typeof module!=='undefined') module.exports=makeGenerationTopology;
