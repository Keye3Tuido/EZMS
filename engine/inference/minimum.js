'use strict';

// 最少线索：在已找到的推导上求钉死目标所需的最少线索组。
function makeInferenceMinimum(deps) {
  const {range,adj,equivalentGroups,constraints,classify,transfer,transferRows,transferCounts,pieceContext,pieceOf,pieceKey,smallSupportMinimum,classifyRows,elementary,escalatedBudget,targetProof,hasIndependentFrontier,clueComponents,isWideFrontier}=deps;

  // Verify the support of an already established conclusion. An opposing
  // witness must violate at least one clue in every possible proof of it.
  function minimumProof(p,visible,marks,move,{ns=adj(p.w,p.h),budget=120000,
    target=move.vs[0],value=move.value,alternative=false,knownSafe,context}={}) {
    const {rows,unknown,frontier}=context??constraints(p,visible,marks,ns,knownSafe);
    if(!alternative && move.sources.length===1) return {...move,minimum:true};
    let left=budget;
    const bits=rows.map((_,i)=>1n<<BigInt(i));
    const full=bits.reduce((a,b)=>a|b,0n);
    const support=(alternative?[]:move.sources).reduce((mask,s)=>mask|bits[rows.findIndex(row=>row.source===s)],0n);
    const conflicts=[];
    const degree=new Int16Array(visible.length);
    for(const row of rows) if(row.source!==-1) for(const v of row.vs) degree[v]++;
    const order=[...frontier].sort((a,b)=>degree[b]-degree[a]||a-b);
    const free=unknown.filter(v=>!frontier.has(v) && v!==target);
    const withoutTarget=unknown.filter(v=>v!==target);
    const total=rows.at(-1)?.source===-1 ? rows.at(-1) : null;
    const totalBit=total ? bits.at(-1) : 0n;
    const targetOutsideUnknown=Number(!unknown.includes(target));
    let witness;
    const checked=new Map();
    const countBits=values=>values.reduce((mask,n)=>mask|1n<<BigInt(n),0n);
    function sumset(a,b) {
      let out=0n;
      for(let shift=0n;a;a>>=1n,shift++) if(a&1n) out|=b<<shift;
      return out;
    }
    // 所选线索分成互不相交的几片时（群岛），只在目标所在的一片里求反例，其余各片压缩成可能的雷数集合，
    // 与不受所选线索约束的格一起检验总雷数。返回见证、false（无反例）、null（超出预算）；不适用时返回 undefined。
    // 不含目标的片只由所含线索决定，可能雷数与各雷数下的一组布局在同一次求最少线索中复用。
    const pieceTotals=new Map(), piecePlacements=new Map();
    const pieceKey=local=>local.map(row=>row.source).sort((a,b)=>a-b).join(',');
    function separated(equations,totalRow) {
      // 只用于宽边界：小局面沿用原搜索，结果与预算消耗都不变。
      if(!transferCounts || targetOutsideUnknown || equations.length<2 || !isWideFrontier(frontier.size)) return;
      const parts=clueComponents(equations);
      if(parts.length<2) return;
      const home=parts.find(({cells})=>cells.includes(target));
      if(!home) return;
      const spend=nodes=>{left-=Math.max(1,nodes??1);return left>=0;};
      const reduced=home.rows.map(row=>row.vs.includes(target) ? {...row,vs:row.vs.filter(v=>v!==target),rhs:row.rhs-(1-value)} : row);
      if(reduced.some(row=>row.rhs<0 || row.rhs>row.vs.length)) return false;
      const homeCells=home.cells.filter(v=>v!==target), homeLocal=reduced.filter(row=>row.vs.length);
      const homeTotals=transferCounts(visible,{rows:homeLocal,local:homeLocal,unknown:homeCells},left,'totals');
      if(homeTotals.status==='budget' || !spend(1)) {left=-1;return null;}
      if(homeTotals.status!=='complete') return false;
      const others=parts.filter(part=>part!==home), sets=[];
      for(const {rows:local,cells} of others) {
        const key=pieceKey(local);
        let set=pieceTotals.get(key);
        if(set===undefined) {
          const totals=transferCounts(visible,{rows:local,local,unknown:cells},left,'totals');
          if(totals.status==='budget' || !spend(1)) {left=-1;return null;}
          set=totals.status==='complete' ? countBits(totals.values) : 0n;
          pieceTotals.set(key,set);
        }
        if(!set) return false;
        sets.push(set);
      }
      const covered=new Set(equations.flatMap(row=>row.vs));
      const loose=withoutTarget.filter(v=>!covered.has(v));
      // prefix[i] 为前 i 片与零散格合起来可能的雷数。
      const prefix=[(2n<<BigInt(loose.length))-1n];
      for(const set of sets) prefix.push(sumset(prefix.at(-1),set));
      const goal=totalRow ? totalRow.rhs-(1-value) : undefined;
      let homeCount=homeTotals.values.find(k=>goal===undefined || goal-k>=0 && (prefix.at(-1)>>BigInt(goal-k))&1n);
      if(homeCount===undefined) return false;
      const result=new Int8Array(visible.length).fill(0);
      result[target]=1-value;
      function place(local,cells,count,reuse) {
        const key=reuse && pieceKey(local)+':'+count;
        let layout=reuse && piecePlacements.get(key);
        if(!layout) {
          const rowsWithCount=[...local,{source:-1,rhs:count,vs:cells}];
          const found=transferRows(visible,{rows:rowsWithCount,local,unknown:cells},left,true);
          if(found.status!=='complete' || !spend(found.nodes)) return false;
          layout=cells.map(v=>Number(!!found.bombs[v]));
          if(reuse) piecePlacements.set(key,layout);
        }
        cells.forEach((v,i)=>{result[v]=layout[i];});
        return true;
      }
      if(!place(homeLocal,homeCells,homeCount)) {left=-1;return null;}
      // 从后往前为每片选一个可行雷数，保证前面各片与零散格仍能凑满剩余雷数。
      let rest=goal===undefined ? undefined : goal-homeCount;
      for(let i=others.length-1;i>=0;i--) {
        const options=[...Array(others[i].cells.length+1).keys()].filter(k=>(sets[i]>>BigInt(k))&1n);
        const count=options.find(k=>rest===undefined || rest-k>=0 && (prefix[i]>>BigInt(rest-k))&1n);
        if(!place(others[i].rows,others[i].cells,count,true)) {left=-1;return null;}
        if(rest!==undefined) rest-=count;
      }
      let spare=rest??p.mines-marks.size-[...result].reduce((a,b)=>a+b,0);
      for(const v of loose) result[v]=Number(spare-->0);
      return result;
    }
    function possible(selected) {
      if(checked.has(selected)) {
        const cached=checked.get(selected);
        if(cached) witness=cached;
        return !!cached;
      }
      const equations=rows.filter((r,i)=>r!==total && (selected&bits[i]));
      const active=selected&totalBit ? [...equations,total] : equations;
      const split=separated(equations,selected&totalBit ? total : null);
      if(split!==undefined) {
        if(split!==null) checked.set(selected,split||null);
        if(split) witness=split;
        return split===null ? null : !!split;
      }
      const used=new Set(equations.flatMap(r=>r.vs));
      const variables=order.filter(v=>v!==target && used.has(v));
      const unused=order.filter(v=>v!==target && !used.has(v)).concat(free);
      // 同一区域的格可以互换（docs/junction-theory.md 定理 3）。按搜索顺序，区域内后一格只有在前一格为雷时才可能为雷，
      // 每组区域雷数只保留「靠前的格先为雷」这一种排列，结论不变，分支大幅减少。
      const signature=new Map(), previous=new Int32Array(visible.length).fill(-1), last=new Map();
      equations.forEach((row,j)=>{for(const v of row.vs) signature.set(v,(signature.get(v)??'')+','+j);});
      for(const v of variables) {
        const key=signature.get(v);
        if(last.has(key)) previous[v]=last.get(key);
        last.set(key,v);
      }
      const values=new Int8Array(visible.length).fill(-1), trail=[];
      let assignedMines=0;
      // 每条线索维护剩余雷数与未定格数，赋值和撤销时增量更新，传播时不再逐格重数。
      // dirty 标出自上次检查后有格变动的线索；未变动的线索不会触发也不会矛盾，传播时跳过，结论与逐行扫描相同。
      const remaining=new Int32Array(equations.length), open=new Int32Array(equations.length), rowsOf=new Array(visible.length), dirty=new Uint8Array(equations.length).fill(1);
      equations.forEach((row,j)=>{
        remaining[j]=row.rhs;
        open[j]=row.vs.length;
        for(const v of row.vs) (rowsOf[v]??=[]).push(j);
      });
      function assign(v,x) {
        values[v]=x;
        trail.push(v);
        assignedMines+=x;
        const own=rowsOf[v];
        if(own) for(const j of own) {open[j]--;remaining[j]-=x;dirty[j]=1;}
      }
      function undo(mark) {
        while(trail.length>mark) {
          const v=trail.pop(), x=values[v];
          assignedMines-=x;
          values[v]=-1;
          const own=rowsOf[v];
          if(own) for(const j of own) {open[j]++;remaining[j]+=x;dirty[j]=1;}
        }
      }
      assign(target,1-value);
      if(targetOutsideUnknown) assignedMines=0;
      let quickBudget=equations.length>=24 ? 512 : 4096; // 线索多的子问题常跑满预算，较早交给区域传递。
      // 上层已赋值的变量在子搜索期间保持不变，从上层找到的位置继续向后找未定格。
      function search(start=0) {
        if(quickBudget--<=0 || --left<0) return null;
        const mark=trail.length;
        let changed;
        do {
          changed=false;
          for(let j=0;j<active.length;j++) {
            const isTotal=j===equations.length, row=active[j]; // 总雷数覆盖所有未知格，每次赋值都变，总是检查。
            if(!isTotal) {if(!dirty[j]) continue;dirty[j]=0;}
            const left=isTotal ? row.rhs-assignedMines : remaining[j];
            const free=isTotal ? row.vs.length-trail.length+targetOutsideUnknown : open[j];
            if(left<0 || left>free) {if(!isTotal) dirty[j]=1;undo(mark);return false;}
            if(free && (left===0 || left===free)) {
              for(const v of row.vs) if(values[v]<0) assign(v,Number(left!==0));
              changed=true;
            }
          }
        } while(changed);
        let index=start;
        while(index<variables.length && values[variables[index]]>=0) index++;
        const v=variables[index];
        if(v===undefined) {
          let remaining=p.mines-marks.size-assignedMines;
          for(const v of unused) if(values[v]<0) values[v]=Number(remaining-->0);
          witness=values;
          return true;
        }
        const first=witness?.[v]??0, before=previous[v];
        for(const x of before>=0 && values[before]===0 ? [0] : [first,1-first]) {
          const fork=trail.length;
          assign(v,x);
          const found=search(index+1);
          if(found!==false) return found;
          undo(fork);
        }
        undo(mark);
        return false;
      }
      let result=search();
      if(result===null) {
        if(left<=0) {left=-1;return null;}
        // 固定反例目标，用区域传递接手分支较多的子问题，并共用最少线索预算。
        const reduced=active.map(row=>row.vs.includes(target) ?
          {...row,vs:row.vs.filter(v=>v!==target),rhs:row.rhs-(1-value)} : row);
        const invalid=reduced.some(row=>row.rhs<0 || row.rhs>row.vs.length);
        const transfer=transferRows(visible,{rows:reduced,local:reduced.filter(row=>row.source!==-1 && row.vs.length),
          unknown:withoutTarget,invalid},left,true);
        if(transfer.status==='budget') {left=-1;return null;}
        left-=Math.max(1,transfer.nodes);
        result=transfer.status==='complete';
        if(result) {
          witness=transfer.bombs.map(Number);
          witness[target]=1-value;
        }
      }
      if(result!==null) checked.set(selected,result?witness:null);
      return result;
    }
    function excludeWitness() {
      let differs=0n;
      for(let i=0;i<rows.length;i++) {
        const row=rows[i];
        if(row.vs.reduce((sum,v)=>sum+witness[v],0)!==row.rhs) differs|=bits[i];
      }
      if(!differs) throw Error('Proof disagrees with a public layout');
      if(conflicts.some(c=>(c&differs)===c)) return;
      for(let i=conflicts.length-1;i>=0;i--) if((conflicts[i]&differs)===differs) conflicts.splice(i,1);
      conflicts.push(differs);
    }
    // 推论 23.1：任何钉死集都与每个冲突集相交，两两不交的冲突集个数是最少线索数的下界；
    // 命中集搜索已排除的规模 reached 也是下界。
    function lowerBound(reached=0) {
      const size=mask=>{let n=0;for(;mask;mask&=mask-1n) n++;return n;};
      let used=0n, disjoint=0;
      for(const mask of [...conflicts].sort((a,b)=>size(a)-size(b))) if(!(used&mask)) {used|=mask;disjoint++;}
      return Math.max(reached,disjoint);
    }
    let mandatory=0n;
    for(let i=0;i<rows.length;i++) if((alternative?full:support)&bits[i]) {
      if(possible(full^bits[i])) {
        excludeWitness();
        mandatory|=bits[i];
      }
      if(left<0) return {...move,minimum:false,lowerBound:lowerBound()};
    }
    if(!alternative && mandatory===support) return {...move,minimum:true};
    const count=mask=>{let n=0;for(;mask;mask&=mask-1n) n++;return n;};
    function hit(selected,remaining,uncovered) {
      if(--left<0) return null;
      if(!uncovered.length) return selected;
      if(!remaining) return null;
      let choice=0n, width=Infinity, disjoint=0, used=0n;
      for(const {mask,size} of uncovered) {
        if(!(used&mask)) {used|=mask;disjoint++;}
        if(disjoint>remaining) return null;
        if(size<width) {width=size;choice=mask;}
      }
      for(let c=choice;c;c&=c-1n) {
        const bit=c&-c;
        const next=hit(selected|bit,remaining-1,uncovered.filter(({mask})=>!(mask&bit)));
        if(next!==null || left<0) return next;
      }
      return null;
    }
    const weight=count(mandatory);
    let uncovered=conflicts.filter(mask=>!(mask&mandatory)).map(mask=>({mask,size:count(mask)}));
    let reached=weight;
    for(let size=weight;size<move.sources.length && left>=0;size++) {
      reached=size;
      while(left>=0) {
        const selected=hit(mandatory,size-weight,uncovered);
        if(selected===null) break;
        const found=possible(selected);
        if(found===null) break;
        if(found) {
          excludeWitness();
          uncovered=conflicts.filter(mask=>!(mask&mandatory)).map(mask=>({mask,size:count(mask)}));
          continue;
        }
        const subset=rows.filter((_,i)=>selected&bits[i]);
        const shorter=targetProof(subset,target,value);
        if(shorter) return {...shorter,minimum:true};
        // 宽边界局面保持原行为，由 playableHint 与 verifyPlayable 的精确分类处理。
        if(isWideFrontier(frontier.size)) return {...move,minimum:false,proofUnavailable:true};
        // 命中集搜索已证明这组线索钉死目标且没有更小的组；技巧找不到线性推导时，
        // 目标属于整数推导层（docs/junction-theory.md 定理 22、38），以分情况穷举作为推导。
        return {vs:[target],value,level:4,kind:'enumeration',exact:true,depth:2,
          sources:subset.map(row=>row.source),minimum:true};
      }
    }
    return left>=0 ? {...move,minimum:true} : {...move,minimum:false,lowerBound:lowerBound(reached)};
  }

  // 线索缺失时，沿两块共用的交集交替传递 ±1，直到缺口。若每个交集都能向两侧
  // 调整，所有私有格都需要完整线索图。全盘总雷数最多需在图外调整一格。
  function transferMinimum({rows,local,unknown,frontier},move) {
    const {sources,inequality}=move;
    if(sources.length<3 || sources.length!==local.length || move.kind!=='linear' ||
      move.slack!==0 || !inequality?.terms?.length) return false;
    const bySource=new Set(local.map(row=>row.source));
    if(sources.some(source=>!bySource.has(source)) || new Set(sources).size!==local.length) return false;
    const terms=new Map(inequality.terms), memberships=new Map();
    for(const [i,row] of local.entries()) for(const v of row.vs) {
      if(!memberships.has(v)) memberships.set(v,[]);
      memberships.get(v).push(i);
    }
    const inset=local.map(({rhs,source})=>({rhs,source,vs:[]})), joints=new Map();
    const junctions=[];
    let fixed=0;
    for(const [v,ids] of memberships) {
      if(ids.length===2 && !terms.has(v)) {
        const key=ids.join(',');
        if(!joints.has(key)) joints.set(key,{ids,size:0});
        joints.get(key).size++;
        continue;
      }
      if(Math.abs(terms.get(v))!==1 || ids.length!==1 && ids.length!==3) return false;
      if(ids.length===3) junctions.push(ids);
      const mine=Number(terms.get(v)<0);
      fixed+=mine;
      for(const i of ids) inset[i].rhs-=mine;
    }
    let length=0;
    const links=local.map(()=>[]);
    for(const {ids:[a,b],size} of joints.values()) {
      if(size<2) return false;
      links[a].push(b);links[b].push(a);
      inset[a].rhs--;inset[b].rhs--;fixed++;
      for(let k=2;k<size;k++) {
        inset[a].vs.push(length);inset[b].vs.push(length);length++;
      }
    }
    // 三方交汇的三条线索若由两条可双向调整的接缝相连，就可把这两条边纳入生成树。
    // 翻转交汇格时，沿靠近缺失线索的一端传递一次，另一条边补偿其余两条线索。
    // 两条路径不共用边，补偿本身不改变总雷数，图外仍只需调整一格。
    if(junctions.some(ids=>!ids.some(i=>ids.every(j=>j===i || links[i].includes(j))))) return false;
    const queue=[0], seen=new Set(queue);
    for(const i of queue) for(const j of links[i]) if(!seen.has(j)) {seen.add(j);queue.push(j);}
    if(seen.size!==local.length || inset.some(row=>row.rhs<0 || row.rhs>row.vs.length)) return false;
    const global=rows.find(row=>row.source===-1), free=unknown.length-frontier.size;
    if(global && free<2) return false;
    const active=inset.filter(row=>row.vs.length), abstractRows=active.slice();
    if(global) length+=free-2;
    const ids=range(length);
    if(global) {
      const rhs=global.rhs-fixed-1;
      if(rhs<0 || rhs>length) return false;
      abstractRows.push({source:-1,rhs,vs:ids});
    }
    return transferRows(ids.map(()=>-1),{rows:abstractRows,local:active,unknown:ids},16000).status==='complete';
  }

  // 去掉任意一个数字后仍保留总雷数。若每个未开格仍可取两值，所有更小的线索子集也成立。
  function sharedTransferMinimum(visible,context,move,budget) {
    const {local,rows,unknown}=context;
    const {sources,kind,slack}=move;
    if(kind!=='linear' || slack!==0 || sources.length<3 || sources.length!==local.length ||
      !local.every(({source})=>sources.includes(source))) return false;
    const owners=new Map();
    for(const {vs} of local) for(const v of vs) owners.set(v,(owners.get(v)??0)+1);
    if(![...owners.values()].some(count=>count>2)) return false;
    // 密排开局有很多共享格，逐条去掉线索时仍须检查剩余格的两种取值。
    const dense=budget>=120000 && local.length>=24 && unknown.length<=80;
    const perClue=dense?200000:16000;
    if(dense) budget=Math.max(budget,2000000);
    return local.every(removed=>{
      const weakened={local:local.filter(row=>row!==removed),rows:rows.filter(row=>row!==removed),unknown};
      const {status,state,nodes}=transferRows(visible,weakened,Math.min(budget,perClue));
      budget-=nodes;
      return status==='complete' && unknown.every(v=>state[v]==='either');
    });
  }

  function componentMinimum(visible,context,sourceCount,budget) {
    if(context.local.length<12 || !hasIndependentFrontier(context)) return false;
    const components=clueComponents(context.local);
    if(components.length<2) return false;
    // 较小的分区必须没有固定格。其余分区去掉任一线索后不得留下固定格。
    for(const {rows,cells} of components) {
      const smaller=rows.length<sourceCount;
      for(const omitted of smaller?[null]:rows) {
        const local=omitted ? rows.filter(row=>row!==omitted) : rows;
        const check=transferRows(visible,{rows:local,local,unknown:cells},budget);
        budget-=check.nodes;
        if(check.status!=='complete' || cells.some(cell=>check.state[cell]!=='either')) return false;
      }
    }
    return true;
  }

  function minimizeMove(p,visible,marks,move,ns,judgment,options={}) {
    const best=minimizeWithin(p,visible,marks,move,ns,judgment,options);
    // 交汇较多的局面常在常规预算内证不出最少线索数。调用方要求时放大预算重试一次，主动压低的预算保持不变。
    const budget=options.minimumBudget??120000;
    if(!options.escalate || best.positionMinimum || budget<120000 || budget>=escalatedBudget) return best;
    return minimizeWithin(p,visible,marks,move,ns,judgment,{...options,minimumBudget:escalatedBudget});
  }

  // 逐岛求最少线索：线索分成几片时，每片在自己的子局面（pieceOf）里求最少线索，整盘取各片最小值。
  // 子局面里的反例都能补成全盘反例，所以各片的下界对全盘成立；只接受不含子局面总雷数行的推导，
  // 这样的推导只用真实线索，在全盘同样钉死目标。任何一片不能证完时返回 undefined，由全盘搜索接手。
  // 子局面的最少线索只取决于该片线索、所含格和子局面总雷数，回放中未改动的岛可直接复用。
  const islandCache=new Map();
  function islandMinimum(p,visible,marks,move,ns,judgment,context,options) {
    if(!transferCounts || context.frontier.size<=64) return;
    const parts=clueComponents(context.local);
    if(parts.length<2) return;
    const {minimumBudget=120000,skip}=options;
    judgment??=classifyRows(visible,context,minimumBudget,true);
    if(judgment.status!=='complete') return;
    const pinned=v=>!skip?.has(v) && (judgment.state[v]==='safe' || judgment.state[v]==='mine');
    const covered=new Set(parts.flatMap(part=>part.cells));
    if(context.unknown.some(v=>!covered.has(v) && pinned(v))) return;
    let best;
    for(const part of parts) {
      const target=part.cells.find(pinned);
      if(target===undefined) continue;
      const piece=pieceOf(visible,context,parts,part,minimumBudget);
      if(!piece) return;
      const key=pieceKey(part,piece,target,skip);
      const cached=islandCache.get(key);
      if(cached===null) return;
      if(cached) {if(!best || cached.sources.length<best.sources.length) best=cached;continue;}
      const value=Number(judgment.state[target]==='mine');
      const inside=move.sources.every(s=>s!==-1 && part.rows.some(row=>row.source===s));
      let proof=inside ? move : targetProof(part.rows,target,value);
      if(!proof) {
        // 技巧写不出推导时，岛内线索单独钉死目标，就以岛内全部线索的穷举作为推导，再求最少线索。
        const alone=transferRows(visible,{rows:part.rows,local:part.rows,unknown:part.cells},minimumBudget);
        if(alone.status!=='complete' || alone.state[target]!==judgment.state[target]) return;
        proof={vs:[target],value,level:4,kind:'enumeration',exact:true,depth:2,sources:part.rows.map(row=>row.source)};
      }
      if(proof.sources.includes(-1)) return;
      const total=piece.rows.find(row=>row.source===-1);
      const pieceP=total ? {...p,mines:total.rhs+marks.size} : p;
      // 子局面只含一片线索，规模远小于全盘，给足预算以证完整片的最少线索。
      const found=minimizeWithin(pieceP,visible,marks,proof,ns,judgment,{...options,context:piece,minimumBudget:minimumBudget*10});
      const usable=found.positionMinimum && !found.sources.includes(-1);
      if(islandCache.size>=2048) islandCache.delete(islandCache.keys().next().value);
      islandCache.set(key,usable ? found : null);
      if(!usable) return;
      if(!best || found.sources.length<best.sources.length) best=found;
    }
    return best && {...best,positionMinimum:true};
  }

  function minimizeWithin(p,visible,marks,move,ns,judgment,options={}) {
    const {minimumBudget=120000,skip,knownSafe}=options;
    // The elementary pass checks every one- and two-row deduction first.
    if(move.level<=1) return {...move,minimum:true,positionMinimum:true};
    const context=options.context??constraints(p,visible,marks,ns,knownSafe);
    if(!options.context && move.sources.length>=3) {
      const islands=islandMinimum(p,visible,marks,move,ns,judgment,context,options);
      if(islands) return islands;
    }
    const piece=move.sources.length>=3 ? pieceContext(visible,context,move,minimumBudget) : undefined;
    if(piece && (transferMinimum(piece,move) || sharedTransferMinimum(visible,piece,move,minimumBudget))) {
      return {...move,minimum:true,positionMinimum:true};
    }
    if(transferMinimum(context,move) || sharedTransferMinimum(visible,context,move,minimumBudget) ||
      Math.min(p.w,p.h)>=32 && componentMinimum(visible,context,move.sources.length,minimumBudget) ||
      move.sources.length===3 && !elementary(context.rows,vs=>vs.some(v=>!skip?.has(v)))) {
      // 单条和两条线索（含总雷数）的推导已由基础检查完整枚举。没有这类推导时，三条线索即为最少。
      return {...move,minimum:true,positionMinimum:true};
    }
    let best=minimumProof(p,visible,marks,move,{ns,budget:minimumBudget,target:move.vs.find(v=>!skip?.has(v)),knownSafe,context:options.context});
    if(best.minimum && best.sources.length<=2) return {...best,positionMinimum:true};
    judgment??=classifyRows(visible,context,minimumBudget,true);
    let minimum=best.minimum && judgment.status==='complete';
    // 各目标最少线索数（或其下界）的最小值是本局面最少线索数的下界；有目标未检查时不给出。
    const boundOf=check=>check.minimum ? check.sources.length : check.lowerBound;
    let lower=boundOf(best), checkedAll=judgment.status==='complete';
    const {rows,unknown}=context;
    const groups=equivalentGroups(rows);
    const grouped=new Set(groups.flat());
    const rest=unknown.filter(v=>!grouped.has(v));
    if(rest.length) groups.push(rest);
    for(const group of groups) {
      if(best.sources.length<=2) break;
      if(group.includes(best.vs.find(v=>!skip?.has(v)))) continue;
      const v=group.find(v=>!skip?.has(v));
      if(v===undefined) continue;
      const state=judgment.state[v];
      if(state!=='safe' && state!=='mine') continue;
      if(!minimum) {checkedAll=false;break;}
      const check=minimumProof(p,visible,marks,best,{ns,target:v,value:Number(state==='mine'),alternative:true,budget:minimumBudget,knownSafe,context:options.context});
      minimum &&= check.minimum;
      lower=lower===undefined || boundOf(check)===undefined ? undefined : Math.min(lower,boundOf(check));
      if(check.sources.length<best.sources.length) best=check;
    }
    const positionMinimum=minimum || best.sources.length<=2 || smallSupportMinimum?.(visible,context,best.sources.length,minimumBudget,skip);
    return {...best,positionMinimum,lowerBound:!positionMinimum && checkedAll && Number.isFinite(lower) ? lower : undefined};
  }

  function openingProof(p,visible,move,ns,judgment=classify(p,visible,{nodeBudget:120000}),options) {
    const best=minimizeMove(p,visible,new Set(),move,ns,judgment,options);
    return {...best,openingMinimum:best.positionMinimum};
  }

  return {minimumProof,transferMinimum,sharedTransferMinimum,componentMinimum,minimizeMove,minimizeWithin,openingProof};
}

if(typeof module!=='undefined') module.exports=makeInferenceMinimum;
