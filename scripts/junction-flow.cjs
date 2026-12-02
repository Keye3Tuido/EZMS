'use strict';
// 定理 9～13（docs/junction-theory.md）：区域不超过两个拥有者且线索图为二部图时，
// 不计总雷数的钉死与最少线索数由残量图上的两次可达性搜索给出（minimumClues），
// 计入总雷数时由四个带权最小闭集问题给出（minimumCluesWithTotal）。

// 未开格按拥有者分组。
function regionsOf({ns,clues,unknown,bombs}) {
  const isClue=new Set(clues), regions=new Map(), regionOf=new Map();
  for(const v of unknown) {
    const owners=ns[v].filter(u=>isClue.has(u)).sort((a,b)=>a-b), key=owners.join(',');
    if(!regions.has(key)) regions.set(key,{owners,cells:[],mines:0});
    const region=regions.get(key);
    region.cells.push(v);
    region.mines+=Number(bombs[v]);
    regionOf.set(v,region);
  }
  return {regions:[...regions.values()],regionOf};
}

// 二部结构：每个区域至多两个拥有者，两拥有者区域连成的线索图可二染色。返回各线索的一侧，不满足时返回 null。
function bipartiteSides(clues,regions) {
  const side=new Map(), edges=new Map(clues.map(c=>[c,[]]));
  for(const {owners} of regions) {
    if(owners.length>2) return null;
    if(owners.length===2) {edges.get(owners[0]).push(owners[1]);edges.get(owners[1]).push(owners[0]);}
  }
  for(const start of clues) {
    if(side.has(start)) continue;
    side.set(start,0);
    const queue=[start];
    for(const v of queue) for(const w of edges.get(v)) {
      if(!side.has(w)) {side.set(w,1-side.get(v));queue.push(w);}
      else if(side.get(w)===side.get(v)) return null;
    }
  }
  return side;
}

const OUTSIDE='∞';

// 每个区域是一条边，方向从 0 侧指向 1 侧；只有一个拥有者的区域连向 ∞。
// 残量弧：未满时可沿边加雷（正向弧），非空时可减雷（反向弧）。
function residualGraph(regions,side) {
  const arcs=new Map(), add=(x,y,region)=>{
    if(!arcs.has(x)) arcs.set(x,[]);
    arcs.get(x).push({to:y,region});
  };
  const ends=new Map();
  for(const region of regions) {
    const {owners,cells,mines}=region;
    if(!owners.length) continue;
    let [x,y]=owners.length===2 ? owners : [owners[0],OUTSIDE];
    if(side.get(x)===1) [x,y]=[y,x];
    ends.set(region,[x,y]);
    if(mines<cells.length) add(x,y,region);
    if(mines>0) add(y,x,region);
  }
  return {arcs,ends};
}

function reach(arcs,from,reverse=false) {
  const graph=reverse ? new Map() : arcs;
  if(reverse) for(const [x,list] of arcs) for(const {to} of list) {
    if(!graph.has(to)) graph.set(to,[]);
    graph.get(to).push({to:x});
  }
  const seen=new Set([from]), queue=[from];
  for(const v of queue) for(const {to} of graph.get(v)??[]) if(!seen.has(to)) {seen.add(to);queue.push(to);}
  return seen;
}

// 返回格 v 的结论：未钉死时为 null；钉死时给出取值、最少线索数和全部最小钉死集。
function minimumClues(board,v) {
  const {regions,regionOf}=regionsOf(board), side=bipartiteSides(board.clues,regions);
  if(!side) return {structured:false};
  const region=regionOf.get(v);
  if(!region.owners.length) return {structured:true,pinned:false};
  const {arcs,ends}=residualGraph(regions,side), [x,y]=ends.get(region);
  const mine=region.mines===region.cells.length, safe=region.mines===0;
  // 定理 9：钉死当且仅当翻转方向的弧 s→r 不在任何残量环上，即 r 到不了 s。区域容量大于 1 时取值须在边界。
  if(!mine && !safe) return {structured:true,pinned:false};
  const [s,r]=mine ? [y,x] : [x,y];
  const A=reach(arcs,r), B=reach(arcs,s,true);
  if(A.has(s)) return {structured:true,pinned:false};
  // 定理 10：最小钉死集恰为 A 或 B 中不含 ∞ 的那些。
  const sets=[A,B].filter(set=>!set.has(OUTSIDE)).map(set=>[...set].sort((a,b)=>a-b));
  const minimum=Math.min(...sets.map(set=>set.length));
  return {structured:true,pinned:true,value:Number(mine),minimum,sets:sets.filter(set=>set.length===minimum)};
}

// 定理 12、13：计入总雷数。∞ 拆为 ∞⁺ 与 ∞⁻：1 侧单拥有者区域从 ∞⁺ 指出，0 侧单拥有者区域指入 ∞⁻，
// 外部区域为边 ∞⁺→∞⁻。board.unknown 须包含全部未开格。
const PLUS='∞⁺', MINUS='∞⁻';

function totalGraph(regions,side) {
  const arcs=new Map(), ends=new Map();
  const add=(x,y)=>{
    if(!arcs.has(x)) arcs.set(x,[]);
    arcs.get(x).push(y);
  };
  for(const region of regions) {
    const {owners,cells,mines}=region;
    let ends2;
    if(owners.length===2) ends2=side.get(owners[0])===0 ? owners : [owners[1],owners[0]];
    else if(owners.length===1) ends2=side.get(owners[0])===0 ? [owners[0],MINUS] : [PLUS,owners[0]];
    else ends2=[PLUS,MINUS];
    const [x,y]=ends2;
    ends.set(region,ends2);
    if(mines<cells.length) add(x,y);
    if(mines>0) add(y,x);
  }
  return {arcs,ends};
}

// 最小代价闭集：Z 对残量弧封闭（a∈Z 且 a→b 时 b∈Z），fixedIn ⊆ Z，fixedOut ∩ Z = ∅。
// 节点 v 在 Z 内付 costIn(v)，在 Z 外付 costOut(v)。按 Picard 归约为最小割，无可行 Z 时返回 Infinity。
function closureCost(nodes,arcs,costIn,costOut,fixedIn,fixedOut) {
  const id=new Map(nodes.map((v,i)=>[v,i])), n=nodes.length, S=n, T=n+1, INF=n+2;
  const cap=Array.from({length:n+2},()=>new Array(n+2).fill(0));
  for(const [a,list] of arcs) for(const b of list) cap[id.get(a)][id.get(b)]=INF;
  for(const v of nodes) {
    const i=id.get(v);
    cap[S][i]=fixedIn.includes(v) ? INF : costOut.get(v)??0;
    cap[i][T]=fixedOut.includes(v) ? INF : costIn.get(v)??0;
  }
  let flow=0;
  for(;;) {
    const prev=new Array(n+2).fill(-1), queue=[S];
    prev[S]=S;
    for(let h=0;h<queue.length && prev[T]<0;h++) {
      const a=queue[h];
      for(let b=0;b<n+2;b++) if(prev[b]<0 && cap[a][b]>0) {prev[b]=a;queue.push(b);}
    }
    if(prev[T]<0) return flow;
    let f=Infinity;
    for(let b=T;b!==S;b=prev[b]) f=Math.min(f,cap[prev[b]][b]);
    for(let b=T;b!==S;b=prev[b]) {cap[prev[b]][b]-=f;cap[b][prev[b]]+=f;}
    flow+=f;
    if(flow>=INF) return Infinity;
  }
}

// 定理 13：μ(u) = min( min_{a=b} cost_{a,b}, 1 + min_{a≠b} cost_{a,b} )，a、b 分别表示 ∞⁺、∞⁻ 是否在 Z 中。
function minimumCluesWithTotal(board,v) {
  const {regions,regionOf}=regionsOf(board), side=bipartiteSides(board.clues,regions);
  if(!side) return {structured:false};
  const {arcs,ends}=totalGraph(regions,side), region=regionOf.get(v), [x,y]=ends.get(region);
  const mine=region.mines===region.cells.length, safe=region.mines===0;
  if(!mine && !safe) return {structured:true,pinned:false};
  const [s,r]=mine ? [y,x] : [x,y];
  const seen=new Set([r]), queue=[r];
  for(const a of queue) for(const b of arcs.get(a)??[]) if(!seen.has(b)) {seen.add(b);queue.push(b);}
  if(seen.has(s)) return {structured:true,pinned:false};
  const nodes=[...board.clues,PLUS,MINUS];
  let minimum=Infinity;
  for(const a of [0,1]) for(const b of [0,1]) {
    const costIn=new Map(), costOut=new Map();
    for(const t of board.clues) (side.get(t)===0 ? a : b) ? costOut.set(t,1) : costIn.set(t,1);
    const fixedIn=[r,...(a?[PLUS]:[]),...(b?[MINUS]:[])];
    const fixedOut=[s,...(a?[]:[PLUS]),...(b?[]:[MINUS])];
    minimum=Math.min(minimum,closureCost(nodes,arcs,costIn,costOut,fixedIn,fixedOut)+Number(a!==b));
  }
  return {structured:true,pinned:true,value:Number(mine),minimum};
}

module.exports={regionsOf,bipartiteSides,residualGraph,minimumClues,minimumCluesWithTotal,closureCost,OUTSIDE,PLUS,MINUS};
