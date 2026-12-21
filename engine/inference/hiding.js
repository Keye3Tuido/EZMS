'use strict';

// 开局删线索：在无猜前提下把尽量多的数字格改成问号（docs/difficulty-model.md）。
// 无猜按游戏的判定：每一轮公开局面的精确分类至少钉死一个安全格，直到打开全部安全格。
// 逐格试删，仍能无猜通关才保留；某格第 r 轮才打开时，删它不影响此前各轮，从第 r-1 轮的局面接着回放。
// 试删顺序与次数只由棋盘决定，同一棋盘总得到同一组问号。
function makeInferenceHiding(deps) {
  const {random,opening,reveal,constraints,classifyRows,verify,assess,compareLevels,levelExponent,structureScore}=deps;

  function replay(board,p,hidden,start,budget) {
    const b={...board,hidden}, q={...p,mines:board.mines,hidden}, {ns}=board;
    const n=ns.length, goal=n-board.mines;
    const view=start ? start.view.slice() : opening(b), marks=new Set(start?.marks);
    const snapshots=[], openedAt=new Map();
    let round=start ? start.round : 0, opened=0;
    for(let v=0;v<n;v++) if(view[v]>=0) {opened++;if(!start) openedAt.set(v,0);}
    while(opened<goal) {
      snapshots.push({round,view:view.slice(),marks:[...marks]});
      const context=constraints(q,view,marks,ns);
      if(context.invalid) return null;
      const judged=classifyRows(view,context,budget,true);
      if(judged.status!=='complete') return null;
      const safe=context.unknown.filter(v=>judged.state[v]==='safe');
      if(!safe.length) return null;
      for(const v of context.unknown) if(judged.state[v]==='mine') marks.add(v);
      round++;
      // 同轮所有新增格共享轮号；开格顺序不变，整盘差异只需在本轮结束时扫描一次。
      const before=view.slice();
      for(const v of safe) if(view[v]<0) opened+=reveal(b,view,v,marks);
      for(let u=0;u<n;u++) if(before[u]<0 && view[u]>=0) openedAt.set(u,round);
    }
    return {snapshots,openedAt};
  }

  // 贪心：按 order 逐格试删，从受影响的轮次接着回放。返回保留的问号集合。
  function greedy(board,p,hidden,order,budget,{maxPasses=3}={}) {
    let state=replay(board,p,hidden,null,budget);
    if(!state) return false;
    for(let pass=0;pass<maxPasses;pass++) {
      const before=hidden.size;
      for(const v of order) {
        if(hidden.has(v)) continue;
        const at=state.openedAt.get(v);
        if(at===undefined) continue;
        hidden.add(v);
        // 第 at 轮之前的推导与 v 无关；at 为 0（开局给出）时从头回放。
        const base=at>0 ? state.snapshots.find(s=>s.round===at-1) : null;
        const next=replay(board,p,hidden,base,budget);
        if(!next) {hidden.delete(v);continue;}
        const kept=state.snapshots.filter(s=>s.round<(at>0?at-1:0));
        const openedAt=new Map([...state.openedAt].filter(([,round])=>round<(at>0?at:0)));
        for(const [u,round] of next.openedAt) openedAt.set(u,round);
        state={snapshots:[...kept,...next.snapshots],openedAt};
      }
      if(hidden.size===before) break;
    }
    return true;
  }

  // 默认顺序：数字小的先删（小数字提供的约束最弱，实测删得最多），同值按棋盘种子打乱。
  // 之后做交换式局部搜索：恢复一个问号，若能在它周围多删两条以上线索则接受，结果只由棋盘决定。
  function hideClues(board,p,{budget=400000,order:given,swaps=24}={}) {
    const hidden=new Set();
    const r=random((board.seed>>>0)^0x51de);
    let order=given;
    if(!order) {
      order=board.bombs.flatMap((mine,v)=>mine?[]:[v]);
      for(let i=order.length-1;i>0;i--) {const j=r(i+1);[order[i],order[j]]=[order[j],order[i]];}
      order.sort((a,b)=>board.clues[a]-board.clues[b]);
    }
    if(!greedy(board,p,hidden,order,budget)) return hidden;
    if(given) return hidden;
    const near=v=>[...new Set(board.ns[v].flatMap(u=>[u,...board.ns[u]]))].filter(u=>u!==v && !board.bombs[u]);
    const pool=[...hidden];
    for(let k=0;k<swaps && pool.length;k++) {
      const h=pool.splice(r(pool.length),1)[0];
      if(!hidden.has(h)) continue;
      const trial=new Set(hidden);
      trial.delete(h);
      const around=near(h).filter(u=>!trial.has(u)).sort((a,b)=>board.clues[a]-board.clues[b]);
      if(!greedy(board,p,trial,around,budget)) continue;
      if(trial.size>=hidden.size+1) {hidden.clear();for(const u of trial) hidden.add(u);}
    }
    // 交换后先前删不掉的格可能已能删，按原顺序再走一遍，保证再删任一线索都会必须猜。
    greedy(board,p,hidden,order,budget);
    return hidden;
  }

  // 通用问号优化：不提前公开格、不改变雷位，不把问号数量当难度。
  // 先用精确分类筛掉需猜的删法，再严格回放核验实际难度、推理步数与推进轮数。
  function prepareQuestions(board,p,{checks=8,budget=400000}={}) {
    const original=new Set(board.hidden), options={certify:true};
    const baseline=verify(board,p,options);
    if(baseline.status!=='passed' || !baseline.steps) return {board,report:baseline};
    const rounds=r=>new Set((r.stepFacts??[]).map(f=>f.round)).size;
    const floorSteps=baseline.steps, floorRounds=rounds(baseline);
    const q=levelExponent(p), baseAssessment=assess(baseline.stepFacts), baseLevels=baseAssessment.levels(q);
    const r=random((board.seed>>>0)^0x73ac), order=board.bombs.flatMap((mine,v)=>
      !mine && board.clues[v]>0 && !original.has(v)?[v]:[]);
    for(let i=order.length-1;i>0;i--) {const j=r(i+1);[order[i],order[j]]=[order[j],order[i]];}
    // 保留自然零格连锁；非零数字遍布整盘，不限制尺寸、档位或群岛位置。
    const hidden=new Set(original);
    greedy(board,p,hidden,order,budget,{maxPasses:3});
    const proposed=order.filter(v=>hidden.has(v));
    const seedResult={board,report:baseline};
    let result=seedResult, used=0;
    function tryGroup(cells) {
      if(!cells.length || used>=checks) return;
      used++;
      const hidden=new Set([...result.board.hidden??[],...cells]);
      const changed={...board,hidden}, report=verify(changed,p,options);
      const valid=report.status==='passed' && report.steps>=floorSteps && rounds(report)>=floorRounds &&
        report.averageClues>=baseline.averageClues && report.advancedDensity>=baseline.advancedDensity && report.clues>=baseline.clues &&
        compareLevels(assess(report.stepFacts).levels(q),baseLevels)>=0 &&
        (!p.level || structureScore(assess(report.stepFacts),p.level)>=structureScore(baseAssessment,p.level));
      if(valid && hidden.size>(result.board.hidden?.size??0)) result={board:changed,report};
      if(cells.length===1) return;
      const middle=Math.ceil(cells.length/2);
      tryGroup(cells.slice(0,middle));tryGroup(cells.slice(middle));
    }
    tryGroup(proposed);
    return result;
  }

  // 恢复一个问号、隐藏两个相邻数字：问号周围两步内找相邻的非零数字对，逐个做完整认证。
  // 开局格不动；只接受不降低步数、轮数、峰值、层级代价、平均线索与多线索占比且严格改进的棋盘。
  function exchangeQuestions(board,p,{seed=1,limit=Infinity}={}) {
    const base=verify(board,p,{certify:true,trace:true});
    if(base?.status!=='passed' || !board.hidden?.size) return;
    const rounds=report=>new Set(report.stepFacts.map(fact=>fact.round)).size, floorRounds=rounds(base);
    const normal=report=>!p.level || structureScore(assess(report.stepFacts),p.level)===0;
    const cost=report=>assess(report.stepFacts).levels(1), baseCost=cost(base);
    const opening=new Set(board.opening), plans=[];
    for(const h of [...board.hidden].sort((x,y)=>x-y)) {
      if(opening.has(h)) continue;
      const near=[...new Set(board.ns[h].flatMap(v=>board.ns[v]))].sort((x,y)=>x-y)
        .filter(v=>!board.bombs[v] && board.clues[v]>0 && !board.hidden.has(v) && !opening.has(v));
      for(let i=0;i<near.length;i++) for(let j=i+1;j<near.length;j++)
        if(board.ns[near[i]].includes(near[j])) plans.push([h,near[i],near[j]]);
    }
    const r=random(seed>>>0);
    for(let i=plans.length-1;i>0;i--) {const j=r(i+1);[plans[i],plans[j]]=[plans[j],plans[i]];}
    let best={board,report:base}, calls=0;
    for(const [h,a,b] of plans) {
      if(calls>=limit) break;
      const current=best.board.hidden;
      if(!current.has(h) || current.has(a) || current.has(b)) continue;
      const hidden=new Set([...current,a,b]);hidden.delete(h);
      const next={...best.board,hidden}, report=verify(next,p,{certify:true,trace:true}), cur=best.report;
      calls++;
      if(report?.status!=='passed' || !report.openingMinimum || !normal(report)) continue;
      if(report.steps<base.steps || rounds(report)<floorRounds || report.clues<cur.clues ||
        compareLevels(cost(report),baseCost)<0 || report.averageClues<cur.averageClues || report.advancedDensity<cur.advancedDensity) continue;
      if(report.averageClues>cur.averageClues || report.advancedDensity>cur.advancedDensity) best={board:next,report};
    }
    return best.board===board ? undefined : best;
  }

  return {hideClues,prepareQuestions,exchangeQuestions};

}

if(typeof module!=='undefined') module.exports=makeInferenceHiding;
