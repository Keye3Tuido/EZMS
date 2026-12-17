'use strict';

// pure 模式（弹幕扫雷基础互动版）：一局接一局地玩。每局宽、高各自在 6～10 中随机，难度在五档中随机；
// 开局后立刻在后台预生成下一局。本轮标齐后停 1 秒（不显示倒计时）再开格并插旗；通关后停 1 秒，再倒计时 5 秒换局。
// 接口的左键、右键直接模拟在棋格上点击，与手点走同一条路径：点错反馈、点数字自动开格或插旗都与游戏相同。
// 提示、求解一格走游戏本身的对局控制器；api 挂到 window 上，以后接入弹幕时直接调用。
function makePureMode({prefetch,positionGame,verificationSummary,mount,getGame,round,boardView,countdown,ready,click,
  moves,busy=()=>false,say=()=>{},highlightTotal=()=>{},refresh=()=>{},seedOf=()=>null,random=Math.random,commitDelay=1000,winDelay=1000,nextDelay=5000,retryDelay=300}) {
  const levels=['normal','network','weighted','integer','dense'];
  const listeners=new Map();
  // phase：loading 首局未开局；playing 对局中；committing 标齐后停顿并开格；won 通关后倒计时换局。
  let phase='loading', current=0, pending=false, highlighted=false, deadline=null, tokenCount=0;
  // 查询通过的整条指令：凭据 → 对局实例、对局序号、局面指纹和实际生效的步骤。凭据随局面变化或使用后失效。
  const tokens=new Map(), maxTokens=32;
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

  function pick() {
    const side=()=>6+Math.floor(random()*5);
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
    tokens.clear();
    highlightTotal(false);
    // 用时从开局起算（游戏本身在第一次操作时才开始计时）；通关时游戏记下结束时间，用时随之停住。
    position.started=Date.now();
    // 本局错误点击次数：每次点错（游戏拒绝开格或插旗）加一，开新局清零。
    position.wrongClicks=0;
    mount(position);
    // 上一局的通关提示、点错原因等状态栏文字不带进新局。
    say('');
    phase='playing';
    const {w,h,mines,level}=position.p;
    emit('game',{w,h,mines,level});
  }

  // 标齐后停 commitDelay（不显示倒计时，让观众看清最后一个红标），再调用游戏的开格并插旗。
  // 开格请求撞上正在进行的核对或失败时，隔 retryDelay 一直重试，直到开格成功、本轮不再标齐或换了局；
  // 否则本轮停在已标齐的状态，所有操作都会返回 busy 而无法恢复。第二次起静默开格，失败不再重复报错音和错误文字。
  async function commit() {
    const id=current, g=getGame();
    phase='committing';
    emit('committing',{});
    await wait(commitDelay);
    for(let retry=false;id===current && getGame()===g && g.manual?.done;retry=true) {
      let done=false;
      try {done=await (retry ? round.commit(g,{quiet:true}) : round.commit(g));} catch(error) {console.error(error);}
      if(done) break;
      await wait(retryDelay);
    }
    if(id===current && phase==='committing') phase='playing';
  }

  // 游戏判定通关后调用（通关效果由页面先播放）：先停 winDelay 让观众看清终局，再倒计时，结束后换到后台备好的一局。
  async function finished() {
    const id=current;
    phase='won';
    clearHighlight();
    await wait(winDelay);
    if(id!==current) return;
    await runCountdown(nextDelay,'next');
    if(id===current) await show();
  }

  // 对局控制器的事件：转给订阅者；局面变化时清除提示高亮；本轮标齐时开格。
  function handle(type,detail) {
    if(['wrong','marked','unflagged','committed'].includes(type)) clearHighlight();
    const g=getGame();
    if(type==='wrong' && g) {
      g.wrongClicks=(g.wrongClicks??0)+1;
      refresh();
    }
    emit(type,detail);
    if(type==='marked' && detail?.done && phase==='playing') void commit();
  }

  // 开格或通关倒计时换局期间锁住棋盘上的点击（含接口模拟的点击）；请求进行中只是暂时忙，不算锁住。
  // 开格期间若放行，拔旗会让本轮不再标齐，开格就不会进行。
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

  // 模拟在棋格上左键或右键点击，由页面派发到与手点相同的处理函数：点数字会按游戏规则自动开格或插旗，
  // 右键已插旗的格会拔旗，点错照常闪红并报错。只有格子不存在时返回 invalid。
  function act(cell,right) {
    try {
      const reason=blocked(true);
      if(reason) return {ok:false,reason};
      const i=cellIndex(getGame(),cell);
      if(i===undefined) return {ok:false,reason:'invalid'};
      click(i,right);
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

  // 求解一步：与主站「求解一步」相同，把下一步推导的整组结论一次红标（已确认的跳过），走游戏的 stageStep。
  // 核对未完成、推导未通过核对或这组结论已全部确认时，没有新增红标，报告 busy。
  const solveStep=()=>request(async(g,move)=>{
    const staged=await round.stageStep({move});
    return staged && getGame()===g ? {ok:true} : {ok:false,reason:'busy'};
  });

  // 只读查询整条坐标指令：在局面副本上按顺序模拟，不点击、不改画面、不发事件。只有 ok 结果带凭据。
  async function checkMoves(button,cells) {
    try {
      const reason=blocked(true);
      if(reason) return {ok:false,reason};
      const g=getGame(), id=current;
      const input=moves.parse(g,button,Array.isArray(cells) ? [...cells] : cells);
      if(!input) return {ok:false,reason:'invalid'};
      const before=moves.signature(g);
      pending=true;
      try {
        const judgment=await round.judge(g);
        if(id!==current || getGame()!==g || phase!=='playing' || moves.signature(g)!==before) return {ok:false,reason:'stale'};
        if(judgment?.status!=='complete') return {ok:false,reason:busy() ? 'busy' : 'error'};
        const {result,ops}=moves.simulate(g,judgment.state,input.marking,input.indexes);
        if(result!=='ok') return {ok:false,reason:result};
        const token=`m_${++tokenCount}`;
        tokens.set(token,{g,id,sig:before,ops});
        if(tokens.size>maxTokens) tokens.delete(tokens.keys().next().value);
        return {ok:true,token};
      } finally {
        pending=false;
      }
    } catch(error) {
      console.error(error);
      return {ok:false,reason:'error'};
    }
  }

  // 执行已通过查询的整条指令：校验凭据、一次性落下全部步骤、消费凭据，中间没有等待，不会被其他操作插入。
  async function applyMoves(token) {
    try {
      const reason=blocked(true);
      if(reason) return {ok:false,reason};
      if(typeof token!=='string' || !token) return {ok:false,reason:'invalid'};
      const entry=tokens.get(token), g=getGame();
      if(!entry) return {ok:false,reason:'stale'};
      tokens.delete(token);
      if(entry.g!==g || entry.id!==current || phase!=='playing' || entry.sig!==moves.signature(g)) return {ok:false,reason:'stale'};
      round.applyMoves(g,entry.ops);
      tokens.clear();
      return {ok:true};
    } catch(error) {
      console.error(error);
      return {ok:false,reason:'error'};
    }
  }

  function state() {
    const g=getGame();
    const countdownLeft=deadline===null ? null : Math.max(0,Math.ceil((deadline-Date.now())/1000));
    if(phase==='loading' || !g)
      return {w:0,h:0,mines:0,level:null,seed:null,status:'loading',visible:[],hidden:[],flags:[],confirmed:0,total:0,wrong:0,countdown:null};
    return {w:g.board.w,h:g.board.h,mines:g.board.mines,level:g.p?.level??null,seed:seedOf(g),
      status:phase==='playing' && g.state==='won' ? 'won' : phase,
      visible:[...g.visible],hidden:[...g.board.hidden??[]].sort((a,b)=>a-b),flags:[...g.flags].sort((a,b)=>a-b),
      confirmed:g.manual?.marked?.size??0,total:g.manual?.total??0,wrong:g.wrongClicks??0,countdown:countdownLeft};
  }

  // 只读：返回本局开局种子（可在游戏的「导入」中复现这一局），首局开局前为 null；不改变任何状态。
  function seed() {
    try {
      const g=getGame();
      return phase==='loading' || !g ? null : seedOf(g);
    } catch(error) {
      console.error(error);
      return null;
    }
  }

  function start() {
    prefetch.prepare();
    void show();
  }

  // 接口对象冻结，外部不能替换或增删其中的方法。
  const api=Object.freeze({click:cell=>act(cell,false),rightClick:cell=>act(cell,true),hint,solveOne,solveStep,checkMoves,applyMoves,state,seed,on});
  return {start,handle,finished:()=>{void finished();},pick,locked,api};
}

if(typeof module!=='undefined') module.exports=makePureMode;
