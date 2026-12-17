'use strict';

function makeProofTechniques({range,random,split,equivalentGroups}) {
  function weightedProof(local,step) {
    const groups=equivalentGroups(local);
    const groupOf=new Map(groups.flatMap((vs,i)=>vs.map(v=>[v,i])));
    const spans=terms=>terms.reduce((n,[i])=>n+groups[i].length,0);
    const expanded=new Map();
    function publicRow(row) {
      if(!expanded.has(row)) expanded.set(row,{...row,
        terms:row.terms.flatMap(([i,c])=>groups[i].map(v=>[v,c])).sort((a,b)=>a[0]-b[0]),
        ...(row.a?{a:publicRow(row.a)}:{}),...(row.b?{b:publicRow(row.b)}:{})});
      return expanded.get(row);
    }
    const bases=local.flatMap(row=>[1,-1].map(k=>({
      kind:'equation', row, k, sources:[row.source],
      terms:[...new Set(row.vs.map(v=>groupOf.get(v)))].sort((a,b)=>a-b).map(i=>[i,k]), rhs:k*row.rhs
    })));
    const stored=[], cuts=[], seen=new Set(), seenCuts=new Set();
    let remaining=14000;
    function inspect(row,level) {
      const min=row.terms.reduce((s,[i,c])=>s+groups[i].length*Math.min(0,c),0), slack=row.rhs-min;
      for(const value of [0,1]) {
        const vs=row.terms.filter(([,c])=>Number(c<0)===value && Math.abs(c)>slack).flatMap(([i])=>groups[i]).sort((a,b)=>a-b);
        if(vs.length) {
          const move=step(vs,value,level,{kind:level===3?'cut':'linear',sources:row.sources,inequality:publicRow(row),min,slack});
          if(move) return move;
        }
      }
      return null;
    }
    function combine(a,b) {
      // 两式的格编号区间不相交时没有共同格，必然返回 null，不必合并。
      const at=a.terms, bt=b.terms;
      if(!at.length || !bt.length || at[at.length-1][0]<bt[0][0] || bt[bt.length-1][0]<at[0][0]) return null;
      const terms=[];
      let i=0,j=0,overlap=false,span=0;
      // 跨度只增不减，超过 16 格即可提前放弃，结果与合并完再判断相同。
      while(i<a.terms.length || j<b.terms.length) {
        const x=a.terms[i],y=b.terms[j];
        let term;
        if(!y || (x && x[0]<y[0])) {term=x;i++;}
        else if(!x || x[0]>y[0]) {term=y;j++;}
        else {term=x[1]+y[1] ? [x[0],x[1]+y[1]] : undefined;i++;j++;overlap=true;}
        if(!term) continue;
        span+=groups[term[0]].length;
        if(span>16) return null;
        terms.push(term);
      }
      if(!overlap || !terms.length) return null;
      return {kind:'sum',a,b,terms,rhs:a.rhs+b.rhs,sources:[...new Set([...a.sources,...b.sources])]};
    }
    function explore(a,b,save) {
      const row=combine(a,b);
      if(!row) return null;
      const key=`${row.terms}:${row.rhs}`;
      if(seen.has(key)) return null;
      seen.add(key);
      const move=inspect(row,2);
      if(move) return move;
      if(save && stored.length<192 && row.sources.length>1 && spans(row.terms)<=12) stored.push(row);
      // Floor half the coefficients using x >= 0, then floor the RHS using integrality.
      if(cuts.length<128 && row.terms.some(([,c])=>c%2)) {
        const terms=row.terms.map(([v,c])=>[v,Math.floor(c/2)]).filter(([,c])=>c);
        const rhs=Math.floor(row.rhs/2), cutKey=`${terms}:${rhs}`;
        if(terms.length && !seenCuts.has(cutKey)) {
          seenCuts.add(cutKey);cuts.push({kind:'floor',a:row,terms,rhs,sources:row.sources});
        }
      }
      return null;
    }
    for(let i=0;i<bases.length && remaining>0;i++) for(let j=i+1;j<bases.length && remaining>0;j++,remaining--) {
      const move=explore(bases[i],bases[j],true);if(move) return move;
    }
    for(const a of stored) for(let j=0;j<bases.length && remaining>0;j++,remaining--) {
      const move=explore(a,bases[j],false);if(move) return move;
    }
    remaining=9000;
    const partners=[...bases,...stored,...cuts];
    for(const cut of cuts) for(const row of partners) {
      if(--remaining<0) break;
      if(cut===row) continue;
      const joined=combine(cut,row), move=joined && inspect(joined,3);
      if(move) return move;
    }
    // Prefer tight short inequalities, and extend only through shared cells.
    // This searches proof expressions, not layouts or variable assignments.
    const incident=new Map();
    for(const row of bases) for(const [v] of row.terms) {
      if(!incident.has(v)) incident.set(v,[]);
      incident.get(v).push(row);
    }
    const rank=r=>r.rhs-r.terms.reduce((s,[,c])=>s+Math.min(0,c),0)+r.terms.length*.22;
    let layer=[...stored,...cuts];
    for(let size=3;size<=6 && layer.length;size++) {
      const next=[];
      layer.sort((a,b)=>rank(a)-rank(b));
      for(const a of layer.slice(0,64)) {
        const candidates=new Set(a.terms.flatMap(([v])=>incident.get(v)));
        for(const b of candidates) {
          if(a.sources.includes(b.row.source)) continue;
          const row=combine(a,b);
          if(!row) continue;
          const level=a.kind==='floor'||a.cut?3:2;
          const key=`${level}:${row.terms}:${row.rhs}`;
          if(seen.has(key)) continue;
          seen.add(key);
          const move=inspect(row,level);
          if(move) return move;
          row.cut=level===3;
          next.push(row);
        }
      }
      layer=next;
    }
    return null;
  }

  function eachSubset(items,count,visit,chosen=[],start=0) {
    if(!count) return visit(chosen);
    for(let i=start;i<=items.length-count;i++) {
      chosen.push(items[i]);
      const stop=eachSubset(items,count-1,visit,chosen,i+1);
      chosen.pop();
      if(stop) return stop;
    }
    return null;
  }

  // Each clause is the inequality “at least one of these literals is true”.
  // Adding two clauses with opposite pivot literals and rounding gives their resolvent.
  function resolution(rows,step,{target,budget=14000}={}) {
    const usable=rows.filter(r=>r.vs.length<=8);
    const vars=[...new Set(usable.flatMap(r=>r.vs))];
    if(!vars.length || target!==undefined && !vars.includes(target)) return null;
    const cellIds=new Map(vars.map((v,i)=>[v,i]));
    const cellBits=vars.map((_,i)=>1n<<BigInt(i));
    const bitIds=new Map(cellBits.map((bit,i)=>[bit,i]));
    const indices=mask=>{
      const ids=[];
      for(let rest=mask;rest;rest&=rest-1n) ids.push(bitIds.get(rest&-rest));
      return ids;
    };
    const literals=mask=>indices(mask).map(i=>vars[i]);
    const initial=[];
    for(const row of usable) for(const value of [0,1]) {
      const size=value ? row.vs.length-row.rhs+1 : row.rhs+1;
      eachSubset(row.vs,size,vs=>{
        const ids=vs.map(v=>cellIds.get(v));
        const mask=ids.reduce((m,id)=>m|cellBits[id],0n);
        initial.push({pos:value?mask:0n,neg:value?0n:mask,posIds:value?ids:[],negIds:value?[]:ids,row,depth:0});
      });
    }
    const lim={left:budget};
    const positiveCounts=new Uint32Array(vars.length), negativeCounts=new Uint32Array(vars.length);
    function eliminate(protect) {
      let clauses=initial.slice();
      const remaining=range(vars.length).filter(i=>vars[i]!==protect);
      while(remaining.length && lim.left>0) {
        positiveCounts.fill(0);
        negativeCounts.fill(0);
        // 每条子句只统计它实际包含的文字，保留原有消元顺序。
        for(const clause of clauses) {
          for(const i of clause.posIds) positiveCounts[i]++;
          for(const i of clause.negIds) negativeCounts[i]++;
        }
        let pivotIndex, score=Infinity;
        for(const [index,i] of remaining.entries()) {
          const cost=positiveCounts[i]*negativeCounts[i];
          if(cost<score) {pivotIndex=index;score=cost;}
        }
        if(score>lim.left) {lim.left=0;return null;}
        if(clauses.length>1100) return null;
        const [id]=remaining.splice(pivotIndex,1), pivot=vars[id];
        const bit=cellBits[id], pos=[],neg=[], kept=[];
        for(const clause of clauses) {
          if(clause.pos&bit) pos.push(clause);
          else if(clause.neg&bit) neg.push(clause);
          else kept.push(clause);
        }
        for(const a of pos) for(const b of neg) {
          if(--lim.left<0) return null;
          const pos=(a.pos|b.pos)^bit, neg=(a.neg|b.neg)^bit;
          if(pos&neg) continue;
          const mask=pos|neg;
          const unit=mask!==0n && (mask&(mask-1n))===0n;
          if(unit && (target===undefined || mask===cellBits[cellIds.get(target)])) {
            return {pos,neg,pivot,a,b,depth:1+Math.max(a.depth,b.depth)};
          }
          if(mask===0n || kept.some(c=>(c.pos&pos)===c.pos && (c.neg&neg)===c.neg)) continue;
          for(let i=kept.length-1;i>=0;i--) {
            const c=kept[i];
            if((c.pos&pos)===pos && (c.neg&neg)===neg) kept.splice(i,1);
          }
          kept.push({pos,neg,posIds:indices(pos),negIds:indices(neg),pivot,a,b,depth:1+Math.max(a.depth,b.depth)});
        }
        clauses=kept;
      }
      const bit=cellBits[cellIds.get(protect)];
      return clauses.find(c=>(c.pos|c.neg)===bit)??null;
    }
    const order=target===undefined?[undefined,...vars]:[target];
    for(const v of order) {
      if(lim.left<=0) break;
      const proved=eliminate(v);
      if(!proved) continue;
      const sources=new Set(), nodes=[], ids=new Map();
      function add(c) {
        if(ids.has(c)) return ids.get(c);
        const from=c.row ? null : [add(c.a),add(c.b)];
        if(c.row) sources.add(c.row.source);
        const id=nodes.length;
        ids.set(c,id);
        nodes.push({positive:literals(c.pos),negative:literals(c.neg),from,pivot:c.pivot,row:c.row});
        return id;
      }
      add(proved);
      return step(literals(proved.pos|proved.neg),Number(!!proved.pos),3,
        {kind:'resolution',sources:[...sources],nodes,depth:proved.depth});
    }
    return null;
  }

  function elementary(rows,step) {
    for(const row of rows) if(row.rhs===0 || row.rhs===row.vs.length) {
      const m=step(row.vs,Number(row.rhs!==0),0,{kind:'count',sources:[row.source],row});
      if(m) return m;
    }
    for(let i=0;i<rows.length;i++) for(let j=i+1;j<rows.length;j++) {
      const a=rows[i],b=rows[j];
      const [A,B,I]=split(a.vs,b.vs);
      if(!I.length) continue;
      const low=Math.max(0,a.rhs-A.length,b.rhs-B.length), high=Math.min(I.length,a.rhs,b.rhs);
      if(low>high) continue;
      for(const [vs,l,u] of [[A,a.rhs-high,a.rhs-low],[B,b.rhs-high,b.rhs-low],[I,low,high]]) {
        if(!vs.length || u!==0 && l!==vs.length) continue;
        const m=step(vs,Number(u!==0),1,
          {kind:'difference',sources:[a.source,b.source],a,b,shared:I,low,high,lower:l,upper:u});
        if(m) return m;
      }
    }

    return null;
  }

  function overlapProof(local,step,allowBranches=false) {
    if(local.length<(allowBranches?3:6)) return null;
    const incident=new Map();
    for(const row of local) for(const v of row.vs) {
      if(!incident.has(v)) incident.set(v,[]);
      incident.get(v).push(row);
    }
    const seen=new Set();
    for(const first of local) {
      if(seen.has(first)) continue;
      const component=[first], links=new Map();
      seen.add(first);
      for(const row of component) {
        // The ring pass requires the full overlap graph to be a cycle. For
        // branched graphs, only two-region overlaps force opposite signs;
        // higher-order overlaps are accounted for in the final coefficients.
        const shared=new Set(row.vs.flatMap(v=>{
          const memberships=incident.get(v);
          return !allowBranches || memberships.length===2 ? memberships : [];
        }));
        shared.delete(row);
        links.set(row,shared);
        for(const other of shared) if(!seen.has(other)) {
          seen.add(other);
          component.push(other);
        }
      }
      const ring=component.length>=6 && component.length%2===0 && component.every(row=>links.get(row).size===2);
      if(!ring && (!allowBranches || component.length<3)) continue;
      const ordered=[first], signs=new Map([[first,1]]);
      if(ring) {
        while(ordered.length<component.length) {
          const next=[...links.get(ordered.at(-1))].find(row=>row!==first && row!==ordered.at(-2));
          signs.set(next,ordered.length%2?-1:1);
          ordered.push(next);
        }
      } else {
        let valid=true;
        for(const row of ordered) for(const other of links.get(row)) {
          const sign=-signs.get(row);
          if(!signs.has(other)) {signs.set(other,sign);ordered.push(other);}
          else if(signs.get(other)!==sign) valid=false;
        }
        if(!valid) continue;
      }
      for(const direction of [1,-1]) {
        let sum;
        for(const row of ordered) {
          const k=direction*signs.get(row);
          const b={kind:'equation',row,k,terms:row.vs.map(v=>[v,k]),rhs:k*row.rhs,sources:[row.source]};
          if(!sum) {sum=b;continue;}
          const terms=new Map(sum.terms);
          for(const [v,c] of b.terms) terms.set(v,(terms.get(v)??0)+c);
          sum={kind:'sum',a:sum,b,terms:[...terms].filter(([,c])=>c).sort(([a],[b])=>a-b),
            rhs:sum.rhs+b.rhs,sources:[...sum.sources,row.source]};
        }
        const min=sum.terms.reduce((s,[,c])=>s+Math.min(0,c),0);
        if(sum.rhs!==min) continue;
        for(const value of [0,1]) {
          const vs=sum.terms.filter(([,c])=>Number(c<0)===value).map(([v])=>v);
          if(!vs.length) continue;
          const move=step(vs,value,2,{kind:'linear',sources:sum.sources,inequality:sum,min,slack:0});
          if(move) return move;
        }
        // The opposite direction can also attain its minimum only for an empty sum.
        break;
      }
    }
    return null;
  }

  function totalProof(rows,step,target) {
    const total=rows.find(r=>r.source===-1), local=rows.filter(r=>r.source!==-1);
    if(!total || !local.length) return null;
    const eq=(row,k)=>({kind:'equation',row,k,terms:row.vs.map(v=>[v,k]),rhs:k*row.rhs,sources:[row.source]});
    // 由总雷数的方向与各线索权重写出加权和；系数绝对值超过松弛量的格被钉死（定理 38）。
    // pinned 由调用方按系数绝对值计数给出时，不再逐格扫描系数。
    function emit(direction,weights,coeff,slack,pinned) {
      if(!weights.some(Boolean) || slack<0 || !(target===undefined?(pinned??coeff.some(c=>Math.abs(c)>slack)):Math.abs(coeff[target])>slack)) return null;
      const terms=total.vs.flatMap(v=>coeff[v]?[[v,coeff[v]]]:[]);
      let sum=eq(total,direction);
      for(const [j,k] of weights.entries()) if(k) {
        const b=eq(local[j],k), all=new Map(sum.terms);
        for(const [v,c] of b.terms) all.set(v,(all.get(v)??0)+c);
        sum={kind:'sum',a:sum,b,terms:[...all].filter(([,c])=>c).sort(([a],[b])=>a-b),rhs:sum.rhs+b.rhs,sources:[...sum.sources,local[j].source]};
      }
      const min=sum.rhs-slack;
      for(const value of [0,1]) {
        const vs=terms.filter(([,c])=>Number(c<0)===value && Math.abs(c)>slack).map(([v])=>v);
        if(vs.length) {
          const move=step(vs,value,2,{kind:'linear',sources:sum.sources,inequality:sum,min,slack});
          if(move) return move;
        }
      }
      return null;
    }
    // 先按 ±1 权重搜索（与原有结果一致），找不到再把权重扩展到 ±2：
    // 只用 ±1 时，部分取整推导（docs/junction-theory.md 定理 38）写不出来。
    const choices=(direction,wide=true)=>wide ? [0,-direction,direction,-2*direction,2*direction] : [0,-direction,direction];
    for(const wide of [false,true]) {
      const r=random(7+Number(target??0));
      for(const direction of [-1,1]) for(let trial=0;trial<10;trial++) {
        const coeff=new Int16Array(total.vs.at(-1)+1), weights=new Int8Array(local.length);
        for(const v of total.vs) coeff[v]=direction;
        // magnitude[a] 为系数绝对值等于 a 的格数，用于判断是否有格的系数超过松弛量。
        const magnitude=new Map([[1,total.vs.length]]);
        const shift=(v,delta)=>{
          const before=Math.abs(coeff[v]), after=Math.abs(coeff[v]+delta);
          if(before) magnitude.set(before,magnitude.get(before)-1);
          if(after) magnitude.set(after,(magnitude.get(after)??0)+1);
          coeff[v]+=delta;
        };
        const above=slack=>{for(const [a,n] of magnitude) if(n>0 && a>slack) return true;return false;};
        let slack=direction*total.rhs-(direction<0?-total.vs.length:0);
        const order=range(local.length);
        for(let pass=0;pass<7;pass++) {
          for(let i=order.length-1;i>0;i--) {const j=r(i+1);[order[i],order[j]]=[order[j],order[i]];}
          for(const i of order) {
            const row=local[i], old=weights[i];
            let best=old, score=slack;
            for(const weight of choices(direction,wide)) {
              const delta=weight-old;
              const next=slack+delta*row.rhs+row.vs.reduce((s,v)=>s+Math.min(0,coeff[v])-Math.min(0,coeff[v]+delta),0);
              if(next<score || next===score && (trial===0?weight===0:r(2)===0)) {score=next;best=weight;}
            }
            slack=score; weights[i]=best;
            if(best!==old) for(const v of row.vs) shift(v,best-old);
            const move=emit(direction,weights,coeff,slack,target===undefined ? above(slack) : undefined);
            if(move) return move;
          }
        }
      }
    }
    // 线索不多时（最少线索证明中的子集通常如此），贪心可能停在局部最优，改为逐一检查全部权重组合。
    if(target===undefined || local.length>6) return null;
    for(const direction of [-1,1]) {
      const options=choices(direction), weights=new Int8Array(local.length);
      for(let code=1;code<options.length**local.length;code++) {
        for(let j=0,rest=code;j<local.length;j++,rest=Math.floor(rest/options.length)) weights[j]=options[rest%options.length];
        const coeff=new Int16Array(total.vs.at(-1)+1);
        let rhs=direction*total.rhs;
        for(const v of total.vs) coeff[v]=direction;
        for(const [j,k] of weights.entries()) if(k) {rhs+=k*local[j].rhs;for(const v of local[j].vs) coeff[v]+=k;}
        const slack=rhs-total.vs.reduce((s,v)=>s+Math.min(0,coeff[v]),0);
        const move=emit(direction,weights,coeff,slack);
        if(move) return move;
      }
    }
    return null;
  }

  return {weightedProof,resolution,elementary,overlapProof,totalProof,eachSubset};
}

if(typeof module!=='undefined') module.exports=makeProofTechniques;
