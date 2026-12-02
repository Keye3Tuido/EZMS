const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,random,smallBoard,popcount}=require('./helpers.cjs');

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
  const {induced,chainPlacements}=require('../../scripts/junction-place.cjs');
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
  const {certificateLP}=require('../../scripts/junction-lp.cjs');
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
  const {induced,chainPlacements}=require('../../scripts/junction-place.cjs');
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
  const D=require('../../engine/board')(), model=require('../../engine/constraints')(D);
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

test('定理 21、38：证书规划找到每个存在的单个加权和推导，且给出的结论都正确',()=>{
  const board=require('../../engine/board')(), model=require('../../engine/constraints')(board);
  const {certificateProof}=require('../../engine/inference/certificate')();
  const next=random(7);
  let cases=0;
  for(let seed=1;seed<=800;seed++) {
    const {ns,bombs,mines,clues,value}=smallBoard(seed);
    const visible=ns.map((_,v)=>clues.includes(v)?value[clues.indexOf(v)]:-1);
    const context=model.constraints({w:4,h:5,mines},visible,new Set(),ns);
    for(let trial=0;trial<3;trial++) {
      const rows=context.rows.filter(()=>next(2));
      if(!rows.length || rows.length>6) continue;
      const target=context.unknown[next(context.unknown.length)], truth=Number(bombs[target]);
      // 逐一检查权重 −2～2 的全部组合，判断是否存在单个加权和推导。
      let exists=false;
      for(let code=1;code<5**rows.length && !exists;code++) {
        const c=new Map();
        let rhs=0, rest=code;
        for(const row of rows) {
          const w=rest%5-2;
          rest=Math.floor(rest/5);
          if(!w) continue;
          rhs+=w*row.rhs;
          for(const v of row.vs) c.set(v,(c.get(v)??0)+w);
        }
        let min=0;
        for(const x of c.values()) min+=Math.min(0,x);
        const k=c.get(target)??0;
        exists=rhs-min>=0 && (truth?-k:k)>rhs-min;
      }
      const proof=certificateProof(rows,target,truth);
      if(proof) for(const v of proof.vs) assert.equal(Number(bombs[v]),proof.value);
      if(exists) {assert.ok(proof,`种子 ${seed}`);cases++;}
    }
  }
  assert.ok(cases>500);
});
