'use strict';

// 穷举 k 条线索的全部核心候选（docs/difficulty-model.md §8）：线索的连通摆法（两条线索相距不超过 2 即相连）按平移
// 枚举、按 8 种对称去重；每种摆法枚举全部区域雷数（定理 2：区域雷数决定推理结论），在区域层面精确判定一轮的瓶颈层次。
// 可分片并行：--part i --parts n 只处理编号模 n 余 i 的摆法；各片输出合并后交给 add-block.cjs 复核入库。
// 用法：node scripts/cores/enumerate.cjs --clues 5 --layer weighted --part 0 --parts 1 --out e5-0.json
const fs=require('node:fs');
const {layerOf,canonical}=require('./judge.cjs');
const {solveLP}=require('../../engine/inference/certificate')();

function options(argv) {
  const o={clues:5,layer:'weighted',part:0,parts:1,out:'enumerate.json'};
  for(let i=0;i<argv.length;i+=2) o[argv[i].replace(/^--/,'')]=argv[i+1];
  return {...o,clues:+o.clues,part:+o.part,parts:+o.parts};
}

const ring=[[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
const near=[];for(let x=-2;x<=2;x++) for(let y=-2;y<=2;y++) if(x||y) near.push([x,y]);
const symmetries=[[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0],[-1,0,0,1],[1,0,0,-1],[0,1,1,0],[0,-1,-1,0]];
const shapeKey=pts=>{
  let best=null;
  for(const [a,b,c,d] of symmetries) {
    const q=pts.map(([x,y])=>[a*x+b*y,c*x+d*y]), mx=Math.min(...q.map(p=>p[0])), my=Math.min(...q.map(p=>p[1]));
    const key=q.map(([x,y])=>`${x-mx},${y-my}`).sort().join(';');
    if(best===null || key<best) best=key;
  }
  return best;
};

// 连通摆法（Redelmeier）：只向「之后」的格扩张，每种平移类恰好出现一次。
function* placements(k) {
  const key=(x,y)=>x*1000+y, cells=[], used=new Set([key(0,0)]);
  function* rec(untried) {
    if(cells.length===k) {yield cells.slice();return;}
    const list=untried.slice();
    while(list.length) {
      const c=list.pop(); cells.push(c);
      const add=[];
      for(const [a,b] of near) {
        const x=c[0]+a, y=c[1]+b, k2=key(x,y);
        if(y<0 || y===0 && x<0 || used.has(k2)) continue;
        used.add(k2); add.push([x,y]);
      }
      yield* rec([...list,...add]);
      for(const [x,y] of add) used.delete(key(x,y));
      cells.pop();
    }
  }
  yield* rec([[0,0]]);
}

// 区域层面的判定：A[t][j] 为线索 t 是否覆盖区域 j，size 为区域格数，truth 为区域雷数。
function pm1(A,d,known,Q) {
  const k=A.length, r=d.length;
  for(let code=1;code<3**k;code++) {
    let x=code; const w=[];
    for(let t=0;t<k;t++) {w.push([0,1,-1][x%3]);x=(x-x%3)/3;}
    let ok=true;
    for(let j=0;j<r && ok;j++) {
      if(known.has(j)) continue;
      let c=0; for(let t=0;t<k;t++) c+=w[t]*A[t][j];
      ok=j===Q ? d[j]*c>=1 : d[j] ? d[j]*c>=0 : c===0;
    }
    if(ok) return true;
  }
  return false;
}
function linear(A,d,known,Q) {
  const k=A.length, idx=d.map((_,j)=>j).filter(j=>!known.has(j)), bound=idx.filter(j=>d[j]), n=2*k+bound.length, M=[], b=[];
  for(const j of idx) {
    const line=new Array(n).fill(0);
    for(let t=0;t<k;t++) {line[t]+=A[t][j];line[k+t]-=A[t][j];}
    const q=bound.indexOf(j); if(q>=0) line[2*k+q]=-d[j];
    M.push(line); b.push(j===Q?d[j]:0);
  }
  return solveLP([...new Array(2*k).fill(1),...new Array(bound.length).fill(0)],M,b).status==='optimal';
}
// 被整数钉死的区域：枚举与线索值相符的全部区域雷数。
function pinned(A,size,n) {
  const k=A.length, r=size.length, lo=new Array(r).fill(1e9), hi=new Array(r).fill(-1), c=new Array(r).fill(0), rem=n.slice();
  const suffix=A.map(row=>{const o=new Array(r+1).fill(0);for(let j=r-1;j>=0;j--) o[j]=o[j+1]+row[j]*size[j];return o;});
  (function dfs(j) {
    if(j===r) {if(rem.every(x=>x===0)) c.forEach((x,q)=>{if(x<lo[q]) lo[q]=x;if(x>hi[q]) hi[q]=x;});return;}
    for(let x=0;x<=size[j];x++) {
      c[j]=x; let ok=true;
      for(let t=0;t<k;t++) {if(A[t][j]) rem[t]-=x;if(rem[t]<0 || rem[t]>suffix[t][j+1]) ok=false;}
      if(ok) dfs(j+1);
      for(let t=0;t<k;t++) if(A[t][j]) rem[t]+=x;
    }
    c[j]=0;
  })(0);
  return size.map((_,j)=>j).filter(j=>lo[j]===hi[j] && (lo[j]===0 || lo[j]===size[j]));
}
function classify(A,size,truth) {
  const n=A.map(row=>row.reduce((s,a,j)=>s+a*truth[j],0)), P=pinned(A,size,n);
  if(!P.length) return 3;
  const d=truth.map((x,j)=>x===size[j]?1:x===0?-1:0), known=new Set();
  for(const [layer,test] of [[0,Q=>pm1(A,d,known,Q)],[1,Q=>linear(A,d,known,Q)]]) {
    let grew=true;
    while(grew) {grew=false;for(const Q of P) if(!known.has(Q) && test(Q)) {known.add(Q);grew=true;}}
    if(known.size===P.length) return layer;
  }
  return 2;
}

function enumerate({clues:k,layer,part,parts}) {
  const want=layerOf[layer], seen=new Set(), found=new Set();
  let index=0, shapes=0, instances=0;
  for(const pos of placements(k)) {
    const key=shapeKey(pos);
    if(seen.has(key)) continue;
    seen.add(key);
    if((index++)%parts!==part) continue;
    shapes++;
    const clueSet=new Set(pos.map(p=>p.join())), owner=new Map();
    pos.forEach(([x,y],t)=>{for(const [a,b] of ring) {const c=`${x+a},${y+b}`;if(!clueSet.has(c)) owner.set(c,(owner.get(c)??0)|1<<t);}});
    const groups=new Map();
    for(const [c,m] of owner) {if(!groups.has(m)) groups.set(m,[]);groups.get(m).push(c.split(',').map(Number));}
    const masks=[...groups.keys()], size=masks.map(m=>groups.get(m).length), A=pos.map((_,t)=>masks.map(m=>m>>t&1));
    const truth=new Array(masks.length).fill(0);
    (function visit(j) {
      if(j===masks.length) {
        instances++;
        if(classify(A,size,truth)!==want) return;
        // 区域内取前 truth[j] 格为雷，写成核心文本；具体雷位不影响层次（定理 2）。
        const pts=[...pos.map(([x,y])=>[x,y,'0'])];
        masks.forEach((m,q)=>groups.get(m).forEach(([x,y],i)=>pts.push([x,y,i<truth[q]?'*':'.'])));
        const mx=Math.min(...pts.map(p=>p[0])), my=Math.min(...pts.map(p=>p[1]));
        const W=Math.max(...pts.map(p=>p[0]))-mx+1, H=Math.max(...pts.map(p=>p[1]))-my+1;
        const grid=Array.from({length:H},()=>new Array(W).fill(' '));
        for(const [x,y,t] of pts) grid[y-my][x-mx]=t;
        found.add(canonical(grid.map(r=>r.join('').replace(/\s+$/,'')).join('/')));
        return;
      }
      for(let x=0;x<=size[j];x++) {truth[j]=x;visit(j+1);}
      truth[j]=0;
    })(0);
  }
  return {layer,clues:k,part,parts,shapes,instances,cores:[...found]};
}

if(require.main===module) {
  const o=options(process.argv.slice(2)), t0=Date.now(), result=enumerate(o);
  fs.writeFileSync(o.out,JSON.stringify(result));
  console.log(JSON.stringify({...result,cores:result.cores.length,seconds:Math.round((Date.now()-t0)/1000)}));
}

module.exports={enumerate,classify,placements};
