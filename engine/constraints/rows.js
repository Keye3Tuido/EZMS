'use strict';

// 约束行：把公开局面写成线索与总雷数的约束行，并提供等价格分组、单步传播与已知格化简。
function makeConstraintRows(deps) {
  function split(a,b) {
    const A=[],B=[],I=[];
    let i=0,j=0;
    while(i<a.length && j<b.length) {
      if(a[i]===b[j]) { I.push(a[i++]); j++; }
      else if(a[i]<b[j]) A.push(a[i++]);
      else B.push(b[j++]);
    }
    return [A.concat(a.slice(i)),B.concat(b.slice(j)),I];
  }

  function equivalentGroups(rows) {
    const memberships=new Map();
    for(const [i,row] of rows.entries()) for(const v of row.vs) {
      if(!memberships.has(v)) memberships.set(v,[]);
      memberships.get(v).push(i);
    }
    const groups=new Map();
    for(const [v,ids] of memberships) {
      const key=ids.join(',');
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(v);
    }
    return [...groups.values()].map(vs=>vs.sort((a,b)=>a-b));
  }

  function constraints(p,visible,marks,ns,knownSafe) {
    const n=ns.length;
    const rows=[], local=[], unknown=[], frontier=new Set(), seen=new Map();
    let invalid=false;
    function add(vs,rhs,source) {
      if(rhs<0 || rhs>vs.length) { invalid=true; return; }
      if(!vs.length) return;
      const key=vs.join(',');
      if(seen.has(key)) { if(seen.get(key).rhs!==rhs) invalid=true; return; }
      const row={vs,rhs,source};
      seen.set(key,row); rows.push(row);
      if(source!==-1) { local.push(row); for(const v of vs) frontier.add(v); }
    }
    for(let i=0;i<n;i++) {
      if(visible[i]>=0) {
        if(p.hidden?.has(i)) continue; // 问号格：已开、安全、不公开数字，不产生线索行
        let rhs=visible[i];
        const vs=[];
        for(const v of ns[i]) if(marks.has(v)) rhs--; else if(visible[v]<0 && !knownSafe?.has(v)) vs.push(v);
        add(vs,rhs,i);
      } else if(!marks.has(i) && !knownSafe?.has(i)) unknown.push(i);
    }
    if(p.mines!==undefined) add(unknown,p.mines-marks.size,-1);
    return {rows,local,unknown,frontier,invalid};
  }

  // 一条线索的余量为零或等于未定格数时，传播可以安全地移除这些格。
  function propagateRows(rows) {
    const mines=new Set(), safe=new Set();
    const byCell=new Map(), settled=[];
    for(const {rhs,vs} of rows) {
      const row={rhs,vs,free:vs.length};
      if(rhs===0 || rhs===row.free) settled.push(row);
      for(const v of vs) {
        if(!byCell.has(v)) byCell.set(v,[]);
        byCell.get(v).push(row);
      }
    }
    for(const {rhs,vs} of settled) {
      const mine=Number(rhs>0);
      for(const v of vs) {
        if(mines.has(v) || safe.has(v)) continue;
        (mine?mines:safe).add(v);
        for(const row of byCell.get(v)) {
          row.free--;
          row.rhs-=mine;
          if(row.rhs<0 || row.rhs>row.free) return null;
          if(row.free && (row.rhs===0 || row.rhs===row.free)) settled.push(row);
        }
      }
    }
    return {mines,safe};
  }

  function reduceContext(context,{mines,safe}) {
    const unresolved=v=>!mines.has(v) && !safe.has(v);
    const rows=[], local=[], frontier=new Set();
    for(const row of context.rows) {
      const vs=row.vs.filter(unresolved);
      if(!vs.length) continue;
      const rhs=row.rhs-row.vs.filter(v=>mines.has(v)).length;
      const reduced={vs,rhs,source:row.source};
      rows.push(reduced);
      if(row.source!==-1) {
        local.push(reduced);
        for(const v of vs) frontier.add(v);
      }
    }
    return {rows,local,frontier,unknown:context.unknown.filter(unresolved)};
  }

  return {split,equivalentGroups,constraints,propagateRows,reduceContext};
}

if(typeof module!=='undefined') module.exports=makeConstraintRows;
