// 精确搜索在当前公开条件下最短的分类讨论推导。输入均为公开等式和已判定的格子。
function makeMinesShortestProof({classifyRows,transferRows}) {
  function shifted(rows,cell,value) {
    return rows.map(row=>{
      return {...row,vs:row.vs.filter(v=>v!==cell),rhs:row.rhs-(row.vs.includes(cell)?value:0)};
    });
  }

  // 第一阶段单纯形。用整数表做消元，保留每条原等式对目标行的贡献。
  // 若实数松弛也无解，目标行提供一条可直接核对的线性组合不等式。
  function separatingWeights(terms,equations,lows,highs) {
    const columns=lows.flatMap((low,i)=>low===highs[i]?[]:[i]);
    const width=columns.length, count=equations.length;
    const firstArtificial=2*width, vars=firstArtificial+count;
    const rhsColumn=vars+count;
    const fresh=()=>Array(rhsColumn+1).fill(0n);
    const basic=[];
    const table=columns.map((g,i)=>{
      const row=fresh();
      row[i]=row[width+i]=1n;
      row[rhsColumn]=BigInt(highs[g]-lows[g]);
      basic.push(width+i);
      return row;
    });
    const objective=fresh();
    for(let i=0;i<count;i++) {
      const row=fresh();
      const rhs=equations[i].rhs-terms[i].reduce((sum,k,g)=>sum+k*lows[g],0);
      const sign=rhs<0?-1n:1n;
      for(const [j,g] of columns.entries()) row[j]=sign*BigInt(terms[i][g]);
      row[firstArtificial+i]=1n;
      row[vars+i]=sign;
      row[rhsColumn]=sign*BigInt(rhs);
      table.push(row);
      basic.push(firstArtificial+i);
      objective[firstArtificial+i]+=1n;
      for(let j=0;j<=rhsColumn;j++) objective[j]-=row[j];
    }
    table.push(objective);
    let divisor=1n;
    while(objective[rhsColumn]<0n) {
      const entering=objective.findIndex((coefficient,j)=>j<vars && coefficient<0n);
      if(entering<0) return objective.slice(vars,rhsColumn).map(k=>-k);
      let leaving=-1;
      for(let i=0;i<basic.length;i++) {
        const row=table[i];
        if(row[entering]<=0n) continue;
        if(leaving<0) { leaving=i; continue; }
        const best=table[leaving];
        const difference=row[rhsColumn]*best[entering]-best[rhsColumn]*row[entering];
        if(difference<0n || difference===0n && basic[i]<basic[leaving]) leaving=i;
      }
      if(leaving<0) throw new Error('最短推导的可行性表异常');
      const pivot=table[leaving], scale=pivot[entering];
      for(const [i,row] of table.entries()) if(i!==leaving) {
        const factor=row[entering];
        for(let j=0;j<=rhsColumn;j++) row[j]=(row[j]*scale-factor*pivot[j])/divisor;
      }
      basic[leaving]=entering;
      divisor=scale;
    }
    return null;
  }

  function contradiction(rows,lows,highs,terms,equations) {
    function check(factors) {
      let low=0n,high=0n,rhs=0n;
      const coefficients=Array(lows.length).fill(0n);
      for(const [i,k] of factors) {
        rhs+=k*BigInt(equations[i].rhs);
        for(let g=0;g<lows.length;g++) if(terms[i][g]) coefficients[g]+=k;
      }
      for(const [g,k] of coefficients.entries()) {
        low+=k*BigInt(k<0n?highs[g]:lows[g]);
        high+=k*BigInt(k<0n?lows[g]:highs[g]);
      }
      if(rhs<low || rhs>high) return {factors,bound:rhs<low?low:high,rhs,relation:rhs<low?'≥':'≤',steps:1};
      return null;
    }
    for(let a=0;a<rows.length;a++) {
      const single=check([[a,1n]]);
      if(single) return single;
      for(let b=0;b<a;b++) {
        const difference=check([[a,1n],[b,-1n]]);
        if(difference) return difference;
      }
    }
    if(rows.length<=2) return null;
    const weights=separatingWeights(terms,equations,lows,highs);
    if(!weights) return null;
    function gcd(a,b) { return b===0n?a:gcd(b,a%b); }
    const divisor=weights.reduce((d,k)=>gcd(d,k<0n?-k:k),0n);
    const result=divisor>0n && check(weights.flatMap((k,i)=>k===0n?[]:[[i,k/divisor]]));
    if(!result) throw new Error('线性组合未能核对矛盾不等式');
    return result;
  }

  // 直接矛盾、整数界收紧、两个完整分支的合并各记一步。
  function shortestTree(rows,cell,value,limit=Infinity,{work,onTree}={}) {
    if(limit<1) return null;
    const equations=shifted(rows,cell,1-value);
    const variables=new Set(equations.flatMap(row=>row.vs));
    const bySignature=new Map();
    for(const v of variables) {
      const signature=equations.flatMap((row,i)=>row.vs.includes(v)?[i]:[]).join(',');
      if(!bySignature.has(signature)) bySignature.set(signature,[]);
      bySignature.get(signature).push(v);
    }
    const groups=[...bySignature.values()];
    const lows=groups.map(()=>0), highs=groups.map(group=>group.length);
    const terms=equations.map(row=>groups.map(group=>Number(row.vs.includes(group[0]))));
    const memo=new Map();
    function search(maxSteps,atRoot=false) {
      if(maxSteps<1 || work && work.remaining--<=0) return null;
      const key=lows.map((low,i)=>`${low}:${highs[i]}`).join(',');
      const prior=memo.get(key);
      if(prior?.tree) return prior.tree.steps<=maxSteps ? prior.tree : null;
      if(prior?.searched>=maxSteps) return null;
      // 已确认实数松弛可行的状态无需再次运行单纯形。
      const terminal=prior ? null : contradiction(rows,lows,highs,terms,equations);
      if(terminal) {
        memo.set(key,{tree:terminal});
        if(atRoot) onTree?.(terminal);
        return terminal;
      }
      let best=null;
      for(let i=0;i<groups.length && maxSteps>=2;i++) {
        const low=lows[i],high=highs[i];
        for(let threshold=low;threshold<high && maxSteps>=2;threshold++) {
          highs[i]=threshold;
          const lower=search(maxSteps-1);
          highs[i]=high;
          if(!lower) continue;
          lows[i]=threshold+1;
          const upper=search(maxSteps-1);
          lows[i]=low;
          if(!upper) continue;
          const cells=groups[i];
          // 一条线性界排除整数分界的一侧，直接收紧现有范围并沿另一侧继续。
          const cut=!lower.cells ? 'lower' : !upper.cells ? 'upper' : undefined;
          const steps=lower.steps+upper.steps+Number(!cut);
          if(steps>maxSteps) continue;
          best={cells,threshold,lower,upper,steps,...(cut?{cut}:{})};
          maxSteps=steps-1;
          if(atRoot) onTree?.(best);
        }
      }
      memo.set(key,best?{tree:best}:{searched:maxSteps});
      return best;
    }
    return search(limit,true);
  }

  // 将成对反例匹配成互不相交的组，每组至少占用一条线索。
  function matchPairs(left,right,probe,enough) {
    const matches=new Map(), checked=new Map(), conflicts=[];
    function connect(a,seen) {
      let edges=checked.get(a);
      if(!edges) checked.set(a,edges=new Map());
      for(const b of right) {
        if(seen.has(b)) continue;
        if(!edges.has(b)) {
          const mask=a|b;
          const exists=probe(mask);
          edges.set(b,exists);
          if(exists) conflicts.push(mask);
        }
        if(!edges.get(b)) continue;
        seen.add(b);
        if(!matches.has(b) || connect(matches.get(b),seen)) {
          matches.set(b,a);
          return true;
        }
      }
      return false;
    }
    for(const a of left) if(connect(a,new Set()) && matches.size>=enough) break;
    return {matched:[...matches].map(([b,a])=>a|b),conflicts};
  }

  function optimize(rows,targets,visible,onCandidate) {
    let minimum=rows.length, direct=null, incumbent=null;
    const candidates=[];
    // 先花少量搜索开销尝试生成可展示的证书。精确核验不使用此预算。
    const previewWork={remaining:128};
    function report(option,tree) {
      const proof={...option,tree,steps:tree.steps};
      if(!incumbent || proof.rows.length<incumbent.rows.length ||
        proof.rows.length===incumbent.rows.length && proof.steps<incumbent.steps) {
        incumbent=proof;
        onCandidate?.(proof);
      }
      return proof;
    }
    function bestAtMinimum() {
      return incumbent?.rows.length===minimum ? incumbent : null;
    }
    const maximum=()=>minimum-Number(direct!==null);
    const bits=rows.map((_,i)=>1n<<BigInt(i));
    const popcount=mask=>{
      let count=0;
      while(mask) { mask&=mask-1n; count++; }
      return count;
    };
    function candidate(selected,cell,value) {
      if(selected.length<minimum) {
        minimum=selected.length;
        candidates.length=0;
        direct=null;
      }
      if(direct) return;
      const option={rows:selected,cell,value};
      const tree=shortestTree(selected,cell,value,1);
      if(tree) {
        direct=report(option,tree);
        candidates.length=0;
      } else {
        candidates.push(option);
        if(onCandidate && previewWork.remaining>0) {
          const limit=Math.min(4,(bestAtMinimum()?.steps??Infinity)-1);
          if(limit>=2) shortestTree(selected,cell,value,limit,{work:previewWork,onTree:tree=>report(option,tree)});
        }
      }
    }

    // 一条饱和等式能直接确定格子，两个排序指标都已经取得下界。
    for(const row of rows) {
      if(row.rhs!==0 && row.rhs!==row.vs.length) continue;
      const target=targets.find(({cell,value})=>row.vs.includes(cell) && value===Number(row.rhs!==0));
      if(target) {
        const tree=shortestTree([row],target.cell,target.value);
        return {proof:{...target,rows:[row],tree,steps:tree.steps}};
      }
    }
    const publicUnknown=visible.flatMap((digit,i)=>digit<0?[i]:[]);
    function judge(view,unknown,selected,witnessOnly=false,wide=false) {
      const active=selected.filter(row=>row.vs.length);
      const local=active.filter(row=>row.source!==-1);
      const frontier=new Set(local.flatMap(row=>row.vs));
      const invalid=selected.some(row=>row.rhs<0 || row.rhs>row.vs.length);
      const context={rows:active,local,frontier,unknown,invalid};
      // 近乎完整的宽前沿优先扩展区域 DP，超出软预算再交给完整求解。
      const transferred=wide && frontier.size>128 ? transferRows(view,context,1500000,true) : null;
      const result=transferred && transferred.status!=='budget' ? transferred :
        classifyRows(view,context,Infinity,true,witnessOnly);
      if(result.status!=='complete' && result.status!=='invalid') throw new Error('无法判定反例是否存在');
      return result;
    }
    // 一次去掉一条等式，同时找出所有必须使用它的目标格。
    const required=new Map(targets.map(({cell})=>[cell,0n]));
    for(let omitted=0;omitted<rows.length;omitted++) {
      const judgment=judge(visible,publicUnknown,rows.filter((_,i)=>i!==omitted));
      for(const {cell} of targets) if(judgment.state[cell]==='either') required.set(cell,required.get(cell)|bits[omitted]);
    }
    const ordered=targets.slice().sort((a,b)=>popcount(required.get(a.cell))-popcount(required.get(b.cell)));
    const feasible = new Map();
    for(const {cell,value} of ordered) {
      const assumed=1-value;
      const equations=shifted(rows,cell,assumed);
      const view=visible.slice();
      view[cell]=0;
      const unknown=view.flatMap((digit,i)=>digit<0?[i]:[]);
      function counterexample(mask,wide=false) {
        const selected=equations.filter((_,i)=>mask&bits[i]);
        const judgment=judge(view,unknown,selected,true,wide);
        if(judgment.status==='invalid') return null;
        if(!judgment.bombs) throw new Error('反例未返回雷图');
        return judgment.bombs;
      }
      function conflictsOf(bombs) {
        let conflict=0n;
        equations.forEach((row,i)=>{
          if(row.vs.reduce((sum,v)=>sum+Number(bombs[v]),0)!==row.rhs) conflict|=bits[i];
        });
        if(!conflict) throw new Error('目标格没有确定取值');
        return conflict;
      }

      const mandatory=required.get(cell), count=popcount(mandatory);
      if(count>maximum()) break;
      const witness=counterexample(mandatory);
      if(!witness) candidate(rows.filter((_,i)=>mandatory&bits[i]),cell,value);
      else feasible.set(cell,{counterexample,conflictsOf,first:conflictsOf(witness)});
    }
    const full=(1n<<BigInt(rows.length))-1n;
    const totalIndex=rows.findIndex(row=>row.source===-1);
    const totalBit=totalIndex<0?0n:bits[totalIndex];
    for(const {cell,value} of ordered) {
      let mandatory=required.get(cell);
      if(popcount(mandatory)>=maximum()) break;
      const pending=feasible.get(cell);
      if(!pending) continue;
      const {counterexample,conflictsOf}=pending;
      let conflicts=[pending.first];
      if(totalBit && !(mandatory&totalBit) && direct && rows.length>16) {
        let withoutTotal=popcount(mandatory);
        const noTotal=full^totalBit;
        // 若不使用总雷数，可能会有更多不能省略的数字线索。
        for(const bit of bits) if(bit!==totalBit && !(bit&mandatory) && counterexample(noTotal^bit)) {
          if(++withoutTotal>maximum()) {
            mandatory|=totalBit;
            break;
          }
          conflicts.push(totalBit|bit);
        }
      }
      const mandatoryCount=popcount(mandatory);
      const slotsLeft=maximum()-mandatoryCount;
      if(slotsLeft<0) continue;
      if(slotsLeft===0) {
        // 总雷数补入后，必选集本身可能正好构成一个更短的证明。
        if(!counterexample(mandatory)) candidate(rows.filter((_,i)=>mandatory&bits[i]),cell,value);
        continue;
      }
      let paired=0;
      if(direct && rows.length>16) {
        const knownSupport=direct.rows.reduce((mask,row)=>mask|bits[rows.indexOf(row)],0n);
        const left=bits.filter(bit=>!(bit&mandatory) && !!(bit&knownSupport));
        const right=bits.filter(bit=>!(bit&(knownSupport|mandatory)));
        const {matched,conflicts:pairConflicts}=matchPairs(left,right,mask=>!!counterexample(full^mask,true),slotsLeft+1);
        if(matched.length>slotsLeft) continue;
        paired=matched.length;
        conflicts=[...new Set([...matched,...pairConflicts,...conflicts])];
      }
      function strengthen(conflict) {
        // 向反例继续加线索，缩小它违反的线索集合，压低后续分支数。
        for(let remaining=conflict;popcount(conflict)>1 && remaining;remaining&=remaining-1n) {
          const bit=remaining&-remaining;
          if(!(conflict&bit)) continue;
          const witness=counterexample((full^conflict)|bit);
          if(witness) conflict=conflictsOf(witness);
        }
        return conflict;
      }
      if(rows.length>16 && paired<2) {
        let unselected=0n, conflict=conflicts[0];
        while(conflict) {
          if(popcount(conflict)>3) conflict=strengthen(conflict);
          if(conflict&unselected) break;
          if(unselected) conflicts.push(conflict);
          else conflicts[0]=conflict;
          unselected|=conflict;
          if(popcount(mandatory)+conflicts.length>maximum()) break;
          const witness=counterexample(full^unselected);
          conflict=witness?conflictsOf(witness):0n;
        }
      }
      function search(selected,count,allowed,checkAllowed) {
        const limit=maximum();
        if(count>limit) return;
        let conflict=0n, conflictSize=Infinity;
        let used=0n, lower=0;
        for(const missing of conflicts) if(!(missing&selected)) {
          const within=missing&allowed;
          if(!within) return;
          const size=popcount(within);
          if(size<conflictSize) { conflict=within; conflictSize=size; }
          if(!(within&used)) {
            used|=within;
            if(++lower+count>limit) return;
          }
        }
        if(!conflict) {
          const witness=counterexample(selected);
          if(!witness) { candidate(rows.filter((_,i)=>selected&bits[i]),cell,value); return; }
          const missing=conflictsOf(witness);
          conflicts.push(missing);
          conflict=missing&allowed;
        }
        if(!conflict || count===limit) return;
        // 本分支排除的线索再多也不能补回来。若加上全部允许线索仍有反例，整支可跳过。
        // 位数恰好用完时，每个剩余槽位都必须命中一组互不相交的反例。
        const restricted=count+lower===limit ? allowed&(selected|used) : allowed;
        if(restricted!==allowed || checkAllowed && count+3<limit) {
          allowed=restricted;
          const witness=counterexample(allowed,true);
          if(witness) { conflicts.push(conflictsOf(witness)); return; }
          conflict&=allowed;
          if(!conflict) return;
        }
        // 每个解归到它命中的第一个分支，避免用不同顺序重复测试同一组线索。
        for(let remaining=conflict;remaining;remaining&=remaining-1n) {
          const bit=remaining&-remaining;
          search(selected|bit,count+1,allowed,remaining!==conflict);
          allowed^=bit;
        }
      }
      search(mandatory,mandatoryCount,full,false);
    }
    if(direct || !candidates.length) return {proof:direct};
    // 逐步放宽步数上限。小证明优先找到，随后收紧同组其他推导的上限。
    for(let limit=2;;limit*=2) {
      for(const option of candidates) {
        const bound=Math.min(limit,(bestAtMinimum()?.steps??Infinity)-1);
        shortestTree(option.rows,option.cell,option.value,bound,{onTree:tree=>report(option,tree)});
      }
      const proof=bestAtMinimum();
      if(proof && proof.steps<=limit+1) return {proof};
    }
  }

  return {optimize,shortestTree};
}

if(typeof module!=='undefined') module.exports=makeMinesShortestProof;
