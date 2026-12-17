'use strict';

// 分量精确分类：宽边界的线索分成互不共享格的几片（群岛）时，每片单独分类并按内容缓存，
// 回放中未改动的片直接复用。总雷数只在每片的任一可行雷数都能与其余各片及图外格凑满时才不影响该片，
// 此时各片单独分类即为全盘结论；否则返回 undefined，交回整盘计算。
function makeConstraintComponents(deps) {
  const {transferCounts,treeCounts}=deps;
  const cache=new Map();
  const bitsOf=values=>values.reduce((mask,n)=>mask|1n<<BigInt(n),0n);
  function sumset(a,b) {
    let out=0n;
    for(let shift=0n;a;a>>=1n,shift++) if(a&1n) out|=b<<shift;
    return out;
  }

  function pieces(local) {
    const parent=local.map((_,i)=>i), owner=new Map();
    const find=i=>parent[i]===i ? i : (parent[i]=find(parent[i]));
    local.forEach((row,i)=>{for(const v of row.vs) {
      if(owner.has(v)) parent[find(i)]=find(owner.get(v)); else owner.set(v,i);
    }});
    const groups=new Map();
    local.forEach((row,i)=>{const r=find(i);if(!groups.has(r)) groups.set(r,[]);groups.get(r).push(row);});
    return [...groups.values()].map(rows=>({rows,cells:[...new Set(rows.flatMap(row=>row.vs))].sort((a,b)=>a-b)}));
  }

  function solvePiece(visible,{rows,cells},budget) {
    let key='';
    for(const row of rows) key+=row.source+':'+row.rhs+':'+row.vs.join('.')+';';
    const hit=cache.get(key);
    if(hit) return {...hit,nodes:0};
    const context={rows,local:rows,unknown:cells,frontier:new Set(cells)};
    const totals=transferCounts(visible,context,budget,'totals');
    if(totals.status==='budget') return {status:'budget',nodes:totals.nodes??0};
    if(totals.status!=='complete') return {status:'invalid',nodes:totals.nodes??0};
    const classified=cells.length>128 ? treeCounts(visible,context,budget) : transferCounts(visible,context,budget,'cells');
    const nodes=(totals.nodes??0)+classified.nodes;
    if(classified.status!=='complete') return {status:classified.status,nodes};
    const result={status:'complete',counts:bitsOf(totals.values),state:cells.map(v=>classified.state[v])};
    if(cache.size>=4096) cache.delete(cache.keys().next().value);
    cache.set(key,result);
    return {...result,nodes};
  }

  function classifyComponents(visible,context,budget) {
    const {rows,local,unknown}=context;
    const parts=pieces(local.filter(row=>row.vs.length));
    if(parts.length<2) return;
    let nodes=0;
    const solved=[];
    for(const part of parts) {
      const one=solvePiece(visible,part,budget-nodes);
      nodes+=one.nodes;
      if(one.status==='invalid') return {status:'invalid',state:visible.map(v=>v>=0?'open':'unknown'),nodes,depth:0,maxDepth:0};
      if(one.status!=='complete') return;
      solved.push(one);
    }
    const covered=new Set(parts.flatMap(part=>part.cells));
    const loose=unknown.filter(v=>!covered.has(v)), free=(2n<<BigInt(loose.length))-1n;
    const total=rows.find(row=>row.source===-1)?.rhs;
    let looseSafe=true, looseMine=loose.length>0;
    if(total!==undefined) {
      // 前缀与后缀和集：去掉第 i 片后其余各片与图外格可能的雷数。
      const prefix=[1n], suffix=Array(solved.length+1).fill(free);
      for(const one of solved) prefix.push(sumset(prefix.at(-1),one.counts));
      for(let i=solved.length-1;i>=0;i--) suffix[i]=sumset(suffix[i+1],solved[i].counts);
      if(!((suffix[0]>>BigInt(total))&1n)) return {status:'invalid',state:visible.map(v=>v>=0?'open':'unknown'),nodes,depth:0,maxDepth:0};
      for(let i=0;i<solved.length;i++) {
        const rest=sumset(prefix[i],suffix[i+1]);
        for(let k=solved[i].counts, n=0;k;k>>=1n,n++) if(k&1n && (n>total || !((rest>>BigInt(total-n))&1n))) return;
      }
      // 图外格：各片总雷数集合与总雷数决定图外可取的雷数。
      looseSafe=false;looseMine=false;
      for(let k=prefix.at(-1), n=0;k;k>>=1n,n++) if(k&1n) {
        const out=total-n;
        if(out<0 || out>loose.length) continue;
        looseSafe||=out<loose.length;
        looseMine||=out>0;
      }
    }
    const state=visible.map(v=>v>=0?'open':'unknown');
    parts.forEach((part,i)=>part.cells.forEach((v,j)=>{state[v]=solved[i].state[j];}));
    for(const v of loose) state[v]=looseSafe && looseMine ? 'either' : looseSafe ? 'safe' : 'mine';
    return {status:'complete',state,nodes,depth:0,maxDepth:0};
  }

  return {classifyComponents};
}

if(typeof module!=='undefined') module.exports=makeConstraintComponents;
