const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,enumerateJunctions,incidence,random,smallBoard,forcedByCells,popcount,forcedByClues}=require('./helpers.cjs');

test('定理 21、22：全幺模结构的最少线索数等于证书规划的最优值；一般结构中规划不可行的钉死格需要整数推理',()=>{
  const {totallyUnimodular}=require('../../scripts/junction-parts.cjs');
  const {certificateLP}=require('../../scripts/junction-lp.cjs');
  let unimodular=0, other=0, exact=0, integerOnly=0, gap=0;
  for(let seed=1;unimodular<300 || other<300;seed++) {
    const ns=engine.adj(5,5), draw=random(seed), bombs=ns.map(()=>draw(100)<20+draw(25));
    const clues=ns.map((_,v)=>v).filter(v=>!bombs[v] && draw(100)<45);
    const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v) && ns[v].some(c=>clues.includes(c)));
    if(clues.length<4 || clues.length>9 || unknown.length>14) continue;
    const groups=new Map();
    for(const v of unknown) {
      const key=clues.map((c,i)=>ns[c].includes(v)?i:-1).filter(i=>i>=0).join(',');
      if(!groups.has(key)) groups.set(key,{owners:key.split(',').map(Number),cells:[]});
      groups.get(key).cells.push(v);
    }
    const regions=[...groups.values()], k=clues.length;
    const A=clues.map((_,i)=>regions.map(r=>Number(r.owners.includes(i))));
    const tu=totallyUnimodular(A);
    if(tu ? unimodular>=300 : other>=300) continue;
    if(tu) unimodular++; else other++;
    const value=clues.map(c=>ns[c].filter(v=>bombs[v]).length);
    const fixed=forcedByClues(ns,clues,unknown,value), F=(1<<k)-1;
    const sizes=regions.map(r=>r.cells.length), truth=regions.map(r=>r.cells.filter(v=>bombs[v]).length);
    for(const [j,region] of regions.entries()) {
      const i=unknown.indexOf(region.cells[0]);
      if(!(fixed[F]>>i&1)) continue;
      let mu=Infinity;
      for(let X=1;X<=F;X++) if(fixed[X]>>i&1) mu=Math.min(mu,popcount(X));
      const lp=certificateLP(A,sizes,truth,j);
      if(lp.status==='optimal') {
        // 引理 C 对实数证书成立：规划解的支撑总钉死目标。
        const support=lp.epsilon.reduce((m,e,t)=>m|(Math.abs(e)>1e-7?1<<t:0),0);
        assert.equal(fixed[support]>>i&1,1);
      }
      if(tu) {
        assert.equal(lp.status,'optimal');
        assert.ok(Math.abs(lp.value-mu)<1e-6,`规划值 ${lp.value}，最少线索数 ${mu}`);
        assert.ok(lp.epsilon.every(e=>Math.abs(e)<1e-7 || Math.abs(Math.abs(e)-1)<1e-7));
        exact++;
      } else if(lp.status!=='optimal') integerOnly++;
      else if(Math.abs(lp.value-mu)>1e-6) gap++;
    }
  }
  assert.ok(exact>1000 && integerOnly>0,`全幺模 ${exact}，需整数推理 ${integerOnly}，规划值偏离 ${gap}`);
});


test('定理 21：计入总雷数时，A 全幺模的公开状态中 μ(u) 等于证书规划的最优值',()=>{
  const {totallyUnimodular}=require('../../scripts/junction-parts.cjs');
  const {certificateLP}=require('../../scripts/junction-lp.cjs');
  let boards=0, cells=0, helped=0;
  for(let seed=1;boards<300 && seed<40000;seed++) {
    const board=smallBoard(seed), {ns,clues,unknown,value,bombs,mines}=board, k=clues.length;
    const groups=new Map();
    for(const v of unknown) {
      const key=clues.map((c,i)=>ns[c].includes(v)?i:-1).filter(i=>i>=0).join(',');
      if(!groups.has(key)) groups.set(key,{owners:key===''?[]:key.split(',').map(Number),cells:[]});
      groups.get(key).cells.push(v);
    }
    const regions=[...groups.values()];
    // 总雷数一行覆盖全部区域。
    const A=[...clues.map((_,i)=>regions.map(r=>Number(r.owners.includes(i)))),regions.map(()=>1)];
    if(!totallyUnimodular(A)) continue;
    boards++;
    const {fixed}=forcedByCells(board), F=(1<<(k+1))-1;
    const sizes=regions.map(r=>r.cells.length), truth=regions.map(r=>r.cells.filter(v=>bombs[v]).length);
    for(const [j,region] of regions.entries()) {
      const i=unknown.indexOf(region.cells[0]);
      if(!(fixed[F]>>i&1)) continue;
      let mu=Infinity, withoutTotal=Infinity;
      for(let X=1;X<=F;X++) if(fixed[X]>>i&1) {
        mu=Math.min(mu,popcount(X));
        if(!(X>>k&1)) withoutTotal=Math.min(withoutTotal,popcount(X));
      }
      const lp=certificateLP(A,sizes,truth,j);
      assert.equal(lp.status,'optimal');
      assert.ok(Math.abs(lp.value-mu)<1e-6,`规划值 ${lp.value}，μ ${mu}`);
      cells++;
      helped+=Number(withoutTotal>mu);
    }
  }
  assert.ok(cells>500 && helped>20,`钉死格 ${cells}，需总雷数 ${helped}`);
});


test('定理 23：X 钉死 u 当且仅当 X 与每个极小冲突集相交；两两不交的冲突集个数是 μ 的下界',()=>{
  let cells=0, packed=0;
  for(let seed=1;cells<1500;seed++) {
    const board=smallBoard(seed), {ns,clues,unknown,value,bombs,mines}=board, k=clues.length, n=unknown.length, F=(1<<(k+1))-1;
    const {fixed,cover}=forcedByCells(board);
    const truth=unknown.reduce((m,v,i)=>m|(bombs[v]?1<<i:0),0);
    const viol=x=>{
      let m=0;
      for(let j=0;j<k;j++) if(popcount(x&cover[j])!==value[j]) m|=1<<j;
      return popcount(x)!==mines ? m|1<<k : m;
    };
    for(let i=0;i<n;i++) {
      if(!(fixed[F]>>i&1)) continue;
      const family=new Set();
      for(let x=0;x<1<<n;x++) if((x>>i&1)!==(truth>>i&1)) family.add(viol(x));
      const minimal=[...family].filter(a=>![...family].some(b=>b!==a && (b&a)===b));
      assert.ok(!minimal.includes(0));
      let mu=Infinity;
      for(let X=0;X<=F;X++) {
        const hits=minimal.every(K=>K&X);
        assert.equal(hits,!!(fixed[X]>>i&1));
        if(hits) mu=Math.min(mu,popcount(X));
      }
      // 推论 23.1：贪心取两两不交的极小冲突集，个数不超过 μ。
      let used=0, count=0;
      for(const K of minimal.sort((a,b)=>popcount(a)-popcount(b))) if(!(K&used)) {used|=K;count++;}
      assert.ok(count<=mu);
      packed+=Number(count===mu);
      cells++;
    }
  }
  assert.ok(packed>0);
});


test('定理 24：极小冲突集都能只改私有格实现时，模块的最少线索数就是棋盘上的最少线索数',()=>{
  const {sealedParts,countVectors,totallyUnimodular}=require('../../scripts/junction-parts.cjs');
  const w=7, h=7, ns=engine.adj(w,h), next=random(71);
  const layouts=enumerateJunctions().filter(({k})=>k>=2 && k<=6);
  let embedded=0, nonUnimodular=0, belowK=0, attempts=0;
  while(embedded<200 && attempts<30000) {
    attempts++;
    const layout=layouts[next(layouts.length)], A=incidence(layout);
    const counts=countVectors(layout.regions);
    const place=([x,y])=>(y+2)*w+x+2, module=layout.owners.map(place);
    const bombs=ns.map(()=>next(100)<25);
    for(const v of module) bombs[v]=false;
    const c=counts[next(counts.length)];
    for(const [j,region] of layout.regions.entries()) {
      const cells=region.cells.map(place).sort(()=>next(3)-1);
      cells.forEach((v,q)=>{bombs[v]=q<c[j];});
    }
    const extras=[];
    for(let e=next(3);e>0;e--) {
      const v=next(ns.length);
      if(!bombs[v] && !module.includes(v) && !extras.includes(v)) extras.push(v);
    }
    const clues=[...module,...extras];
    const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v) && ns[v].some(t=>clues.includes(t)));
    if(unknown.length>18) continue;
    const value=clues.map(t=>ns[t].filter(v=>bombs[v]).length);
    const fixed=forcedByClues(ns,clues,unknown,value), F=(1<<clues.length)-1;
    // 模块：S 的邻格中的未开格，按 S 内拥有者分组；私有格不与外部线索相邻。
    const cells=unknown.filter(v=>module.some(t=>ns[t].includes(v))), m=cells.length;
    const cover=module.map(t=>cells.reduce((s,v,i)=>s|(ns[t].includes(v)?1<<i:0),0));
    const truth=cells.reduce((s,v,i)=>s|(bombs[v]?1<<i:0),0);
    const privateMask=cells.reduce((s,v,i)=>s|(ns[v].some(t=>extras.includes(t))?0:1<<i),0);
    const k=module.length;
    for(let i=0;i<m;i++) {
      const b=unknown.indexOf(cells[i]);
      if(!(fixed[F]>>b&1)) continue;
      const conflicts=new Map();
      for(let y=0;y<1<<m;y++) {
        if((y>>i&1)===(truth>>i&1)) continue;
        let v=0;
        for(let j=0;j<k;j++) if(popcount(y&cover[j])!==value[j]) v|=1<<j;
        const privateOnly=((y^truth)&~privateMask)===0;
        conflicts.set(v,(conflicts.get(v)??false) || privateOnly);
      }
      if(conflicts.has(0)) continue;
      const minimal=[...conflicts.keys()].filter(a=>![...conflicts.keys()].some(q=>q!==a && (q&a)===q));
      if(!minimal.every(K=>conflicts.get(K))) continue;
      let muModule=Infinity;
      for(let Y=1;Y<1<<k;Y++) if(minimal.every(K=>K&Y)) muModule=Math.min(muModule,popcount(Y));
      let muBoard=Infinity;
      for(let X=1;X<=F;X++) if(fixed[X]>>b&1) muBoard=Math.min(muBoard,popcount(X));
      assert.equal(muBoard,muModule);
      embedded++;
      nonUnimodular+=Number(!totallyUnimodular(A));
      belowK+=Number(muModule<k);
    }
  }
  // 须覆盖非全幺模摆法和 μ 小于 k 的情形，否则定理 24 相对定理 15 的推广没有被检验。
  assert.ok(embedded>=200 && nonUnimodular>30 && belowK>30,`嵌入 ${embedded}，非全幺模 ${nonUnimodular}，μ<k ${belowK}`);
});


test('定理 25：证书规划的可行性只取决于目标区域的取值，与其余区域取哪个可行向量无关',()=>{
  const {countVectors}=require('../../scripts/junction-parts.cjs');
  const {certificateLP}=require('../../scripts/junction-lp.cjs');
  const next=random(83);
  let checked=0;
  for(const layout of enumerateJunctions().filter(({k,regions})=>k>=3 && regions.length<=11)) {
    const A=incidence(layout), sizes=layout.regions.map(r=>r.size), vectors=countVectors(layout.regions);
    for(let trial=0;trial<40;trial++) {
      const c=vectors[next(vectors.length)], n=A.map(row=>row.reduce((s,a,j)=>s+a*c[j],0));
      const same=vectors.filter(d=>A.every((row,t)=>row.reduce((s,a,j)=>s+a*d[j],0)===n[t]));
      for(let R=0;R<sizes.length;R++) {
        if(c[R]!==0 && c[R]!==sizes[R]) continue;
        const peers=same.filter(d=>d[R]===c[R]);
        const status=certificateLP(A,sizes,Array.from(c),R).status==='optimal';
        const other=peers[next(peers.length)];
        assert.equal(certificateLP(A,sizes,Array.from(other),R).status==='optimal',status);
        checked++;
      }
    }
  }
  assert.ok(checked>2000);
});


test('定理 26：两组线索按共享区域的边界取值集合合成，得到的最少线索数与逐格穷举一致',()=>{
  const next=random(97);
  let cells=0, crossing=0;
  for(let seed=1;cells<600 && seed<20000;seed++) {
    const board=smallBoard(seed), {ns,clues,unknown,value,bombs}=board, k=clues.length;
    const groups=new Map();
    for(const v of unknown) {
      const key=clues.map((c,i)=>ns[c].includes(v)?i:-1).filter(i=>i>=0).join(',');
      if(key==='') continue;
      if(!groups.has(key)) groups.set(key,{owners:key.split(',').map(Number),cells:[]});
      groups.get(key).cells.push(v);
    }
    const regions=[...groups.values()];
    // 随机把线索分成两组；拥有者跨两组的区域是共享区域（边界）。
    const side=clues.map(()=>next(2));
    if(side.every(s=>s===side[0])) continue;
    const shared=regions.map(r=>new Set(r.owners.map(i=>side[i])).size===2);
    const vectors=[[]];
    for(const r of regions) {
      const grown=[];
      for(const c of vectors) for(let x=0;x<=r.cells.length;x++) grown.push([...c,x]);
      vectors.splice(0,vectors.length,...grown);
      if(vectors.length>200000) break;
    }
    if(vectors.length>200000) continue;
    const truth=regions.map(r=>r.cells.filter(v=>bombs[v]).length);
    const satisfied=c=>clues.reduce((m,_,i)=>m|(regions.reduce((s,r,j)=>s+(r.owners.includes(i)?c[j]:0),0)===value[i]?1<<i:0),0);
    const fixed=forcedByClues(ns,clues,unknown,value), F=(1<<k)-1;
    const mask0=clues.reduce((m,_,i)=>m|(side[i]===0?1<<i:0),0), mask1=F&~mask0;
    for(const [Q,region] of regions.entries()) {
      const i=unknown.indexOf(region.cells[0]);
      if(!(fixed[F]>>i&1)) continue;
      // 目标所在的组记为 a（共享区域时任取 0 组），另一组为 b。
      const a=shared[Q]?0:side[region.owners[0]], ma=a?mask1:mask0, mb=a?mask0:mask1;
      const boundary=c=>regions.map((_,j)=>shared[j]?c[j]:'').join(',');
      // Φ_a(Xa)：翻转目标且满足 Xa 的边界取值；Φ_b(Xb)：满足 Xb 的边界取值。
      const phiA=new Map(), phiB=new Map();
      for(let X=ma;;X=(X-1)&ma) {phiA.set(X,new Set());if(!X) break;}
      for(let X=mb;;X=(X-1)&mb) {phiB.set(X,new Set());if(!X) break;}
      for(const c of vectors) {
        const s=satisfied(c), key=boundary(c);
        if(c[Q]!==truth[Q]) for(const [X,set] of phiA) if((s&X)===X) set.add(key);
        for(const [X,set] of phiB) if((s&X)===X) set.add(key);
      }
      let composed=Infinity;
      for(const [Xa,A] of phiA) for(const [Xb,B] of phiB) {
        if([...A].some(key=>B.has(key))) continue;
        composed=Math.min(composed,popcount(Xa)+popcount(Xb));
      }
      let mu=Infinity;
      for(let X=1;X<=F;X++) if(fixed[X]>>i&1) mu=Math.min(mu,popcount(X));
      assert.equal(composed,mu);
      cells++;
      crossing+=Number(regions.some((_,j)=>shared[j]));
    }
  }
  assert.ok(cells>=600 && crossing>300,`钉死格 ${cells}，有共享区域 ${crossing}`);
});


test('定理 27：计入总雷数时，按边界取值与各组内部雷数之和合成，最少线索数与逐格穷举一致',()=>{
  const next=random(101);
  let cells=0, needsTotal=0, externalTargets=0;
  for(let seed=1;cells<1500 && seed<60000;seed++) {
    const board=smallBoard(seed), {ns,clues,unknown,value,bombs,mines}=board, k=clues.length;
    const outside=unknown.filter(v=>!clues.some(c=>ns[c].includes(v))), O=outside.length;
    const groups=new Map();
    for(const v of unknown) {
      const key=clues.map((c,i)=>ns[c].includes(v)?i:-1).filter(i=>i>=0).join(',');
      if(key==='') continue;
      if(!groups.has(key)) groups.set(key,{owners:key.split(',').map(Number),cells:[]});
      groups.get(key).cells.push(v);
    }
    const regions=[...groups.values()];
    const side=clues.map(()=>next(2));
    if(side.every(s=>s===side[0])) continue;
    const shared=regions.map(r=>new Set(r.owners.map(i=>side[i])).size===2);
    const owner=regions.map((r,j)=>shared[j]?-1:side[r.owners[0]]);
    let vectors=[[]];
    for(const r of regions) {
      const grown=[];
      for(const c of vectors) for(let x=0;x<=r.cells.length;x++) grown.push([...c,x]);
      vectors=grown;
    }
    const truth=regions.map(r=>r.cells.filter(v=>bombs[v]).length), outMines=outside.filter(v=>bombs[v]).length;
    const info=vectors.map(c=>({c,
      sat:clues.reduce((m,_,i)=>m|(regions.reduce((s,r,j)=>s+(r.owners.includes(i)?c[j]:0),0)===value[i]?1<<i:0),0),
      key:regions.map((_,j)=>shared[j]?c[j]:'').join(','),
      border:c.reduce((s,x,j)=>s+(shared[j]?x:0),0),
      sums:[0,1].map(g=>c.reduce((s,x,j)=>s+(owner[j]===g?x:0),0))}));
    const {fixed}=forcedByCells(board), F=(1<<(k+1))-1;
    const mask=g=>clues.reduce((m,_,i)=>m|(side[i]===g?1<<i:0),0);
    const subsets=m=>{const out=[];for(let X=m;;X=(X-1)&m){out.push(X);if(!X) break;}return out;};
    // 目标可以是线索区域，也可以是只受总雷数约束的外部区域（Q=-1）。
    const targets=[...regions.map((r,j)=>({first:r.cells[0],Q:j})),...(O?[{first:outside[0],Q:-1}]:[])];
    for(const {first,Q} of targets) {
      const i=unknown.indexOf(first);
      if(!(fixed[F]>>i&1)) continue;
      const a=Q>=0 && !shared[Q] ? owner[Q] : 0, b=1-a;
      // Φ⁺(X)：边界取值 → 本组内部雷数之和的集合。a 组对线索区域目标要求翻转。
      const collect=(X,g,flip)=>{
        const out=new Map();
        for(const e of info) {
          if((e.sat&X)!==X || flip && e.c[Q]===truth[Q]) continue;
          let entry=out.get(e.key);
          if(!entry) out.set(e.key,entry={border:e.border,sums:new Set()});
          entry.sums.add(e.sums[g]);
        }
        return out;
      };
      const sideA=subsets(mask(a)).map(X=>[X,collect(X,a,Q>=0)]), sideB=subsets(mask(b)).map(X=>[X,collect(X,b,false)]);
      let composed=Infinity;
      for(const [Xa,PA] of sideA) for(const [Xb,PB] of sideB) {
        const base=popcount(Xa)+popcount(Xb);
        if(Q>=0 && base<composed && ![...PA.keys()].some(key=>PB.has(key))) composed=base;
        if(base+1>=composed) continue;
        // 计入总雷数：外部区域雷数 M − 边界 − 两组内部和 须落在 [0,O]；外部区域为目标时还须不等于真实值。
        let flippable=false;
        for(const [key,ea] of PA) {
          const eb=PB.get(key);
          if(!eb) continue;
          for(const x of ea.sums) {
            for(const y of eb.sums) {
              const rest=mines-ea.border-x-y;
              if(rest>=0 && rest<=O && (Q>=0 || rest!==outMines)) {flippable=true;break;}
            }
            if(flippable) break;
          }
          if(flippable) break;
        }
        if(!flippable) composed=base+1;
      }
      let mu=Infinity, withoutTotal=Infinity;
      for(let X=1;X<=F;X++) if(fixed[X]>>i&1) {
        mu=Math.min(mu,popcount(X));
        if(!(X>>k&1)) withoutTotal=Math.min(withoutTotal,popcount(X));
      }
      assert.equal(composed,mu);
      cells++;
      needsTotal+=Number(withoutTotal>mu);
      externalTargets+=Number(Q<0);
    }
  }
  assert.ok(cells>=1500 && needsTotal>150 && externalTargets>30,`钉死格 ${cells}，需总雷数 ${needsTotal}，外部区域目标 ${externalTargets}`);
});


test('定理 28、29：一侧矩阵全幺模时边界取值集合是实投影的整数点；帕累托摘要与完整摘要给出相同的 g',()=>{
  const {totallyUnimodular}=require('../../scripts/junction-parts.cjs');
  const {solveLP}=require('../../scripts/junction-lp.cjs');
  const next=random(113);
  let tuChecked=0, holes=0, summaries=0, single=0, singleOver=0;
  for(let seed=1;(tuChecked<400 || summaries<300) && seed<60000;seed++) {
    const board=smallBoard(seed), {ns,clues,unknown,value,bombs}=board;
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
    const b=next(2), Gb=clues.map((_,i)=>i).filter(i=>side[i]===b);
    const cols=regions.map((_,j)=>j).filter(j=>regions[j].owners.some(i=>side[i]===b));
    const B=cols.filter(j=>shared[j]), cap=j=>regions[j].cells.length;
    if(!B.length) continue;
    let vectors=[[]];
    for(const j of cols) {const g=[];for(const c of vectors) for(let x=0;x<=cap(j);x++) g.push([...c,x]);vectors=g;}
    const A=Gb.map(i=>cols.map(j=>Number(regions[j].owners.includes(i))));
    const info=vectors.map(c=>({sat:Gb.reduce((m,i,q)=>m|(A[q].reduce((s,a,p)=>s+a*c[p],0)===value[i]?1<<q:0),0),
      key:B.map(j=>c[cols.indexOf(j)]).join(',')}));
    const all=(1<<Gb.length)-1;
    const phi=X=>new Set(info.filter(e=>(e.sat&X)===X).map(e=>e.key));
    let boundary=[[]];
    for(const j of B) {const g=[];for(const s of boundary) for(let x=0;x<=cap(j);x++) g.push([...s,x]);boundary=g;}
    // 定理 28：在实多面体上加入 c_B = s 是否可行，与整数可实现性比较。
    const tu=totallyUnimodular(A), n=cols.length;
    for(const X of [all,next(all+1)]) {
      const integer=phi(X), rows=[...Gb.keys()].filter(q=>X>>q&1);
      const real=new Set(boundary.filter(s=>{
        const eq=[], rhs=[];
        for(const q of rows) {eq.push([...A[q],...new Array(n).fill(0)]);rhs.push(value[Gb[q]]);}
        cols.forEach((j,p)=>{const r=new Array(2*n).fill(0);r[p]=1;r[n+p]=1;eq.push(r);rhs.push(cap(j));});
        B.forEach((j,q)=>{const r=new Array(2*n).fill(0);r[cols.indexOf(j)]=1;eq.push(r);rhs.push(s[q]);});
        return solveLP(new Array(2*n).fill(0),eq,rhs).status==='optimal';
      }).map(s=>s.join(',')));
      const same=integer.size===real.size && [...integer].every(key=>real.has(key));
      if(tu) {assert.ok(same,'全幺模一侧出现空洞');tuChecked++;}
      else if(!same) holes++;
    }
    // 定理 29：只保留帕累托极小的 (|X|, Φ(X))。
    const entries=[];
    for(let X=all;;X=(X-1)&all) {entries.push({m:popcount(X),set:phi(X)});if(!X) break;}
    const subset=(p,q)=>[...p].every(key=>q.has(key));
    const pareto=entries.filter((e,i)=>!entries.some((f,j)=>j!==i && f.m<=e.m && subset(f.set,e.set) &&
      (f.m<e.m || f.set.size<e.set.size || j<i)));
    const g=(list,Psi)=>Math.min(...list.filter(e=>subset(e.set,Psi)).map(e=>e.m));
    const keys=boundary.map(s=>s.join(','));
    for(let trial=0;trial<20;trial++) {
      const Psi=new Set(keys.filter(()=>next(3)>0));
      assert.equal(g(pareto,Psi),g(entries,Psi));
    }
    for(const e of entries) assert.equal(g(pareto,e.set),g(entries,e.set));
    summaries++;
    // 推论 29.1：单个边界区域、一侧全幺模时，条目数不超过 ⌊(κ+2)²/4⌋。
    if(B.length===1 && tu) {single++;singleOver+=Number(pareto.length>Math.floor((cap(B[0])+2)**2/4));}
  }
  assert.ok(tuChecked>=400 && summaries>=300 && singleOver===0 && single>0,
    `全幺模 ${tuChecked}，非全幺模空洞 ${holes}，摘要 ${summaries}，单边界 ${single}`);
});


test('定理 28 的条件不可去掉：非全幺模结构中区域雷数的取值集合可以有空洞',()=>{
  // 随机搜索在 863440 次区域检验中找到 3 例，这里复现其中第一例（5×5，种子 48798）。
  const {totallyUnimodular}=require('../../scripts/junction-parts.cjs');
  const ns=engine.adj(5,5), draw=random(48798), bombs=ns.map(()=>draw(100)<30);
  const clues=ns.map((_,v)=>v).filter(v=>!bombs[v] && draw(100)<50);
  assert.deepEqual(clues,[0,2,4,9,11,12,13,16,19]);
  const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v) && ns[v].some(c=>clues.includes(c)));
  const value=clues.map(c=>ns[c].filter(v=>bombs[v]).length);
  const target=[20,21,22], seen=new Set();
  for(let x=0;x<1<<unknown.length;x++) {
    const mine=v=>x>>unknown.indexOf(v)&1;
    if(clues.every((c,i)=>ns[c].filter(v=>unknown.includes(v)).reduce((s,v)=>s+mine(v),0)===value[i]))
      seen.add(target.reduce((s,v)=>s+mine(v),0));
  }
  assert.deepEqual([...seen].sort(),[0,2]);
  const groups=new Map();
  for(const v of unknown) {const key=clues.filter(c=>ns[c].includes(v)).join(',');if(!groups.has(key)) groups.set(key,[]);groups.get(key).push(v);}
  const keys=[...groups.keys()];
  assert.equal(totallyUnimodular(clues.map(c=>keys.map(key=>Number(key.split(',').map(Number).includes(c))))),false);
});
