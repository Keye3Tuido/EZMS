'use strict';

function makePositionLoader({ask,format,checkPositionMarks,positionGame,restoreManualMarks,confirmationTargets}) {
  function positionMarkIssue({status,state},board,flags,red) {
    if(status==='invalid') return '数字与总雷数互相矛盾。';
    if(status!=='complete') return '未能核对旗子和红标。';
    const names={flag:'旗子',cross:'红叉',slash:'红斜杠'};
    const issues=checkPositionMarks(state,flags,red);
    if(!issues.length) return '';
    // 已证实的冲突优先。同类问题中优先显示红标，避免被大量旗标挤出摘要。
    issues.sort((a,b)=>{
      if(a.conflict!==b.conflict) return a.conflict?-1:1;
      return Number(a.mark==='flag')-Number(b.mark==='flag');
    });
    const details=issues.slice(0,6).map(({cell,mark,conflict})=>
      `${format.coordinate(cell,board.w)} 的${names[mark]}${conflict?'与公开线索冲突':'尚不能由公开线索证实'}`);
    if(issues.length>details.length) details.push(`另有 ${issues.length-details.length} 处`);
    return `${details.join('；')}。`;
  }

  async function verifyMarks({board,visible},flags,red,draftExport=false) {
    // Classify using only the public clues and total, without assuming any marks.
    const judgment=await ask('classify',{p:{w:board.w,h:board.h,mines:board.mines,...(board.hidden?.size?{hidden:board.hidden}:{})},visible});
    const issue=positionMarkIssue(judgment??{},board,flags,red);
    if(issue) throw Error(`局面未${draftExport?'导出':'载入'}：${issue}`);
    return judgment;
  }

  function verifyDraftExport(game) {
    const flags=[...game.flags];
    const red=[...game.notes.layers.red].filter(([cell])=>game.visible[cell]<0);
    if(flags.length || red.length) return verifyMarks(game,flags,red,true);
  }

  async function prepareGame(position,p,witness) {
    const {board,visible,flags=[],notes=[]}=position;
    if(board.mines===visible.length) throw Error('游戏局面至少需要一个安全格。');
    let judgment;
    if(flags.length || notes[0]?.length) judgment=await verifyMarks(position,flags,notes[0]??[]);
    if(position.numbers) {
      const result=witness?{board:witness}:await ask('materialize',{p:board,visible});
      if(!result?.board) throw Error(result?.status==='invalid'?'数字与总雷数互相矛盾。':'尚未找到可行的雷布局。');
      const hidden=board.hidden;
      if(hidden?.size && [...hidden].some(i=>result.board.bombs[i])) throw Error('问号格必须安全。');
      position={...position,numbers:false,board:{...result.board,...(hidden?.size?{hidden:new Set(hidden)}:{})}};
    }
    const g=positionGame(position,p);
    if(judgment) {
      g.judgment=judgment;
      g.proven=new Set(g.flags);
      g.manual=restoreManualMarks(judgment.state,g.flags,confirmationTargets,g.notes);
    }
    return g;
  }

  return {prepareGame,verifyDraftExport};
}

if(typeof module!=='undefined') module.exports=makePositionLoader;
