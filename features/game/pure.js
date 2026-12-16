'use strict';

// pure 模式（弹幕扫雷基础互动版）：一局接一局地玩。每局宽、高各自在 6～12 中随机，难度在五档中随机；
// 开局后立刻在后台预生成下一局。本轮标齐后倒计时 3 秒再开格并插旗；通关后倒计时 10 秒换局。
// 点格、提示、求解一格都走游戏本身的对局控制器；api 挂到 window 上，以后接入弹幕时直接调用。
function makePureMode({prefetch,positionGame,verificationSummary,mount,getGame,round,boardView,countdown,ready,
  busy=()=>false,highlightTotal=()=>{},random=Math.random,commitDelay=3000,nextDelay=10000,retryDelay=300}) {
  const levels=['normal','network','weighted','integer','dense'];
  const listeners=new Map();
  // phase：loading 首局未开局；playing 对局中；committing 标齐后倒计时并开格；won 通关后倒计时换局。
  let phase='loading', current=0, pending=false, highlighted=false, deadline=null;
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

  function pick() {
    const side=()=>6+Math.floor(random()*7);
    return {w:side(),h:side(),level:levels[Math.floor(random()*levels.length)]};
  }

  function emit(type,detail) {
    for(const fn of [...listeners.get(type)??[]]) {
      try {fn(detail);} catch(error) {console.error(error);}
    }
  }

  function on(type,fn) {
    if(typeof fn!=='function') return ()=>{};
    if(!listeners.has(type)) listeners.set(type,new Set());
    listeners.get(type).add(fn);
    return ()=>{listeners.get(type)?.delete(fn);};
  }

  async function runCountdown(ms,kind) {
    deadline=Date.now()+ms;
    try {await countdown.run(ms/1000,kind);} finally {deadline=null;}
  }

  function clearHighlight() {
    if(!highlighted) return;
    highlighted=false;
    highlightTotal(false);
    const g=getGame();
    if(g) boardView.renderProof(g,null,[]);
  }

  async function show() {
    const id=++current;
    const candidate=await prefetch.next();
    if(id!==current) return;
    // 先开始预生成下一局，再开局：本局一开始后台就在准备下一局。
    prefetch.prepare();
    const position=positionGame({board:candidate.board},candidate.p);
    position.openingVerification=verificationSummary(candidate.report);
    highlighted=false;
    highlightTotal(false);
    mount(position);
    phase='playing';
    const {w,h,mines,level}=position.p;
    emit('game',{w,h,mines,level});
  }

  // 标齐后倒计时，结束后调用游戏的开格并插旗；红标只会是正确的确认，局面不会再变，不设取消路径。
  // 开格请求撞上正在进行的核对或失败时，隔 retryDelay 一直重试，直到开格成功、本轮不再标齐或换了局；
  // 否则本轮停在已标齐的状态，所有操作都会返回 busy 而无法恢复。第二次起静默开格，失败不再重复报错音和错误文字。
  async function commit() {
    const id=current, g=getGame();
    phase='committing';
    emit('committing',{seconds:commitDelay/1000});
    await runCountdown(commitDelay,'commit');
    for(let retry=false;id===current && getGame()===g && g.manual?.done;retry=true) {
      let done=false;
      try {done=await (retry ? round.commit(g,{quiet:true}) : round.commit(g));} catch(error) {console.error(error);}
      if(done) break;
      await wait(retryDelay);
    }
    if(id===current && phase==='committing') phase='playing';
  }

  // 游戏判定通关后调用（通关效果由页面先播放）：倒计时结束后换到后台备好的一局。
  async function finished() {
    const id=current;
    phase='won';
    clearHighlight();
    await runCountdown(nextDelay,'next');
    if(id===current) await show();
  }

  // 对局控制器的事件：转给订阅者；局面变化时清除提示高亮；本轮标齐时开始倒计时。
  function handle(type,detail) {
    if(['wrong','marked','unflagged','committed'].includes(type)) clearHighlight();
    emit(type,detail);
    if(type==='marked' && detail?.done && phase==='playing') void commit();
  }

  // 倒计时、开格或通关换局期间锁住棋盘上的手点；请求进行中只是暂时忙，不算锁住。
  // 手点由游戏的 round.play 自行拦截忙碌；倒计时期间若放行，拔旗会让本轮不再标齐，倒计时结束后什么也不开。
  const locked=()=>countdown.active || phase==='committing' || phase==='won';

  // 操作前检查：首局未开局为 loading；倒计时、本模块或游戏的请求进行中、本轮已标齐或游戏暂不可操作为 busy。
  // busy() 与 round.play 的拦截条件一致，避免点格被游戏丢弃却报告成功。
  function blocked(game) {
    const g=getGame();
    if(phase==='loading' || !g) return 'loading';
    if(phase!=='playing' || countdown.active || pending || busy() || g.manual?.done || !ready()) return 'busy';
    if(game && g.state!=='playing') return 'busy';
    return undefined;
  }

  // 格子编号或坐标字符串（列字母 + 行号，与棋盘坐标轴一致，如 B3）转为编号；非法时返回 undefined。
  function cellIndex(g,cell) {
    const {w,h}=g.board;
    if(typeof cell==='number') return Number.isInteger(cell) && cell>=0 && cell<w*h ? cell : undefined;
    const match=typeof cell==='string' && /^([A-Za-z]+)([1-9]\d*)$/.exec(cell.trim());
    if(!match) return undefined;
    let column=0;
    for(const letter of match[1].toUpperCase()) column=column*26+letter.charCodeAt(0)-64;
    const row=Number(match[2]);
    return column<=w && row<=h ? (row-1)*w+column-1 : undefined;
  }

  // 已打开的格不接受（点数字会变成双击开格）。已插旗的格：flag 与手点相同，经 round.play 拔旗；open 不接受。
  function act(cell,marking) {
    try {
      const reason=blocked(true);
      if(reason) return {ok:false,reason};
      const g=getGame(), i=cellIndex(g,cell);
      if(i===undefined || g.visible[i]>=0 || g.flags.has(i) && !marking) return {ok:false,reason:'invalid'};
      round.play(i,marking);
      return {ok:true};
    } catch(error) {
      console.error(error);
      return {ok:false,reason:'invalid'};
    }
  }

  // 请求下一步推导；局面在等待中变化或没有推导结果时返回 busy。
  async function request(apply) {
    const reason=blocked(true);
    if(reason) return {ok:false,reason};
    const g=getGame(), id=current;
    pending=true;
    try {
      const a=await round.next();
      if(id!==current || getGame()!==g || phase!=='playing' || !a?.move) return {ok:false,reason:'busy'};
      return await apply(g,a.move);
    } catch(error) {
      console.error(error);
      return {ok:false,reason:'busy'};
    } finally {
      pending=false;
    }
  }

  // 提示：只在棋盘上高亮下一步用到的线索，不打开推导窗口。用到总雷数（-1）时，高亮 pure 面板上的雷数，
  // 因为游戏原有的总雷数在 pure 模式中不显示。
  const hint=()=>request((g,move)=>{
    const sources=[...move.sources??[]];
    boardView.renderProof(g,{sources},[]);
    highlightTotal(sources.includes(-1));
    highlighted=true;
    return {ok:true};
  });

  // 求解一格：在下一步结论中取行优先编号最小、尚未确认且未插旗的一格，走与点格相同的确认流程。
  const solveOne=()=>request(async(g,move)=>{
    const mines=move.mines??[];
    const cell=[...move.safe??[],...mines].filter(i=>!g.manual?.marked?.has(i) && !g.flags.has(i)).sort((a,b)=>a-b)[0];
    if(cell===undefined) return {ok:false,reason:'busy'};
    await round.recordManual(g,[cell],mines.includes(cell)?'mine':'safe');
    // 核对未完成或局面已变时游戏不会落标，此时报告 busy。
    return getGame()===g && g.manual?.marked?.has(cell) ? {ok:true} : {ok:false,reason:'busy'};
  });

  function state() {
    const g=getGame();
    const countdownLeft=deadline===null ? null : Math.max(0,Math.ceil((deadline-Date.now())/1000));
    if(phase==='loading' || !g)
      return {w:0,h:0,mines:0,level:null,status:'loading',visible:[],flags:[],confirmed:0,total:0,countdown:null};
    return {w:g.board.w,h:g.board.h,mines:g.board.mines,level:g.p?.level??null,
      status:phase==='playing' && g.state==='won' ? 'won' : phase,
      visible:[...g.visible],flags:[...g.flags].sort((a,b)=>a-b),
      confirmed:g.manual?.marked?.size??0,total:g.manual?.total??0,countdown:countdownLeft};
  }

  function start() {
    prefetch.prepare();
    void show();
  }

  const api={open:cell=>act(cell,false),flag:cell=>act(cell,true),hint,solveOne,state,on};
  return {start,handle,finished:()=>{void finished();},pick,locked,api};
}

if(typeof module!=='undefined') module.exports=makePureMode;
