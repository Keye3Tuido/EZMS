'use strict';

// 密排搜索：10×10 高峰值档的密排开局直接搜索。
function makeGenerationDense(deps) {
  const {range,random,reveal,opening,constraints,transferRows,elementary,analyze,verify,growDenseClues,topologyOf,topologyVariants}=deps;

  // 开局从全盘随机一格长出，已有线索的接缝交替加减。
  function denseOpeningSearch(p,ns,near,seed,peak,targetPeak,multiPercent,tight=true) {
    const r=random(seed), cells=range(ns.length), marks=new Set();
    function geometry() {
      const shape=growDenseClues(p,peak,r,{tight,ns});
      if(!shape) return;
      const {givens,weights:signs}=shape;
      if(r(5)===0) {
        const last=givens.at(-1);
        const neighbors=ns[last].filter(v=>!givens.includes(v) && near[v].some(u=>u!==last && givens.includes(u)));
        if(neighbors.length) givens[givens.length-1]=neighbors[r(neighbors.length)];
      }
      return {givens,signs};
    }
    function project(givens,signs) {
      const open=new Set(givens), coefficients=new Int8Array(ns.length);
      const memberships=cells.map(()=>[]);
      for(const [i,v] of givens.entries()) for(const u of ns[v]) {
        coefficients[u]+=signs[i];
        memberships[u].push(i);
      }
      const joints=new Map();
      for(const v of cells) if(!open.has(v) && coefficients[v]===0) {
        const key=memberships[v].join(',');
        if(!joints.has(key)) joints.set(key,[]);
        joints.get(key).push(v);
      }
      const groups=[...joints.values()];
      return {givens,open,coefficients,joints:groups,free:groups.flat()};
    }
    function sample(shape,draw=r) {
      const {open,coefficients,joints,free}=shape, sign=draw(2)?1:-1;
      const bombs=cells.map(v=>!open.has(v) && coefficients[v]*sign<0);
      const fixed=bombs.filter(Boolean).length;
      const density=36+draw(19);
      for(const group of joints) {
        if(group.length===2 && draw(4)) bombs[group[draw(2)]]=true;
        else for(const v of group) bombs[v]=draw(100)<density;
      }
      if(p.mines!=null) {
        if(p.mines<fixed || p.mines>fixed+free.length) return;
        let count=bombs.filter(Boolean).length;
        while(count!==p.mines) {
          const add=count<p.mines, available=free.filter(v=>bombs[v]!==add);
          bombs[available[draw(available.length)]]=add;
          count+=add?1:-1;
        }
      }
      return bombs;
    }
    function makeCandidate(shape,bombs) {
      const {givens,open,coefficients}=shape;
      const mines=bombs.filter(Boolean).length;
      if(!mines || mines>=ns.length-givens.length) return;
      const clues=ns.map(row=>row.filter(v=>bombs[v]).length);
      if(givens.some(v=>!clues[v])) return;
      const board={w:p.w,h:p.h,ns,mines,seed,first:givens[0],opening:givens,bombs,clues};
      const visible=clues.map((clue,v)=>open.has(v)?clue:-1);
      const rows=constraints({mines},visible,marks,ns);
      if(rows.invalid || elementary(rows.rows,()=>true)) return;
      const move=analyze({...p,mines},visible,marks,{ns}).move;
      if(!move || move.sources.length<peak-1) return;
      // 先跳过造局时已知的极值步骤，廉价检查后继能否继续。
      // 即使筛选通过，发放前也必须从实际开局重新验证。
      const initialVisible=visible.slice(), proven=new Set();
      for(const v of cells) if(!open.has(v) && coefficients[v] && bombs[v]) proven.add(v);
      for(const v of cells) if(!open.has(v) && coefficients[v] && !bombs[v]) reveal(board,visible,v,proven);
      const replay=verify(board,p,{visible,marks:proven,measureDifficulty:false,useTotal:true});
      return {board,replay,visible:initialVisible,local:rows.local,unknown:rows.unknown};
    }
    function hasShortOpening({visible,local,unknown}) {
      // 删去一条数字并排除总雷数。如果仍有定解，首步可以少用线索。
      // 先检查覆盖较广的数字，预算耗尽时仍送交完整认证。
      const probes=local.slice().sort((a,b)=>b.vs.length-a.vs.length).slice(0,8);
      for(const removed of probes) {
        const remaining=local.filter(row=>row!==removed);
        const result=transferRows(visible,{local:remaining,rows:remaining,unknown},20000);
        if(result.status==='complete' && unknown.some(v=>result.state[v]==='safe' || result.state[v]==='mine')) return true;
      }
      return false;
    }
    const roundsPerShape=tight?4:2, trials=tight?24:40;
    let shape, source, best, fallback, round=0;
    const previews=new Map();
    const fraction=({board,replay})=>replay.opened/(ns.length-board.mines);
    function* candidates() {
      if(round++%roundsPerShape===0) {
        source=undefined;
        for(let i=0;i<4 && !source;i++) {
          const proposal=geometry();
          if(proposal && topologyOf(ns,proposal.givens).components===1) source=proposal;
        }
        shape=source && project(source.givens,source.signs);
        best=fallback=undefined;
        previews.clear();
      }
      if(!shape) return;
      for(let i=0;i<trials;i++) {
        let bombs;
        if(best && i%3!==0) {
          bombs=best.board.bombs.slice();
          const pool=shape.free;
          if(!pool.length) continue;
          const first=pool[r(pool.length)];
          if(p.mines!=null) {
            const other=pool.filter(v=>bombs[v]!==bombs[first]);
            if(!other.length) continue;
            const second=other[r(other.length)];
            [bombs[first],bombs[second]]=[bombs[second],bombs[first]];
          } else {
            bombs[first]=!bombs[first];
            if(r(3)===0) {const second=pool[r(pool.length)];bombs[second]=!bombs[second];}
          }
        } else bombs=sample(shape);
        if(!bombs) continue;
        const key=bombs.map(Number).join('');
        const cached=previews.has(key);
        if(!cached) previews.set(key,makeCandidate(shape,bombs));
        const trial=previews.get(key);
        if(!trial) continue;
        if(!best || fraction(trial)>fraction(best) || fraction(trial)===fraction(best) && r(2)===0) best=trial;
        if(cached || trial.replay.status!=='passed') continue;
        if(targetPeak<peak || !hasShortOpening(trial)) yield trial;
        else fallback??=trial;
      }
      // 保留首步较短但后面可能出现峰值的候选，每种开局结构给它一次完整认证机会。
      if(round%roundsPerShape===0) {
        if(fallback) yield fallback;
        if(best?.replay.status!=='passed') {
          const branchSeed=(seed^Math.imul(round,0xed7f))>>>0, draw=random(branchSeed);
          const alternatives=topologyVariants(ns,source.givens,branchSeed,multiPercent);
          alternatives.next(); // 最大拓扑已用完整的试探额度搜索。
          for(const {givens} of alternatives) {
            const reduced=project(givens,source.signs);
            for(let i=0;i<3;i++) {
              const bombs=sample(reduced,draw);
              const trial=bombs && makeCandidate(reduced,bombs);
              if(trial?.replay.status==='passed') yield trial;
            }
          }
        }
      }
    }
    return candidates;
  }

  return {denseOpeningSearch};
}

if(typeof module!=='undefined') module.exports=makeGenerationDense;
