'use strict';

// 续局：保留开局，重放并交换后续轮次以改善剩余难度。
function makeGenerationContinuation(deps) {
  const {candidate,random,reveal,verify,summarizeSupports,assess,structureScore}=deps;

  function verifiedCheckpoint(board,p,options={}) {
    const rounds=[];
    const report=verify(board,p,{certify:true,trace:true,traceFacts:true,
      measureDifficulty:options.measureDifficulty??false,
      observeRound:(visible,flags,state)=>rounds.push({visible:visible.slice(),flags:new Set(flags),state:state.slice()})});
    if(report.status!=='passed' || !rounds.length) return;
    const point=rounds.at(-1);
    return {visible:point.visible.slice(),flags:new Set(point.flags),marks:new Set(point.flags),state:point.state.slice(),
      trace:report.trace.slice(),traceFacts:(report.traceFacts??[]).slice(),rounds,report};
  }

  function publicAnchorExtension(board,p,limit=1) {
    let current={board,report:verify(board,p,{certify:true,trace:true,traceFacts:true})};
    if(current.report.status!=='passed') return;
    let result;
    for(let depth=0;depth<limit;depth++) {
      const report=current.report, first=report.trace.find(move=>move.commit);
      if(!first) break;
      const visible=current.board.opening.slice(), adjacent=new Set(first.commit.safe.flatMap(v=>current.board.ns[v]));
      let best;
      for(const v of adjacent) {
        if(visible.includes(v) || first.commit.mines.includes(v)) continue;
        const candidate={...current.board,opening:[...visible,v]};
        let next;
        try { next=verify(candidate,p,{certify:true,trace:true,traceFacts:true}); }
        catch(error) { continue; }
        if(next.status==='passed' && next.clues>report.clues && (!best || next.clues>best.next.clues || next.averageClues>best.next.averageClues)) best={board:candidate,report,next,anchor:v};
      }
      if(!best) break;
      current={board:best.board,report:best.next}; result=best;
    }
    return result;
  }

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
    const checkpoint=point?null:verifiedCheckpoint(board,p,{measureDifficulty:true});
    if(checkpoint) rounds.push(...checkpoint.rounds);
    const replay=point?verify(board,p,{certify:true,trace:true,traceFacts:true,measureDifficulty:false,...start,
      observeRound:(visible,flags,state)=>rounds.push({visible:visible.slice(),flags:new Set(flags),state})}):checkpoint?.report;
    if(replay?.status!=='passed') return;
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
      if(kind!=='either' || flags.has(v) || board.hidden?.has(v)) continue;
      // 每条线索占两位。两格相加不会进位，可查找互相抵消的两组交换。
      const signature=board.ns[v].reduce((key,u)=>visible[u]>=0&&!board.hidden?.has(u)?key+(1n<<(2n*BigInt(u))):key,0n);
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

  function continuationPoints(p,current) {
    const rounds=current.rounds.filter(round=>round.commit?.safe.length);
    if(p.w*p.h<2500) return rounds.filter(round=>round.start<=current.report.steps*.65);
    const gap=round=>current.report.trace.slice(round.start,round.end)
      .reduce((sum,move)=>sum+1.5-move.sources.length,0);
    return rounds.sort((a,b)=>gap(b)-gap(a));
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
      const rounds=continuationPoints(p,current);
      if(!rounds.length) return;
      const count=trial%5===0?rounds.length:Math.min(rounds.length,6);
      const point=rounds[trial%5===0?Math.min(rounds.length-1,Math.floor(trial/5)%Math.max(1,rounds.length)):r(count)];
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

  // 完整认证驱动的布局改进。中间态可跨越局部最优，但交出的最佳状态始终
  // 保持原开局、总雷数、本档结构及原有推理工作量，不用“已打开更多”替代难度。
  function* refineLayouts(p,board,seed,target) {
    const r=random(seed), baseline=verify(board,p,{certify:true,trace:true});
    if(baseline.status!=='passed' || !baseline.steps) return;
    const rounds=report=>new Set(report.stepFacts.map(f=>f.round)).size;
    const frozen=new Set(board.opening.flatMap(v=>[v,...board.ns[v]]));
    const free=board.bombs.flatMap((_,v)=>!frozen.has(v) && !board.hidden?.has(v)?[v]:[]);
    if(!free.length) return;
    const structure=report=>p.level?structureScore(assess(report.stepFacts),p.level):0;
    const baseStructure=structure(baseline), baseRounds=rounds(baseline);
    const score=report=>Math.min(1,report.averageClues/target.average)+
      (target.multiPercent?Math.min(1,report.advancedDensity/(target.multiPercent/100)):1);
    let best={board,report:baseline},current=best;
    const seen=new Set();
    for(let trial=0;trial<2048;trial++) {
      const easy=current.report.trace.filter(m=>(m.sources?.length??0)<=2)
        .flatMap(m=>[...m.safe??[],...m.mines??[]]);
      const near=new Set(easy.flatMap(v=>board.ns[v])), pool=free.filter(v=>near.has(v) && !current.board.hidden?.has(v));
      const available=pool.length?pool:free.filter(v=>!current.board.hidden?.has(v));
      if(!available.length) return;
      const a=available[r(available.length)];
      const opposite=free.filter(v=>!current.board.hidden?.has(v) && current.board.bombs[v]!==current.board.bombs[a]);
      if(!opposite.length) return;
      const b=opposite[r(opposite.length)], bombs=current.board.bombs.slice();
      [bombs[a],bombs[b]]=[bombs[b],bombs[a]];
      let candidate={...current.board,bombs,clues:board.ns.map(row=>row.reduce((sum,v)=>sum+Number(bombs[v]),0))};
      if(trial%4===3) {
        const hidden=new Set(current.board.hidden), choices=current.board.clues.flatMap((n,v)=>
          !current.board.bombs[v] && n>0 && !hidden.has(v)?[v]:[]);
        if(choices.length) {hidden.add(choices[r(choices.length)]);candidate={...current.board,hidden};}
      }
      const key=candidate.bombs.map(Number).join('')+':'+[...candidate.hidden??[]].sort((a,b)=>a-b).join(',');
      if(seen.has(key)) {yield;continue;}
      seen.add(key);
      const report=verify(candidate,p,{certify:true,trace:true});
      if(report.status!=='passed' || structure(report)<baseStructure || report.steps<baseline.steps ||
        rounds(report)<baseRounds || report.clues<baseline.clues) {yield;continue;}
      const delta=score(report)-score(current.report);
      if(delta>=0 || r(1000000)/1000000<Math.exp(delta/.025)) current={board:candidate,report};
      const preserves=report.averageClues>=baseline.averageClues && report.advancedDensity>=baseline.advancedDensity;
      if(preserves && score(report)>score(best.report)) {best={board:candidate,report};yield best;}
      else yield;
      if(trial%200===199) current=best;
    }
  }

  // 局部换雷：围绕只用一两条线索的步骤交换邻近的雷与安全格，逐个做完整认证。
  // 开局、公开开局数字的邻域、问号与调用方冻结的格不动；只接受不降低任何下限且严格改进的棋盘。
  function localMineSwaps(p,board,{frozen=new Set(),seed=1,trials=120,radius=2}={}) {
    const ns=board.ns, base=verify(board,p,{certify:true,trace:true});
    if(base?.status!=='passed') return;
    const locked=new Set(frozen);
    for(const v of board.opening) {locked.add(v);if(!board.hidden?.has(v)) for(const u of ns[v]) locked.add(u);}
    for(const v of board.hidden??[]) locked.add(v);
    const rounds=report=>new Set(report.stepFacts.map(fact=>fact.round)).size, floorRounds=rounds(base);
    const normal=report=>!p.level || structureScore(assess(report.stepFacts),p.level)===0;
    const r=random(seed), seen=new Set();
    let best={board,report:base};
    for(let i=0;i<trials;i++) {
      const cheap=best.report.trace.filter(move=>move.sources.length<=2);
      if(!cheap.length) break;
      const sites=cheap[r(cheap.length)].sources.filter(v=>v>=0);
      if(!sites.length) continue;
      const center=sites[r(sites.length)], reach=i%5===0?radius*2:radius, cx=center%p.w, cy=Math.floor(center/p.w), pool=[];
      for(let y=Math.max(0,cy-reach);y<=Math.min(p.h-1,cy+reach);y++)
        for(let x=Math.max(0,cx-reach);x<=Math.min(p.w-1,cx+reach);x++) {const v=y*p.w+x;if(!locked.has(v)) pool.push(v);}
      const mines=pool.filter(v=>best.board.bombs[v]), safe=pool.filter(v=>!best.board.bombs[v]);
      if(!mines.length || !safe.length) continue;
      const swap=[mines[r(mines.length)],safe[r(safe.length)]];
      if(i%4===0 && mines.length>1 && safe.length>1) {
        const a=mines.filter(v=>v!==swap[0]), z=safe.filter(v=>v!==swap[1]);
        swap.push(a[r(a.length)],z[r(z.length)]);
      }
      const bombs=best.board.bombs.slice();
      for(const v of swap) bombs[v]=!bombs[v];
      const key=bombs.map(Number).join('');
      if(seen.has(key)) continue;
      seen.add(key);
      const next={...best.board,bombs,clues:ns.map(row=>row.reduce((sum,u)=>sum+Number(bombs[u]),0))};
      const report=verify(next,p,{certify:true,trace:true}), cur=best.report;
      if(report?.status!=='passed' || !report.openingMinimum || !normal(report)) continue;
      if(report.steps<base.steps || rounds(report)<floorRounds || report.clues<cur.clues ||
        report.averageClues<cur.averageClues || report.advancedDensity<cur.advancedDensity) continue;
      if(report.averageClues>cur.averageClues || report.advancedDensity>cur.advancedDensity) best={board:next,report};
    }
    return best.board===board ? undefined : best;
  }

  // 交出前打磨：交替做问号交换与局部换雷，直到达标、两者都无改进或用完轮数。
  // 每一步只接受不降低任何下限的认证棋盘，预算由调用方给定，同一种子结果确定。
  function polishCandidate(p,board,{seed=1,swapTrials=60,exchangeLimit=60,rounds=3,frozen,fits}={}) {
    const ranking=deps.generationRanking?.(p);
    const done=fits??ranking?.fits??(report=>report.averageClues>=1.5 && report.advancedDensity>=.08 && report.clues>=5);
    let best={board,report:verify(board,p,{certify:true,trace:true})};
    if(best.report?.status!=='passed' || done(best.report)) return best;
    for(let round=0;round<rounds;round++) {
      let improved=false;
      const exchanged=deps.exchangeQuestions?.(best.board,p,{seed:(seed+round)>>>0,limit:exchangeLimit});
      if(exchanged) {best=exchanged;improved=true;if(done(best.report)) break;}
      const swapped=localMineSwaps(p,best.board,{frozen,seed:(seed^Math.imul(round+1,0x9e3779b9))>>>0,trials:swapTrials});
      if(swapped) {best=swapped;improved=true;if(done(best.report)) break;}
      if(!improved) break;
    }
    return best;
  }

  return {verifiedCheckpoint,publicAnchorExtension,continuationReplay,continuationSwaps,continuationPoints,localMineSwaps,polishCandidate,extendContinuations,refineLayouts};
}

if(typeof module!=='undefined') module.exports=makeGenerationContinuation;
