'use strict';

// 群岛子局面：线索分成互不相交的几片时，取出其中一片，其余各片固定为一组可行布局，
// 只留不受任何线索约束的格吸收总雷数。供最少线索搜索逐岛证明。
function makeInferencePieces(deps) {
  const {transferCounts,clueComponents,isWideFrontier,classifyRows}=deps;

  // 线索分成几片（群岛）时，把推导所在的一片单独取出：其余各片固定为一组可行布局，
  // 只留不受任何线索约束的格吸收总雷数。子局面里每个反例都能补上其余各片的布局，成为全盘反例，
  // 所以子局面上证得的最少线索数对全盘同样成立。不适用时返回 undefined。
  function pieceContext(visible,context,move,budget) {
    if(!transferCounts || !isWideFrontier(context.frontier.size)) return;
    const parts=clueComponents(context.local);
    if(parts.length<2) return;
    const home=parts.find(({rows})=>move.sources.every(s=>s===-1 || rows.some(row=>row.source===s)));
    if(!home) return;
    return pieceOf(visible,context,parts,home,budget);
  }

  function pieceOf(visible,context,parts,home,budget) {
    const total=context.rows.find(row=>row.source===-1);
    const loose=context.unknown.filter(v=>!context.frontier.has(v));
    const local=home.rows, cells=[...home.cells,...loose];
    if(!total) return {...context,local,rows:local,unknown:cells,frontier:new Set(home.cells)};
    const countBits=values=>values.reduce((mask,n)=>mask|1n<<BigInt(n),0n);
    const sumset=(a,b)=>{let out=0n;for(let s=0n;a;a>>=1n,s++) if(a&1n) out|=b<<s;return out;};
    let others=1n;
    for(const part of parts) if(part!==home) {
      const totals=transferCounts(visible,{rows:part.rows,local:part.rows,unknown:part.cells},budget,'totals');
      if(totals.status!=='complete') return;
      others=sumset(others,countBits(totals.values));
    }
    const homeTotals=transferCounts(visible,{rows:local,local,unknown:home.cells},budget,'totals');
    if(homeTotals.status!=='complete') return;
    const inside=sumset(countBits(homeTotals.values),(2n<<BigInt(loose.length))-1n);
    // 任取一个能凑成全盘总雷数的其余各片雷数。
    for(let fixed=0;fixed<=total.rhs;fixed++) {
      if(!((others>>BigInt(fixed))&1n) || !((inside>>BigInt(total.rhs-fixed))&1n)) continue;
      const row={...total,rhs:total.rhs-fixed,vs:cells};
      return {...context,local,rows:[...local,row],unknown:cells,frontier:new Set(home.cells)};
    }
  }

  // 子局面最少线索的缓存键：该片线索、子局面格数与总雷数、目标及片内跳过的格。
  function pieceKey(part,piece,target,skip) {
    const total=piece.rows.find(row=>row.source===-1)?.rhs;
    return part.rows.map(row=>row.source+':'+row.rhs+':'+row.vs.join('.')).sort().join(';')+
      '|'+piece.unknown.length+'|'+total+'|'+target+'|'+[...skip??[]].filter(v=>part.cells.includes(v)).join('.');
  }

  // 若所有三线索子集都没有固定格，则更小子集也没有，已知四线索证明即为局面最小。
  // 包含总雷数行；只使用公开条件，任何未完成分类或预算耗尽均放弃补证。
  function smallSupportMinimum(visible,context,count,budget,skip) {
    const {rows,unknown}=context;
    if(count!==4 || rows.length<4 || rows.length>30 || !classifyRows) return false;
    for(let i=0;i<rows.length;i++) for(let j=i+1;j<rows.length;j++) for(let k=j+1;k<rows.length;k++) {
      if(budget<=0) return false;
      const subset=[rows[i],rows[j],rows[k]], local=subset.filter(row=>row.source!==-1);
      const frontier=new Set(local.flatMap(row=>row.vs));
      const judged=classifyRows(visible,{...context,rows:subset,local,frontier},Math.min(budget,4000),true);
      budget-=Math.max(1,judged.nodes??1);
      if(judged.status!=='complete' || unknown.some(v=>!skip?.has(v) &&
        (judged.state[v]==='safe' || judged.state[v]==='mine'))) return false;
    }
    return budget>=0;
  }

  return {pieceContext,pieceOf,pieceKey,smallSupportMinimum};
}

if(typeof module!=='undefined') module.exports=makeInferencePieces;
