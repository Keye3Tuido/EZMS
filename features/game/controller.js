'use strict';

function makeRoundController({$,engine,gameModel,makeManualBatch,manualStepAction,gameRequests,getGame,isEditing,ready,generation:generation,
  proof,feedback,boardView,boardOverlays,updateOperationCard,historyControls,controls,render,say,dismissSearchResult,
  scheduleVerification,clearSelection,discardOpenedMarks,resetDraftTotals:resetDraftTotals,prepareGame,mount,coord,pacing={step:250,commit:0},onFinish,onEvent=()=>{}}) {
  let auto=false, run=0, judgmentRequest, markedSent=false;
  const {ask,cancel:cancelPlayRequest}=gameRequests;
  const {removeFlag}=gameModel;

  function batchControls() {
    const batch=getGame()?.manual, complete=!!batch?.done, live=ready();
    const locked = auto || gameRequests.busy;
    const commit=$('commitMarks');
    const canCommit=live && complete;
    if(!canCommit && document.activeElement===commit) boardView.buttons[getGame()?.focus]?.focus({preventScroll:true});
    commit.hidden=!canCommit;
    commit.disabled=locked || !canCommit;
    const progress=$('roundProgress');
    const showProgress=live && !!batch?.marked.size;
    $('operationRound').hidden=!showProgress && !canCommit;
    progress.max=batch?.total || 1;
    progress.value=batch?.marked.size || 0;
    progress.toggleAttribute('data-complete',complete);
    const text=$('roundText');
    // 标齐后右侧出现「开格并插旗」按钮，文字不再重复，保持一行。
    const message=!showProgress?'':`本轮已确认 ${batch.marked.size} / ${batch.total} 格`;
    if(text.textContent!==message) text.textContent=message;
    text.toggleAttribute('data-complete',complete);
    updateOperationCard();
    // 标齐后，求解一步直接提交这一批；未标齐时才执行下一条推导。
    $('apply').disabled = locked || !live || proof.applying;
    historyControls();
  }

  function updateSolveControl(live) {
    const button=$('solve');
    const label=button.querySelector('span');
    const text=auto?'停止求解':'自动求解';
    button.disabled=!auto && (generation.searching || !live || gameRequests.busy);
    if(label.textContent!==text) {
      button.querySelector('use').setAttribute('href',auto?'#stopIcon':'#play');
      label.textContent=text;
    }
  }

  function stopAuto() {
    const wasSolving=auto;
    auto=false;
    run++;
    cancelPlayRequest();
    proof.cancelStepWait();
    if(wasSolving) proof.showAutoStopped();
    controls();
  }
  function judging(g) {
    return judgmentRequest?.game===g && judgmentRequest.view===g.visible && judgmentRequest.run===run;
  }

  async function judge(g) {
    if(g.judgment?.status==='complete') return g.judgment;
    if(judging(g)) return judgmentRequest.result;
    if(gameRequests.busy) return null;
    const view=g.visible;
    const request=judgmentRequest={game:g,view,run};
    request.result=ask('classify',{p:g.p,visible:view}).then(result=>{
      if(g!==getGame() || !judging(g) || !ready() || !result || result.status==='error') return null;
      g.judgment=result;
      if(g.answers) render();
      return result;
    }).finally(()=>{
      if(judgmentRequest===request) judgmentRequest=undefined;
    });
    return request.result;
  }

  async function toggleAnswers() {
    if(!ready() || gameRequests.busy || auto) return;
    dismissSearchResult();
    const g=getGame();
    g.answers=!g.answers;
    if(g.answers) clearSelection();
    controls(); render();
    if(!g.answers) return;
    const result=await judge(g);
    if(g===getGame() && g.answers && result?.status!=='complete') say('只显示已证实的答案；其余格尚未判定。','error');
  }

  function finish() {
    gameModel.markWon(getGame(),Date.now());
    stopAuto();
    say('通关 · 所有安全格已打开','success');
    feedback.sound('won');
    onFinish?.();
    onEvent('won',{});
  }

  async function recordManual(g,cells,kind,from) {
    const task=run;
    if(g.judgment?.status!=='complete') say('正在核对当前局面…');
    const judgment=await judge(g);
    if(task!==run || g!==getGame() || !ready()) return;
    if(judgment?.status!=='complete') {
      feedback.sound('rejected');
      say(judgment?.status==='invalid'?'当前线索互相矛盾。':'未能核对当前局面。','error'); return;
    }
    const batch=g.manual??makeManualBatch(judgment.state,g.flags,engine.confirmationTargets,g.notes);
    const added=cells.filter(i=>!batch.marked.has(i));
    const wasDone=batch.done;
    const result=batch.record(cells,kind,from);
    if(result.wrong!==undefined) {
      feedback.tile('rejected',boardView.buttons[result.wrong]);
      feedback.sound('rejected');
      const cell=coord(result.wrong);
      const reason=kind==='mine'?`无法插旗：${cell} 可能安全。`:`无法开格：${cell} 可能有雷。`;
      say(reason,'rejected');
      onEvent('wrong',{cell:result.wrong,kind,reason}); return;
    }
    for(const i of cells) feedback.clearRejection(boardView.buttons[i]);
    g.manual=batch;
    const confirmed=added.filter(i=>batch.marked.has(i));
    if(!confirmed.length) feedback.sound(from===undefined?'click':'erase');
    showMarks(g,confirmed,wasDone);
  }

  // 一次性落下已通过核对的整条操作（pure 模式的批量作答）：同步完成，中途不会插入其他操作。
  // 调用方须已确认 g.judgment 完整且局面未变；步骤按 moves.simulate 产出的顺序执行，只触发一次 marked。
  // 分两段：先改旗子和红标，这一段出错就恢复原局面并抛出（调用方返回 error）；
  // 改完后的画面、音效和事件属于表现，出错只记录，不再算操作失败，并保证 marked 事件仍然发出。
  function applyMoves(g,ops) {
    const judgment=g.judgment;
    if(g!==getGame() || judgment?.status!=='complete') throw Error('局面已变化');
    const flagsBefore=new Set(g.flags), manualBefore=g.manual, marksBefore=manualBefore ? new Map(manualBefore.marked) : undefined;
    const historyBefore=g.notes?.snapshot?.();
    const added=[], unflagged=[];
    let wasDone;
    try {
      for(const op of ops) {
        if(op.unflag!==undefined) {
          removeFlag(g,op.unflag);
          unflagged.push(op.unflag);
          continue;
        }
        g.manual??=makeManualBatch(judgment.state,g.flags,engine.confirmationTargets,g.notes);
        wasDone??=g.manual.done;
        const result=g.manual.record(op.cells,op.kind);
        if(result.wrong!==undefined) throw Error('批量作答与模拟不一致');
        for(const i of op.cells) if(g.manual.marked.has(i) && !added.includes(i)) added.push(i);
      }
    } catch(error) {
      g.flags.clear();
      for(const i of flagsBefore) g.flags.add(i);
      g.manual=manualBefore;
      if(manualBefore) {
        manualBefore.marked.clear();
        for(const [i,kind] of marksBefore) manualBefore.marked.set(i,kind);
        manualBefore.refreshTargets();
      }
      if(historyBefore) g.notes.restore(historyBefore);
      g.verification=undefined;
      throw error;
    }
    markedSent=false;
    try {
      say('');
      proof.clearHint();
      for(const cell of unflagged) {
        g.current=undefined; scheduleVerification();
        say(`已撤销 ${coord(cell)} 的旗子。`);
        feedback.sound('erase');
        onEvent('unflagged',{cell});
      }
      if(added.length) showMarks(g,added,!!wasDone); else render();
    } catch(error) {
      console.error(error);
      if(added.length && !markedSent) onEvent('marked',{cells:[...added],done:!!g.manual.done});
    }
  }

  function showMarks(g,added,wasDone) {
    g.started??=Date.now();
    say('');
    g.current=g.verification=undefined; scheduleVerification();
    render();
    for(const i of added) feedback.tile('ink',boardView.buttons[i]);
    if(added.length) {
      feedback.sound(!wasDone && g.manual.done?'ready':'red');
      markedSent=true;
      onEvent('marked',{cells:[...added],done:!!g.manual.done});
    }
  }

  // quiet：失败时不播报错音、不显示错误文字，供 pure 模式反复重试开格。
  async function commitBatch(g,{quiet=false}={}) {
    if(g!==getGame() || !g.manual?.done || !ready() || gameRequests.busy) return false;
    dismissSearchResult();
    const task=run;
    const refreshProof=!auto&&proof.visible;
    const {safe,mines,proven,flags}=gameModel.prepareCommit(g);
    if(safe.length) {
      say('正在开格并插旗…');
      const result=await ask('advance',{board:g.board,p:g.p,visible:g.visible,cells:safe,
        proven:new Set([...proven].filter(v=>flags.has(v))),flags,allowUnsolved:true,exact:true});
      if(task!==run || g!==getGame() || !ready()) return false;
      if(!result?.board || !result.visible || !(result.opened>=safe.length)) {
        if(quiet) return false;
        feedback.sound('rejected');
        say('未能更新棋盘，红色标记已保留。','error'); return false;
      }
      gameModel.applyAdvance(g,result);
      for(const i of result.cells??safe) flags.delete(i);
      discardOpenedMarks(g,result.cells??safe);
    }
    feedback.handoff(boardOverlays.inkDrawing);
    g.proven=proven;
    g.flags=flags;
    discardOpenedMarks(g,safe);
    gameModel.resetConfirmation(g);
    g.current=g.verification=undefined; scheduleVerification();
    const won=g.opened===g.visible.length-g.board.mines;
    proof.clearHint(!won && proof.visible);
    onEvent('committed',{opened:safe.length,flagged:mines.length});
    if(won) finish();
    else {
      say(`本轮已打开 ${safe.length} 格，插旗 ${mines.length} 格。`,'success');
      feedback.sound(safe.length?(mines.length?'commit':'open'):'flag');
    }
    render();
    const answerCheck=safe.length && g.answers && ready() ? judge(g) : undefined;
    const nextProof=refreshProof && !won && g===getGame() && run===task && proof.visible
      ? proof.previewNextProof(proof.mode) : undefined;
    if(answerCheck) {
      const result=await answerCheck;
      if(g===getGame() && run===task && g.answers && result?.status!=='complete') say('只显示已证实的答案；其余格尚未判定。','error');
    }
    if(nextProof) await nextProof;
    return true;
  }

  function play(i, marking) {
    if (!ready() || auto || gameRequests.busy) return;
    const g = getGame();
    g.focus = i;
    say('');
    proof.clearHint();
    if (g.visible[i] >= 0) {
      const action = engine.numberAction(g.board.ns,g.visible,g.flags,i,marking,g.manual?.marked,g.board.hidden);
      if(action) void recordManual(g,action.cells,action.kind==='flag'?'mine':'safe');
      else feedback.sound('click');
    } else if(marking && g.flags.has(i)) {
      removeFlag(g,i);
      g.current=undefined; scheduleVerification();
      say(`已撤销 ${coord(i)} 的旗子。`);
      feedback.sound('erase');
      onEvent('unflagged',{cell:i});
    } else void recordManual(g,[i],marking?'mine':'safe');
    render();
  }

  function next(exactRound=false,request=ask,preview=false) {
    const {p,visible,proven,flags} = getGame();
    if(isEditing()) return request('hint',{p,visible,proven:[],flags:[],opening:true,preview});
    return request('hint',{p,visible,proven:[...proven].filter(v=>flags.has(v)),flags,opening:getGame().opened===getGame().original.opening.length,
      confirmed:getGame().manual ? [...getGame().manual.marked] : undefined,exactRound,preview,
      initialVisible:visible.length>128 && visible!==getGame().originalVisible?getGame().originalVisible:undefined});
  }

  async function stageStep(a,latestProof) {
    const g=getGame(), task=run;
    a=latestProof?.()??a;
    if(auto && proof.visible && !latestProof && a) proof.displayAutoStep(a);
    if(!a?.move || gameRequests.busy && !judging(g)) return false;
    const judgment=await judge(g);
    if(task!==run || g!==getGame() || !ready()) return false;
    if(judgment?.status!=='complete') {say('未能核对当前局面。','error');return false;}
    a=latestProof?.()??a;
    const {safe,mines}=a.move;
    if(safe.some(v=>judgment.state[v]!=='safe') || mines.some(v=>judgment.state[v]!=='mine')) {
      say('推导未通过核对，红色标记未改变。','error');return false;
    }
    g.manual??=makeManualBatch(judgment.state,g.flags,engine.confirmationTargets,g.notes);
    const added=[...safe,...mines.filter(i=>!g.flags.has(i))].filter(i=>!g.manual.marked.has(i));
    if(added.length && auto && latestProof) {
      proof.cancelProofRequest();
      // 推导面板按落标前的棋盘显示结论，已经标记的格子会被过滤。
      if(proof.visible) proof.displayAutoStep(a);
    }
    const wasDone=g.manual.done;
    g.manual.recordStep(safe,mines);
    const confirmed=added.filter(i=>g.manual.marked.has(i));
    if(!confirmed.length) return false;
    if(a.move.exact) g.batchAutoSolve=true;
    showMarks(g,confirmed,wasDone);
    return true;
  }

  function pauseSolve() {
    stopAuto();
    say('已停止自动求解。');
  }

  async function solve() {
    if (auto) { pauseSolve(); return; }
    if (!ready() || gameRequests.busy) return;
    dismissSearchResult();
    const g=getGame();
    let followPreview=!g.manual?.done && proof.previewing;
    auto = true;
    const task=++run;
    proof.cancelStepWait();
    // 取得普通提示和核对格子期间，面板仍可收到当前盘面的首份证明。
    if(!followPreview) {
      if(proof.visible) proof.showPendingProof();
      else proof.cancelProofRequest();
    }
    controls();
    try {
      while (task === run && ready()) {
        if(g.manual?.done) {
          followPreview=false;
          if(!await commitBatch(g)) break;
          // 动画页每次开格后也停顿一步；游戏中提交后直接取下一条推导。
          if(pacing.commit && ready()) await new Promise(resolve=>setTimeout(resolve,pacing.commit));
          continue;
        }
        const latestProof=followPreview?proof.currentShownStep:undefined;
        followPreview=false;
        let a=latestProof?.();
        if(!a) {
          a=latestProof
            ? await proof.waitForStep(g,{requestOrdinary:()=>next(g.batchAutoSolve),acceptOrdinary:true})
            : await next(g.batchAutoSolve);
        }
        if(task!==run || !ready()) break;
        // 普通提示的证明预算用尽时，仍可按全部公开条件确认本轮剩余格子。
        if(!g.batchAutoSolve && ['minimum-unavailable','batch-unavailable'].includes(a?.status)) {
          a=await next(true);
        }
        if(task!==run || !ready() || !await stageStep(a,latestProof)) break;
        // Let the red marks paint before another proof or the automatic commit.
        await new Promise(resolve=>setTimeout(resolve,pacing.step));
      }
    } finally { if (task === run) stopAuto(); }
  }

  $('expandPosition').onclick=async()=>{
    const g=getGame();
    if(!g || g.current?.status!=='blocked' || gameRequests.busy || generation.searching || auto) return;
    const board=g.numbers?g.witness:g.board;
    if(!board) return;
    dismissSearchResult();
    const result=await ask('expand',{board,visible:g.visible,flags:isEditing()?[]:g.flags});
    if(g!==getGame()) return;
    if(result?.status!=='expanded') {say('未能确定最少开扩格数，局面未改变。','error');return;}
    gameModel.resetConfirmation(g);
    g.visible=result.visible; g.opened+=result.cells.length;
    discardOpenedMarks(g,result.cells);
    proof.clearHint();
    if(isEditing()) {
      if(g.numbers) resetDraftTotals();
      g.board.opening=g.visible.flatMap((n,i)=>n>=0?[i]:[]);
      g.board.first=g.board.opening[0]??0;
    } else {
      g.started??=Date.now();
      if(g.opened===g.visible.length-g.board.mines) finish();
    }
    g.verification=g.current=g.judgment=g.witness=undefined;
    scheduleVerification(); render();
    say(`已开扩 ${result.cells.length} 格 · ${result.cells.map(coord).join('、')}`,'success');
    if(g.answers && ready()) void judge(g);
  };
  $('restart').onclick = async () => {
    if (!getGame() || generation.searching || gameRequests.busy && !auto) return;
    dismissSearchResult();
    stopAuto();
    const {original,p,originalVisible,originalFlags}=getGame();
    try {
      const position=await prepareGame({board:original,visible:originalVisible,flags:originalFlags},p);
      mount(position);
      say(getGame().state === 'won' ? '首开通关 · 所有安全格已打开' : '已恢复原始开局。');
    } catch(error) {say(error.message,'error');}
  };
  $('apply').dataset.soundHandled='';
  $('apply').onclick = () => {
    if (!ready() || auto || gameRequests.busy) return;
    if (manualStepAction(getGame()?.manual)==='commit') void commitBatch(getGame());
    else {
      feedback.sound('click');
      void proof.requestHint($('apply'));
    }
  };
  $('commitMarks').dataset.soundHandled='';
  $('commitMarks').onclick = () => {if(!auto) void commitBatch(getGame());};
  $('solve').onclick = solve;
  $('answers').onclick = toggleAnswers;
  return {stopAuto,batchControls,updateSolveControl,solve,play,recordManual,judge,applyMoves,commit:commitBatch,showMarks,next,stageStep,get auto(){return auto;},get run(){return run;}};
}

if(typeof module!=='undefined') module.exports=makeRoundController;
