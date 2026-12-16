'use strict';

// 合并树传递：把区域按线索两两合并成一棵树，自下而上求各子树在未完成线索上的部分和及可行雷数，
// 再自上而下求补集表，得到每个区域的可行雷数。与 transferCounts 的格子分类相同，
// 但同时活跃的线索数只随线索图的树宽增长，不随沿边界推进的路径宽度增长。
function makeConstraintTree() {
  const allCounts=size=>(2n<<BigInt(size))-1n;
  const BASE=9, MAX_WIDTH=16;

  // 已知一组可行雷图时（生成器的真实雷图），雷数不在边界的区域直接判为两者皆可。
  function layoutCounts(groups,local,total,layout) {
    if(!layout) return;
    for(const row of local) {
      let sum=0;
      for(const v of row.vs) sum+=Number(!!layout[v]);
      if(sum!==row.rhs) return;
    }
    const counts=groups.map(({cells})=>cells.reduce((sum,v)=>sum+Number(!!layout[v]),0));
    if(total!==undefined && counts.reduce((a,b)=>a+b,0)!==total) return;
    return counts;
  }

  function treeCounts(visible,{rows,local,unknown,invalid},budget,{layout}={}) {
    const state=visible.map(v=>v>=0?'open':'unknown');
    let nodes=0;
    const result=status=>({status,state,nodes,depth:0,maxDepth:0});
    if(invalid) return result('invalid');
    if(local.some(row=>!row.vs.length && row.rhs!==0)) return result('invalid');
    const total=rows.find(row=>row.source===-1)?.rhs;
    const membership=new Map(unknown.map(v=>[v,[]]));
    for(const [i,row] of local.entries()) for(const v of row.vs) membership.get(v).push(i);
    const byKey=new Map();
    for(const [v,ids] of membership) {
      const key=ids.join(',');
      if(!byKey.has(key)) byKey.set(key,{rows:ids,cells:[]});
      byKey.get(key).cells.push(v);
    }
    const groups=[...byKey.values()];
    const rhs=local.map(row=>row.rhs), capacity=new Int32Array(local.length), owners=new Int32Array(local.length);
    for(const {rows:ids,cells} of groups) for(const id of ids) {capacity[id]+=cells.length;owners[id]++;}
    const mask=total===undefined ? undefined : allCounts(total);
    const cut=c=>mask===undefined ? c : c&mask;
    function convolve(a,b) {
      if(a>b) [a,b]=[b,a];
      let out=0n;
      for(let shift=0n;a;a>>=1n,shift++) if(a&1n) out|=b<<shift;
      return cut(out);
    }
    function correlate(required,counts) {
      let out=0n;
      for(let shift=0n;counts && required;counts>>=1n,shift++) {
        if(counts&1n) out|=required;
        required>>=1n;
      }
      return out;
    }
    const encode=(values,positions)=>{
      let key=0;
      for(let i=positions.length-1;i>=0;i--) key=key*BASE+values[positions[i]];
      return key;
    };
    const indexOf=list=>new Map(list.map((r,i)=>[r,i]));
    // 合并树的节点：active 为仍有区域在子树外的线索，inside[r] 为子树内区域在线索 r 上的格数。
    function leaf(group) {
      const size=group.cells.length;
      const active=group.rows.filter(r=>owners[r]>1), done=group.rows.filter(r=>owners[r]===1);
      const inside=new Map(active.map(r=>[r,size]));
      const table=new Map();
      for(let k=0;k<=size;k++) {
        if(done.some(r=>rhs[r]!==k)) continue;
        if(active.some(r=>k>rhs[r] || k+capacity[r]-size<rhs[r])) continue;
        // 没有活跃线索时各雷数共用同一键，按位并入而不是覆盖。
        const key=encode(active.map(()=>k),active.map((_,i)=>i)), counts=cut(1n<<BigInt(k));
        const entry=table.get(key);
        if(entry) entry.counts|=counts;
        else table.set(key,{values:active.map(()=>k),counts});
      }
      return {group,active,inside,table};
    }
    function shape(a,b) {
      const rowsIn=new Set([...a.active,...b.active]), inside=new Map(), active=[], done=[];
      for(const r of rowsIn) {
        const cap=(a.inside.get(r)??0)+(b.inside.get(r)??0);
        if(cap<capacity[r]) {active.push(r);inside.set(r,cap);} else done.push(r);
      }
      active.sort((x,y)=>x-y);
      return {active,inside,done};
    }
    function merge(a,b) {
      const {active,inside,done}=shape(a,b);
      if(active.length>MAX_WIDTH) return null;
      const ia=indexOf(a.active), ib=indexOf(b.active);
      const doneA=done.map(r=>ia.get(r)), doneB=done.map(r=>ib.get(r));
      const pa=active.map(r=>ia.get(r)??-1), pb=active.map(r=>ib.get(r)??-1);
      const low=active.map(r=>rhs[r]-(capacity[r]-inside.get(r))), high=active.map(r=>rhs[r]);
      // 在本节点完成的线索要求两边部分和恰好凑满，按此建立散列连接。
      const lookup=new Map();
      for(const entry of b.table.values()) {
        const key=encode(entry.values,doneB);
        if(!lookup.has(key)) lookup.set(key,[]);
        lookup.get(key).push(entry);
      }
      const table=new Map(), need=new Array(done.length), values=new Array(active.length);
      for(const x of a.table.values()) {
        let possible=true;
        for(let i=0;i<done.length;i++) {
          need[i]=rhs[done[i]]-x.values[doneA[i]];
          if(need[i]<0) {possible=false;break;}
        }
        if(!possible) continue;
        let key=0;
        for(let i=done.length-1;i>=0;i--) key=key*BASE+need[i];
        for(const y of lookup.get(key)??[]) {
          if(nodes>=budget) return undefined;
          nodes++;
          let fits=true, out=0;
          for(let i=active.length-1;i>=0;i--) {
            const v=(pa[i]>=0?x.values[pa[i]]:0)+(pb[i]>=0?y.values[pb[i]]:0);
            if(v>high[i] || v<low[i]) {fits=false;break;}
            values[i]=v;
            out=out*BASE+v;
          }
          if(!fits) continue;
          const counts=convolve(x.counts,y.counts);
          if(!counts) continue;
          const to=table.get(out);
          if(to) to.counts|=counts;
          else table.set(out,{values:values.slice(),counts});
        }
      }
      return {left:a,right:b,active,inside,table};
    }
    if(!groups.length) return result('complete');
    if(groups.some(({rows:ids})=>ids.length>MAX_WIDTH)) return result('budget');
    const alive=new Set(groups.map(leaf));
    const pending=new Set(local.flatMap((row,i)=>row.vs.length?[i]:[]));
    function width(list) {
      const rowsIn=new Set(list.flatMap(node=>node.active));
      let open=0;
      for(const r of rowsIn) if(list.reduce((sum,node)=>sum+(node.inside.get(r)??0),0)<capacity[r]) open++;
      return open;
    }
    function mergeAll(list) {
      // 同一线索的子树逐对合并，每次取合并后活跃线索最少的一对。
      list=list.slice();
      while(list.length>1) {
        let best, score=Infinity;
        for(let i=0;i<list.length;i++) for(let j=i+1;j<list.length;j++) {
          const s=shape(list[i],list[j]).active.length*1e6+list[i].table.size*list[j].table.size;
          if(s<score) {score=s;best=[i,j];}
        }
        const [i,j]=best, merged=merge(list[i],list[j]);
        if(!merged) return merged;
        if(!merged.table.size) return {invalid:true};
        list.splice(j,1);
        list.splice(i,1,merged);
      }
      return list[0];
    }
    while(pending.size) {
      // 每次消去合并后活跃线索最少的线索，把所有含它的子树并为一棵。
      let choice, score=Infinity, members;
      for(const r of pending) {
        const list=[...alive].filter(node=>node.active.includes(r));
        const s=width(list)*1e3+list.length;
        if(s<score) {score=s;choice=r;members=list;}
      }
      pending.delete(choice);
      if(members.length<2) continue;
      const merged=mergeAll(members);
      if(merged===undefined) return result('budget');
      if(merged===null) return result('budget');
      if(merged.invalid) return result('invalid');
      for(const node of members) alive.delete(node);
      alive.add(merged);
      for(const r of [...pending]) if(!merged.active.includes(r) && members.some(node=>node.active.includes(r))) pending.delete(r);
    }
    const root=mergeAll([...alive]);
    if(root===undefined || root===null) return result('budget');
    if(root.invalid || !root.table.size) return result('invalid');
    const rootCounts=root.table.get(0).counts;
    const rootRequired=total===undefined ? allCounts(unknown.length) : 1n<<BigInt(total);
    if(!(rootCounts&rootRequired)) return result('invalid');
    const known=layoutCounts(groups,local,total,layout);
    const decided=new Map();
    const leaves=[], needed=new Set();
    (function walk(node,path) {
      if(node.group) {
        const g=node.group, c=known?.[groups.indexOf(g)];
        if(c!==undefined && c>0 && c<g.cells.length) decided.set(g,'either');
        else {leaves.push(node);for(const n of path) needed.add(n);needed.add(node);}
        return;
      }
      walk(node.left,[...path,node]);
      walk(node.right,[...path,node]);
    })(root,[]);
    // 补集表：outside[key] 记补集在本节点活跃线索上的部分和，以及子树雷数可取的集合。
    root.outside=new Map([[0,{values:[],required:rootRequired}]]);
    function outside(parent,child,sibling) {
      const ic=indexOf(child.active), isib=indexOf(sibling.active), ip=indexOf(parent.active);
      const join=sibling.active.filter(r=>!ic.has(r));
      const joinSib=join.map(r=>isib.get(r)), joinP=join.map(r=>ip.get(r));
      const ps=child.active.map(r=>isib.get(r)??-1), pp=child.active.map(r=>ip.get(r)??-1);
      const low=child.active.map(r=>rhs[r]-child.inside.get(r)), high=child.active.map(r=>rhs[r]);
      const lookup=new Map();
      for(const entry of parent.outside.values()) {
        const key=encode(entry.values,joinP);
        if(!lookup.has(key)) lookup.set(key,[]);
        lookup.get(key).push(entry);
      }
      const table=new Map(), values=new Array(child.active.length);
      for(const y of sibling.table.values()) {
        let key=0, possible=true;
        for(let i=join.length-1;i>=0;i--) {
          const need=rhs[join[i]]-y.values[joinSib[i]];
          if(need<0) {possible=false;break;}
          key=key*BASE+need;
        }
        if(!possible) continue;
        for(const o of lookup.get(key)??[]) {
          if(nodes>=budget) return false;
          nodes++;
          let fits=true, out=0;
          for(let i=child.active.length-1;i>=0;i--) {
            const v=(ps[i]>=0?y.values[ps[i]]:0)+(pp[i]>=0?o.values[pp[i]]:0);
            if(v>high[i] || v<low[i]) {fits=false;break;}
            values[i]=v;
            out=out*BASE+v;
          }
          if(!fits) continue;
          const required=correlate(o.required,y.counts);
          if(!required) continue;
          const to=table.get(out);
          if(to) to.required|=required;
          else table.set(out,{values:values.slice(),required});
        }
      }
      child.outside=table;
      return true;
    }
    const stack=[root];
    while(stack.length) {
      const node=stack.pop();
      if(node.group) continue;
      for(const [child,sibling] of [[node.left,node.right],[node.right,node.left]]) {
        if(!needed.has(child)) continue;
        if(!outside(node,child,sibling)) return result('budget');
        stack.push(child);
      }
    }
    for(const node of leaves) {
      const g=node.group, size=g.cells.length;
      const done=g.rows.filter(r=>owners[r]===1);
      let safe=false, mine=false;
      for(const o of node.outside.values()) {
        for(let k=0;k<=size;k++) {
          if(done.some(r=>rhs[r]!==k) || node.active.some((r,i)=>o.values[i]+k!==rhs[r])) continue;
          if(!((o.required>>BigInt(k))&1n)) continue;
          safe||=k<size;
          mine||=k>0;
        }
        if(safe && mine) break;
      }
      if(!safe && !mine) return result('invalid');
      decided.set(g,safe && mine?'either':safe?'safe':'mine');
    }
    for(const [g,value] of decided) for(const v of g.cells) state[v]=value;
    return result('complete');
  }

  return {treeCounts};
}

if(typeof module!=='undefined') module.exports=makeConstraintTree;
