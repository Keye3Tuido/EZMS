'use strict';

// 证书推导（docs/junction-theory.md 定理 21、22、38）：用线性规划直接求一组线索权重 y，
// 使加权和中目标格的系数绝对值超过松弛量。这类单个加权和推导（松弛为 0 的线性推导与需要取整的推导）
// 只要存在，规划就能找到，不依赖贪心或枚举权重。
function makeInferenceCertificate() {
  const EPS=1e-9;

  // 两阶段单纯形，Bland 规则防止循环：min cost·x，rows·x = rhs，x ≥ 0。
  function solveLP(cost,rows,rhs) {
    const m=rows.length, n=cost.length, width=n+m+1;
    const T=rows.map((row,i)=>{
      const sign=rhs[i]<0?-1:1, line=new Array(width).fill(0);
      row.forEach((v,j)=>{line[j]=sign*v;});
      line[n+i]=1;
      line[n+m]=sign*rhs[i];
      return line;
    });
    const basis=Array.from({length:m},(_,i)=>n+i);
    function pivot(r,col) {
      const p=T[r][col];
      for(let j=0;j<width;j++) T[r][j]/=p;
      for(let i=0;i<m;i++) if(i!==r && Math.abs(T[i][col])>EPS) {
        const f=T[i][col];
        for(let j=0;j<width;j++) T[i][j]-=f*T[r][j];
      }
      basis[r]=col;
    }
    function run(objective,allowed) {
      for(let iteration=0;iteration<20000;iteration++) {
        let enter=-1;
        for(let j=0;j<n+m && enter<0;j++) {
          if(!allowed(j) || basis.includes(j)) continue;
          let reduced=objective[j];
          for(let i=0;i<m;i++) reduced-=objective[basis[i]]*T[i][j];
          if(reduced<-EPS) enter=j;
        }
        if(enter<0) return 'optimal';
        let leave=-1, best=Infinity;
        for(let i=0;i<m;i++) if(T[i][enter]>EPS) {
          const ratio=T[i][n+m]/T[i][enter];
          if(ratio<best-EPS || Math.abs(ratio-best)<=EPS && basis[i]<basis[leave]) {best=ratio;leave=i;}
        }
        if(leave<0) return 'unbounded';
        pivot(leave,enter);
      }
      return 'limit';
    }
    if(run(Array.from({length:n+m},(_,j)=>Number(j>=n)),()=>true)!=='optimal') return {status:'limit'};
    const infeasibility=basis.reduce((s,b,i)=>s+(b>=n?T[i][n+m]:0),0);
    if(infeasibility>1e-7) return {status:'infeasible'};
    // 把仍在基中的人工变量换出；整行为零的约束是冗余的，保留其人工变量为 0。
    for(let i=0;i<m;i++) if(basis[i]>=n) {
      const col=[...Array(n).keys()].find(j=>Math.abs(T[i][j])>EPS);
      if(col!==undefined) pivot(i,col);
    }
    const objective=[...cost,...new Array(m).fill(0)];
    const status=run(objective,j=>j<n);
    if(status!=='optimal') return {status};
    const x=new Array(n).fill(0);
    for(let i=0;i<m;i++) if(basis[i]<n) x[basis[i]]=T[i][n+m];
    return {status:'optimal',x,value:cost.reduce((s,c,j)=>s+c*x[j],0)};
  }

  // 连分数还原单纯形顶点的有理坐标。
  function fraction(x) {
    const sign=x<0?-1:1;
    let v=Math.abs(x), h0=1, h1=0, k0=0, k1=1;
    for(let step=0;step<24;step++) {
      const a=Math.floor(v);
      [h0,h1]=[a*h0+h1,h0];
      [k0,k1]=[a*k0+k1,k0];
      if(Math.abs(Math.abs(x)-h0/k0)<1e-7 || k0>10000 || v-a<1e-12) break;
      v=1/(v-a);
    }
    return [sign*h0,k0];
  }
  const gcd=(a,b)=>{a=Math.abs(a);b=Math.abs(b);while(b) [a,b]=[b,a%b];return a;};

  // 只取与目标格经共有格相连的线索（定理 37 的分量）。总雷数行覆盖全部未知格，有它时全部线索都相连。
  function relevantRows(rows,target) {
    const local=rows.filter(row=>row.source!==-1), total=rows.find(row=>row.source===-1);
    if(total) return [...local,total];
    const byCell=new Map();
    local.forEach((row,i)=>{for(const v of row.vs) {if(!byCell.has(v)) byCell.set(v,[]);byCell.get(v).push(i);}});
    const picked=new Set(byCell.get(target)??[]), queue=[...picked];
    for(const i of queue) for(const v of local[i].vs) for(const j of byCell.get(v)) if(!picked.has(j)) {picked.add(j);queue.push(j);}
    const chosen=[...picked].sort((a,b)=>a-b).map(i=>local[i]);
    return total ? [...chosen,total] : chosen;
  }

  // 求钉死 target（取值 value）的单个加权和推导；不存在或规模超限时返回 null。
  function certificateProof(rows,target,value,{maxRows=32,maxRegions=96}={}) {
    const used=relevantRows(rows,target);
    if(!used.some(row=>row.vs.includes(target)) || used.length>maxRows) return null;
    const signature=new Map();
    used.forEach((row,i)=>{for(const v of row.vs) signature.set(v,(signature.get(v)??'')+','+i);});
    const regions=new Map();
    for(const [v,key] of signature) {
      if(!regions.has(key)) regions.set(key,{cells:[],rows:key.slice(1).split(',').map(Number)});
      regions.get(key).cells.push(v);
    }
    const list=[...regions.values()];
    if(list.length>maxRegions) return null;
    const k=used.length, r=list.length, Q=list.findIndex(region=>region.cells.includes(target));
    const sign=value?-1:1;
    // 变量：y⁺、y⁻（各 k 个）、t'（r 个，t'ⱼ = −min(0,cⱼ) 的上界）、s₁（r 个）、s₂。
    // cⱼ + t'ⱼ − s₁ⱼ = 0；sign·c_Q − Σ rhs·y − Σ capⱼ t'ⱼ − s₂ = 1，即 sign·c_Q − σ ≥ 1。
    const n=2*k+2*r+1, A=[], b=[];
    list.forEach((region,j)=>{
      const line=new Array(n).fill(0);
      for(const i of region.rows) {line[i]+=1;line[k+i]-=1;}
      line[2*k+j]=1;
      line[2*k+r+j]=-1;
      A.push(line);b.push(0);
    });
    const last=new Array(n).fill(0);
    for(const i of list[Q].rows) {last[i]+=sign;last[k+i]-=sign;}
    used.forEach((row,i)=>{last[i]-=row.rhs;last[k+i]+=row.rhs;});
    list.forEach((region,j)=>{last[2*k+j]-=region.cells.length;});
    last[n-1]=-1;
    A.push(last);b.push(1);
    const cost=[...new Array(2*k).fill(1),...new Array(2*r+1).fill(0)];
    const solved=solveLP(cost,A,b);
    if(solved.status!=='optimal') return null;
    // 有理化后用整数重新核算，推导是否成立只由精确算术决定。
    const parts=used.map((_,i)=>fraction(solved.x[i]-solved.x[k+i]));
    let denominator=1;
    for(const [,q] of parts) {denominator=denominator/gcd(denominator,q)*q;if(denominator>1e6) return null;}
    let weights=parts.map(([p,q])=>p*(denominator/q));
    const common=weights.reduce((g,w)=>gcd(g,w),0);
    if(!common) return null;
    weights=weights.map(w=>w/common);
    const coefficient=new Map();
    let rhs=0;
    used.forEach((row,i)=>{
      if(!weights[i]) return;
      rhs+=weights[i]*row.rhs;
      for(const v of row.vs) coefficient.set(v,(coefficient.get(v)??0)+weights[i]);
    });
    let min=0;
    for(const c of coefficient.values()) min+=Math.min(0,c);
    const slack=rhs-min, c=coefficient.get(target)??0;
    if(slack<0 || !(sign*c>slack)) return null;
    const eq=(row,w)=>({kind:'equation',row,k:w,terms:row.vs.map(v=>[v,w]),rhs:w*row.rhs,sources:[row.source]});
    let sum=null;
    used.forEach((row,i)=>{
      if(!weights[i]) return;
      const next=eq(row,weights[i]);
      if(!sum) {sum=next;return;}
      const all=new Map(sum.terms);
      for(const [v,w] of next.terms) all.set(v,(all.get(v)??0)+w);
      sum={kind:'sum',a:sum,b:next,terms:[...all].filter(([,w])=>w).sort(([x],[y])=>x-y),rhs:sum.rhs+next.rhs,
        sources:[...sum.sources,row.source]};
    });
    const vs=[...coefficient].filter(([,w])=>Number(w<0)===value && Math.abs(w)>slack).map(([v])=>v).sort((x,y)=>x-y);
    return {vs,value,level:2,kind:'linear',certificate:true,sources:sum.sources,inequality:sum,min,slack};
  }

  // 推理层次（定理 22）：0 为存在 {0,±1} 证书，1 为只存在实数证书，2 为整数推导；规模超限或 ±1 搜索未搜完时返回 null。
  // 证书相对真实雷数（mine(v) 为 0 或 1）写出：线索加权和的区域系数 c 在非端点区域为 0，在空区域 ≤0、满区域 ≥0，
  // 目标区域绝对值 ≥1。对任一实数可行解 x 有 Σc(x−x*)=0，各项同号，故目标被线性钉死（与 scripts/junction-lp.cjs 的
  // certificateLP 相同）。先按线索顺序深度优先搜索 {0,±1} 权重（可只用部分线索），某区域的线索都赋权后立即检查，
  // 节点超过预算时改看规划解是否恰为 ±1。
  // 层次只取决于相关线索、目标与取值、相关格的雷位和选项；生成时约九成调用重复，按这些内容缓存。
  const layerCache=new Map();
  function certificateLayer(rows,target,value,mine,options={}) {
    const {maxRows=48}=options;
    const used=relevantRows(rows,target);
    if(!used.some(row=>row.vs.includes(target)) || used.length>maxRows) return null;
    let key=target+'|'+value+'|'+(options.maxRegions??'')+'|'+(options.cap??'')+'|';
    for(const row of used) key+=row.source+':'+row.rhs+':'+row.vs.join('.')+'='+row.vs.map(v=>mine(v)).join('')+';';
    if(layerCache.has(key)) return layerCache.get(key);
    const layer=layerOf(used,target,value,mine,options);
    if(layerCache.size>=8192) layerCache.delete(layerCache.keys().next().value);
    layerCache.set(key,layer);
    return layer;
  }

  function layerOf(used,target,value,mine,{maxRegions=160,cap=200000}={}) {
    const signature=new Map();
    used.forEach((row,i)=>{for(const v of row.vs) signature.set(v,(signature.get(v)??'')+','+i);});
    const regions=new Map();
    for(const [v,key] of signature) {
      if(!regions.has(key)) regions.set(key,{cells:[],rows:key.slice(1).split(',').map(Number),mines:0});
      const region=regions.get(key);
      region.cells.push(v);
      region.mines+=mine(v);
    }
    const list=[...regions.values()];
    if(list.length>maxRegions) return null;
    const k=used.length, Q=list.findIndex(region=>region.cells.includes(target));
    // d=+1 为满区域，-1 为空区域，0 为非端点区域。
    const d=list.map(({cells,mines})=>mines===cells.length?1:mines===0?-1:0);
    if(d[Q]!==(value?1:-1)) return 2;
    const holds=c=>list.every((_,j)=>j===Q ? d[j]*c[j]>=1-1e-9 : d[j] ? d[j]*c[j]>=-1e-9 : Math.abs(c[j])<1e-9);
    const coefficients=w=>list.map(({rows})=>rows.reduce((s,i)=>s+w[i],0));
    const closeAt=Array.from({length:k},()=>[]);
    list.forEach((region,j)=>closeAt[Math.max(...region.rows)].push(j));
    // 先解线性规划：无解时不存在任何证书（±1 证书也是可行解），恰为 ±1 时已得到 ±1 证书，两种情形都不必搜索；
    // 结论与先搜索后解规划相同。
    const bound=list.map((_,j)=>j).filter(j=>d[j]);
    const n=2*k+bound.length, A=[], b=[];
    list.forEach((region,j)=>{
      const line=new Array(n).fill(0);
      for(const i of region.rows) {line[i]+=1;line[k+i]-=1;}
      const s=bound.indexOf(j);
      if(s>=0) line[2*k+s]=-d[j];
      A.push(line);b.push(j===Q?d[j]:0);
    });
    const solved=solveLP([...new Array(2*k).fill(1),...new Array(bound.length).fill(0)],A,b);
    if(solved.status!=='optimal') return 2;
    const real=used.map((_,i)=>solved.x[i]-solved.x[k+i]);
    if(real.every(x=>Math.abs(x)<1e-7 || Math.abs(Math.abs(x)-1)<1e-7) && holds(coefficients(real))) return 0;
    // 各区域的系数和随线索权重增量维护，检查区域时不再逐条重加；搜索顺序与节点数不变。
    const w=new Int8Array(k), sum=new Int32Array(list.length), regionsOf=Array.from({length:k},()=>[]);
    list.forEach((region,j)=>{for(const i of region.rows) regionsOf[i].push(j);});
    const setWeight=(i,x)=>{
      const delta=x-w[i];
      if(delta) for(const j of regionsOf[i]) sum[j]+=delta;
      w[i]=x;
    };
    const closed=j=>{
      const c=sum[j];
      return j===Q ? d[j]*c>=1 : d[j] ? d[j]*c>=0 : c===0;
    };
    let nodes=0, plain=false;
    (function search(i) {
      if(plain || ++nodes>cap) return;
      if(i===k) {plain=true;return;}
      const closing=closeAt[i];
      for(const x of [0,1,-1]) {
        setWeight(i,x);
        let ok=true;
        for(const j of closing) if(!closed(j)) {ok=false;break;}
        if(ok) search(i+1);
        if(plain) return;
      }
      setWeight(i,0);
    })(0);
    if(plain) return 0;
    const capped=nodes>cap;

    // 搜索达到节点上限时没有搜完，不能断定不存在 ±1 证书：返回 null（未知），由调用方保留引擎证明的层次、
    // 也不据此降层；只有搜完仍找不到 ±1 证书才判为加权线性。
    return capped ? null : 1;
  }

  return {solveLP,certificateProof,certificateLayer};
}

if(typeof module!=='undefined') module.exports=makeInferenceCertificate;
