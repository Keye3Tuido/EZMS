#!/usr/bin/env node
'use strict';
// 枚举 1～8 集合的全部数字摆法，并分析每个摆法作为独立模块时的约束。
// 用法：node scripts/build-junction-table.cjs          重新生成 engine/junction-table.js
//       node scripts/build-junction-table.cjs --check  只校验表与枚举结果一致
//       node scripts/build-junction-table.cjs --report 打印每个模块的分类统计
const fs=require('node:fs');
const path=require('node:path');

const ring=[[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
const adjacent=(a,b)=>Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]))===1;
const sameCell=(a,b)=>a[0]===b[0] && a[1]===b[1];

// 平移、旋转、镜像下的标准形：取 8 种变换中字典序最小的坐标串，坐标平移到从 0 起。
function canonical(points) {
  let best;
  for(let t=0;t<8;t++) {
    const moved=points.map(([x,y])=>{
      if(t&4) [x,y]=[y,x];
      return [t&1?-x:x,t&2?-y:y];
    });
    const dx=Math.min(...moved.map(p=>p[0])), dy=Math.min(...moved.map(p=>p[1]));
    const shifted=moved.map(([x,y])=>[x-dx,y-dy]).sort((a,b)=>a[1]-b[1] || a[0]-b[0]);
    const key=shifted.map(p=>p.join(',')).join(' ');
    if(!best || key<best.key) best={key,points:shifted};
  }
  return best;
}

// 模块：k 个数字及其邻域。未开格按覆盖它的数字分组，每组为一个集合区域。
function moduleOf(owners) {
  const cells=new Map();
  for(const [i,[x,y]] of owners.entries()) for(const [dx,dy] of ring) {
    const cell=[x+dx,y+dy];
    if(owners.some(owner=>sameCell(owner,cell))) continue;
    const key=cell.join(',');
    if(!cells.has(key)) cells.set(key,{cell,mask:0});
    cells.get(key).mask|=1<<i;
  }
  const regions=new Map();
  for(const {cell,mask} of cells.values()) {
    if(!regions.has(mask)) regions.set(mask,{owners:owners.map((_,i)=>i).filter(i=>mask>>i&1),cells:[]});
    regions.get(mask).cells.push(cell);
  }
  const full=(1<<owners.length)-1;
  return {
    common:regions.get(full)?.cells??[],
    regions:[...regions.values()].sort((a,b)=>b.owners.length-a.owners.length || a.owners.join().localeCompare(b.owners.join()))
      .map(({owners,cells})=>({owners,size:cells.length,cells:cells.sort((a,b)=>a[1]-b[1] || a[0]-b[0])})),
  };
}

function enumerateJunctions() {
  const layouts=new Map();
  // 至少共同覆盖一格的 k 个数字都位于该格的八邻域内，枚举八邻域的全部非空子集即可不遗漏。
  for(let mask=1;mask<256;mask++) {
    const {key,points}=canonical(ring.filter((_,i)=>mask>>i&1));
    if(layouts.has(key)) continue;
    const {common,regions}=moduleOf(points);
    let touching=0;
    for(let i=0;i<points.length;i++) for(let j=i+1;j<points.length;j++) touching+=adjacent(points[i],points[j]);
    layouts.set(key,{k:points.length,owners:points,common,regions,touching});
  }
  return [...layouts.values()].sort((a,b)=>a.k-b.k || a.common.length-b.common.length || a.touching-b.touching ||
    JSON.stringify(a.owners).localeCompare(JSON.stringify(b.owners)));
}

function binomial(n,k) {
  let value=1;
  for(let i=1;i<=k;i++) value=value*(n-k+i)/i;
  return value;
}

// 只看模块内部：逐个枚举各区域的雷数，按数字取值分组。
// 区域内的格子对模块内数字等价，只有雷数为 0 或等于格数时格子才被钉死。
function analyzeModule({owners,regions}) {
  const k=owners.length, scenarios=new Map(), counts=Array(regions.length).fill(0), values=Array(k).fill(0);
  function visit(r) {
    if(r===regions.length) {
      const key=values.join(',');
      let entry=scenarios.get(key);
      if(!entry) scenarios.set(key,entry={values:values.slice(),low:counts.slice(),high:counts.slice(),layouts:0,vectors:0});
      let layouts=1;
      for(const [i,count] of counts.entries()) {
        entry.low[i]=Math.min(entry.low[i],count);
        entry.high[i]=Math.max(entry.high[i],count);
        layouts*=binomial(regions[i].size,count);
      }
      entry.layouts+=layouts;
      entry.vectors++;
      return;
    }
    for(let c=0;c<=regions[r].size;c++) {
      counts[r]=c;
      for(const i of regions[r].owners) values[i]+=c;
      visit(r+1);
      for(const i of regions[r].owners) values[i]-=c;
    }
  }
  visit(0);
  const cells=regions.reduce((sum,{size})=>sum+size,0);
  const summary={scenarios:scenarios.size,pinned:0,partial:0,open:0};
  for(const entry of scenarios.values()) {
    entry.fixedCells=regions.reduce((sum,{size},i)=>sum+(entry.low[i]===entry.high[i] &&
      (entry.low[i]===0 || entry.low[i]===size) ? size : 0),0);
    entry.kind=entry.fixedCells===cells ? 'pinned' : entry.fixedCells ? 'partial' : 'open';
    summary[entry.kind]++;
  }
  return {cells,summary,scenarios:[...scenarios.values()]};
}

// 模块的接口规则：区域雷数向量 c 满足 A·c=n（A 为数字覆盖区域的 0/1 矩阵）。
// 不改变任何数字的调整方向构成 A 的零空间，每个基向量是一条「交换规则」：
// 系数为正的区域加雷、为负的区域减等量的雷，各数字保持不变。取值组钉死与否取决于这些方向在容量内能否移动。
function exchangeRules({owners,regions}) {
  const rows=owners.map((_,i)=>regions.map(({owners:o})=>Number(o.includes(i))));
  const n=regions.length, pivots=[], m=rows.map(r=>r.slice());
  let rank=0;
  for(let col=0;col<n && rank<m.length;col++) {
    const pick=m.findIndex((row,i)=>i>=rank && row[col]!==0);
    if(pick<0) continue;
    [m[rank],m[pick]]=[m[pick],m[rank]];
    for(let i=0;i<m.length;i++) if(i!==rank && m[i][col]!==0) {
      const f=m[i][col], g=m[rank][col];
      m[i]=m[i].map((v,j)=>v*g-m[rank][j]*f);
    }
    pivots.push(col);
    rank++;
  }
  const rules=[];
  for(let free=0;free<n;free++) if(!pivots.includes(free)) {
    const v=Array(n).fill(0);
    const l=pivots.reduce((acc,col,i)=>acc*Math.abs(m[i][col])/gcd(acc,Math.abs(m[i][col])),1);
    v[free]=l;
    for(const [i,col] of pivots.entries()) v[col]=-m[i][free]*l/m[i][col];
    const d=v.reduce((a,b)=>gcd(a,Math.abs(b)),0);
    rules.push(v.map(x=>x/d));
  }
  return {rank,freedom:n-rank,rules};
}

function gcd(a,b) {
  while(b) [a,b]=[b,a%b];
  return a;
}

function tableSource(layouts) {
  const rows=layouts.map(({k,owners,common,regions,touching})=>{
    const {summary}=analyzeModule({owners,regions});
    const {freedom,rules}=exchangeRules({owners,regions});
    return `  {k:${k},owners:${JSON.stringify(owners)},common:${JSON.stringify(common)},touching:${touching},freedom:${freedom},`+
      `exchanges:${JSON.stringify(rules)},`+
      `regions:${JSON.stringify(regions.map(({owners,size})=>({owners,size})))},`+
      `scenarios:${JSON.stringify(summary)}}`;
  });
  return `'use strict';\n\n`+
    `// 由 scripts/build-junction-table.cjs 生成，请勿手改。\n`+
    `// 每项是一种 k 集合的数字摆法（已按平移、旋转、镜像归并）：owners 为数字坐标，common 为 k 个数字的共同覆盖格，\n`+
    `// regions 为模块内按覆盖数字分组的集合区域，scenarios 统计各组数字取值下格子被钉死（pinned）、部分钉死（partial）\n`+
    `// 和全部可接（open）的取值组数。freedom 为不改变任何数字的独立调整方向数，exchanges 列出这些方向：\n`+
    `// 系数为正的区域加雷、为负的区域减雷，各数字不变，顺序与 regions 相同。\n`+
    `const junctionTable=[\n${rows.join(',\n')}\n];\n\n`+
    `if(typeof module!=='undefined') module.exports=junctionTable;\n`;
}

const tableFile=path.join(__dirname,'..','engine','junction-table.js');
if(require.main===module) {
  const layouts=enumerateJunctions();
  if(process.argv.includes('--report')) {
    for(const layout of layouts) {
      const {cells,summary}=analyzeModule(layout);
      const {freedom}=exchangeRules(layout);
      console.log(`${layout.k} 集合 ${layout.owners.map(p=>p.join(',')).join(' ')}：共同覆盖 ${layout.common.length} 格，`+
        `模块 ${cells} 格、${layout.regions.length} 个区域、${freedom} 个交换方向；取值 ${summary.scenarios} 组，`+
        `钉死 ${summary.pinned}，部分钉死 ${summary.partial}，全可接 ${summary.open}`);
    }
  } else {
    const source=tableSource(layouts);
    if(process.argv.includes('--check')) {
      if(fs.readFileSync(tableFile,'utf8')!==source) {
        console.error('engine/junction-table.js 与枚举结果不一致，请重新生成。');
        process.exit(1);
      }
    } else fs.writeFileSync(tableFile,source);
  }
}

module.exports={enumerateJunctions,moduleOf,analyzeModule,exchangeRules,tableSource,tableFile};
