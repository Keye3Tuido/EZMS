'use strict';

function makeCompactCancellation({range,random},{constraints},{elementary,verify}) {
  const tolerance=1e-8;

  // 每个待相消的格子贡献一行，右端为总雷数线索的相反系数。
  function cancellationWeights(neighborhoods) {
    const size=neighborhoods.length;
    const rows=neighborhoods.map(row=>[...row,-1]);
    for(let i=0;i<size;i++) {
      let pivot=i;
      for(let j=i+1;j<size;j++) if(Math.abs(rows[j][i])>Math.abs(rows[pivot][i])) pivot=j;
      const coefficient=rows[pivot][i];
      if(Math.abs(coefficient)<tolerance) return;
      [rows[i],rows[pivot]]=[rows[pivot],rows[i]];
      for(let k=i;k<=size;k++) rows[i][k]/=coefficient;
      for(let j=0;j<size;j++) if(j!==i) {
        const factor=rows[j][i];
        if(Math.abs(factor)>tolerance) for(let k=i;k<=size;k++) rows[j][k]-=factor*rows[i][k];
      }
    }
    return rows.map(row=>row[size]);
  }

  return function compactCancellation(p,ns,seed,growWithin,near,topologyVariants) {
    const cells=range(ns.length), draw=random(seed), marks=new Set();
    function sample(values,size,draw) {
      const pool=values.slice();
      for(let i=0;i<size;i++) {
        const j=i+draw(pool.length-i);
        [pool[i],pool[j]]=[pool[j],pool[i]];
      }
      return pool.slice(0,size);
    }
    return function* samplePosition() {
      const size=8+draw(3), givens=growWithin(near,cells,size,draw,{ns,width:p.w});
      if(!givens) return;
      let original=true;
      for(const variant of topologyVariants(givens,seed^givens[0]^givens.at(-1))) {
        const placementDraw=original ? draw : random(seed^Math.imul(variant.givens.at(-1),0x9e3779b9));
        original=false;
        yield* fit(variant.givens,size,placementDraw);
      }
    };
    function* fit(givens,size,draw) {
      const opened=new Set(givens);
      const covered=cells.filter(v=>!opened.has(v));
      if(givens.some(v=>ns[v].filter(u=>!opened.has(u)).length<2)) return;
      const rows=covered.map(u=>givens.map(v=>Number(ns[u].includes(v))));
      const neighborhoods=[...new Map(rows.map(row=>[row.join(''),row])).values()].filter(row=>row.some(Boolean));
      if(neighborhoods.length<size) return;
      for(let attempt=0;attempt<6;attempt++) {
        const weights=cancellationWeights(sample(neighborhoods,size,draw));
        if(!weights || weights.filter(x=>Math.abs(x)>tolerance).length<7 || weights.some(x=>Math.abs(x)>4)) continue;
        const coefficients=rows.map(row=>1+row.reduce((sum,x,i)=>sum+x*weights[i],0));
        const free=covered.filter((_,i)=>Math.abs(coefficients[i])<tolerance);
        if(free.length<7 || free.length===covered.length) continue;
        for(let trial=0;trial<30;trial++) {
          const sign=draw(2)?1:-1, bombs=cells.map(()=>false);
          for(const [i,v] of covered.entries()) if(Math.abs(coefficients[i])>=tolerance) bombs[v]=sign*coefficients[i]<0;
          for(const v of free) bombs[v]=Boolean(draw(2));
          const mines=bombs.filter(Boolean).length;
          if(!mines || mines===covered.length || p.mines!=null && mines!==p.mines) continue;
          const clues=ns.map(row=>row.filter(v=>bombs[v]).length);
          if(givens.some(v=>!clues[v])) continue;
          const visible=clues.map((clue,v)=>opened.has(v)?clue:-1);
          const context=constraints({mines},visible,marks,ns);
          if(elementary(context.rows,()=>true)) continue;
          const board={w:p.w,h:p.h,ns,mines,seed,first:givens[0],opening:givens,bombs,clues};
          // 廉价回放仅筛选值得认证的棋局，实际难度仍以完整认证为准。
          const preview=verify(board,p,{useTotal:true});
          if(preview.status==='passed' && preview.clues>=7) yield board;
        }
      }
    }
  };
}

if(typeof module!=='undefined') module.exports=makeCompactCancellation;
