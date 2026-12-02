// 对 docs/junction-theory.md 中各定理做证伪检验：结论已有证明，这里用独立计算尝试找反例。
const test=require('node:test');
const assert=require('node:assert/strict');
const engine=require('../engine/index');
const {enumerateJunctions,moduleOf,incidence,exchangeRules,pivotCounts}=require('../scripts/build-junction-table.cjs');
const {random}=require('../engine/board')();

const ring=[[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
const adjacent=(a,b)=>Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]))===1;
function shapeKey(points) {
  let best;
  for(let t=0;t<8;t++) {
    const q=points.map(([x,y])=>{if(t&4) [x,y]=[y,x];return [t&1?-x:x,t&2?-y:y];});
    const dx=Math.min(...q.map(p=>p[0])), dy=Math.min(...q.map(p=>p[1]));
    const key=q.map(([x,y])=>`${x-dx},${y-dy}`).sort().join(' ');
    if(!best || key<best) best=key;
  }
  return best;
}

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

// 随机小盘：枚举未开格的全部布局，对每个线索子集（含总雷数）求被钉死的格。
function smallBoard(seed) {
  const w=4,h=5,ns=engine.adj(w,h),next=random(seed);
  for(;;) {
    const bombs=ns.map(()=>next(100)<28), mines=bombs.filter(Boolean).length;
    const safe=ns.map((_,v)=>v).filter(v=>!bombs[v]);
    const clues=safe.filter(()=>next(100)<55);
    const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v));
    if(!mines || clues.length<4 || clues.length>8 || unknown.length>13) continue;
    const value=clues.map(c=>ns[c].filter(v=>bombs[v]).length);
    return {ns,bombs,mines,clues,unknown,value};
  }
}

function forcedByCells({ns,mines,clues,unknown,value}) {
  // fixed[X] 为子集 X 钉死的未开格位掩码；X 的末位是总雷数。
  const k=clues.length, n=unknown.length, sat=new Uint16Array(1<<n);
  const cover=clues.map(c=>unknown.reduce((m,v,i)=>m|(ns[c].includes(v)?1<<i:0),0));
  const bits=m=>{let c=0;for(;m;m&=m-1) c++;return c;};
  for(let x=0;x<1<<n;x++) {
    let s=0;
    for(let i=0;i<k;i++) if(bits(x&cover[i])===value[i]) s|=1<<i;
    if(bits(x)===mines) s|=1<<k;
    sat[x]=s;
  }
  const full=(1<<n)-1, fixed=new Uint16Array(1<<(k+1));
  for(let X=0;X<1<<(k+1);X++) {
    let and=full, or=0;
    for(let x=0;x<1<<n;x++) if((sat[x]&X)===X) {and&=x;or|=x;}
    fixed[X]=(~(and^or))&full;
  }
  return {fixed,cover};
}

function forcedByClasses({mines,clues,unknown,value},cover,X) {
  // 只用抽象结构：未开格按覆盖它的线索分组，枚举各组雷数。
  const k=clues.length, owner=unknown.map((_,i)=>cover.reduce((m,c,j)=>m|((c>>i&1)<<j),0)|1<<k);
  const keys=[...new Set(owner.map(m=>m&X))], sizes=keys.map(key=>owner.filter(m=>(m&X)===key).length);
  const low=sizes.map(()=>Infinity), high=sizes.map(()=>-Infinity), counts=sizes.map(()=>0);
  (function visit(r) {
    if(r===keys.length) {
      for(let j=0;j<=k;j++) if(X>>j&1) {
        const total=keys.reduce((s,key,i)=>s+((key>>j&1)?counts[i]:0),0);
        if(total!==(j===k?mines:value[j])) return;
      }
      counts.forEach((c,i)=>{low[i]=Math.min(low[i],c);high[i]=Math.max(high[i],c);});
      return;
    }
    for(let c=0;c<=sizes[r];c++) {counts[r]=c;visit(r+1);}
  })(0);
  return unknown.reduce((m,_,i)=>{
    const r=keys.indexOf(owner[i]&X);
    return m|(low[r]===high[r] && (low[r]===0 || low[r]===sizes[r]) ? 1<<i : 0);
  },0);
}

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
  const {minimumClues,regionsOf,bipartiteSides}=require('../scripts/junction-flow.cjs');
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
  const {sealedParts,countVectors}=require('../scripts/junction-parts.cjs');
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

// 与 forcedByCells 相同，但只保留在已知格 known 上与真实布局一致的布局。
function forcedGiven({ns,bombs,mines,clues,unknown,value},known) {
  const k=clues.length, n=unknown.length, bits=m=>{let c=0;for(;m;m&=m-1) c++;return c;};
  const cover=clues.map(c=>unknown.reduce((m,v,i)=>m|(ns[c].includes(v)?1<<i:0),0));
  const truth=unknown.reduce((m,v,i)=>m|(bombs[v]?1<<i:0),0), full=(1<<n)-1;
  const layouts=[];
  for(let x=0;x<1<<n;x++) {
    if((x&known)!==(truth&known)) continue;
    let s=0;
    for(let i=0;i<k;i++) if(bits(x&cover[i])===value[i]) s|=1<<i;
    if(bits(x)===mines) s|=1<<k;
    layouts.push([x,s]);
  }
  const fixed=new Uint16Array(1<<(k+1));
  for(let X=0;X<1<<(k+1);X++) {
    let and=full, or=0;
    for(const [x,s] of layouts) if((s&X)===X) {and&=x;or|=x;}
    fixed[X]=~(and^or)&full;
  }
  return fixed;
}

const popcount=m=>{let c=0;for(;m;m&=m-1) c++;return c;};
function necessary(fixed,i,F) {
  // 定理 8 的 W：去掉 t 后不再钉死格 i 的线索 t。
  let W=0;
  for(let t=0;(1<<t)<=F;t++) if(F>>t&1 && !(fixed[F&~(1<<t)]>>i&1)) W|=1<<t;
  return W;
}
function minimumOf(fixed,i,F) {
  let best=Infinity;
  for(let X=0;X<=F;X++) if(fixed[X]>>i&1) best=Math.min(best,popcount(X));
  return best;
}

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
  const {minimumCluesWithTotal,regionsOf,bipartiteSides}=require('../scripts/junction-flow.cjs');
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
  const {totallyUnimodular}=require('../scripts/junction-parts.cjs');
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

// 只用线索（不含总雷数）的钉死表：先按满足的条件集合汇总布局，再对超集做与、或的子集和变换。
function forcedByClues(ns,clues,unknown,value) {
  const k=clues.length, n=unknown.length, full=(1<<n)-1;
  const cover=clues.map(c=>unknown.reduce((m,v,i)=>m|(ns[c].includes(v)?1<<i:0),0));
  const and=new Int32Array(1<<k).fill(full), or=new Int32Array(1<<k);
  for(let x=0;x<1<<n;x++) {
    let s=0;
    for(let i=0;i<k;i++) if(popcount(x&cover[i])===value[i]) s|=1<<i;
    and[s]&=x;or[s]|=x;
  }
  for(let b=0;b<k;b++) for(let X=0;X<1<<k;X++) if(!(X>>b&1)) {and[X]&=and[X|1<<b];or[X]|=or[X|1<<b];}
  return Array.from(and,(a,X)=>~(a^or[X])&full);
}

test('定理 18、19：全幺模结构中每个极小钉死集都有 ±1 证书，最少线索数等于 {0,±1} 证书的最小支撑',()=>{
  const {totallyUnimodular}=require('../scripts/junction-parts.cjs');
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

test('定理 21、22：全幺模结构的最少线索数等于证书规划的最优值；一般结构中规划不可行的钉死格需要整数推理',()=>{
  const {totallyUnimodular}=require('../scripts/junction-parts.cjs');
  const {certificateLP}=require('../scripts/junction-lp.cjs');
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
  const {totallyUnimodular}=require('../scripts/junction-parts.cjs');
  const {certificateLP}=require('../scripts/junction-lp.cjs');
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
  const {sealedParts,countVectors,totallyUnimodular}=require('../scripts/junction-parts.cjs');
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
  const {countVectors}=require('../scripts/junction-parts.cjs');
  const {certificateLP}=require('../scripts/junction-lp.cjs');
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
  const {totallyUnimodular}=require('../scripts/junction-parts.cjs');
  const {solveLP}=require('../scripts/junction-lp.cjs');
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
  const {totallyUnimodular}=require('../scripts/junction-parts.cjs');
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

test('定理 30：全幺模一侧固定边界取值时，内部雷数之和的相邻取值之差不超过 max(1,秩−1)；外部区域足够大时区间摘要即可',()=>{
  const {totallyUnimodular}=require('../scripts/junction-parts.cjs');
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
  const {totallyUnimodular}=require('../scripts/junction-parts.cjs');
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
  const {induced,placements}=require('../scripts/junction-place.cjs');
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
  const {induced,placements}=require('../scripts/junction-place.cjs');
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

test('定理 44：计入总雷数时，μ_K(v) 可由 v 所在分量的翻转摘要与其余各分量的雷数摘要合成',()=>{
  const next=random(149);
  let checks=0, multi=0, needsTotal=0;
  for(let seed=1;checks<2000 && seed<200000;seed++) {
    // 6×3 宽盘：线索稀疏时常分成互不相连的分量，未开格取全部非线索格以计入总雷数。
    const ns=engine.adj(6,3), draw=random(seed), bombs=ns.map(()=>draw(100)<25);
    const clues=ns.map((_,v)=>v).filter(v=>!bombs[v] && draw(100)<30);
    const unknown=ns.map((_,v)=>v).filter(v=>!clues.includes(v)), mines=bombs.filter(Boolean).length;
    if(clues.length<2 || unknown.length>15 || !mines) continue;
    const value=clues.map(c=>ns[c].filter(v=>bombs[v]).length);
    const k=clues.length, n=unknown.length, F=(1<<(k+1))-1, full=(1<<n)-1;
    const cover=clues.map(c=>unknown.reduce((m,v,i)=>m|(ns[c].includes(v)?1<<i:0),0));
    const truth=unknown.reduce((m,v,i)=>m|(bombs[v]?1<<i:0),0);
    const component=new Array(n).fill(-1);
    let label=0;
    for(let s0=0;s0<n;s0++) {
      if(component[s0]>=0 || !cover.some(c=>c>>s0&1)) continue;
      const queue=[s0];component[s0]=label;
      for(const i of queue) for(const c of cover) if(c>>i&1) for(let q=0;q<n;q++) if(c>>q&1 && component[q]<0) {component[q]=label;queue.push(q);}
      label++;
    }
    const outside=component.filter(c=>c<0).length;
    const cellsOf=g=>component.reduce((m,c,i)=>m|(c===g?1<<i:0),0);
    const cluesOf=g=>clues.reduce((m,_,j)=>m|(cover[j]&cellsOf(g)?1<<j:0),0);
    const sat=new Uint16Array(1<<n);
    for(let x=0;x<1<<n;x++) {
      for(let i=0;i<k;i++) if(popcount(x&cover[i])===value[i]) sat[x]|=1<<i;
      if(popcount(x)===mines) sat[x]|=1<<k;
    }
    const linked=[...Array(n).keys()].filter(i=>component[i]>=0);
    for(let trial=0;trial<4;trial++) {
      const v=linked[next(linked.length)], K=linked.filter(i=>i!==v && next(2)).reduce((m,i)=>m|1<<i,0);
      // 逐格穷举：v 须被 (C̄,K) 钉死。
      const and=new Int32Array(F+1).fill(full), or=new Int32Array(F+1);
      for(let x=0;x<1<<n;x++) if((x&K)===(truth&K)) {and[sat[x]]&=x;or[sat[x]]|=x;}
      for(let b=0;b<=k;b++) for(let X=0;X<=F;X++) if(!(X>>b&1)) {and[X]&=and[X|1<<b];or[X]|=or[X|1<<b];}
      if((and[F]^or[F])>>v&1) continue;
      let mu=Infinity, withoutTotal=Infinity;
      for(let X=1;X<=F;X++) if(!((and[X]^or[X])>>v&1)) {mu=Math.min(mu,popcount(X));if(!(X>>k&1)) withoutTotal=Math.min(withoutTotal,popcount(X));}
      // 摘要：分量 g、线索子集 X_g 下，在 K 上与真实一致的取值的雷数集合；v 的分量只取翻转 v 的取值。
      const summary=(g,flip)=>{
        const V=cellsOf(g), Cg=cluesOf(g), out=[];
        for(let X=Cg;;X=(X-1)&Cg) {
          const set=new Set();
          for(let x=0;x<1<<n;x++) {
            if(x&~V || (x&K&V)!==(truth&K&V) || (sat[x]&X)!==X) continue;
            if(flip && (x>>v&1)===(truth>>v&1)) continue;
            set.add(popcount(x));
          }
          out.push({m:popcount(X),set:[...set]});
          if(!X) break;
        }
        return out;
      };
      const a=component[v], own=summary(a,true), others=[...Array(label).keys()].filter(g=>g!==a).map(g=>summary(g,false));
      // 不用总雷数：只看 v 的分量（定理 37）。
      let composed=Math.min(...own.filter(e=>!e.set.length).map(e=>e.m));
      // 用总雷数：把其余分量的摘要逐个合并为「线索数 → 可能雷数和」的组合。
      let combos=[{m:0,sums:new Set([0])}];
      for(const list of others) {
        const grown=[];
        for(const c of combos) for(const e of list) {
          const sums=new Set();
          for(const x of c.sums) for(const y of e.set) sums.add(x+y);
          grown.push({m:c.m+e.m,sums});
        }
        combos=grown;
      }
      for(const e of own) for(const c of combos) {
        const total=e.m+c.m+1;
        if(total>=composed) continue;
        const flippable=e.set.some(y=>[...c.sums].some(z=>mines-y-z>=0 && mines-y-z<=outside));
        if(!flippable) composed=total;
      }
      assert.equal(composed,mu);
      checks++;
      multi+=Number(label>=2);
      needsTotal+=Number(withoutTotal>mu);
    }
  }
  assert.ok(checks>=2000 && multi>200 && needsTotal>30,`检验 ${checks}，多分量 ${multi}，需总雷数 ${needsTotal}`);
});

test('定理 45、46：槽位分离的链式分段放置，动态规划计数等于整体穷举，抽样落在合法放置上且近似均匀',()=>{
  const {induced,chainPlacements}=require('../scripts/junction-place.cjs');
  // 10×3 棋盘，三段各两条线索；槽为第 0～2、3～5、7～9 列，第 0、2 段的槽相距 5，第 6 列不属于任何槽。
  const w=10, h=3, next=random(151);
  const column=(a,b)=>[...Array(w*h).keys()].filter(v=>v%w>=a && v%w<=b);
  const slots=[column(0,2),column(3,5),column(7,9)], parts=[[0,1],[2,3],[4,5]];
  const same=(got,want)=>got.size===want.size && [...want].every(([key,size])=>got.get(key)===size);
  let structures=0, multiple=0, uniform=false;
  while(structures<6) {
    const cells=slots.flatMap(slot=>{const pick=slot.slice().sort(()=>next(3)-1);return pick.slice(0,2);});
    const map=induced(w,h,cells), regions=[...map].map(([key,size])=>({owners:key.split(',').map(Number),size}));
    const pairs=slots.map(slot=>slot.flatMap(a=>slot.filter(b=>b!==a).map(b=>[a,b])));
    let brute=0;
    for(const a of pairs[0]) for(const b of pairs[1]) for(const c of pairs[2])
      if(same(induced(w,h,[...a,...b,...c]),map)) brute++;
    const {count}=chainPlacements(w,h,{k:6,regions},parts,slots);
    assert.equal(count,brute);
    assert.ok(count>=1);
    for(const sample of chainPlacements(w,h,{k:6,regions},parts,slots,{draw:next,samples:5}).samples) {
      assert.ok(same(induced(w,h,sample),map));
      parts.forEach((part,j)=>part.forEach(t=>assert.ok(slots[j].includes(sample[t]))));
    }
    multiple+=Number(count>1);
    // 均匀性：合法放置数在 2～12 之间时抽样 3000 次，每个放置的频数在期望值的 0.6～1.4 倍之内。
    if(!uniform && count>=2 && count<=12) {
      const freq=new Map();
      for(const sample of chainPlacements(w,h,{k:6,regions},parts,slots,{draw:next,samples:3000}).samples) {
        const key=sample.join(',');
        freq.set(key,(freq.get(key)??0)+1);
      }
      assert.equal(freq.size,count);
      for(const f of freq.values()) assert.ok(f>0.6*3000/count && f<1.4*3000/count);
      uniform=true;
    }
    structures++;
  }
  assert.ok(multiple>0 && uniform);
});

test('定理 38：引擎的计数、作差与零松弛线性推导都是实数证书；松弛为正的推导、取整割与归结才可能证出整数推导层的格',()=>{
  const {certificateLP}=require('../scripts/junction-lp.cjs');
  let steps=0, realKinds=0, integerOnly=0;
  for(let seed=1;seed<3000;seed++) {
    const {ns,bombs,mines,clues,unknown,value}=smallBoard(seed);
    const visible=ns.map((_,v)=>clues.includes(v)?value[clues.indexOf(v)]:-1);
    const board={w:4,h:5,ns,bombs,mines,clues:ns.map(r=>r.filter(v=>bombs[v]).length),opening:clues,first:clues[0],seed};
    const report=engine.verify(board,{w:4,h:5,mines},{certify:true,trace:true,visible});
    const known=new Set();
    for(const step of report.trace) {
      // 以本步所用线索为 X、本轮此前确认的格为已知格，求 X 上的证书规划。
      const U=unknown.filter(v=>!known.has(v));
      const knownMines=v=>known.has(v) && bombs[v];
      const rows=step.sources.map(t=>t<0 ? {cells:U,rhs:mines-[...known].filter(v=>bombs[v]).length} :
        {cells:ns[t].filter(v=>U.includes(v)),rhs:value[clues.indexOf(t)]-ns[t].filter(knownMines).length});
      const groups=new Map();
      for(const v of U) {
        const key=rows.map((r,i)=>r.cells.includes(v)?i:'').join(',');
        if(!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(v);
      }
      const regions=[...groups.values()];
      const A=rows.map(r=>regions.map(g=>Number(r.cells.includes(g[0]))));
      const target=regions.findIndex(g=>g.includes(step.vs[0]));
      const real=certificateLP(A,regions.map(g=>g.length),regions.map(g=>g.filter(v=>bombs[v]).length),target).status==='optimal';
      const linearKind=step.kind==='count' || step.kind==='difference' || step.kind==='linear' && step.slack===0;
      if(linearKind) {assert.ok(real,`${step.kind} 推导的线索集应线性钉死目标`);realKinds++;}
      if(!real) {assert.ok(!linearKind);integerOnly++;}
      steps++;
      for(const v of [...(step.safe??[]),...(step.mines??[])]) known.add(v);
      if(step.commit) break;
    }
  }
  assert.ok(steps>10000 && realKinds>10000 && integerOnly>20,`步骤 ${steps}，线性类 ${realKinds}，整数层 ${integerOnly}`);
});

test('定理 47：带宽为 r 的分段放置，动态规划计数等于整体穷举；带宽取小时计数会出错',()=>{
  const {induced,chainPlacements}=require('../scripts/junction-place.cjs');
  const next=random(157);
  const same=(got,want)=>got.size===want.size && [...want].every(([key,size])=>got.get(key)===size);
  let structures=0, wrongWithSmallBand=0, uniform=false;
  // 槽为宽 1 列的竖条：相隔两段的槽距离为 2，相隔三段才达到 3，所以 r=2（推论 47.1）。
  for(const [w,h,perSlot] of [[6,4,1],[4,4,2]]) {
    const slots=[...Array(w).keys()].map(x=>[...Array(h).keys()].map(y=>x+y*w));
    const parts=slots.map((_,j)=>[...Array(perSlot).keys()].map(i=>j*perSlot+i)), k=w*perSlot;
    const options=slots.map(slot=>perSlot===1 ? slot.map(v=>[v]) : slot.flatMap(a=>slot.filter(b=>b!==a).map(b=>[a,b])));
    for(let n=0;n<6;n++) {
      const cells=options.flatMap(list=>list[next(list.length)]);
      const map=induced(w,h,cells), regions=[...map].map(([key,size])=>({owners:key.split(',').map(Number),size}));
      let brute=0;
      (function visit(j,acc) {
        if(j===options.length) {if(same(induced(w,h,acc),map)) brute++;return;}
        for(const o of options[j]) visit(j+1,[...acc,...o]);
      })(0,[]);
      const result=chainPlacements(w,h,{k,regions},parts,slots,{radius:2,draw:next,samples:20});
      assert.equal(result.count,brute);
      for(const sample of result.samples) assert.ok(same(induced(w,h,sample),map));
      wrongWithSmallBand+=Number(chainPlacements(w,h,{k,regions},parts,slots,{radius:1}).count!==brute);
      if(!uniform && brute>=2 && brute<=10) {
        const freq=new Map();
        for(const sample of chainPlacements(w,h,{k,regions},parts,slots,{radius:2,draw:next,samples:3000}).samples) {
          const key=sample.join(',');
          freq.set(key,(freq.get(key)??0)+1);
        }
        assert.equal(freq.size,brute);
        for(const f of freq.values()) assert.ok(f>0.6*3000/brute && f<1.4*3000/brute);
        uniform=true;
      }
      structures++;
    }
  }
  assert.ok(structures===12 && wrongWithSmallBand>0 && uniform,`带宽取 1 出错 ${wrongWithSmallBand} 次`);
});

test('求解器修复：整数推导层的格由取整推导写出，引擎不再在可解局面上中止',()=>{
  // 496：最少钉死集只能靠整数推导（原返回 minimum-unavailable）；889：同组线索中有格写不出技巧证明（原返回
  // batch-unavailable）；906：本轮剩余的格只能靠整数推导（原返回 stuck）。
  const D=require('../engine/board')(), model=require('../engine/constraints')(D);
  for(const seed of [496,889,906]) {
    const {ns,bombs,mines,clues,value}=smallBoard(seed);
    const visible=ns.map((_,v)=>clues.includes(v)?value[clues.indexOf(v)]:-1);
    const board={w:4,h:5,ns,bombs,mines,clues:ns.map(r=>r.filter(v=>bombs[v]).length),opening:clues,first:clues[0],seed};
    const report=engine.verify(board,{w:4,h:5,mines},{certify:true,visible,trace:true});
    assert.equal(report.status,'passed',`种子 ${seed}`);
    // 三处都由带 ±2 权重的取整推导写出公式，不需要退回分情况穷举。
    assert.ok(report.trace.every(move=>move.kind!=='enumeration'),`种子 ${seed}`);
    assert.ok(report.trace.some(move=>move.kind==='linear' && move.slack>0),`种子 ${seed}`);
  }
  // 卡住的局面在卡住时确实没有可确定的格。
  let stuck=0;
  for(let seed=1;seed<=600;seed++) {
    const {ns,bombs,mines,clues,value}=smallBoard(seed);
    const visible=ns.map((_,v)=>clues.includes(v)?value[clues.indexOf(v)]:-1);
    const board={w:4,h:5,ns,bombs,mines,clues:ns.map(r=>r.filter(v=>bombs[v]).length),opening:clues,first:clues[0],seed};
    const p={w:4,h:5,mines}, report=engine.verify(board,p,{certify:true,visible,trace:true});
    assert.ok(report.status==='passed' || report.status==='stuck',`种子 ${seed} 返回 ${report.status}`);
    if(report.status!=='stuck') continue;
    const view=visible.slice(), marks=new Set();
    for(const move of report.trace) {for(const v of move.mines) marks.add(v);for(const v of move.safe) D.reveal(board,view,v,marks);}
    const context=model.constraints(p,view,marks,ns), judged=model.classifyRows(view,context,1e7,true);
    assert.deepEqual(context.unknown.filter(v=>judged.state[v]==='safe' || judged.state[v]==='mine'),[]);
    stuck++;
  }
  assert.ok(stuck>50);
});
