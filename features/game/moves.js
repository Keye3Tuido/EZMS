'use strict';

// 弹幕批量作答：在局面副本上按顺序模拟整条坐标指令，不碰真实棋盘。
// 判定规则与手动点击一致（controller 的 play 与 recordManual）：未开格左键确认安全、右键确认有雷，
// 点数字按游戏规则联动，右键已插旗格拔旗；前一步结果参与后一步。
function makeMoves({engine,makeManualBatch}) {
  const pattern=/^([A-Za-z]+)([1-9]\d*)$/;

  // 校验按键与坐标数组并转成格子编号；任何一项不合法或越界都返回 undefined。输入先复制，调用方之后修改不受影响。
  function parse(g,button,cells) {
    if(button!=='left' && button!=='right') return undefined;
    if(!Array.isArray(cells) || !cells.length) return undefined;
    const {w,h}=g.board, indexes=[];
    for(const cell of cells) {
      const match=typeof cell==='string' && pattern.exec(cell);
      if(!match) return undefined;
      let column=0;
      for(const letter of match[1].toUpperCase()) column=column*26+letter.charCodeAt(0)-64;
      const row=Number(match[2]);
      if(column>w || row>h) return undefined;
      indexes.push((row-1)*w+column-1);
    }
    return {marking:button==='right',indexes};
  }

  // 影响判定的局面指纹：已开格、旗子和本轮红标。局面变化后旧查询与凭据据此失效；提示高亮和计时不在其中。
  function signature(g) {
    const marked=[...g.manual?.marked??[]].sort((a,b)=>a[0]-b[0]);
    return `${g.visible.join(',')}|${[...g.flags].sort((a,b)=>a-b).join(',')}|${marked.join(';')}`;
  }

  // 返回 {result,ops}。result：ok 有效果；wrong 某一步会点错；noop 全部无效果；
  // invalid 还有坐标未处理时本轮已标齐（需要先开格结算）。ops 是实际生效的步骤，按顺序交给 controller 执行。
  function simulate(g,state,marking,indexes) {
    const flags=new Set(g.flags);
    const batch=makeManualBatch(state,flags,engine.confirmationTargets);
    for(const [i,kind] of g.manual?.marked??[]) batch.marked.set(i,kind);
    const ops=[];
    const mark=(cells,kind)=>{
      const before=batch.marked.size;
      if(batch.record(cells,kind).wrong!==undefined) return false;
      if(batch.marked.size>before) ops.push({cells:[...cells],kind});
      return true;
    };
    for(const i of indexes) {
      if(batch.done) return {result:'invalid',ops:[]};
      if(g.visible[i]>=0) {
        const action=engine.numberAction(g.board.ns,g.visible,flags,i,marking,batch.marked,g.board.hidden);
        if(action && !mark(action.cells,action.kind==='flag'?'mine':'safe')) return {result:'wrong',ops:[]};
      } else if(marking && flags.has(i)) {
        flags.delete(i);
        batch.refreshTargets();
        ops.push({unflag:i});
      } else if(!mark([i],marking?'mine':'safe')) return {result:'wrong',ops:[]};
    }
    return {result:ops.length?'ok':'noop',ops};
  }

  return {parse,signature,simulate};
}

if(typeof module!=='undefined') module.exports=makeMoves;
