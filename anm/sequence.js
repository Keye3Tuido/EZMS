'use strict';

// 动画页的棋局序列：随机抽一档难度和 6×6～10×10 的正方形尺寸，生成一局，再预先算出自动求解的每一步。
// 在生成线程里运行；Node 测试也直接调用。
function makeAnimationSequence(engine,{random=Math.random,now=()=>Date.now()}={}) {
  const levels=['normal','network','weighted','integer','dense'];

  function pick() {
    const n=6+Math.floor(random()*5);
    return {w:n,h:n,level:levels[Math.floor(random()*levels.length)%levels.length]};
  }

  // 生成器先给出通过无猜认证的候选，再继续逼近本档目标。动画不追求最难，候选出现 settle 毫秒后即采用。
  function generate(p,settle,limit) {
    const start=now();
    let candidate;
    for(const result of engine.generate(p,Math.floor(random()*4294967296),progress=>{
      if(progress.candidate) candidate=progress.candidate;
    })) {
      if(result.board) return result.board;
      if(result.candidate) candidate=result.candidate;
      const elapsed=now()-start;
      if(candidate && elapsed>=settle || elapsed>=limit) break;
    }
    return candidate?.board;
  }

  // 按游戏的自动求解推进：每步确认一组结论，插旗并打开安全格。返回每步新增的旗子和打开的格子。
  function solve(board,p) {
    let visible=engine.opening(board);
    const flags=new Set(), proven=new Set(), steps=[];
    const openingCount=visible.filter(v=>v>=0).length;
    const won=()=>visible.filter(v=>v>=0).length===visible.length-board.mines;
    while(!won()) {
      if(steps.length>=board.w*board.h) return null;
      const opening=visible.filter(v=>v>=0).length===openingCount;
      let a=engine.playableHint(p,visible,[...proven],[...flags],{opening});
      if(!a?.move) a=engine.playableHint(p,visible,[...proven],[...flags],{opening,exactRound:true});
      if(!a?.move) return null;
      const {safe,mines}=a.move;
      const flagged=mines.filter(m=>!flags.has(m));
      for(const m of mines) {flags.add(m);proven.add(m);}
      const opened=[];
      if(safe.length) {
        const result=engine.advance(board,p,visible,safe,new Set(proven),{allowUnsolved:true,exact:true,flags});
        if(!result?.visible) return null;
        for(const [i,n] of result.visible.entries()) if(n>=0 && visible[i]<0) opened.push([i,n]);
        visible=result.visible;
        for(const c of result.cells??safe) flags.delete(c);
      }
      if(!opened.length && !flagged.length) return null;
      steps.push({flags:flagged,opened});
    }
    return steps;
  }

  // 返回一局完整动画；生成或求解失败时换一组随机设置重试。
  function next({settle=1200,limit=8000}={}) {
    for(let attempt=0;attempt<6;attempt++) {
      const p=pick();
      const board=generate(p,settle,limit);
      if(!board) continue;
      const steps=solve(board,{...p,mines:board.mines});
      if(!steps?.length) continue;
      return {level:p.level,w:board.w,h:board.h,mines:board.mines,bombs:board.bombs.map(Number),
        visible:engine.opening(board),steps};
    }
    return null;
  }

  return {levels,pick,generate,solve,next};
}

if(typeof module!=='undefined') module.exports=makeAnimationSequence;
