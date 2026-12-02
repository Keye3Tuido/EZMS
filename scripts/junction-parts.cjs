'use strict';
const {certificateLP}=require('./junction-lp.cjs');
// 定理 15（docs/junction-theory.md）：封闭零件。模块内每条线索都有局部见证时，
// 只要见证改动的格子保持私有，零件在任意棋盘上的最少线索数都恰为 k。

// 关联矩阵：线索 i 拥有区域 R 时为 1。与打表脚本相同，单独定义以免两个脚本互相加载。
function incidence({owners,regions}) {
  return owners.map((_,i)=>regions.map(({owners:o})=>Number(o.includes(i))));
}

// 模块全部区域雷数向量。
function countVectors(regions) {
  const out=[], c=Array(regions.length).fill(0);
  (function visit(i) {
    if(i===regions.length) {out.push(Int8Array.from(c));return;}
    for(let x=0;x<=regions[i].size;x++) {c[i]=x;visit(i+1);}
  })(0);
  return out;
}

// 按 key 分组，记录每组各区域雷数的最小值和最大值，以及取到它们的向量。
function ranges(vectors,keys) {
  const groups=new Map();
  for(const [i,c] of vectors.entries()) {
    let e=groups.get(keys[i]);
    if(!e) groups.set(keys[i],e={low:Int8Array.from(c),high:Int8Array.from(c),sample:Array.from(c)});
    else for(let j=0;j<c.length;j++) {
      if(c[j]<e.low[j]) e.low[j]=c[j];
      if(c[j]>e.high[j]) e.high[j]=c[j];
    }
  }
  return groups;
}

// 是否存在一组 ±1 权，使 k 条线索相加取到上界并钉死目标区域（定理 11 的推理形式）。
function alternating(A,regions,values,target,mine) {
  const k=A.length;
  for(let mask=0;mask<1<<k;mask++) {
    const sign=A.map((_,t)=>mask>>t&1?-1:1);
    const coef=regions.map((_,j)=>A.reduce((s,row,t)=>s+sign[t]*row[j],0));
    const sum=values.reduce((s,n,t)=>s+sign[t]*n,0);
    const upper=coef.reduce((s,c,j)=>s+Math.max(0,c)*regions[j].size,0);
    if(sum===upper && coef[target]!==0 && coef[target]>0===mine) return true;
  }
  return false;
}

// 模块单独存在时的封闭零件：数字取值下被全部 k 条线索钉死、且去掉任一条都能翻转的区域。
function sealedParts(layout) {
  const {owners,regions}=layout, A=incidence(layout), k=owners.length;
  const vectors=countVectors(regions);
  const values=vectors.map(c=>A.map(row=>row.reduce((s,a,j)=>s+a*c[j],0)));
  const without=(n,t)=>n.map((x,i)=>i===t?'*':x).join(',');
  const full=ranges(vectors,values.map(n=>n.join(',')));
  const dropped=owners.map((_,t)=>ranges(vectors,values.map(n=>without(n,t))));
  const parts=[];
  for(const [key,{low,high,sample}] of full) {
    const n=key.split(',').map(Number);
    for(let R=0;R<regions.length;R++) {
      if(low[R]!==high[R] || low[R]!==0 && low[R]!==regions[R].size) continue;
      const b=low[R];
      if(!dropped.every((groups,t)=>{const e=groups.get(without(n,t));return e.low[R]!==b || e.high[R]!==b;})) continue;
      // 推导层次（定理 22）：±1 推导；否则看证书规划是否可行，区分加权线性推导与整数推导。
      // 规划只依赖被钉死区域的取值，任取一个可行向量作为真实雷数即可（见定理 25 后的说明）。
      const pm1=alternating(A,regions,n,R,b>0);
      const layer=pm1 ? 'pm1' : certificateLP(A,regions.map(r=>r.size),sample,R).status==='optimal' ? 'weighted' : 'integer';
      parts.push({values:n,region:R,mine:b>0,hub:regions[R].owners.length===k,alternating:pm1,layer});
    }
  }
  return parts;
}

// Ghouila-Houri 判据：0/1 矩阵全幺模，当且仅当每个行子集都有 ±1 签名使各列和在 −1 到 1 之间。
function totallyUnimodular(A) {
  const k=A.length, r=A[0].length;
  for(let S=1;S<1<<k;S++) {
    const rows=[...Array(k).keys()].filter(i=>S>>i&1);
    let found=false;
    for(let m=0;m<1<<rows.length && !found;m++) {
      found=true;
      for(let j=0;j<r && found;j++) {
        const sum=rows.reduce((s,i,q)=>s+(m>>q&1?-1:1)*A[i][j],0);
        if(Math.abs(sum)>1) found=false;
      }
    }
    if(!found) return false;
  }
  return true;
}

function partSummary(layout) {
  const parts=sealedParts(layout);
  const count=filter=>parts.filter(filter).length;
  return {unimodular:totallyUnimodular(incidence(layout)),sealed:new Set(parts.map(p=>p.values.join(','))).size,cells:parts.length,
    hub:count(p=>p.hub),complex:count(p=>!p.alternating),complexHub:count(p=>p.hub && !p.alternating),
    weighted:count(p=>p.layer==='weighted'),integer:count(p=>p.layer==='integer'),weightedHub:count(p=>p.hub && p.layer==='weighted')};
}

module.exports={countVectors,sealedParts,partSummary,alternating,totallyUnimodular};
