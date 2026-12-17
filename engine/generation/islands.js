'use strict';

// 群岛补全（docs/difficulty-model.md）：短边 16～30 的棋盘以原开局作首岛，再铺满小线索岛。小岛 6～9 条线索，
// 只在离已有数字至少 4 格的格上逐点生长，开局由 finishGrowth 单独认证；岛的线索邻域互不相交，
// 推理只有解开一个岛之后才经缝隙传到别的岛。缝隙按 10% 密度布雷，以少量稀疏问号连接；最终整盘认证通过才交出。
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
      // free 是布雷前的原始缝隙；岛内 givens/frontier 不参与问号选择或补开。
      const gap=new Set(free), opened=new Set(givens), hidden=new Set();
      const board={w,h,ns,mines:bombs.filter(Boolean).length,seed,bombs,clues,opening:givens,first:givens[0],islands,hidden};
      const replay=()=>verify(board,{...p,mines:board.mines},{certify:true,points:true,measureDifficulty:false});
      const initial=replay();
      // 未完成最少线索认证不代表需猜；不据此补开或改变认证规则。
      if(initial.status!=='passed' && initial.status!=='stuck') continue;
      const candidates=free.filter(v=>!bombs[v] && clues[v]>0);
      const choose=random(seed^0x6a09e667^attempt);
      for(let i=candidates.length-1;i>0;i--) {
        const j=choose(i+1);
        [candidates[i],candidates[j]]=[candidates[j],candidates[i]];
      }
      // 卡点常落在岛内 frontier：连接站点取卡点本身及紧邻它的原始缝隙。
      const connections=point=>[...new Set((point?.cells??[]).flatMap(v=>[v,...ns[v]]))];
      const blocked=new Set(initial.status==='stuck' ? connections(initial.point) : []);
      const ordered=[...candidates.filter(v=>blocked.has(v)),...candidates.filter(v=>!blocked.has(v))];
      const limit=Math.min(4,Math.ceil(free.length/64));
      for(const v of ordered) {
        if(hidden.size>=limit) break;
        // 问号仅作局部站点，彼此至少相隔 3 格（切比雪夫距离），不把零区批量挖空。
        if(opened.has(v) || [...hidden].some(u=>Math.max(Math.abs(u%w-v%w),Math.abs(Math.floor(u/w)-Math.floor(v/w)))<3)) continue;
        hidden.add(v);
        opened.add(v);
        givens.push(v);
      }
      // 安全信息仍不足时，仅补公开的缝隙数字。包括最后一轮变更在内，每次都须重新认证。
      for(let round=0;round<=openRounds;round++) {
        const report=replay();
        if(report.status==='passed') {yield board;break;}
        if(report.status!=='stuck' || !report.point || round===openRounds) break;
        const cells=connections(report.point).filter(v=>gap.has(v) && !bombs[v] && !opened.has(v));
        if(!cells.length) break;
        for(const v of cells.slice(0,openPerRound)) {
          opened.add(v);
          givens.push(v);
        }
      }
    }
  }

  // 问号缝只声明安全，不公开邻域数字。两侧数字的邻域因此与局部棋盘边界等价，
  // 但局部总雷数不是全盘事实：每个单元必须在不使用总雷数时也能完整推出。
  function* tiledCompletions(p,seed) {
    if(Math.min(p.w,p.h)<=30 || p.mines!=null || (p.minPeakClues??5)>9 || p.level && p.level!=='normal') return;
    const partition=size=>{
      const count=Math.max(2,Math.round((size+1)/9)), inner=size-count+1;
      return Array.from({length:count},(_,i)=>Math.floor(inner/count)+Number(i<inner%count));
    };
    const widths=partition(p.w), heights=partition(p.h), cache=new Map(), r=random(seed^0x71ed);
    const interior=widths.reduce((a,b)=>a+b,0)*heights.reduce((a,b)=>a+b,0);
    const mineLimit=Math.floor(p.w*p.h*.31);
    const independent=board=>{
      const view=deps.opening(board), marks=new Set();
      while(view.some((v,i)=>v<0 && !board.bombs[i])) {
        const context=deps.constraints({w:board.w,h:board.h},view,marks,board.ns);
        const judged=deps.classifyRows(view,context,120000,true);
        if(judged.status!=='complete') return false;
        const safe=context.unknown.filter(v=>judged.state[v]==='safe');
        if(!safe.length) return false;
        for(const v of context.unknown) if(judged.state[v]==='mine') marks.add(v);
        for(const v of safe) deps.reveal(board,view,v,marks);
      }
      return true;
    };
    const ns=deps.adj(p.w,p.h), bombs=Array(ns.length).fill(false), opening=[], hidden=new Set(), regions=[];
    const covered=new Set();
    let y=0;
    for(const h of heights) {
      let x=0;
      for(const w of widths) {
        const key=w+'x'+h;
        if(!cache.has(key)) {
          const pool=[];
          for(let trial=0;trial<16;trial++) {
            const run=deps.generate({w,h,level:'normal'},r(4294967296));
            for(let round=0;round<48;round++) {
              const next=run.next();
              if(next.done) break;
              if(next.value.board) {
                const part=next.value.board;
                if(independent(part)) {
                  const measured=verify(part,{w,h},{certify:true,useTotal:false});
                  if(measured.status==='passed' && part.mines<=Math.floor(mineLimit*w*h/interior)) {
                    const edgeZeros=part.clues.reduce((sum,c,v)=>sum+Number(!part.bombs[v] && c===0 &&
                      (v%w===0 || v%w===w-1 || v<w || v>=w*(h-1))),0);
                    pool.push({part,measured,edgeZeros});
                  }
                }
                break;
              }
            }
            run.return();
          }
          if(!pool.length) return;
          pool.sort((a,b)=>a.edgeZeros-b.edgeZeros || b.measured.advancedDensity-a.measured.advancedDensity || b.measured.averageClues-a.measured.averageClues);
          cache.set(key,pool.slice(0,2).map(entry=>entry.part));
        }
        const pool=cache.get(key), part=pool[r(pool.length)];
        const map=v=>(y+Math.floor(v/w))*p.w+x+v%w;
        regions.push({x,y,w,h});
        for(let v=0;v<w*h;v++) {const at=map(v);covered.add(at);bombs[at]=part.bombs[v];}
        for(const v of part.opening) opening.push(map(v));
        x+=w+1;
      }
      y+=h+1;
    }
    for(let v=0;v<ns.length;v++) if(!covered.has(v)) {hidden.add(v);opening.push(v);}
    const clues=ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0));
    yield {w:p.w,h:p.h,ns,mines:bombs.filter(Boolean).length,seed,bombs,clues,opening,first:opening[0],
      hidden,islands:widths.length*heights.length,regions,route:'question-seams'};
  }

  return {islandCompletions,tiledCompletions};

}

if(typeof module!=='undefined') module.exports=makeGenerationIslands;
