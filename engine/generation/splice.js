'use strict';

// 按推理层次定向构造（docs/difficulty-model.md §8，junction-theory.md 规则 1、3、5，定理 2、15、22）：
// 从摆法表取非全幺模的零件，互不相交地放到棋盘上，每个零件按一组封闭取值布雷。封闭取值下零件内被钉死的
// 区域都须用到全部 k 条线索；再要求这些区域在零件内的最低推理层次都等于目标层次，使本轮最难一步落在该层。
function makeGenerationSplice(deps) {
  const {random,junctionTable=[],coreLibrary,certificateLayer}=deps;
  const ring=[[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
  const symmetries=[[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0],[-1,0,0,1],[1,0,0,-1],[0,1,1,0],[0,-1,-1,0]];
  const cache=new Map();
  // 按目标层次预筛零件：取摆法表中含该层次封闭区域的 3～6 集合摆法。
  const candidates=layer=>junctionTable.filter(m=>m.k>=3 && m.k<=8 && m.parts.sealed>0 &&
    (layer===2 ? m.parts.integer>0 : m.parts.weighted>0));

  // 被钉死区域 j 在零件内的最低层次（定理 22），其余被钉死区域视为已知格（定理 34 的 ν）：
  // 同一轮里无论先证哪些格，证 j 的那一步都不低于这个层次。按封闭取值的区域雷数查证书。
  function regionLayer(owners,regions,values,j,counts,pinned) {
    const ids=regions.map((r,q)=>r.points.map((_,i)=>q*16+i));
    const known=new Set(pinned.filter(q=>q!==j));
    const rows=owners.map((_,t)=>({source:t,
      rhs:values[t]-regions.reduce((s,r,q)=>s+(known.has(q) && r.mask>>t&1?counts[q]:0),0),
      vs:regions.flatMap((r,q)=>r.mask>>t&1 && !known.has(q)?ids[q]:[])})).filter(row=>row.vs.length);
    const mine=v=>Number(v%16<counts[Math.floor(v/16)]);
    return certificateLayer(rows,ids[j][0],Number(counts[j]>0),mine)??2;
  }

  // 零件的区域与全部有封闭区域的取值，每组取值附上本轮瓶颈层次的下界。
  function catalog(module) {
    if(cache.has(module)) return cache.get(module);
    const {owners}=module, k=owners.length, cells=new Map();
    for(const [i,[x,y]] of owners.entries()) for(const [dx,dy] of ring) {
      const key=`${x+dx},${y+dy}`;
      if(owners.some(([a,b])=>a===x+dx && b===y+dy)) continue;
      cells.set(key,(cells.get(key)??0)|1<<i);
    }
    const byMask=new Map();
    for(const [key,mask] of cells) {
      if(!byMask.has(mask)) byMask.set(mask,[]);
      byMask.get(mask).push(key.split(',').map(Number));
    }
    const regions=[...byMask].map(([mask,points])=>({mask,points}));
    const sizes=regions.map(r=>r.points.length);
    // 按线索取值（以及去掉一条线索后的取值）分组记录每个区域的雷数范围。
    const groups=[new Map(),...owners.map(()=>new Map())], count=new Array(regions.length).fill(0);
    const record=(map,key)=>{
      let e=map.get(key);
      if(!e) map.set(key,e={low:count.slice(),high:count.slice(),sample:count.slice()});
      else count.forEach((c,j)=>{if(c<e.low[j]) e.low[j]=c; if(c>e.high[j]) e.high[j]=c;});
    };
    (function visit(j) {
      if(j===regions.length) {
        const values=owners.map((_,t)=>regions.reduce((s,r,q)=>s+(r.mask>>t&1?count[q]:0),0));
        record(groups[0],values.join(','));
        for(let t=0;t<k;t++) record(groups[t+1],values.map((v,q)=>q===t?'*':v).join(','));
        return;
      }
      for(let c=0;c<=sizes[j];c++) {count[j]=c;visit(j+1);}
    })(0);
    const sealed=[];
    for(const [key,{low,high,sample}] of groups[0]) {
      const values=key.split(',').map(Number);
      if(values.some(v=>!v)) continue;
      const pinned=regions.map((_,j)=>j).filter(j=>low[j]===high[j] && (low[j]===0 || low[j]===sizes[j]));
      // 封闭区域：去掉任一条线索都不再钉死，零件内没有少于 k 条线索的推导（定理 15）。
      const closed=pinned.filter(j=>values.every((_,t)=>{
        const e=groups[t+1].get(values.map((v,q)=>q===t?'*':v).join(','));
        return e.low[j]!==low[j] || e.high[j]!==low[j];
      }));
      if(!closed.length) continue;
      // 本组取值的层次：被钉死区域在其余区域已知时层次的最大值，是本轮瓶颈层次的下界。
      const layer=Math.max(...pinned.map(j=>regionLayer(owners,regions,values,j,sample,pinned)));
      sealed.push({sample,layer});
    }
    const entry={owners,regions,sealed};
    cache.set(module,entry);
    return entry;
  }

  // 返回 {map,givens,parts}：map 中零件线索为 0，零件区域按目标层次的封闭取值布雷，其余格为 -1。
  // 零件之间不共有任何格，零件内的局部见证只改动私有格（定理 15）。
  // 线索总数上限随面积增长（面积的 1/5，至多 30 条），零件数取上限能容纳的个数，尽量多放：
  // 实测 12×12 上限 30 条时平均 3.4 个整数推导步，20×20 超过 30 条后首步最少线索证明开始超出预算。
  function spliceParts(p,ns,seed,{layer=2,maxClues=Math.min(30,Math.floor(p.w*p.h/5)),maxParts=Math.max(1,Math.floor(maxClues/4)),
    tries=3*p.w*p.h}={}) {
    const modules=candidates(layer).map(m=>({module:m,part:catalog(m)}))
      .map(({module,part})=>({module,part,values:part.sealed.filter(s=>s.layer===layer)})).filter(m=>m.values.length);
    if(!modules.length) return;
    const {w,h}=p, r=random(seed^0x5ec1ed), map=new Int8Array(w*h).fill(-1), used=new Uint8Array(w*h);
    const givens=[], parts=[];
    const count=maxParts;
    for(let attempt=0;attempt<tries && parts.length<count;attempt++) {
      const {module,part,values}=modules[r(modules.length)];
      if(givens.length+part.owners.length>maxClues) continue;
      const [a,b,c,d]=symmetries[r(8)], at=([x,y])=>[a*x+b*y,c*x+d*y];
      const pts=[...part.owners,...part.regions.flatMap(({points})=>points)].map(at);
      const mx=Math.min(...pts.map(q=>q[0])), my=Math.min(...pts.map(q=>q[1]));
      const span=Math.max(...pts.map(q=>q[0]))-mx, height=Math.max(...pts.map(q=>q[1]))-my;
      if(span>=w || height>=h) continue;
      const ox=r(w-span), oy=r(h-height);
      const cell=pt=>{const [x0,y0]=at(pt);return (y0-my+oy)*w+x0-mx+ox;};
      const clueCells=part.owners.map(cell), regionCells=part.regions.map(({points})=>points.map(cell));
      const all=[...clueCells,...regionCells.flat()];
      if(all.some(v=>used[v])) continue;
      const {sample}=values[r(values.length)];
      for(const v of all) used[v]=1;
      for(const v of clueCells) map[v]=0;
      // 定理 2：区域雷数决定推理结论，区域内雷位均匀随机。
      regionCells.forEach((cells,j)=>{
        const order=cells.slice();
        for(let i=0;i<order.length;i++) {
          const q=i+r(order.length-i);
          [order[i],order[q]]=[order[q],order[i]];
          map[order[i]]=Number(i<sample[j]);
        }
      });
      givens.push(...clueCells);
      parts.push(module.owners);
    }
    if(!parts.length) return;
    return {map,givens,parts};
  }

  // 权解档的零件：核心库（engine/cores）中 weighted 层次的最小核心（docs/difficulty-model.md §8）。
  const weightedTemplates=coreLibrary?.templates('weighted')??[];

  // 互不相交地放置权解零件，随机对称与位置；线索总数上限同整数推导零件。
  function weightedParts(p,ns,seed,{maxClues=Math.min(30,Math.floor(p.w*p.h/5)),tries=3*p.w*p.h}={}) {
    if(!weightedTemplates.length) return;
    const {w,h}=p, r=random(seed^0x3e19b7), map=new Int8Array(w*h).fill(-1), used=new Uint8Array(w*h);
    const givens=[], parts=[];
    for(let attempt=0;attempt<tries;attempt++) {
      const template=weightedTemplates[r(weightedTemplates.length)];
      const clues=template.filter(([,,c])=>c==='0').length;
      if(givens.length+clues>maxClues) continue;
      const [a,b,c,d]=symmetries[r(8)], pts=template.map(([x,y,k])=>[a*x+b*y,c*x+d*y,k]);
      const mx=Math.min(...pts.map(q=>q[0])), my=Math.min(...pts.map(q=>q[1]));
      const span=Math.max(...pts.map(q=>q[0]))-mx, height=Math.max(...pts.map(q=>q[1]))-my;
      if(span>=w || height>=h) continue;
      const ox=r(w-span), oy=r(h-height), cells=pts.map(([x,y,k])=>[(y-my+oy)*w+x-mx+ox,k]);
      // 零件之间留一格间隔，避免一个零件的格成为另一个零件线索的邻格。
      if(cells.some(([v])=>used[v] || ns[v].some(u=>used[u]))) continue;
      for(const [v,k] of cells) {used[v]=1;map[v]=k==='*'?1:0;if(k==='0') givens.push(v);}
      parts.push(template);
    }
    if(!parts.length) return;
    return {map,givens,parts};
  }

  return {spliceParts,weightedParts,catalog,candidates};
}

if(typeof module!=='undefined') module.exports=makeGenerationSplice;
