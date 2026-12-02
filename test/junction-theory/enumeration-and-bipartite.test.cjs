const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,enumerateJunctions,moduleOf,incidence,exchangeRules,pivotCounts,random,ring,adjacent,shapeKey,smallBoard,forcedByCells,forcedByClasses,forcedGiven,popcount,necessary,minimumOf,forcedByClues}=require('./helpers.cjs');

test('定理 1：从 3×3 方框子集独立枚举，得到同样的 47 种摆法',()=>{
  // 另一条枚举路径：任一 k 集合的数字都落在某个 3×3 方框内，取方框的全部非空子集，保留有共同覆盖格的。
  const box=[];
  for(let y=0;y<3;y++) for(let x=0;x<3;x++) box.push([x,y]);
  const keys=new Set();
  for(let mask=1;mask<512;mask++) {
    const S=box.filter((_,i)=>mask>>i&1);
    let shared=false;
    for(let y=-1;y<=3 && !shared;y++) for(let x=-1;x<=3 && !shared;x++) {
      const c=[x,y];
      shared=!S.some(s=>s[0]===x && s[1]===y) && S.every(s=>adjacent(s,c));
    }
    if(shared) keys.add(shapeKey(S));
  }
  const table=new Set(enumerateJunctions().map(({owners})=>shapeKey(owners)));
  assert.equal(keys.size,47);
  assert.deepEqual([...keys].sort(),[...table].sort());
});


test('定理 4：八邻域的全部 255 个子集，主元子矩阵幺模，交换基系数只取 −1、0、1',()=>{
  for(let mask=1;mask<256;mask++) {
    const owners=ring.filter((_,i)=>mask>>i&1);
    const layout={owners,...moduleOf(owners)};
    const A=incidence(layout), {pivots,rules,Binv}=exchangeRules(layout);
    assert.equal(new Set(pivots).size,owners.length);
    assert.ok(Binv.flat().every(Number.isInteger));
    assert.equal(rules.length,layout.regions.length-owners.length);
    for(const v of rules) {
      assert.ok(v.every(x=>Math.abs(x)<=1));
      for(const row of A) assert.equal(row.reduce((s,a,j)=>s+a*v[j],0),0);
    }
  }
});


test('定理 4 推论：给定数字和自由区域雷数，接口判据还原主元区域雷数',()=>{
  const next=random(17);
  for(const layout of enumerateJunctions()) {
    const A=incidence(layout), {pivots,free}=exchangeRules(layout);
    for(let trial=0;trial<20;trial++) {
      const counts=layout.regions.map(({size})=>next(size+1));
      const values=A.map(row=>row.reduce((s,a,j)=>s+a*counts[j],0));
      const result=pivotCounts(layout,values,free.map(f=>counts[f]));
      assert.deepEqual(result.counts,pivots.map(j=>counts[j]));
      assert.equal(result.feasible,true);
    }
  }
});


test('定理 2、5、6、8：随机小盘上，结构计算、单调性和最少线索判据都与逐格穷举一致',()=>{
  let boards=0, exactByWitness=0;
  for(let seed=1;boards<24;seed++) {
    const board=smallBoard(seed), k=board.clues.length, F=(1<<(k+1))-1;
    const {fixed,cover}=forcedByCells(board);
    for(let X=0;X<=F;X++) {
      // 定理 2、6：只用区域结构得到的钉死格，与逐格穷举相同。
      if(X%7===0) assert.equal(forcedByClasses(board,cover,X),fixed[X]);
      // 定理 5：加入线索不会让已钉死的格松动。
      for(let j=0;j<=k;j++) assert.equal(fixed[X]&~fixed[X|1<<j],0);
    }
    for(let i=0;i<board.unknown.length;i++) {
      if(!(fixed[F]>>i&1)) continue;
      // 定理 8：去掉 t 后不再钉死的线索 t 组成 W，每个钉死集都包含 W。
      let W=0;
      for(let t=0;t<=k;t++) if(!(fixed[F&~(1<<t)]>>i&1)) W|=1<<t;
      let minimum=Infinity;
      for(let X=0;X<=F;X++) if(fixed[X]>>i&1) {
        assert.equal(X&W,W);
        minimum=Math.min(minimum,X.toString(2).replace(/0/g,'').length);
      }
      if(fixed[W]>>i&1) {
        assert.equal(minimum,W.toString(2).replace(/0/g,'').length);
        exactByWitness++;
      }
    }
    boards++;
  }
  assert.ok(exactByWitness>0);
});


test('定理 9、10：二部结构下，残量图可达性给出的钉死结论和全部最小钉死集与逐格穷举一致',()=>{
  const {minimumClues,regionsOf,bipartiteSides}=require('../../scripts/junction-flow.cjs');
  const bits=m=>{let c=0;for(;m;m&=m-1) c++;return c;};
  let boards=0, pinned=0, deep=0;
  for(let seed=1;boards<200;seed++) {
    const ns=engine.adj(6,6), next=random(seed), bombs=ns.map(()=>next(100)<20+next(25));
    // 逐个落点，只保留仍满足二部结构的线索。
    const clues=[];
    for(const v of ns.map((_,v)=>v).sort(()=>next(3)-1)) {
      if(bombs[v] || clues.length>=7) continue;
      const trial=[...clues,v], cells=ns.map((_,c)=>c).filter(c=>!trial.includes(c));
      if(bipartiteSides(trial,regionsOf({ns,clues:trial,unknown:cells,bombs}).regions)) clues.push(v);
    }
    const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v) && ns[v].some(c=>clues.includes(c)));
    if(clues.length<4 || unknown.length>19) continue;
    boards++;
    const board={ns,clues,unknown,bombs}, k=clues.length, n=unknown.length;
    const value=clues.map(c=>ns[c].filter(v=>bombs[v]).length);
    const cover=clues.map(c=>unknown.reduce((m,v,i)=>m|(ns[c].includes(v)?1<<i:0),0));
    const sat=new Uint16Array(1<<n);
    for(let x=0;x<1<<n;x++) for(let i=0;i<k;i++) if(bits(x&cover[i])===value[i]) sat[x]|=1<<i;
    const full=(1<<n)-1, fixed=new Uint32Array(1<<k);
    for(let X=0;X<1<<k;X++) {
      let and=full, or=0;
      for(let x=0;x<1<<n;x++) if((sat[x]&X)===X) {and&=x;or|=x;}
      fixed[X]=~(and^or)&full;
    }
    for(const [i,v] of unknown.entries()) {
      const result=minimumClues(board,v), isPinned=!!(fixed[(1<<k)-1]>>i&1);
      assert.equal(result.pinned,isPinned);
      if(!isPinned) continue;
      pinned++;
      let minimum=Infinity, sets=[];
      for(let X=1;X<1<<k;X++) if(fixed[X]>>i&1) {
        const size=bits(X), set=clues.filter((_,j)=>X>>j&1).sort((a,b)=>a-b).join(',');
        if(size<minimum) {minimum=size;sets=[];}
        if(size===minimum) sets.push(set);
      }
      assert.equal(result.minimum,minimum);
      assert.deepEqual(result.sets.map(set=>set.join(',')).sort(),sets.sort());
      // 定理 11：最小钉死集按两侧取 ±1 相加，和恰为上界（集合 A）或下界（集合 B，等价于取相反符号后的上界），
      // 且格 v 所在区域系数不为 0。
      const side=bipartiteSides(clues,regionsOf(board).regions), {regions,regionOf}=regionsOf(board);
      for(const set of result.sets) {
        const sign=t=>set.includes(t)?(side.get(t)?-1:1):0;
        const coefficient=region=>region.owners.reduce((sum,t)=>sum+sign(t),0);
        const sum=set.reduce((total,t)=>total+sign(t)*value[clues.indexOf(t)],0);
        const bound=pick=>regions.reduce((total,region)=>total+pick(0,coefficient(region))*region.cells.length,0);
        assert.ok(sum===bound(Math.max) || sum===bound(Math.min),`${sum} 不在 ${bound(Math.min)}～${bound(Math.max)} 的端点`);
        assert.notEqual(coefficient(regionOf.get(v)),0);
      }
      deep+=Number(minimum>=3);
    }
  }
  assert.ok(pinned>1000 && deep>100);
});


test('定理 15：见证只改动私有格时，封闭零件嵌入棋盘后最少线索数恰为 k',()=>{
  const {sealedParts,countVectors}=require('../../scripts/junction-parts.cjs');
  const bits=m=>{let c=0;for(;m;m&=m-1) c++;return c;};
  const w=7, h=7, ns=engine.adj(w,h), next=random(29);
  // 枚举结果保留区域的格坐标，零件中目标在 k 集合区域的才参与。
  const layouts=enumerateJunctions().filter(({k})=>k>=3 && k<=6).map(layout=>({...layout,hubs:sealedParts(layout).filter(p=>p.hub)}))
    .filter(({hubs})=>hubs.length);
  let embedded=0, attempts=0;
  while(embedded<120 && attempts<20000) {
    attempts++;
    // 把表中的一个封闭零件放到棋盘中央，按零件取值布雷，其余格随机布雷，再加入 0～2 条外部线索。
    const layout=layouts[next(layouts.length)], parts=layout.hubs;
    const part=parts[next(parts.length)], place=([x,y])=>(y+2)*w+x+2;
    const module=layout.owners.map(place), bombs=ns.map(()=>next(100)<25);
    for(const v of module) bombs[v]=false;
    const options=countVectors(layout.regions).filter(c=>layout.owners.every((_,t)=>layout.regions.reduce((s,r,j)=>s+(r.owners.includes(t)?c[j]:0),0)===part.values[t]));
    const counts=options[next(options.length)];
    for(const [j,region] of layout.regions.entries()) {
      const cells=region.cells.map(place).sort(()=>next(3)-1);
      cells.forEach((v,q)=>{bombs[v]=q<counts[j];});
    }
    const extras=[];
    for(let e=next(3);e>0;e--) {
      const v=next(ns.length);
      if(!bombs[v] && !module.includes(v) && !extras.includes(v)) extras.push(v);
    }
    const clues=[...module,...extras];
    const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v) && ns[v].some(c=>clues.includes(c)));
    if(unknown.length>18) continue;
    const value=clues.map(c=>ns[c].filter(v=>bombs[v]).length);
    // 按棋盘实际情况重新分组模块区域，外部线索可能占去模块的格。
    const groups=new Map();
    for(const v of unknown) {
      const key=module.filter(c=>ns[c].includes(v)).join(',');
      if(!key) continue;
      if(!groups.has(key)) groups.set(key,{owners:key.split(',').map(Number),cells:[]});
      groups.get(key).cells.push(v);
    }
    const regions=[...groups.values()], R=regions.findIndex(r=>r.owners.length===module.length);
    if(R<0) continue;
    const vectors=countVectors(regions.map(r=>({size:r.cells.length})));
    const sum=(c,t)=>regions.reduce((s,r,j)=>s+(r.owners.includes(t)?c[j]:0),0);
    const fits=(c,skip)=>module.every((t,q)=>t===skip || sum(c,t)===value[q]);
    const pinnedValues=new Set(vectors.filter(c=>fits(c)).map(c=>c[R]));
    const b=[...pinnedValues][0];
    if(pinnedValues.size!==1 || b!==0 && b!==regions[R].cells.length) continue;
    const truth=regions.map(r=>r.cells.filter(v=>bombs[v]).length);
    const isPrivate=j=>regions[j].cells.every(v=>ns[v].every(o=>!extras.includes(o)));
    if(!module.every(t=>vectors.some(c=>fits(c,t) && c[R]!==b && c.every((x,j)=>x===truth[j] || isPrivate(j))))) continue;
    // 由定理 5，μ=k 等价于：S 钉死目标格，且全部线索去掉 S 中任一条后都不再钉死它。
    const n=unknown.length, u=unknown.indexOf(regions[R].cells[0]);
    const cover=clues.map(c=>unknown.reduce((m,v,i)=>m|(ns[c].includes(v)?1<<i:0),0));
    const sat=new Uint16Array(1<<n);
    for(let x=0;x<1<<n;x++) for(let q=0;q<clues.length;q++) if(bits(x&cover[q])===value[q]) sat[x]|=1<<q;
    const pins=Y=>{let seen=0;for(let x=0;x<1<<n;x++) if((sat[x]&Y)===Y) seen|=1<<(x>>u&1);return seen!==3;};
    const all=(1<<clues.length)-1;
    assert.equal(pins((1<<module.length)-1),true);
    for(let q=0;q<module.length;q++) assert.equal(pins(all&~(1<<q)),false);
    embedded++;
  }
  assert.ok(embedded>=120,`只构造出 ${embedded} 例`);
});


test('定理 32：同轮已确认的格只会减少必需线索，最少线索数不增',()=>{
  const next=random(41);
  let checked=0, shrunk=0;
  for(let seed=1;checked<400;seed++) {
    const board=smallBoard(seed), k=board.clues.length, F=(1<<(k+1))-1;
    const plain=forcedGiven(board,0), pinned=[];
    for(let i=0;i<board.unknown.length;i++) if(plain[F]>>i&1) pinned.push(i);
    if(pinned.length<2) continue;
    for(let trial=0;trial<4;trial++) {
      const u=pinned[next(pinned.length)];
      // 已知格取自全部线索钉死的其他格，与引擎同一轮中先行确认的格相同。
      const known=pinned.filter(i=>i!==u && next(2)).reduce((m,i)=>m|1<<i,0);
      const given=forcedGiven(board,known);
      const W=necessary(plain,u,F), WK=necessary(given,u,F);
      assert.equal(WK&~W,0);
      const mu=minimumOf(plain,u,F), muK=minimumOf(given,u,F);
      assert.ok(muK<=mu);
      for(let X=0;X<=F;X++) if(given[X]>>u&1) assert.equal(X&WK,WK);
      shrunk+=Number(muK<mu);
      checked++;
    }
  }
  assert.ok(shrunk>20);
});


test('定理 33：开格后才钉死的格，任一最小推导都必须用到新揭开的数字',()=>{
  let newly=0;
  for(let seed=1;newly<300 && seed<5000;seed++) {
    const board=smallBoard(seed), k=board.clues.length, F=(1<<(k+1))-1;
    const before=forcedGiven(board,0);
    const safe=board.unknown.filter((v,i)=>before[F]>>i&1 && !board.bombs[v]);
    if(!safe.length) continue;
    // 打开本轮全部被钉死的安全格，作为新线索加入；已钉死的雷作为已知格。
    const opened=board.unknown.filter(v=>safe.includes(v));
    const unknown=board.unknown.filter(v=>!opened.includes(v));
    const mineKnown=unknown.reduce((m,v,i)=>m|(before[F]>>board.unknown.indexOf(v)&1 ? 1<<i : 0),0);
    const clues=[...board.clues,...opened];
    if(unknown.length>13 || clues.length>11) continue;
    const after={...board,clues,unknown,value:clues.map(c=>board.ns[c].filter(v=>board.bombs[v]).length)};
    const fixed=forcedGiven(after,mineKnown), G=(1<<(clues.length+1))-1;
    const fresh=clues.map((c,j)=>opened.includes(c)?1<<j:0).reduce((a,b)=>a|b,0);
    for(const [i,v] of unknown.entries()) {
      if(!(fixed[G]>>i&1) || before[F]>>board.unknown.indexOf(v)&1) continue;
      // 原局面钉不死、开格后才钉死：每个钉死集都含新数字。
      for(let X=0;X<=G;X++) if(fixed[X]>>i&1) assert.notEqual(X&fresh,0);
      newly++;
    }
  }
  assert.ok(newly>=300,`只找到 ${newly} 例`);
});


test('定理 12～14：计入总雷数时，拆分 ∞ 后的可达性与最小闭集给出的钉死结论和最少线索数与逐格穷举一致',()=>{
  const {minimumCluesWithTotal,regionsOf,bipartiteSides}=require('../../scripts/junction-flow.cjs');
  let boards=0, pinned=0, needsTotal=0, interior=0;
  for(let seed=1;boards<400;seed++) {
    const ns=engine.adj(5,4), next=random(seed), bombs=ns.map(()=>next(100)<15+next(30));
    const clues=[];
    for(const v of ns.map((_,v)=>v).sort(()=>next(3)-1)) {
      if(bombs[v] || clues.length>=7) continue;
      const trial=[...clues,v], cells=ns.map((_,c)=>c).filter(c=>!trial.includes(c));
      if(bipartiteSides(trial,regionsOf({ns,clues:trial,unknown:cells,bombs}).regions)) clues.push(v);
    }
    // 总雷数覆盖全部未开格，所以未开格取整个棋盘的非线索格。
    const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v)), mines=bombs.filter(Boolean).length;
    if(clues.length<4 || unknown.length>15 || !mines) continue;
    boards++;
    const board={ns,bombs,mines,clues,unknown,value:clues.map(c=>ns[c].filter(v=>bombs[v]).length)};
    const {fixed}=forcedByCells(board), k=clues.length, F=(1<<(k+1))-1, total=1<<k;
    for(const [i,v] of unknown.entries()) {
      const result=minimumCluesWithTotal(board,v), isPinned=!!(fixed[F]>>i&1);
      assert.equal(result.pinned,isPinned);
      if(!isPinned) continue;
      pinned++;
      let minimum=Infinity, withoutTotal=Infinity;
      for(let X=1;X<=F;X++) if(fixed[X]>>i&1) {
        minimum=Math.min(minimum,popcount(X));
        if(!(X&total)) withoutTotal=Math.min(withoutTotal,popcount(X));
      }
      assert.equal(result.minimum,minimum);
      needsTotal+=Number(withoutTotal>minimum);
      // 推论 14.1：外部区域既非空也非满时，总雷数不能减少最少线索数。
      const outside=unknown.filter(c=>!clues.some(t=>ns[t].includes(c)));
      const outsideMines=outside.filter(c=>bombs[c]).length;
      if(outsideMines>0 && outsideMines<outside.length) {assert.equal(withoutTotal,minimum);interior++;}
    }
  }
  // 须覆盖只有借助总雷数才取到最少线索数的格，否则拆分 ∞ 的情形没有被检验。
  assert.ok(pinned>2000 && needsTotal>100 && interior>100,`钉死格 ${pinned}，需总雷数 ${needsTotal}，外部区域居中 ${interior}`);
});


test('定理 17：全幺模结构中，钉死当且仅当不存在容量内翻转目标的 {0,±1} 零空间向量',()=>{
  const {totallyUnimodular}=require('../../scripts/junction-parts.cjs');
  const next=random(53);
  let boards=0, checked=0, multi=0;
  for(let seed=1;boards<300;seed++) {
    const ns=engine.adj(5,5), draw=random(seed), bombs=ns.map(()=>draw(100)<20+draw(25));
    const clues=ns.map((_,v)=>v).filter(v=>!bombs[v] && draw(100)<45);
    const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v) && ns[v].some(c=>clues.includes(c)));
    if(clues.length<4 || clues.length>9 || unknown.length>14) continue;
    const groups=new Map();
    for(const v of unknown) {
      const key=clues.filter(c=>ns[c].includes(v)).join(',');
      if(!groups.has(key)) groups.set(key,{owners:key.split(',').map(Number),cells:[]});
      groups.get(key).cells.push(v);
    }
    const regions=[...groups.values()], A=clues.map(t=>regions.map(r=>Number(r.owners.includes(t))));
    if(!totallyUnimodular(A)) continue;
    boards++;
    multi+=Number(regions.some(r=>r.owners.length>=3));
    const k=clues.length, n=unknown.length, value=clues.map(c=>ns[c].filter(v=>bombs[v]).length);
    const cover=clues.map(c=>unknown.reduce((m,v,i)=>m|(ns[c].includes(v)?1<<i:0),0));
    const sat=new Uint16Array(1<<n);
    for(let x=0;x<1<<n;x++) for(let i=0;i<k;i++) if(popcount(x&cover[i])===value[i]) sat[x]|=1<<i;
    const truth=regions.map(r=>r.cells.filter(v=>bombs[v]).length);
    for(let trial=0;trial<3;trial++) {
      const X=trial ? 1+next((1<<k)-1) : (1<<k)-1, rows=[...Array(k).keys()].filter(i=>X>>i&1);
      let and=(1<<n)-1, or=0;
      for(let x=0;x<1<<n;x++) if((sat[x]&X)===X) {and&=x;or|=x;}
      for(const [R,region] of regions.entries()) {
        const i=unknown.indexOf(region.cells[0]), pinned=((and^or)>>i&1)===0;
        // 搜索 g∈{-1,0,1}^r：A_X g=0，c*+g 在容量内，g_R 把目标翻向另一侧。
        const want=truth[R]===0 ? 1 : truth[R]===region.cells.length ? -1 : 0;
        // 区域雷数不在边界时，区域内交换格即可翻转（定理 2.3），判据只针对边界区域。
        if(!want) {assert.equal(pinned,false);continue;}
        const g=regions.map(()=>0), sums=rows.map(()=>0);
        const left=rows.map(t=>regions.reduce((s,_,j)=>s+A[t][j],0));
        const search=j=>{
          if(j===regions.length) return sums.every(s=>s===0);
          const options=j===R ? [want] : [0,1,-1];
          for(const d of options) {
            if(d>0 && truth[j]===regions[j].cells.length || d<0 && truth[j]===0) continue;
            let ok=true;
            rows.forEach((t,q)=>{sums[q]+=d*A[t][j];left[q]-=A[t][j];if(Math.abs(sums[q])>left[q]) ok=false;});
            if(ok && search(j+1)) {rows.forEach((t,q)=>{sums[q]-=d*A[t][j];left[q]+=A[t][j];});return true;}
            rows.forEach((t,q)=>{sums[q]-=d*A[t][j];left[q]+=A[t][j];});
          }
          return false;
        };
        assert.equal(pinned,!search(0));
        checked++;
      }
    }
  }
  assert.ok(checked>3000 && multi>200,`检验 ${checked} 次，含多集合的棋盘 ${multi}`);
});


test('定理 18、19：全幺模结构中每个极小钉死集都有 ±1 证书，最少线索数等于 {0,±1} 证书的最小支撑',()=>{
  const {totallyUnimodular}=require('../../scripts/junction-parts.cjs');
  let unimodular=0, other=0, pinnedCells=0, otherMissing=0;
  for(let seed=1;unimodular<300 || other<200;seed++) {
    const ns=engine.adj(5,5), draw=random(seed), bombs=ns.map(()=>draw(100)<20+draw(25));
    const clues=ns.map((_,v)=>v).filter(v=>!bombs[v] && draw(100)<45);
    const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v) && ns[v].some(c=>clues.includes(c)));
    if(clues.length<4 || clues.length>8 || unknown.length>13) continue;
    const groups=new Map();
    for(const v of unknown) {
      const key=clues.map((c,i)=>ns[c].includes(v)?i:-1).filter(i=>i>=0).join(',');
      if(!groups.has(key)) groups.set(key,{owners:key.split(',').map(Number),cells:[]});
      groups.get(key).cells.push(v);
    }
    const regions=[...groups.values()], k=clues.length;
    const tu=totallyUnimodular(clues.map((_,i)=>regions.map(r=>Number(r.owners.includes(i)))));
    if(tu ? unimodular>=300 : other>=200) continue;
    if(tu) unimodular++; else other++;
    const value=clues.map(c=>ns[c].filter(v=>bombs[v]).length);
    const fixed=forcedByClues(ns,clues,unknown,value), F=(1<<k)-1;
    const truth=regions.map(r=>r.cells.filter(v=>bombs[v]).length);
    const bit=r=>unknown.indexOf(regions[r].cells[0]);
    // 枚举全部 ε∈{−1,0,1}^C，记录与真实布局相容的证书及其恰好的支撑。
    const best=regions.map(()=>Infinity), exact=regions.map(()=>new Set());
    const eps=new Int8Array(k);
    for(let code=1;code<3**k;code++) {
      let rest=code, mask=0;
      for(let i=0;i<k;i++) {eps[i]=rest%3-1;rest=Math.floor(rest/3);if(eps[i]) mask|=1<<i;}
      if(!mask) continue;
      const coef=regions.map(r=>r.owners.reduce((s,i)=>s+eps[i],0));
      if(coef.some((w,j)=>w>0 && truth[j]!==regions[j].cells.length || w<0 && truth[j]!==0)) continue;
      for(const [j,w] of coef.entries()) if(w) {
        // 引理 C：证书的支撑钉死系数非零的区域，与是否全幺模无关。
        assert.equal(fixed[mask]>>bit(j)&1,1);
        best[j]=Math.min(best[j],popcount(mask));
        exact[j].add(mask);
      }
    }
    for(let j=0;j<regions.length;j++) {
      if(!(fixed[F]>>bit(j)&1)) continue;
      let mu=Infinity;
      const minimal=[];
      for(let X=1;X<=F;X++) if(fixed[X]>>bit(j)&1) {
        mu=Math.min(mu,popcount(X));
        if([...Array(k).keys()].every(i=>!(X>>i&1) || !(fixed[X&~(1<<i)]>>bit(j)&1))) minimal.push(X);
      }
      if(tu) {
        assert.equal(best[j],mu);
        for(const X of minimal) assert.ok(exact[j].has(X));
        pinnedCells++;
      } else if(minimal.some(X=>!exact[j].has(X))) otherMissing++;
    }
  }
  // 非全幺模结构中须出现没有 ±1 证书的极小钉死集，说明定理的条件不可去掉。
  assert.ok(pinnedCells>1000 && otherMissing>0,`全幺模钉死格 ${pinnedCells}，非全幺模反例 ${otherMissing}`);
});


test('定理 20：见证的雷数差可由外部区域补偿时，该线索在计入总雷数后仍是必需的',()=>{
  let compensated=0, changedTotal=0;
  for(let seed=1;compensated<400 && seed<20000;seed++) {
    const board=smallBoard(seed), {ns,clues,unknown,value,bombs,mines}=board, k=clues.length, F=(1<<(k+1))-1;
    const outside=unknown.filter(v=>!clues.some(c=>ns[c].includes(v)));
    if(!outside.length) continue;
    const {fixed,cover}=forcedByCells(board), n=unknown.length;
    const outMask=unknown.reduce((m,v,i)=>m|(outside.includes(v)?1<<i:0),0);
    const truth=unknown.reduce((m,v,i)=>m|(bombs[v]?1<<i:0),0), outMines=popcount(truth&outMask);
    for(let i=0;i<n;i++) {
      if(outMask>>i&1 || !(fixed[F]>>i&1)) continue;
      for(let t=0;t<k;t++) {
        // 只看外部区域以外的格：满足 C\{t}、翻转格 i，且雷数差 Δ 能由外部区域吸收。
        let found=false, shift=false;
        for(let x=0;x<1<<n && !found;x++) {
          if((x&outMask)!==(truth&outMask) || (x>>i&1)===(truth>>i&1)) continue;
          if(!clues.every((_,j)=>j===t || popcount(x&cover[j])===value[j])) continue;
          const delta=popcount(x&~outMask)-popcount(truth&~outMask);
          if(outMines-delta>=0 && outMines-delta<=outside.length) {found=true;shift=delta!==0;}
        }
        if(!found) continue;
        assert.equal(fixed[F&~(1<<t)]>>i&1,0);
        compensated++;
        changedTotal+=Number(shift);
      }
    }
  }
  assert.ok(compensated>=400 && changedTotal>50,`补偿 ${compensated} 次，其中改变雷数 ${changedTotal} 次`);
});
