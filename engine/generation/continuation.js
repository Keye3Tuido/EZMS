'use strict';

// 续局：保留开局，重放并交换后续轮次以改善剩余难度。
function makeGenerationContinuation(deps) {
  const {candidate,random,reveal,verify,summarizeSupports}=deps;

  function continuationReplay(p,board,previous,point) {
    const rounds=[], prefix=[];
    let start;
    if(point) {
      const visible=point.visible.slice(), flags=new Set(point.flags);
      for(const v of point.commit.mines) flags.add(v);
      for(const v of point.commit.safe) {
        flags.delete(v);
        reveal(board,visible,v,flags);
      }
      start={visible,marks:flags};
      // 交换保持检查点的公开数字和已确定格，因此到该轮提交为止可以复用原证明。
      prefix.push(...previous.report.trace.slice(0,point.end));
      for(const round of previous.rounds) {
        rounds.push({...round});
        if(round===point) break;
      }
    }
    const replay=verify(board,p,{certify:true,trace:true,traceFacts:true,measureDifficulty:!point,...start,
      observeRound:(visible,flags,state)=>rounds.push({visible:visible.slice(),flags:new Set(flags),state})});
    if(replay.status!=='passed') return;
    const trace=[...prefix,...replay.trace];
    // 前缀的每步事实取自上一份报告（缺 traceFacts 时退回逐步对应的 stepFacts），开局标记随前缀保留。
    const prefixFacts=()=>{
      const {traceFacts:facts,stepFacts,trace:steps}=previous.report;
      return facts ?? (stepFacts && steps && stepFacts.length===steps.length ? stepFacts : []);
    };
    const traceFacts=point ? [...prefixFacts().slice(0,point.end),...(replay.traceFacts??[])] : replay.traceFacts;
    let roundIndex=0, stepStart=0, depth=0, linkedRounds=0, linked=false, currentLinks=new Map(), priorLinks=new Map();
    let clues=0;
    for(const [step,move] of trace.entries()) {
      const round=rounds[roundIndex], prior=rounds[roundIndex-1], count=move.sources.length;
      clues=Math.max(clues,count);
      if(count>=3) {
        for(const v of move.safe) {
          let length=1;
          // 只有上一轮尚不确定的格，才计入新数字解锁的下一层。
          if(prior?.state[v]==='either') for(const source of move.sources) {
            const previous=priorLinks.get(source);
            if(previous && prior.visible[source]<0 && round.visible[source]>=0) length=Math.max(length,previous+1);
          }
          currentLinks.set(v,Math.max(currentLinks.get(v)??0,length));
          linked||=length>1;
          depth=Math.max(depth,length);
        }
      }
      if(move.commit) {
        Object.assign(round,{start:stepStart,end:step+1,commit:move.commit});
        linkedRounds+=Number(linked);
        priorLinks=currentLinks;
        currentLinks=new Map();
        linked=false;
        stepStart=step+1;
        roundIndex++;
      }
    }
    let report=replay;
    if(point) {
      const stepFacts=[];
      let index=0;
      for(const [i,move] of trace.entries()) {
        if(traceFacts?.[i]) stepFacts.push({...traceFacts[i],round:index});
        if(move.commit) index++;
      }
      report={...previous.report,trace,traceFacts,clues,steps:trace.length,stepFacts,multiSets:Math.max(0,...stepFacts.map(f=>f.sets)),
        ...summarizeSupports(trace.map(move=>move.sources.length))};
    }
    return {board,report,rounds,depth,linkedRounds};
  }

  function continuationSwaps(board,{visible,flags,state}) {
    const near=new Set(), groups=new Map(), signatures=[], mines=[], safe=[];
    for(const [v,kind] of state.entries()) if(kind==='safe') for(const u of board.ns[v]) near.add(u);
    for(const [v,kind] of state.entries()) {
      if(kind!=='either' || flags.has(v)) continue;
      // 每条线索占两位。两格相加不会进位，可查找互相抵消的两组交换。
      const signature=board.ns[v].reduce((key,u)=>visible[u]>=0?key+(1n<<(2n*BigInt(u))):key,0n);
      if(!groups.has(signature)) groups.set(signature,{mines:[],safe:[]});
      const side=board.bombs[v]?'mines':'safe';
      groups.get(signature)[side].push(v);
      (board.bombs[v]?mines:safe).push(v);
      signatures[v]=signature;
    }
    const singles=[...groups.values()].filter(g=>g.mines.length && g.safe.length);
    const around=singles.filter(g=>g.mines.some(v=>near.has(v)) || g.safe.some(v=>near.has(v)));
    const nearMines=mines.filter(v=>near.has(v)), nearSafe=safe.filter(v=>near.has(v));
    return r=>{
      const pick=list=>list[r(list.length)];
      if(mines.length>=2 && safe.length>=2 && (!singles.length || r(3)===0)) {
        for(let i=0;i<12;i++) {
          const a=pick(nearMines.length && r(3)?nearMines:mines);
          const b=pick(nearSafe.length && r(3)?nearSafe:safe);
          const delta=signatures[a]-signatures[b];
          if(!delta) continue;
          // 小池遍历全部雷格，大池只抽样，限制单次交换成本。
          const offset=r(mines.length);
          for(let j=0;j<Math.min(24,mines.length);j++) {
            const c=mines[(offset+j)%mines.length];
            if(c===a) continue;
            const other=groups.get(signatures[c]+delta)?.safe;
            if(!other?.length || other.length===1 && other[0]===b) continue;
            const index=r(other.length);
            const d=other[index]===b?other[(index+1)%other.length]:other[index];
            return [a,b,c,d];
          }
        }
      }
      if(!singles.length) return;
      const group=pick(around.length && r(5)?around:singles);
      const localMines=group.mines.filter(v=>near.has(v)), localSafe=group.safe.filter(v=>near.has(v));
      if(localMines.length && (!localSafe.length || r(2))) return [pick(localMines),pick(group.safe)];
      return [pick(group.mines),pick(localSafe.length?localSafe:group.safe)];
    };
  }

  // keep(report) 为续局下限：不满足的续局不作为当前布局。
  function* extendContinuations(p,board,seed,keep,known,scoreByDifficulty) {
    const r=random(seed), base=continuationReplay(p,board);
    if(!base) return;
    const score=scoreByDifficulty??(({report,depth,linkedRounds})=>5*report.advancedDensity+report.averageClues/2+
      .26*Math.max(0,depth-1)+.08*Math.min(linkedRounds,6));
    let current=base, currentScore=score(base);
    const baseScore=currentScore;
    const swaps=new WeakMap(), tried=new Set();
    // 保留若干早期检查点，给开局解出来的第一批数字和后续数字都留出调整机会。
    for(let trial=0;trial<240;trial++) {
      const rounds=current.rounds.filter(round=>round.start<=current.report.steps*.65 && round.commit?.safe.length);
      if(!rounds.length) return;
      const count=trial%5===0?rounds.length:Math.min(rounds.length,6);
      const point=rounds[trial%4===0?0:r(count)];
      if(!swaps.has(point)) swaps.set(point,continuationSwaps(current.board,point));
      const swap=swaps.get(point)(r);
      if(!swap) {yield;continue;}
      const bombs=current.board.bombs.slice(), clues=current.board.clues.slice();
      for(const v of swap) {
        bombs[v]=!bombs[v];
        for(const u of board.ns[v]) clues[u]+=bombs[v]?1:-1;
      }
      const candidate={...current.board,bombs,clues};
      const key=bombs.map(Number).join('');
      if(tried.has(key) || known(candidate)) {yield;continue;}
      tried.add(key);
      const next=continuationReplay(p,candidate,current,point);
      if(!next || !keep(next.report)) {yield;continue;}
      const nextScore=score(next);
      if(nextScore>currentScore || trial%7===6 && nextScore>=currentScore-.12) {
        current=next;
        currentScore=nextScore;
      }
      if(trial%36===35 && currentScore<baseScore) {current=base;currentScore=baseScore;}
      yield next;
    }
  }

  return {continuationReplay,continuationSwaps,extendContinuations};
}

if(typeof module!=='undefined') module.exports=makeGenerationContinuation;
