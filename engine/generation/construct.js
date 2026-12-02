'use strict';

// 布雷构造：按开局补全雷图，生成形状化补全，并在认证后局部改进。
function makeGenerationConstruct(deps) {
  const {range,random,candidate,reveal,opening,equivalentGroups,constraints,classifyRows,analyze,minimizeMove,openingProof,batchMove}=deps;

  function construct(p,seed,ns,mines,openingSeed,continuation,hard) {
    const r=random(seed), n=ns.length;
    const config={...p,mines};
    const number=(state,v)=>ns[v].reduce((a,i)=>a+Number(state[i]===1),0);
    const amountOpen=view=>view.reduce((a,v)=>a+Number(v>=0),0);
    const {givens}=openingSeed;
    let {map,view:visible}=continuation??openingSeed, marks=new Set(continuation?.marks);
    const forks=[];
    let retries=hard?16:10;
    const analyses=new Map();
    function nextMove(view,known) {
      // Different tentative layouts can publish the same clues.
      const key=view.join(',')+':'+[...known].sort((a,b)=>a-b).join(',');
      if(!analyses.has(key)) {
        if(analyses.size>=512) analyses.delete(analyses.keys().next().value);
        analyses.set(key,analyze(config,view,known,{ns}).move);
      }
      return analyses.get(key);
    }

    function commitRing(state,ring,scale) {
      let free=0, remaining=mines;
      for(const v of state) {free+=Number(v<0);remaining-=Number(v===1);}
      if(remaining<0||remaining>free) return false;
      const max=Math.min(remaining,ring.length), min=Math.max(0,remaining-free+ring.length);
      const count=Math.max(min,Math.min(max,Math.round(ring.length*remaining/Math.max(1,free)*scale)));
      for(let k=0;k<count;k++) state[ring.splice(r(ring.length),1)[0]]=1;
      for(const v of ring) state[v]=0;
      return true;
    }

    function directedRings(fixed,view,known,targets,edge,swaps) {
      const fresh=new Set(targets), free=new Set(edge);
      const uncovered=v=>view[v]<0 && !fresh.has(v) && !known.has(v);
      const rows=range(n).filter(v=>view[v]>=0 || fresh.has(v)).map(v=>({v,vs:ns[v].filter(uncovered)}))
        .filter(({vs})=>vs.length>=2);
      const byCell=new Map();
      for(const row of rows) for(const v of row.vs) {
        if(!byCell.has(v)) byCell.set(v,[]);
        byCell.get(v).push(row);
      }
      for(const row of rows) row.links=[...new Set(row.vs.flatMap(v=>byCell.get(v)))];
      const options=new Map(), seen=new Set();
      let budget=hard?900:300;
      const maxSize=hard?6:4;
      // Search clue combinations, then force only the free cells required to reach their bound.
      function expand(group,weights) {
        const key=group.map((row,i)=>[row.v,weights[i]]).sort(([a],[b])=>a-b).join(';');
        if(!budget || seen.has(key)) return;
        seen.add(key);
        budget--;
        if(group.length>=3) {
          const terms=new Map();
          for(const [i,row] of group.entries()) for(const v of row.vs) terms.set(v,(terms.get(v)??0)+weights[i]);
          const force=[];
          for(const [v,c] of terms) if(c) {
            const value=Number(c<0);
            if(swaps.has(v) || free.has(v)) force.push([v,value]);
            else if(fixed[v]>=0 && fixed[v]!==value) {force.length=0;break;}
          }
          if(force.some(([v,value])=>fixed[v]!==value) && canPlant(fixed,force,swaps)) {
            const id=force.sort(([a],[b])=>a-b).join(';');
            if((options.get(id)?.rank??0)<group.length) options.set(id,{force,rank:group.length});
          }
        }
        if(group.length>=maxSize) return;
        const next=new Set(group.flatMap(row=>row.links));
        for(const row of next) if(!group.includes(row)) {
          if(!budget) break;
          for(const sign of [1,-1]) expand([...group,row],[...weights,sign]);
        }
      }
      const starts=rows.filter(row=>fresh.has(row.v));
      if(hard) starts.sort((a,b)=>b.vs.filter(v=>free.has(v)).length-a.vs.filter(v=>free.has(v)).length);
      for(const row of starts) for(const sign of [1,-1]) expand([row],[sign]);
      return [...options.values()].sort((a,b)=>b.rank-a.rank).slice(0,hard?16:8).map(o=>o.force);
    }

    function canPlant(state,force,swaps,plant=false) {
      // Within a group every cell belongs to exactly the same public clues.
      // Preserve its mine count while satisfying the new signed bound.
      const required=new Map(), groups=new Map();
      for(const [v,value] of force) {
        const group=swaps.get(v);
        if(group) groups.set(group,(groups.get(group)??0)+value-state[v]);
        required.set(v,value);
      }
      for(const [group,delta] of groups) if(delta) {
        const eligible=group.filter(v=>!required.has(v) && state[v]===Number(delta>0));
        if(eligible.length<Math.abs(delta)) return false;
        if(plant) for(const v of eligible.slice(0,Math.abs(delta))) state[v]=Number(delta<0);
      }
      if(plant) for(const [v,value] of force) state[v]=value;
      return true;
    }

    function propose(base,view,known,targets,limit,directed=false) {
      const fixed=base.slice();
      for(const v of targets) {
        if(fixed[v]===1) return null;
        fixed[v]=0;
      }
      const edge=[...new Set(targets.flatMap(v=>ns[v]))].filter(v=>fixed[v]<0);
      const options=[], seen=new Set();
      const swaps=new Map();
      if(hard && directed) {
        const exposed=new Set(targets.flatMap(v=>ns[v])), fresh=new Set(targets);
        const rows=constraints(config,view,known,ns).local;
        for(const group of equivalentGroups(rows.map(row=>({vs:row.vs.filter(v=>!fresh.has(v))})))) {
          if(!group.some(v=>exposed.has(v)) || !group.some(v=>fixed[v]===1) || !group.some(v=>fixed[v]===0)) continue;
          for(const v of group) swaps.set(v,group);
        }
      }
      const patterns=directed && (edge.length || swaps.size)?directedRings(fixed,view,known,targets,edge,swaps):[];
      const samples=edge.length || swaps.size?limit:1;
      const trials=samples+patterns.length;
      for(let i=0;i<trials;i++) {
        const state=fixed.slice(), next=view.slice();
        const force=patterns[i-samples]??[];
        if(force.length) canPlant(state,force,swaps,true);
        else if(i && swaps.size) {
          const groups=[...new Set(swaps.values())];
          const group=groups[r(groups.length)], a=group[r(group.length)], b=group.find(v=>state[v]!==state[a]);
          [state[a],state[b]]=[state[b],state[a]];
        }
        const scale=i===0 ? 1 : i===limit-1 ? 0 : .4+r(161)/100;
        if(!commitRing(state,edge.filter(v=>state[v]<0),scale)) continue;
        for(const v of targets) next[v]=number(state,v);
        const key=state.join(',');
        if(seen.has(key)) continue;
        seen.add(key);
        const done=amountOpen(next)===n-mines;
        const move=done?null:nextMove(next,known);
        if(!done && !move) continue;
        options.push({state,next,move});
      }
      return options;
    }

    function preview(option,known,depth) {
      const {next,state}=option;
      const {move}=option;
      if(!move) return 0;
      const count=move.sources.length;
      const score=(count-1)*(count-1);
      if(depth===1) return score;
      if(move.value) {
        known=new Set([...known,...move.vs]);
        const after=nextMove(next,known);
        return after ? score+.85*preview({next,state,move:after},known,depth-1) : score-4;
      }
      const candidates=propose(state,next,known,move.vs,3)??[];
      return candidates.length ? score+.85*Math.max(...candidates.map(c=>preview(c,known,depth-1))) : score-4;
    }

    function rateOption(option,known) {
      if(!option.move) return {score:0};
      const {next,state}=option;
      const judgment=option.move.sources.length>=3 ? classifyRows(next,constraints(config,next,known,ns),16000,true) : undefined;
      if(judgment && judgment.status!=='complete') return {score:-12};
      const proof=minimizeMove(config,next,known,option.move,ns,judgment,{minimumBudget:24000});
      const move=proof.positionMinimum && batchMove(config,next,known,proof,ns,24000);
      if(!move) return {score:-12};
      const added=new Set([...known,...move.mines]);
      const count=move.sources.length;
      const score=2*(count-1)+Number(count>=3)*hard.multi+Math.max(0,count-2)*hard.peak;
      const future=move.safe.length ? propose(state,next,added,move.safe,3) :
        [{move:nextMove(next,added)}].filter(c=>c.move);
      const follow=future?.length ? Math.max(...future.map(c=>c.move?.sources.length??2))-1 : -2;
      return {score:score+follow,verifiedMove:move};
    }

    // Backtrack only tentative continuation rings. The public opening and
    // its verified proof are shared by every continuation.
    let planned;
    for(let step=0;step<n*3;step++) {
      if(amountOpen(visible)===n-mines) {
        // Every remaining cell must be a mine by the public total.
        const bombs=Array.from(map,v=>v!==0);
        if(bombs.filter(Boolean).length!==mines) return null;
        return {w:p.w,h:p.h,ns,mines,seed:openingSeed.seed??seed,first:givens[0],opening:givens,bombs,
          clues:ns.map(row=>row.reduce((a,v)=>a+Number(bombs[v]),0))};
      }
      let move=planned??nextMove(visible,marks);
      if(move && !planned) {
        const first=!continuation && step===0;
        const proof=first?openingProof(config,visible,move,ns,openingSeed.judgment):minimizeMove(config,visible,marks,move,ns);
        move=proof.positionMinimum?batchMove(config,visible,marks,proof,ns):null;
      }
      planned=undefined;
      if(move) {
        for(const v of move.mines) marks.add(v);
        if(!move.safe.length) continue;
        const candidates=propose(map,visible,marks,move.safe,hard?10:7,true);
        const ranked=hard ? candidates.sort((a,b)=>(b.move?.sources.length??2)-(a.move?.sources.length??2))
          .slice(0,7).map(c=>({...c,...rateOption(c,marks)})) :
          candidates.map(c=>({...c,score:preview(c,marks,3)}));
        const [next,...alternatives]=ranked.sort((a,b)=>b.score-a.score);
        if(next) {
          if(alternatives.length && retries) forks.push({alternatives,marks:new Set(marks)});
          map=next.state;visible=next.next;planned=next.verifiedMove;
          continue;
        }
      }
      if(!forks.length || !retries) return null;
      retries--;
      const fork=forks.at(-1), next=fork.alternatives.shift();
      if(!fork.alternatives.length) forks.pop();
      map=next.state;visible=next.next;marks=new Set(fork.marks);planned=next.verifiedMove;
    }
    return null;
  }

  // 完整矩形的边界可成批推理，避免余区的锯齿边缘稀释开局难度。
  function* rectangularCompletions(p,ns,mines,{map,givens},seed) {
    if(p.mines!=null) return;
    const {w,h}=p, n=ns.length;
    const local=map.reduce((sum,v)=>sum+Number(v===1),0);
    const wanted=mines-local;
    const min=Math.round(n*.16), max=Math.round(n*.31);
    const xs=givens.map(v=>v%w), ys=givens.map(v=>Math.floor(v/w));
    const horizontal=[Math.min(...xs),w-1-Math.max(...xs)];
    const vertical=[Math.min(...ys),h-1-Math.max(...ys)];
    const options=[];
    for(const transpose of [false,true]) for(const reverse of [false,true]) {
      const room=(transpose?horizontal:vertical)[Number(reverse)]-2;
      const breadth=transpose?h:w;
      for(let depth=1;depth<=room;depth++) {
        const length=Math.min(breadth,Math.round(wanted/depth));
        const total=local+length*depth;
        if(length>1 && total>=min && total<=max) options.push({transpose,reverse,depth,length,ratio:Math.abs(total-mines)+.25*(breadth-length)});
      }
    }
    const draw=random(seed^0x47b1);
    for(const option of options) option.ratio+=draw(5);
    options.sort((a,b)=>a.ratio-b.ratio);
    const tried=new Set();
    for(const {transpose,reverse,depth,length} of options) {
      const key=Number(transpose)+2*Number(reverse);
      if(tried.has(key)) continue;
      tried.add(key);
      const breadth=transpose?h:w, height=transpose?w:h;
      const offset=draw(2)?0:breadth-length;
      const bombs=Array.from(map,v=>v===1);
      for(let d=0;d<depth;d++) for(let b=offset;b<offset+length;b++) {
        const row=reverse?height-1-d:d;
        bombs[transpose?row+b*w:b+row*w]=true;
      }
      const clues=ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0));
      yield {w,h,ns,mines:local+depth*length,seed,bombs,clues,opening:givens,first:givens[0]};
      if(tried.size===2) return;
    }
  }

  // 在线索图外尝试可通过零格连片展开的续局。已有线索的邻域保持原样。
  function* shapedCompletions(p,ns,mines,{map,givens,dense},seed,limit=8) {
    const {w,h}=p;
    const free=range(ns.length).filter(v=>map[v]<0);
    const remaining=mines-map.reduce((sum,v)=>sum+Number(v===1),0);
    if(remaining<=0 || remaining>=free.length) return;
    const r=random(seed^0x6dc);
    const corners=[0,w-1,(h-1)*w,ns.length-1], first=r(corners.length);
    const seen=new Set();
    const order=range(corners.length).map(i=>corners[(i+first)%corners.length]);
    if(dense) {
      const gx=givens[0]%w, gy=Math.floor(givens[0]/w);
      const distance=v=>Math.abs(v%w-gx)+Math.abs(Math.floor(v/w)-gy);
      order.sort((a,b)=>distance(a)-distance(b));
    }
    // 连续铺满边带通常只有一处不平整边界，减少外围的重复基础推理。
    const bands=dense ? order.slice(0,2).flatMap(corner=>[[corner,'rows'],[corner,'columns']]) : [];
    const cornersFirst=[false,true].flatMap(rectangular=>order.map(corner=>[corner,rectangular?'square':'diagonal']));
    const variants=dense ? [...cornersFirst,...bands] : cornersFirst;
    for(const [corner,kind] of variants.slice(0,limit)) {
      const x=corner%w, y=Math.floor(corner/w), buckets=new Map();
      for(const v of free) {
        const dx=Math.abs(v%w-x),dy=Math.abs(Math.floor(v/w)-y);
        const distance=kind==='rows'?dy*w+dx:kind==='columns'?dx*h+dy:
          kind==='square'?Math.max(dx,dy)*(w+h)+dx+dy:dx+dy;
        if(!buckets.has(distance)) buckets.set(distance,[]);
        buckets.get(distance).push(v);
      }
      // 同一距离内保留格子编号顺序，只排序距离档位。
      const extra=[];
      for(const distance of [...buckets.keys()].sort((a,b)=>a-b)) {
        const cells=buckets.get(distance);
        extra.push(...cells.slice(0,remaining-extra.length));
        if(extra.length===remaining) break;
      }
      const key=extra.slice().sort((a,b)=>a-b).join(',');
      if(seen.has(key)) continue;
      seen.add(key);
      const bombs=Array.from(map,v=>v===1);
      for(const v of extra) bombs[v]=true;
      const clues=ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0));
      yield {w,h,ns,mines,seed,bombs,clues,opening:givens,first:givens[0]};
    }
  }

  function refine(p,board,report,start,compare,fits,hard,evaluate,maxTrials=5) {
    const {ns,mines,seed}=board, r=random(seed^0x579a);
    let best={board,report};
    for(let trial=0;trial<maxTrials && !fits(best.report);trial++) {
      const view=opening(best.board), marks=new Set(), checkpoints=[];
      let run=0;
      for(const move of best.report.trace) {
        run=move.sources.length>=3?0:run+1;
        if(run>=2 && move.commit?.safe.length) {
          const map=new Int8Array(ns.length).fill(-1);
          for(const v of marks) map[v]=1;
          for(let v=0;v<ns.length;v++) if(view[v]>=0) {
            map[v]=0;
            for(const u of ns[v]) map[u]=Number(best.board.bombs[u]);
          }
          const free=map.filter(v=>v<0).length;
          if(free>=4 && move.commit.safe.some(v=>ns[v].some(u=>map[u]<0))) {
            checkpoints.push({view:view.slice(),marks:[...marks],map,weight:run*Math.min(free,24)});
          }
        }
        for(const v of move.commit?.mines??[]) marks.add(v);
        for(const v of move.commit?.safe??[]) reveal(best.board,view,v,marks);
      }
      if(!checkpoints.length) break;
      checkpoints.sort((a,b)=>b.weight-a.weight);
      const point=checkpoints[r(Math.min(5,checkpoints.length))];
      const candidate=construct(p,r(4294967296),ns,mines,{...start,seed},point,hard);
      if(!candidate) continue;
      const next=evaluate(candidate);
      if(next?.status==='passed' && compare(next,best.report)<0) best={board:candidate,report:next};
    }
    return best;
  }

  return {construct,rectangularCompletions,shapedCompletions,refine};
}

if(typeof module!=='undefined') module.exports=makeGenerationConstruct;
