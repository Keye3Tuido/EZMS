'use strict';

// 精确分类：先传递、超出范围时回溯搜索，判定每格是安全、是雷还是两者皆可。
function makeConstraintSearch(deps) {
  const {adj,equivalentGroups,constraints,propagateRows,reduceContext,transferCounts,transferRows,treeCounts,classifyComponents}=deps;

  function classify(p,visible,{nodeBudget=35000,proven=new Set()}={}) {
    return classifyRows(visible,constraints(p,visible,proven,adj(p.w,p.h)),nodeBudget,true);
  }

  function classifyRows(visible,context,nodeBudget,grouped=false,witnessOnly=false) {
    if(!grouped || nodeBudget<=0) return searchRows(visible,context,nodeBudget,grouped,witnessOnly);
    if(context.frontier?.size>128 && !context.invalid) {
      const fixed=propagateRows(context.rows);
      if(!fixed) return {status:'invalid',state:visible.map(v=>v>=0?'open':'unknown'),nodes:0,depth:0,maxDepth:0};
      const {mines,safe}=fixed;
      if(mines.size || safe.size) {
        const result=classifyReduced(visible,reduceContext(context,fixed),nodeBudget,witnessOnly);
        if(result.status==='complete') {
          for(const v of mines) result.state[v]='mine';
          for(const v of safe) result.state[v]='safe';
          if(result.bombs) for(const v of mines) result.bombs[v]=true;
        }
        return result;
      }
    }
    return classifyReduced(visible,context,nodeBudget,witnessOnly);
  }

  function classifyReduced(visible,context,nodeBudget,witnessOnly) {
    let spent=0;
    // 宽边界先按线索合并树计算：结果与传递相同，活跃线索只随树宽增长，不随边界路径宽度增长。
    const wide=!witnessOnly && treeCounts && context.frontier?.size>128;
    if(wide && classifyComponents) {
      const split=classifyComponents(visible,context,Math.min(nodeBudget,120000));
      if(split) return split;
    }
    if(wide) {
      const tree=treeCounts(visible,context,Math.min(nodeBudget,120000));
      spent+=tree.nodes;
      if(tree.status!=='budget') return tree;
    }
    const result=transferRows(visible,context,Math.min(nodeBudget-spent,120000),witnessOnly);
    if(result.status!=='budget') return {...result,nodes:result.nodes+spent};
    spent+=result.nodes;
    if(context.frontier?.size>128 && spent<nodeBudget) {
      const sweep=transferCounts(visible,context,Math.min(nodeBudget-spent,120000),witnessOnly?'witness':'cells',{sweep:true});
      spent+=sweep.nodes;
      if(sweep.status!=='budget') return {...sweep,nodes:spent};
    }
    const fallback=searchRows(visible,context,nodeBudget-spent,true,witnessOnly);
    return {...fallback,nodes:fallback.nodes+spent};
  }

  function searchRows(visible,{rows,local,unknown,frontier,invalid},nodeBudget,grouped,witnessOnly) {
    const n=visible.length, total=rows.find(row=>row.source===-1);
    const state=visible.map(x=>x<0?'unknown':'open');
    let nodes=0, branchDepth=0, depth=Infinity, maxDepth=0;
    const result=status=>({status,state,nodes,depth:Number.isFinite(depth)?depth:0,maxDepth});
    if(invalid) return result('invalid');
    const values=new Int8Array(n).fill(-1), trail=[];
    const degree=new Int16Array(n);
    for(const row of local) for(const v of row.vs) degree[v]++;
    const order=[...frontier].sort((a,b)=>degree[b]-degree[a]||a-b);
    const outside=unknown.filter(v=>!frontier.has(v));
    const possible=new Uint8Array(n);
    let base;
    function assign(v,value) {values[v]=value;trail.push(v);}
    function undo(mark) {while(trail.length>mark) values[trail.pop()]=-1;}
    function propagate() {
      let changed;
      do {
        changed=false;
        for(const row of rows) {
          let left=row.rhs, free=0;
          for(const v of row.vs) if(values[v]<0) free++; else left-=values[v];
          if(left<0||left>free) return false;
          if(free && (left===0||left===free)) {
            for(const v of row.vs) if(values[v]<0) assign(v,Number(left!==0));
            changed=true;
          }
        }
      } while(changed);
      return true;
    }
    function witness() {
      let left=total?.rhs??0;
      if(total) for(const v of unknown) if(values[v]===1) left--;
      // Cells outside the clue frontier are interchangeable apart from the total.
      const first=base===undefined;
      if(first) base=values.slice();
      for(const v of unknown) {
        let value=values[v];
        if(value<0) {
          value=Number(left>0);
          left-=value;
        }
        possible[v]|=1<<value;
        if(first) base[v]=value;
      }
      if(outside.length) {
        let mask=total?0:3;
        for(const v of outside) mask|=possible[v];
        for(const v of outside) possible[v]=mask;
      }
    }
    // null is exhausted, not a contradiction.
    function search(level=0) {
      if(nodes>=nodeBudget) return null;
      nodes++;
      branchDepth=Math.max(level,branchDepth);
      const mark=trail.length;
      let found=false;
      if(propagate()) {
        const v=order.find(i=>values[i]<0);
        if(v===undefined) {witness();found=true;}
        else for(const value of [base?.[v]??0,1-(base?.[v]??0)]) {
          const fork=trail.length;
          assign(v,value);
          found=search(level+1);
          undo(fork);
          if(found!==false) break;
        }
      }
      undo(mark);
      return found;
    }
    const first=search();
    if(!first) return result(first===null?'budget':'invalid');
    if(witnessOnly) return {...result('complete'),bombs:Array.from(base,x=>x===1)};
    let exhausted=false;
    // Start with the witness's safe cells. A counterexample can remove many
    // candidates at once, and the same witnesses also classify forced mines.
    const targets=(grouped?equivalentGroups(local):order.map(v=>[v])).concat(outside.length?[outside]:[])
      .sort(([a],[b])=>base[a]-base[b]);
    for(const group of targets) {
      const v=group[0];
      if(grouped) {
        let mask=0;
        for(const i of group) mask|=possible[i];
        for(const i of group) possible[i]=mask;
      }
      if(possible[v]===3) continue;
      assign(v,1-base[v]);
      branchDepth=0;
      const found=search(); undo(0);
      if(found===false) {
        depth=Math.min(depth,branchDepth);
        maxDepth=Math.max(maxDepth,branchDepth);
        const kind=base[v]?'mine':'safe';
        for(const i of group) state[i]=kind;
      }
      if(found===null) {exhausted=true;break;}
    }
    for(const v of unknown) if(possible[v]===3) state[v]='either';
    return result(exhausted?'budget':'complete');
  }

  function gate(classification,cells) {
    if(classification.status==='invalid') return {status:'invalid'};
    const blocked=cells.find(v=>['mine','either'].includes(classification.state[v]));
    if(blocked!==undefined) return {status:'blocked',cell:blocked};
    return {status:cells.every(v=>classification.state[v]==='safe')?'safe':'unknown'};
  }

  return {classifyRows,classifyReduced,searchRows,classify,gate};
}

if(typeof module!=='undefined') module.exports=makeConstraintSearch;
