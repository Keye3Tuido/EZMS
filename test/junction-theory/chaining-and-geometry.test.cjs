const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,random,smallBoard,forcedByCells,popcount}=require('./helpers.cjs');

test('定理 30：全幺模一侧固定边界取值时，内部雷数之和的相邻取值之差不超过 max(1,秩−1)；外部区域足够大时区间摘要即可',()=>{
  const {totallyUnimodular}=require('../../scripts/junction-parts.cjs');
  const next=random(127);
  const rank=M=>{
    const m=M.map(r=>r.slice()), cols=m[0]?.length??0;
    let r=0;
    for(let c=0;c<cols && r<m.length;c++) {
      const p=m.findIndex((row,i)=>i>=r && Math.abs(row[c])>1e-9);
      if(p<0) continue;
      [m[r],m[p]]=[m[p],m[r]];
      for(let i=0;i<m.length;i++) if(i!==r && Math.abs(m[i][c])>1e-9) {
        const f=m[i][c]/m[r][c];
        for(let j=0;j<cols;j++) m[i][j]-=f*m[r][j];
      }
      r++;
    }
    return r;
  };
  let sets=0, holes=0, maxGap=0, composedCells=0, needsTotal=0;
  for(let seed=1;(sets<2000 || composedCells<300) && seed<80000;seed++) {
    const board=smallBoard(seed), {ns,clues,unknown,value,bombs,mines}=board, k=clues.length;
    const outside=unknown.filter(v=>!clues.some(c=>ns[c].includes(v))), O=outside.length;
    const groups=new Map();
    for(const v of unknown) {
      const key=clues.map((c,i)=>ns[c].includes(v)?i:-1).filter(i=>i>=0).join(',');
      if(key==='') continue;
      if(!groups.has(key)) groups.set(key,{owners:key.split(',').map(Number),cells:[]});
      groups.get(key).cells.push(v);
    }
    const regions=[...groups.values()], side=clues.map(()=>next(2));
    if(side.every(s=>s===side[0])) continue;
    const shared=regions.map(r=>new Set(r.owners.map(i=>side[i])).size===2);
    const owner=regions.map((r,j)=>shared[j]?-1:side[r.owners[0]]);
    let vectors=[[]];
    for(const r of regions) {
      const grown=[];
      for(const c of vectors) for(let x=0;x<=r.cells.length;x++) grown.push([...c,x]);
      vectors=grown;
    }
    const truth=regions.map(r=>r.cells.filter(v=>bombs[v]).length);
    const info=vectors.map(c=>({c,
      sat:clues.reduce((m,_,i)=>m|(regions.reduce((s,r,j)=>s+(r.owners.includes(i)?c[j]:0),0)===value[i]?1<<i:0),0),
      key:regions.map((_,j)=>shared[j]?c[j]:'').join(','),
      border:c.reduce((s,x,j)=>s+(shared[j]?x:0),0),
      sums:[0,1].map(g=>c.reduce((s,x,j)=>s+(owner[j]===g?x:0),0))}));
    const mask=g=>clues.reduce((m,_,i)=>m|(side[i]===g?1<<i:0),0);
    const gammaOf=(g,X)=>{
      const internal=regions.map((_,j)=>j).filter(j=>owner[j]===g);
      const rows=clues.map((_,i)=>i).filter(i=>X>>i&1);
      if(!internal.length || !rows.length) return 1;
      return Math.max(1,rank(rows.map(i=>internal.map(j=>Number(regions[j].owners.includes(i)))))-1);
    };
    const tuSide=[0,1].map(g=>{
      const rows=clues.map((_,i)=>i).filter(i=>side[i]===g);
      const cols=regions.map((_,j)=>j).filter(j=>regions[j].owners.some(i=>side[i]===g));
      return totallyUnimodular(rows.map(i=>cols.map(j=>Number(regions[j].owners.includes(i)))));
    });
    // 间隔检验：对全幺模一侧，固定边界取值后的内部和集合。
    for(const g of [0,1]) {
      if(!tuSide[g]) continue;
      const all=mask(g);
      for(const X of [all,next(all+1)&all]) {
        const gamma=gammaOf(g,X), bySum=new Map();
        for(const e of info) if((e.sat&X)===X) {
          if(!bySum.has(e.key)) bySum.set(e.key,new Set());
          bySum.get(e.key).add(e.sums[g]);
        }
        for(const set of bySum.values()) {
          const v=[...set].sort((p,q)=>p-q);
          for(let t=1;t<v.length;t++) {
            const d=v[t]-v[t-1];
            assert.ok(d<=gamma,`间隔 ${d} 超过上界 ${gamma}`);
            maxGap=Math.max(maxGap,d);
            holes+=Number(d>1);
          }
          sets++;
        }
      }
    }
    // 推论 30.1：两侧全幺模且 O+1 ≥ max(γa,γb) 时，只用内部和的区间合成。
    if(!tuSide[0] || !tuSide[1]) continue;
    if(O+1<Math.max(gammaOf(0,mask(0)),gammaOf(1,mask(1)))) continue;
    const {fixed}=forcedByCells(board), F=(1<<(k+1))-1;
    const subsets=m=>{const out=[];for(let X=m;;X=(X-1)&m){out.push(X);if(!X) break;}return out;};
    for(const [Q,region] of regions.entries()) {
      const i=unknown.indexOf(region.cells[0]);
      if(!(fixed[F]>>i&1)) continue;
      const a=shared[Q]?0:owner[Q], b=1-a;
      const collect=(X,g,flip)=>{
        const out=new Map();
        for(const e of info) {
          if((e.sat&X)!==X || flip && e.c[Q]===truth[Q]) continue;
          const entry=out.get(e.key);
          if(!entry) out.set(e.key,{border:e.border,lo:e.sums[g],hi:e.sums[g]});
          else {entry.lo=Math.min(entry.lo,e.sums[g]);entry.hi=Math.max(entry.hi,e.sums[g]);}
        }
        return out;
      };
      const sideA=subsets(mask(a)).map(X=>[X,collect(X,a,true)]), sideB=subsets(mask(b)).map(X=>[X,collect(X,b,false)]);
      let composed=Infinity;
      for(const [Xa,PA] of sideA) for(const [Xb,PB] of sideB) {
        const base=popcount(Xa)+popcount(Xb);
        if(base<composed && ![...PA.keys()].some(key=>PB.has(key))) composed=base;
        if(base+1>=composed) continue;
        let flippable=false;
        for(const [key,ea] of PA) {
          const eb=PB.get(key);
          if(!eb) continue;
          const lo=mines-ea.border-O, hi=mines-ea.border;
          if(ea.lo+eb.lo<=hi && ea.hi+eb.hi>=lo) {flippable=true;break;}
        }
        if(!flippable) composed=base+1;
      }
      let mu=Infinity, withoutTotal=Infinity;
      for(let X=1;X<=F;X++) if(fixed[X]>>i&1) {
        mu=Math.min(mu,popcount(X));
        if(!(X>>k&1)) withoutTotal=Math.min(withoutTotal,popcount(X));
      }
      assert.equal(composed,mu);
      composedCells++;
      needsTotal+=Number(withoutTotal>mu);
    }
  }
  assert.ok(sets>=2000 && composedCells>=300 && needsTotal>20,`取值集合 ${sets}，合成 ${composedCells}，需总雷数 ${needsTotal}`);
});


test('定理 30 的间隔在棋盘上可以为 2：区间摘要在外部区域过小时会误判',()=>{
  // 5×5 棋盘，按行优先编号。线索 A2=2、A3=1、A4=1、B4=2、B5=1、C5=2（列用字母、行用数字）。
  const {totallyUnimodular}=require('../../scripts/junction-parts.cjs');
  const w=5, ns=engine.adj(w,5), at=s=>(Number(s.slice(1))-1)*w+'ABCDE'.indexOf(s[0]);
  const clues=['A2','A3','A4','B4','B5','C5'].map(at), value=[2,1,1,2,1,2];
  const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v) && ns[v].some(c=>clues.includes(c)));
  const sums=new Set();
  for(let x=0;x<1<<unknown.length;x++) {
    const mine=v=>x>>unknown.indexOf(v)&1;
    if(clues.every((c,i)=>ns[c].filter(v=>unknown.includes(v)).reduce((s,v)=>s+mine(v),0)===value[i])) sums.add(popcount(x));
  }
  assert.deepEqual([...sums].sort(),[4,6]);
  const groups=new Map();
  for(const v of unknown) {const key=clues.filter(c=>ns[c].includes(v)).join(',');if(!groups.has(key)) groups.set(key,[]);groups.get(key).push(v);}
  const keys=[...groups.keys()];
  assert.equal(totallyUnimodular(clues.map(c=>keys.map(key=>Number(key.split(',').map(Number).includes(c))))),true);
});


test('定理 34：引擎同一轮中证明格 u 的步骤所用线索数不小于 ν(u)=μ_{T∖u}(u)，且 ν(u) ≤ μ(u)',()=>{
  let steps=0, strict=0;
  for(let seed=1;steps<400 && seed<20000;seed++) {
    const board=smallBoard(seed), {ns,bombs,mines,clues,unknown,value}=board;
    const k=clues.length, n=unknown.length, F=(1<<(k+1))-1, full=(1<<n)-1;
    const cover=clues.map(c=>unknown.reduce((m,v,i)=>m|(ns[c].includes(v)?1<<i:0),0));
    const truth=unknown.reduce((m,v,i)=>m|(bombs[v]?1<<i:0),0);
    const sat=new Uint16Array(1<<n);
    for(let x=0;x<1<<n;x++) {
      for(let i=0;i<k;i++) if(popcount(x&cover[i])===value[i]) sat[x]|=1<<i;
      if(popcount(x)===mines) sat[x]|=1<<k;
    }
    // 已知格掩码 K 下的钉死表：按满足的条件集合汇总布局，再做超集变换。
    const table=K=>{
      const and=new Int32Array(F+1).fill(full), or=new Int32Array(F+1);
      for(let x=0;x<1<<n;x++) if((x&K)===(truth&K)) {and[sat[x]]&=x;or[sat[x]]|=x;}
      for(let b=0;b<=k;b++) for(let X=0;X<=F;X++) if(!(X>>b&1)) {and[X]&=and[X|1<<b];or[X]|=or[X|1<<b];}
      return Array.from(and,(a,X)=>~(a^or[X])&full);
    };
    const least=(fixed,i)=>{let m=Infinity;for(let X=1;X<=F;X++) if(fixed[X]>>i&1) m=Math.min(m,popcount(X));return m;};
    const plain=table(0), T=plain[F];
    if(!T) continue;
    const opening=board.clues, visible=ns.map((_,v)=>opening.includes(v)?value[opening.indexOf(v)]:-1);
    const engineBoard={w:4,h:5,ns,bombs,mines,clues:ns.map(row=>row.filter(v=>bombs[v]).length),opening,first:opening[0],seed};
    const report=engine.verify(engineBoard,{w:4,h:5,mines},{certify:true,trace:true,visible});
    for(const step of report.trace) {
      for(const v of [...(step.safe??[]),...(step.mines??[])]) {
        const i=unknown.indexOf(v);
        if(i<0 || !(T>>i&1)) continue;
        const nu=least(table(T&~(1<<i)),i), mu=least(plain,i);
        assert.ok(step.sources.length>=nu,`步骤用 ${step.sources.length} 条，ν=${nu}`);
        assert.ok(nu<=mu);
        strict+=Number(nu<mu);
        steps++;
      }
      if(step.commit) break;
    }
  }
  assert.ok(steps>=400 && strict>0,`检验 ${steps} 格，ν<μ 的 ${strict} 格`);
});


test('定理 39：可实现的区域结构满足邻域容量守恒、拥有者间距不超过 2 与容量上界',()=>{
  let boards=0, regionsChecked=0;
  for(let seed=1;boards<2000;seed++) {
    const w=4+seed%4, h=4+(seed>>2)%3, ns=engine.adj(w,h), draw=random(seed);
    const clues=ns.map((_,v)=>v).filter(()=>draw(100)<35);
    if(clues.length<2) continue;
    boards++;
    const isClue=new Set(clues), groups=new Map();
    for(let v=0;v<ns.length;v++) {
      if(isClue.has(v)) continue;
      const owners=ns[v].filter(t=>isClue.has(t));
      if(!owners.length) continue;
      const key=owners.join(',');
      if(!groups.has(key)) groups.set(key,{owners,size:0});
      groups.get(key).size++;
    }
    const xy=v=>[v%w,Math.floor(v/w)], dist=(a,b)=>{const [ax,ay]=xy(a),[bx,by]=xy(b);return Math.max(Math.abs(ax-bx),Math.abs(ay-by));};
    // (i) 每条线索：邻域格数 = 相邻线索数 + 它拥有的区域容量之和。
    for(const t of clues) {
      const owned=[...groups.values()].filter(r=>r.owners.includes(t)).reduce((s,r)=>s+r.size,0);
      assert.equal(ns[t].length,ns[t].filter(v=>isClue.has(v)).length+owned);
    }
    for(const {owners,size} of groups.values()) {
      // (ii) 拥有者两两距离不超过 2；(iii) 容量不超过共同覆盖格数（只计棋盘内格）。
      for(const a of owners) for(const b of owners) assert.ok(dist(a,b)<=2);
      const common=ns.map((_,v)=>v).filter(v=>!owners.includes(v) && owners.every(t=>ns[t].includes(v)));
      assert.ok(size<=common.length);
      regionsChecked++;
    }
  }
  assert.ok(regionsChecked>10000);
});


test('定理 35：同轮瓶颈值 b* 由贪心求得，引擎完成一轮时其峰值不小于 b*，且 b* 不小于 max ν',()=>{
  let boards=0, rounds=0, sharper=0;
  for(let seed=1;boards<300 && seed<40000;seed++) {
    const board=smallBoard(seed), {ns,bombs,mines,clues,unknown,value}=board;
    const k=clues.length, n=unknown.length, F=(1<<(k+1))-1, full=(1<<n)-1;
    const cover=clues.map(c=>unknown.reduce((m,v,i)=>m|(ns[c].includes(v)?1<<i:0),0));
    const truth=unknown.reduce((m,v,i)=>m|(bombs[v]?1<<i:0),0);
    const sat=new Uint16Array(1<<n);
    for(let x=0;x<1<<n;x++) {
      for(let i=0;i<k;i++) if(popcount(x&cover[i])===value[i]) sat[x]|=1<<i;
      if(popcount(x)===mines) sat[x]|=1<<k;
    }
    const cache=new Map();
    const table=K=>{
      if(cache.has(K)) return cache.get(K);
      const and=new Int32Array(F+1).fill(full), or=new Int32Array(F+1);
      for(let x=0;x<1<<n;x++) if((x&K)===(truth&K)) {and[sat[x]]&=x;or[sat[x]]|=x;}
      for(let b=0;b<=k;b++) for(let X=0;X<=F;X++) if(!(X>>b&1)) {and[X]&=and[X|1<<b];or[X]|=or[X|1<<b];}
      const t=Array.from(and,(a,X)=>~(a^or[X])&full);
      cache.set(K,t);
      return t;
    };
    const mu=(K,i)=>{const t=table(K);let m=Infinity;for(let X=1;X<=F;X++) if(t[X]>>i&1) m=Math.min(m,popcount(X));return m;};
    const T=table(0)[F], cells=[...Array(n).keys()].filter(i=>T>>i&1);
    if(cells.length<2 || cells.length>9) continue;
    boards++;
    const memo=new Map();
    const bottleneck=K=>{
      if((K&T)===T) return 0;
      if(memo.has(K)) return memo.get(K);
      let best=Infinity;
      for(const i of cells) if(!(K>>i&1)) best=Math.min(best,Math.max(mu(K,i),bottleneck(K|1<<i)));
      memo.set(K,best);
      return best;
    };
    const bstar=bottleneck(0);
    let K=0, greedy=0;
    while((K&T)!==T) {
      let pick=-1, least=Infinity;
      for(const i of cells) if(!(K>>i&1)) {const m=mu(K,i);if(m<least) {least=m;pick=i;}}
      greedy=Math.max(greedy,least);
      K|=1<<pick;
    }
    assert.equal(greedy,bstar);
    const maxNu=Math.max(...cells.map(i=>mu(T&~(1<<i),i)));
    assert.ok(maxNu<=bstar);
    sharper+=Number(maxNu<bstar);
    const visible=ns.map((_,v)=>clues.includes(v)?value[clues.indexOf(v)]:-1);
    const engineBoard={w:4,h:5,ns,bombs,mines,clues:ns.map(r=>r.filter(v=>bombs[v]).length),opening:clues,first:clues[0],seed};
    const report=engine.verify(engineBoard,{w:4,h:5,mines},{certify:true,trace:true,visible});
    let peak=0, committed=false;
    for(const step of report.trace) {peak=Math.max(peak,step.sources.length);if(step.commit) {committed=true;break;}}
    if(!committed) continue;
    assert.ok(peak>=bstar,`引擎峰值 ${peak} 小于 b* ${bstar}`);
    rounds++;
  }
  assert.ok(boards>=300 && rounds>250 && sharper>20,`局面 ${boards}，完成的轮 ${rounds}，b*>max ν 的 ${sharper}`);
});


test('定理 40、41：按共有图逐条放置找到的放置恰为全部实现给定区域结构的放置',()=>{
  const {induced,placements}=require('../../scripts/junction-place.cjs');
  const w=4, h=4, next=random(131);
  let structures=0, total=0;
  while(structures<40) {
    const k=3+next(2), cells=[...Array(w*h).keys()].sort(()=>next(3)-1).slice(0,k);
    const map=induced(w,h,cells);
    const regions=[...map].map(([key,size])=>({owners:key.split(',').map(Number),size}));
    // 只取共有图连通的结构。
    const seen=new Set([0]), queue=[0];
    for(const a of queue) for(const {owners} of regions) if(owners.includes(a)) for(const b of owners) if(!seen.has(b)) {seen.add(b);queue.push(b);}
    if(seen.size!==k) continue;
    structures++;
    const key=position=>position.join(',');
    const found=new Set(placements(w,h,{k,regions}).map(key));
    // 穷举全部单射并比较。
    const brute=new Set();
    (function visit(position) {
      if(position.length===k) {
        const got=induced(w,h,position);
        if(got.size===map.size && [...map].every(([r,size])=>got.get(r)===size)) brute.add(key(position));
        return;
      }
      for(let v=0;v<w*h;v++) if(!position.includes(v)) visit([...position,v]);
    })([]);
    assert.ok(brute.has(key(cells)));
    assert.deepEqual([...found].sort(),[...brute].sort());
    total+=brute.size;
  }
  assert.ok(total>=40);
});


test('定理 36、37：阈值闭包与顺序无关并给出 b*；只用线索时，其他连通分量的已知格不改变 μ_{K,C}',()=>{
  const next=random(137);
  let boards=0, closures=0, local=0, coupled=0;
  for(let seed=1;boards<300 && seed<40000;seed++) {
    const board=smallBoard(seed), {ns,bombs,mines,clues,unknown,value}=board;
    const k=clues.length, n=unknown.length, full=(1<<n)-1;
    const cover=clues.map(c=>unknown.reduce((m,v,i)=>m|(ns[c].includes(v)?1<<i:0),0));
    const truth=unknown.reduce((m,v,i)=>m|(bombs[v]?1<<i:0),0);
    const sat=new Uint16Array(1<<n);
    for(let x=0;x<1<<n;x++) {
      for(let i=0;i<k;i++) if(popcount(x&cover[i])===value[i]) sat[x]|=1<<i;
      if(popcount(x)===mines) sat[x]|=1<<k;
    }
    // withTotal=false 时只用线索（定理 37 的 μ_{K,C}）。
    const caches=[new Map(),new Map()];
    const table=(K,withTotal)=>{
      const F=withTotal?(1<<(k+1))-1:(1<<k)-1, cache=caches[Number(withTotal)];
      if(cache.has(K)) return cache.get(K);
      const and=new Int32Array(F+1).fill(full), or=new Int32Array(F+1);
      for(let x=0;x<1<<n;x++) if((x&K)===(truth&K)) {const s=sat[x]&F;and[s]&=x;or[s]|=x;}
      for(let b=0;(1<<b)<=F;b++) for(let X=0;X<=F;X++) if(!(X>>b&1)) {and[X]&=and[X|1<<b];or[X]|=or[X|1<<b];}
      const t=Array.from(and,(a,X)=>~(a^or[X])&full);
      cache.set(K,t);
      return t;
    };
    const mu=(K,i,withTotal=true)=>{const t=table(K,withTotal);let m=Infinity;for(let X=1;X<t.length;X++) if(t[X]>>i&1) m=Math.min(m,popcount(X));return m;};
    const T=table(0,true)[(1<<(k+1))-1], cells=[...Array(n).keys()].filter(i=>T>>i&1);
    if(cells.length<2 || cells.length>9) continue;
    boards++;
    // 定理 36：精确 b* 与阈值闭包。
    const memo=new Map();
    const bottleneck=K=>{
      if((K&T)===T) return 0;
      if(memo.has(K)) return memo.get(K);
      let best=Infinity;
      for(const i of cells) if(!(K>>i&1)) best=Math.min(best,Math.max(mu(K,i),bottleneck(K|1<<i)));
      memo.set(K,best);
      return best;
    };
    const bstar=bottleneck(0);
    const closure=(b,order)=>{
      let K=0, grew=true;
      while(grew) {grew=false;for(const i of order) if(!(K>>i&1) && mu(K,i)<=b) {K|=1<<i;grew=true;}}
      return K;
    };
    for(let b=1;b<=bstar+1;b++) {
      const first=closure(b,cells), second=closure(b,cells.slice().sort(()=>next(3)-1));
      assert.equal(first,second);
      assert.equal((first&T)===T,b>=bstar);
      closures++;
    }
    // 定理 37：线索—未开格图的连通分量。
    const component=new Array(n).fill(-1);
    let label=0;
    for(let s=0;s<n;s++) {
      if(component[s]>=0 || !clues.some(c=>ns[c].includes(unknown[s]))) continue;
      const queue=[s];component[s]=label;
      for(const i of queue) for(const [j,c] of clues.entries()) if(cover[j]>>i&1)
        for(let q=0;q<n;q++) if(cover[j]>>q&1 && component[q]<0) {component[q]=label;queue.push(q);}
      label++;
    }
    const pinnedC=table(0,false)[(1<<k)-1];
    // 已知格 u 可取任一有线索相邻的格，v 取另一分量中被线索钉死的格。
    const linked=[...Array(n).keys()].filter(i=>component[i]>=0);
    for(let trial=0;trial<40;trial++) {
      const u=linked[next(linked.length)], v=cells[next(cells.length)];
      if(u===v || component[u]<0 || component[u]===component[v] || !(pinnedC>>v&1)) continue;
      const K=linked.filter(i=>i!==u && i!==v && next(2)).reduce((m,i)=>m|1<<i,0);
      assert.equal(mu(K|1<<u,v,false),mu(K,v,false));
      local++;
      coupled+=Number(mu(K|1<<u,v,true)!==mu(K,v,true));
    }
  }
  assert.ok(boards>=300 && closures>500 && local>100,`局面 ${boards}，闭包 ${closures}，分量检验 ${local}`);
});


test('定理 43：线索离棋盘边至少 2 格的放置在平移下一一对应，相对放置只需计算一次',()=>{
  const {induced,placements}=require('../../scripts/junction-place.cjs');
  const w=10, h=10, next=random(139);
  const interior=position=>position.every(v=>v%w>=2 && v%w<=w-3 && Math.floor(v/w)>=2 && Math.floor(v/w)<=h-3);
  let structures=0, compared=0;
  while(structures<40) {
    const k=3+next(3), cells=[];
    // 在中央 4×4 内取线索，保证原放置远离棋盘边。
    while(cells.length<k) {const v=(3+next(4))+(3+next(4))*w;if(!cells.includes(v)) cells.push(v);}
    const map=induced(w,h,cells), regions=[...map].map(([key,size])=>({owners:key.split(',').map(Number),size}));
    const seen=new Set([0]), queue=[0];
    for(const a of queue) for(const {owners} of regions) if(owners.includes(a)) for(const b of owners) if(!seen.has(b)) {seen.add(b);queue.push(b);}
    if(seen.size!==k) continue;
    structures++;
    const dx=next(3)-1, dy=next(3)-1, shift=dx+dy*w;
    const at=root=>new Set(placements(w,h,{k,regions},{root}).filter(interior).map(p=>p.join(',')));
    const base=at(cells[0]), moved=at(cells[0]+shift);
    const translate=key=>key.split(',').map(v=>Number(v)+shift);
    const expected=new Set([...base].map(translate).filter(interior).map(p=>p.join(',')));
    const back=new Set([...moved].map(key=>key.split(',').map(v=>Number(v)-shift)).filter(interior).map(p=>p.join(',')));
    assert.deepEqual([...expected].filter(key=>!moved.has(key)),[]);
    assert.deepEqual([...back].filter(key=>!base.has(key)),[]);
    assert.ok(base.has(cells.join(',')));
    compared+=base.size;
  }
  assert.ok(compared>=40);
});
