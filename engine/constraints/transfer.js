'use strict';

// 区域传递：沿边界顺序传递各区域的雷数分布，求精确计数与可能的总雷数。
function makeConstraintTransfer(deps) {
  const {adj,constraints,propagateRows}=deps;

  function transfer(p,visible,{nodeBudget=120000,proven=new Set(),knownSafe}={}) {
    return transferRows(visible,constraints(p,visible,proven,adj(p.w,p.h),knownSafe),nodeBudget);
  }

  function transferRows(visible,context,budget,witnessOnly=false) {
    return transferCounts(visible,context,budget,witnessOnly?'witness':'cells');
  }

  function makeBoundaryOrder(groups,byRow,capacity) {
    const queue=[], entries=new Map();
    const indices=new Map(groups.map((group,index)=>[group,index]));
    const compare=(a,b)=>a.delta-b.delta || b.touches-a.touches || a.index-b.index;
    function update(group,active) {
      let delta=0,touches=0;
      for(const id of group.rows) {
        const open=Number(active.has(id));
        touches+=open;
        delta+=capacity.get(id)===group.cells.length ? -open : 1-open;
      }
      const previous=entries.get(group);
      if(previous?.delta===delta && previous.touches===touches) return;
      const entry={group,index:indices.get(group),delta,touches};
      entries.set(group,entry);
      let i=queue.length;
      while(i>0) {
        const parent=Math.floor((i-1)/2);
        if(compare(queue[parent],entry)<=0) break;
        queue[i]=queue[parent];
        i=parent;
      }
      queue[i]=entry;
    }
    function pop() {
      const first=queue[0], last=queue.pop();
      if(queue.length) {
        let i=0;
        while(2*i+1<queue.length) {
          let child=2*i+1;
          if(child+1<queue.length && compare(queue[child+1],queue[child])<0) child++;
          if(compare(last,queue[child])<=0) break;
          queue[i]=queue[child];
          i=child;
        }
        queue[i]=last;
      }
      return first;
    }
    const initial=new Set();
    for(const group of groups) update(group,initial);
    return {
      take() {
        let entry;
        do {entry=pop();} while(entries.get(entry.group)!==entry);
        entries.delete(entry.group);
        return entry.group;
      },
      changed(rows,active) {
        // 只有共享这些线索的剩余分组会改变优先级。
        const neighbors=new Set(rows.flatMap(id=>byRow[id]));
        const open=new Set(active);
        for(const group of neighbors) if(entries.has(group)) update(group,open);
      },
    };
  }

  // 同一输入的传递结果与节点数相同；最少线索搜索约四成调用重复。命中时返回数组副本，调用方可照常改写。
  const transferCache=new Map();
  function transferCounts(visible,context,budget,mode,options={}) {
    const {rows,unknown,invalid}=context;
    let key=mode+'|'+budget+'|'+Number(!!invalid)+'|'+Number(!!options.sweep)+'|'+visible.join(',')+'|'+unknown.join('.')+'|';
    for(const row of rows) key+=row.source+':'+row.rhs+':'+row.vs.join('.')+';';
    key+='|'+context.local.map(row=>row.source).join(',');
    let cached=transferCache.get(key);
    if(!cached) {
      cached=countTransfer(visible,context,budget,mode,options);
      if(transferCache.size>=4096) transferCache.delete(transferCache.keys().next().value);
      transferCache.set(key,cached);
    }
    const copy={...cached};
    for(const field of ['state','bombs','values']) if(cached[field]) copy[field]=cached[field].slice();
    return copy;
  }

  function countTransfer(visible,{rows,local,unknown,invalid},budget,mode,{sweep=false}={}) {
    const witnessOnly=mode==='witness', totalsOnly=mode==='totals';
    const state=visible.map(v=>v>=0?'open':'unknown');
    let nodes=0, reverseEdges=0;
    const result=status=>({status,state,nodes,depth:0,maxDepth:0});
    if(invalid) return result('invalid');
    if(budget<=0) return result('budget');
    const total=rows.find(row=>row.source===-1)?.rhs;
    const membership=new Map(unknown.map(v=>[v,[]]));
    for(const [i,row] of local.entries()) for(const v of row.vs) membership.get(v).push(i);
    const grouped=new Map(), byRow=local.map(()=>[]);
    for(const [v,ids] of membership) {
      const key=ids.join(',');
      if(!grouped.has(key)) {
        const group={cells:[],rows:ids};
        grouped.set(key,group);
        for(const id of ids) byRow[id].push(group);
      }
      grouped.get(key).cells.push(v);
    }
    const outside=grouped.get('')?.cells??[];
    grouped.delete('');
    const pending=new Set(grouped.values()), components=[];
    for(const start of pending) {
      pending.delete(start);
      const groups=[start], ids=new Set();
      for(const group of groups) for(const id of group.rows) {
        if(ids.has(id)) continue;
        ids.add(id);
        for(const next of byRow[id]) if(pending.delete(next)) groups.push(next);
      }
      components.push(groups);
    }
    const allCounts=size=>(2n<<BigInt(size))-1n;
    const countMask=total===undefined ? -1n : allCounts(total);
    const counts=bits=>{
      const values=[], binary=bits.toString(2);
      for(let n=0;n<binary.length;n++) if(binary[binary.length-1-n]==='1') values.push(n);
      return values;
    };
    function combine(a,b) {
      let joined=0n;
      if(!a || !b) return joined;
      if(a>b) [a,b]=[b,a];
      for(const n of counts(a)) {
        if(nodes+reverseEdges>=budget) return null;
        nodes++;
        joined|=b<<BigInt(n);
      }
      return joined&countMask;
    }
    const shifts=Array.from({length:Math.max(0,...[...grouped.values()].map(g=>g.cells.length))+1},(_,k)=>BigInt(k));
    const tables=[];
    for(const groups of components) {
      // 优先缩小仍待完成的线索边界。宽分区同分时沿当前边界推进，避免同时展开多支。
      const capacity=new Map();
      for(const group of groups) for(const id of group.rows) {
        capacity.set(id,(capacity.get(id)??0)+group.cells.length);
      }
      const waiting=new Set(groups), layers=[];
      const order=!sweep && groups.length>128 ? makeBoundaryOrder(groups,byRow,capacity) : undefined;
      let active=[], states=new Map([['',{counts:1n,values:[],edges:[]}]]);
      while(waiting.size) {
        const slots=new Map(active.map((id,i)=>[id,i]));
        let choice=order?order.take():waiting.values().next().value;
        if(!order && !sweep) {
          let best=Infinity;
          for(const group of waiting) {
            const delta=group.rows.reduce((sum,id)=>sum+(capacity.get(id)===group.cells.length ?
              -Number(slots.has(id)) : Number(!slots.has(id))),0);
            if(delta<best) {choice=group;best=delta;}
          }
        }
        waiting.delete(choice);
        const {cells,rows:ids}=choice, size=cells.length;
        const affected=new Set(ids);
        for(const id of ids) capacity.set(id,capacity.get(id)-size);
        const boundary=active.concat(ids.filter(id=>!slots.has(id)));
        const nextActive=boundary.filter(id=>capacity.get(id)>0);
        order?.changed(ids,nextActive);
        const next=new Map();
        // 下一层状态的键：各活跃线索的剩余需求按 9 进制编码（需求不超过 8），过宽时退回字符串。
        const width=nextActive.length, numeric=width<=16;
        const nextSlot=new Int32Array(width), nextRhs=new Int32Array(width), nextAffected=new Uint8Array(width);
        let affectedWeight=0;
        for(let i=0,weight=1;i<width;i++,weight*=9) {
          const id=nextActive[i];
          nextSlot[i]=slots.has(id)?slots.get(id):-1;
          nextRhs[i]=local[id].rhs;
          nextAffected[i]=Number(affected.has(id));
          if(nextAffected[i]) affectedWeight+=weight;
        }
        const choiceSlot=Int32Array.from(ids,id=>slots.has(id)?slots.get(id):-1);
        const choiceRhs=Int32Array.from(ids,id=>local[id].rhs), choiceCapacity=Int32Array.from(ids,id=>capacity.get(id));
        const current=new Int32Array(width);
        for(const from of states.values()) {
          const fromValues=from.values;
          let min=0,max=size;
          for(let j=0;j<choiceSlot.length;j++) {
            const need=choiceSlot[j]>=0?fromValues[choiceSlot[j]]:choiceRhs[j];
            if(need-choiceCapacity[j]>min) min=need-choiceCapacity[j];
            if(need<max) max=need;
          }
          let baseKey=0;
          for(let i=0,weight=1;i<width;i++,weight*=9) {
            current[i]=nextSlot[i]>=0?fromValues[nextSlot[i]]:nextRhs[i];
            baseKey+=current[i]*weight;
          }
          for(let k=min;k<=max;k++) {
            if(nodes+reverseEdges>=budget) return result('budget');
            nodes++;
            const support=(from.counts<<shifts[k])&countMask;
            if(!support) continue;
            // 每条前向保留的边都会在反向扫描时再访问一次，提前留出这一节点。
            if(!totalsOnly) {
              if(nodes+reverseEdges>=budget) return result('budget');
              reverseEdges++;
            }
            let key;
            if(numeric) key=baseKey-k*affectedWeight;
            else {
              key='';
              for(let i=0;i<width;i++) key+=(i?',':'')+(current[i]-(nextAffected[i]?k:0));
            }
            let to=next.get(key);
            if(!to) {
              const values=new Array(width);
              for(let i=0;i<width;i++) values[i]=current[i]-(nextAffected[i]?k:0);
              next.set(key,to={counts:0n,values,edges:[]});
            }
            to.counts|=support;
            if(!totalsOnly) from.edges.push({to,k});
          }
        }
        if(!next.size) return result('invalid');
        if(!totalsOnly) layers.push({states,cells});
        states=next;
        active=nextActive;
      }
      tables.push({layers,end:states.get(0)??states.get('')});
    }
    if(totalsOnly) {
      // 只合并各独立分区的可行雷数，无需保留格子投影或回溯路径。
      let possible=allCounts(outside.length);
      for(const {end} of tables) {
        possible=combine(possible,end.counts);
        if(possible===null) return {status:'budget'};
      }
      return {status:'complete',values:counts(possible)};
    }
    const prefix=[1n], suffix=Array(tables.length+1);
    suffix[tables.length]=allCounts(outside.length)&countMask;
    if(total!==undefined) {
      if(!witnessOnly) for(const table of tables) {
        const support=combine(prefix.at(-1),table.end.counts);
        if(support===null) return result('budget');
        prefix.push(support);
      }
      for(let i=tables.length-1;i>=0;i--) {
        const support=combine(suffix[i+1],tables[i].end.counts);
        if(support===null) return result('budget');
        suffix[i]=support;
      }
      if(!(suffix[0]&(1n<<BigInt(total)))) return result('invalid');
    }
    if(witnessOnly) {
      const bombs=Array(visible.length).fill(false);
      let remaining=total;
      for(const [i,{layers,end}] of tables.entries()) {
        let wanted=counts(end.counts).find(n=>remaining===undefined ||
          n<=remaining && (suffix[i+1] & (1n<<BigInt(remaining-n))));
        if(remaining!==undefined) remaining-=wanted;
        let state=end;
        // 从可行总雷数反推各组的雷数，再任选组内相应数量的格子。
        for(let j=layers.length-1;j>=0;j--) {
          const {states,cells}=layers[j];
          findEdge: for(const from of states.values()) for(const {to,k} of from.edges) {
            reverseEdges--;
            nodes++;
            if(to!==state || k>wanted || !(from.counts & (1n<<BigInt(wanted-k)))) continue;
            for(let v=0;v<k;v++) bombs[cells[v]]=true;
            state=from;
            wanted-=k;
            break findEdge;
          }
        }
      }
      for(let i=0;i<(remaining??0);i++) bombs[outside[i]]=true;
      return {...result('complete'),bombs};
    }
    // 后向只保留能抵达整盘合法总雷数的路径，逐组汇总可行取值。
    const projections=[];
    for(const [i,{layers,end}] of tables.entries()) {
      end.valid=end.counts;
      if(total!==undefined) {
        const rest=combine(prefix[i],suffix[i+1]);
        if(rest===null) return result('budget');
        end.valid=0n;
        for(const localCount of counts(end.counts)) if(rest&(1n<<BigInt(total-localCount))) {
          end.valid|=1n<<BigInt(localCount);
        }
      }
      for(let j=layers.length-1;j>=0;j--) {
        const {states,cells}=layers[j];
        let safe=false,mine=false;
        for(const from of states.values()) {
          from.valid=0n;
          for(const {to,k} of from.edges) {
            reverseEdges--;
            nodes++;
            const through=from.counts&(to.valid>>BigInt(k));
            if(!through) continue;
            from.valid|=through;
            safe||=k<cells.length;
            mine||=k>0;
          }
        }
        projections.push({cells,safe,mine});
      }
    }
    let safe=total===undefined,mine=safe;
    if(total!==undefined) for(const count of counts(prefix.at(-1))) {
      const rest=total-count;
      if(rest>=0 && rest<=outside.length) {
        safe||=rest<outside.length;
        mine||=rest>0;
      }
    }
    projections.push({cells:outside,safe,mine});
    for(const {cells,safe,mine} of projections) for(const v of cells) {
      state[v]=safe && mine?'either':safe?'safe':'mine';
    }
    return result('complete');
  }

  function possibleMineTotals({w,h,hidden},visible,budget=1000000) {
    if(visible.every(value=>value<0)) {
      return {status:'complete',values:Array.from({length:visible.length+1},(_,mines)=>mines)};
    }
    const ns=adj(w,h);
    let context=constraints({hidden},visible,new Set(),ns);
    if(context.invalid) return {status:'invalid'};
    const fixed=propagateRows(context.local);
    if(!fixed) return {status:'invalid'};
    const {mines,safe}=fixed;
    if(mines.size || safe.size) context=constraints({hidden},visible,mines,ns,safe);
    const {status,values}=transferCounts(visible,context,budget,'totals');
    return status==='complete' ? {status,values:values.map(count=>count+mines.size)} : {status};
  }

  return {makeBoundaryOrder,transferCounts,transferRows,transfer,possibleMineTotals};
}

if(typeof module!=='undefined') module.exports=makeConstraintTransfer;
