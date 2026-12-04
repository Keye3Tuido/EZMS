'use strict';

// 把 enumerate-fast.cpp 的输出还原成核心文本（docs/cores-enumeration.md）：每个 W 行给出形状编号与各区域雷数，
// 按 shapes.cjs 的区域顺序取每个区域的前若干格为雷，写成核心文本并按 8 种对称归一去重。
// 同时汇总 S 行，报告覆盖的形状数与各层实例数；缺形状时列出缺口，避免把不完整的结果当作穷举完成。
// 用法：node scripts/cores/collect.cjs <shapes.bin> <clues> <out.json> <结果1.txt> [结果2.txt ...]
// 输出 {layer:'weighted',clues,shapes,counts,cores}，可直接交给 add-block.cjs 复核入库。
const fs=require('node:fs');
const {canonical}=require('./judge.cjs');

const ring=[[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];

function readShapes(file,k) {
  const buf=fs.readFileSync(file), n=buf.readUInt32LE(0), shapes=[];
  let off=8;
  for(let i=0;i<n;i++) {
    const clues=[];
    for(let t=0;t<k;t++) {clues.push([buf.readInt16LE(off),buf.readInt16LE(off+2)]);off+=4;}
    const r=buf[off++], regions=[];
    for(let j=0;j<r;j++) {regions.push([buf[off],buf[off+1]]);off+=2;}
    shapes.push({clues,regions});
  }
  return shapes;
}

// 与 shapes.cjs 相同的顺序复原每个区域的格：按线索、邻格顺序遍历，区域按掩码首次出现排序。
function regionCells({clues,regions}) {
  const clueSet=new Set(clues.map(p=>p.join())), owner=new Map();
  clues.forEach(([x,y],t)=>{
    for(const [a,b] of ring) {
      const c=`${x+a},${y+b}`;
      if(!clueSet.has(c)) owner.set(c,(owner.get(c)??0)|1<<t);
    }
  });
  const cells=new Map();
  for(const [c,m] of owner) {
    if(!cells.has(m)) cells.set(m,[]);
    cells.get(m).push(c.split(',').map(Number));
  }
  const ordered=[...cells.entries()];
  if(ordered.length!==regions.length || ordered.some(([m,list],j)=>m!==regions[j][0] || list.length!==regions[j][1]))
    throw new Error('形状表的区域与复原结果不一致');
  return ordered.map(([,list])=>list);
}

function coreText(clues,cells,truth) {
  const pts=clues.map(([x,y])=>[x,y,'0']);
  cells.forEach((list,j)=>list.forEach(([x,y],i)=>pts.push([x,y,i<truth[j]?'*':'.'])));
  const mx=Math.min(...pts.map(p=>p[0])), my=Math.min(...pts.map(p=>p[1]));
  const W=Math.max(...pts.map(p=>p[0]))-mx+1, H=Math.max(...pts.map(p=>p[1]))-my+1;
  const grid=Array.from({length:H},()=>new Array(W).fill(' '));
  for(const [x,y,t] of pts) grid[y-my][x-mx]=t;
  return canonical(grid.map(row=>row.join('').replace(/\s+$/,'')).join('/'));
}

function collect({shapesFile,clues:k,inputs}) {
  const shapes=readShapes(shapesFile,k), done=new Set(), counts=[0,0,0,0], cores=new Set();
  for(const file of inputs) {
    for(const line of fs.readFileSync(file,'utf8').split('\n')) {
      const v=line.split(' ');
      if(v[0]==='S') {
        const si=+v[1];
        if(done.has(si)) continue;
        done.add(si);
        for(let i=0;i<4;i++) counts[i]+=+v[2+i];
      } else if(v[0]==='W') {
        const si=+v[1], shape=shapes[si];
        if(!shape) throw new Error(`形状编号越界：${si}`);
        cores.add(coreText(shape.clues,regionCells(shape),v.slice(2).map(Number)));
      }
    }
  }
  const missing=[];
  for(let i=0;i<shapes.length;i++) if(!done.has(i)) missing.push(i);
  return {layer:'weighted',clues:k,shapes:shapes.length,finished:done.size,missing:missing.slice(0,20),counts,cores:[...cores].sort()};
}

if(require.main===module) {
  const [shapesFile,clues,out,...inputs]=process.argv.slice(2);
  if(!inputs.length) {console.error('用法：node scripts/cores/collect.cjs <shapes.bin> <clues> <out.json> <结果.txt>...');process.exit(1);}
  const result=collect({shapesFile,clues:+clues,inputs});
  fs.writeFileSync(out,JSON.stringify(result));
  console.log(JSON.stringify({...result,cores:result.cores.length}));
  if(result.finished!==result.shapes) {console.error(`缺 ${result.shapes-result.finished} 个形状，结果不完整`);process.exit(2);}
}

module.exports={collect,readShapes,regionCells,coreText};
