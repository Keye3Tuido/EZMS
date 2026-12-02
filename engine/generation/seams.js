'use strict';

// 接缝与密排：统计共享区域、求接缝雷数并放置接缝，投影大幅密排开局。
function makeGenerationSeams(deps) {
  const {range,random,transferRows,growDenseClues}=deps;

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

  return {exactSharedRegions,sharedSeamTotals,seamPlacements,seedLargeOpening,projectDenseOpening};
}

if(typeof module!=='undefined') module.exports=makeGenerationSeams;
