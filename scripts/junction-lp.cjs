'use strict';
// 定理 21、22（docs/junction-theory.md）：推导证书的线性规划。
// 全幺模结构中，最少线索数等于证书 L1 范数的线性规划最优值；一般结构中，规划可行与否区分线性推导与整数推导。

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
    throw Error('单纯形未收敛');
  }
  run(Array.from({length:n+m},(_,j)=>Number(j>=n)),()=>true);
  const infeasibility=basis.reduce((s,b,i)=>s+(b>=n?T[i][n+m]:0),0);
  if(infeasibility>1e-7) return {status:'infeasible'};
  // 把仍在基中的人工变量换出；整行为零的约束是冗余的，保留其人工变量为 0。
  for(let i=0;i<m;i++) if(basis[i]>=n) {
    const col=[...Array(n).keys()].find(j=>Math.abs(T[i][j])>EPS);
    if(col!==undefined) pivot(i,col);
  }
  const objective=[...cost,...new Array(m).fill(0)];
  if(run(objective,j=>j<n)==='unbounded') return {status:'unbounded'};
  const x=new Array(n).fill(0);
  for(let i=0;i<m;i++) if(basis[i]<n) x[basis[i]]=T[i][n+m];
  return {status:'optimal',x,value:cost.reduce((s,c,j)=>s+c*x[j],0)};
}

// 证书规划：变量 ε⁺、ε⁻ ≥ 0，w = Aᵀ(ε⁺ − ε⁻)。
// 空区域 w ≤ 0，满区域 w ≥ 0，其余区域 w = 0，目标区域按取值 w ≤ −1 或 w ≥ 1；最小化 Σ(ε⁺ + ε⁻)。
// A 的行为线索，列为区域；sizes 为区域格数，truth 为区域真实雷数。
function certificateLP(A,sizes,truth,target) {
  const k=A.length, r=sizes.length, rows=[], rhs=[];
  const slacks=[];
  for(let j=0;j<r;j++) {
    const empty=truth[j]===0, full=truth[j]===sizes[j];
    const line=[...A.map(row=>row[j]),...A.map(row=>-row[j])];
    if(j===target) {
      if(!empty && !full) return {status:'interior'};
      slacks.push(empty?1:-1);
      rows.push(line);rhs.push(empty?-1:1);
    } else if(empty || full) {
      slacks.push(empty?1:-1);
      rows.push(line);rhs.push(0);
    } else {
      slacks.push(0);
      rows.push(line);rhs.push(0);
    }
  }
  // 每个不等式行配一个松弛变量。
  const slackColumns=slacks.map((s,i)=>[i,s]).filter(([,s])=>s);
  const full=rows.map((line,i)=>[...line,...slackColumns.map(([row,s])=>row===i?s:0)]);
  const cost=[...new Array(2*k).fill(1),...new Array(slackColumns.length).fill(0)];
  const result=solveLP(cost,full,rhs);
  if(result.status!=='optimal') return result;
  const epsilon=A.map((_,t)=>result.x[t]-result.x[k+t]);
  return {status:'optimal',value:result.value,epsilon};
}

module.exports={solveLP,certificateLP};
