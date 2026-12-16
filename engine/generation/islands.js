'use strict';

// 群岛补全（docs/difficulty-model.md）：短边 16～30 的棋盘以原开局作首岛，再铺满小线索岛。小岛 6～9 条线索，
// 只在离已有数字至少 4 格的格上逐点生长，开局由 finishGrowth 单独认证；岛的线索邻域互不相交，
// 推理只有解开一个岛之后才经缝隙传到别的岛。缝隙按 10% 密度布雷，整盘回放仍须猜时把卡住处的安全格加入开局。
function makeGenerationIslands(deps) {
  const {random,growLayout,finishGrowth,verify}=deps;
  const spacing=4, gapDensity=.1, openRounds=16, openPerRound=2;

  function* islandCompletions(p,ns,mines,{map:base,givens:baseGivens},seed,{attempts=2,minSide=16,maxSide=30}={}) {
    const {w,h}=p, n=ns.length;
    // 短边超过 30 时逐岛认证仍太慢，沿用原补全。
    if(Math.min(w,h)<minSide || Math.min(w,h)>maxSide || p.mines!=null) return;
    const r=random(seed^0x15a1d);
    for(let attempt=0;attempt<attempts;attempt++) {
      // 原开局作首岛，保留其交汇结构；其余岛按小规模在首岛外生长。
      const map=Int8Array.from(base), givens=baseGivens.slice();
      const near=new Int16Array(n).fill(99);
      const mark=v=>{
        const x=v%w, y=Math.floor(v/w);
        for(let dy=-spacing;dy<=spacing;dy++) for(let dx=-spacing;dx<=spacing;dx++) {
          const X=x+dx, Y=y+dy;
          if(X<0 || Y<0 || X>=w || Y>=h) continue;
          const u=Y*w+X, d=Math.max(Math.abs(dx),Math.abs(dy));
          if(d<near[u]) near[u]=d;
        }
      };
      for(const v of givens) mark(v);
      let fails=0, islands=1;
      while(fails<6) {
        const candidates=[];
        for(let v=0;v<n;v++) if(map[v]<0 && near[v]>=spacing) candidates.push(v);
        if(!candidates.length) break;
        // 优先贴着已有岛开新岛，缩小缝隙。
        const touching=givens.length ? candidates.filter(v=>near[v]===spacing) : [];
        const pool=touching.length ? touching : candidates, start=pool[r(pool.length)];
        const allowed=new Uint8Array(n);
        for(const v of candidates) allowed[v]=1;
        const grown=growLayout(p,ns,Math.min(candidates.length,6+r(4)),r(4294967296),{start,allowed});
        if(!grown || grown.givens.length<4 || grown.givens.some(v=>!allowed[v])) {fails++;continue;}
        const [island]=finishGrowth(p,ns,r(4294967296),mines,{givens:grown.givens,frontier:grown.frontier,map:grown.map,route:'island'});
        if(!island) {fails++;continue;}
        for(const v of grown.givens) map[v]=0;
        for(const v of grown.frontier.keys()) map[v]=island.map[v];
        givens.push(...grown.givens);
        for(const v of grown.givens) mark(v);
        islands++;
      }
      if(islands<2) continue;
      const free=[];
      for(let v=0;v<n;v++) if(map[v]<0) free.push(v);
      const extra=Math.max(0,Math.min(free.length-1,Math.round(free.length*gapDensity)));
      for(let i=0;i<extra;i++) {
        const j=i+r(free.length-i);
        [free[i],free[j]]=[free[j],free[i]];
      }
      const bombs=Array.from(map,v=>v===1);
      for(let i=0;i<extra;i++) bombs[free[i]]=true;
      const clues=ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0));
      const board={w,h,ns,mines:bombs.filter(Boolean).length,seed,bombs,clues,opening:givens,first:givens[0],islands};
      // 缝隙开格：认证回放卡住时，把卡住处的安全格加入开局后重放。
      for(let round=0;round<openRounds;round++) {
        const report=verify(board,{...p,mines:board.mines},{certify:true,points:true,measureDifficulty:false});
        if(report.status!=='stuck' || !report.point) break;
        const cells=report.point.cells.filter(v=>!bombs[v] && !givens.includes(v));
        if(!cells.length) break;
        givens.push(...cells.slice(0,openPerRound));
      }
      board.first=givens[0];
      yield board;
    }
  }

  return {islandCompletions};
}

if(typeof module!=='undefined') module.exports=makeGenerationIslands;
