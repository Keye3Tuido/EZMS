'use strict';

function makePositionLoader({ask,format,checkPositionMarks,positionGame,restoreManualMarks,confirmationTargets}) {
  function positionMarkIssue({status,state},board,flags,red) {
    if(status==='invalid') return '数字与总雷数互相矛盾。';
    if(status!=='complete') return '未能核对旗子和红标。';
    const names={flag:'旗子',cross:'红叉',slash:'红斜杠'};
    const issues=checkPositionMarks(state,flags,red);
    if(!issues.length) return '';
    const details=issues.slice(0,6).map(({cell,mark,conflict})=>
      `${format.coordinate(cell,board.w)} 的${names[mark]}${conflict?'与公开线索冲突':'尚不能由公开线索证实'}`);
    if(issues.length>details.length) details.push(`另有 ${issues.length-details.length} 处`);
    return `${details.join('；')}。`;
  }

  async function prepareGame(position,p,witness) {
    const {board,visible,flags=[],notes=[]}=position;
    if(board.mines===visible.length) throw Error('游戏局面至少需要一个安全格。');
    let judgment;
    if(flags.length || notes[0]?.length) {
      // Check the public position without assuming any of its flags or red marks.
      judgment=await ask('classify',{p:{w:board.w,h:board.h,mines:board.mines},visible});
      const issue=positionMarkIssue(judgment??{},board,flags,notes[0]??[]);
      if(issue) throw Error(`局面未载入：${issue}`);
    }
    if(position.numbers) {
      const result=witness?{board:witness}:await ask('materialize',{p:board,visible});
      if(!result?.board) throw Error(result?.status==='invalid'?'数字与总雷数互相矛盾。':'尚未找到可行的雷布局。');
      position={...position,numbers:false,board:result.board};
    }
    const g=positionGame(position,p);
    if(judgment) {
      g.judgment=judgment;
      g.proven=new Set(g.flags);
      g.manual=restoreManualMarks(judgment.state,g.flags,confirmationTargets,g.notes);
    }
    return g;
  }

  return {prepareGame};
}

if(typeof module!=='undefined') module.exports=makePositionLoader;
