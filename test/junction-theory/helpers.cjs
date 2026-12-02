// 本目录各测试文件共用的常量、棋局样例与辅助函数。
const engine=require('../../engine/index');
const {enumerateJunctions,moduleOf,incidence,exchangeRules,pivotCounts}=require('../../scripts/build-junction-table.cjs');
const {random}=require('../../engine/board')();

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

module.exports={engine,enumerateJunctions,moduleOf,incidence,exchangeRules,pivotCounts,random,ring,adjacent,shapeKey,smallBoard,forcedByCells,forcedByClasses,forcedGiven,popcount,necessary,minimumOf,forcedByClues};
