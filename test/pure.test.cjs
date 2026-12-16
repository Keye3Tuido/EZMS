const assert=require('node:assert/strict');
const test=require('node:test');
const {setTimeout:wait}=require('node:timers/promises');
const makePureMode=require('../features/game/pure.js');

const levels=['normal','network','weighted','integer','dense'];

// 假预生成、假对局控制器和假倒计时：记录调用，倒计时默认立即完成，hold 时由测试放行。
function harness({hold=false,size={w:8,h:6,mines:10},random,busy=()=>false,commits=[],commitDelay=0,winDelay=0}={}) {
  const calls={prepare:0,mounted:[],run:[],commit:0,commitOptions:[],record:[],play:[],click:[],paint:[],total:[],proof:0,next:0,say:[]};
  let game, release;
  const countdown={active:false,run(seconds,kind) {
    calls.run.push([seconds,kind]);
    if(!hold) return Promise.resolve();
    countdown.active=true;
    return new Promise(resolve=>{release=()=>{countdown.active=false;resolve();};});
  }};
  const prefetch={prepare(){calls.prepare++;},
    next:()=>Promise.resolve({board:{...size},report:{},p:{level:'network'}})};
  const positionGame=({board},p)=>({board,p:{...p,w:board.w,h:board.h,mines:board.mines},
    visible:Array(board.w*board.h).fill(-1),flags:new Set(),state:'playing'});
  const round={nextResult:{move:{safe:[1],mines:[],sources:[3,5]}},
    play(i,marking){calls.play.push([i,marking]);},
    // 假确认：像游戏一样把格子记入本轮红标；drop 时模拟核对未完成、未落标。
    drop:false,
    recordManual(g,cells,kind){
      calls.record.push([cells,kind]);
      if(!round.drop) {g.manual??={marked:new Map(),done:false};for(const i of cells) g.manual.marked.set(i,kind);}
      return Promise.resolve();
    },
    // commits 依次给出每次开格的结果，用完后为成功。
    commit(_g,options){calls.commit++;calls.commitOptions.push(options);return Promise.resolve(commits.length?commits.shift():true);},
    next(){calls.next++;return Promise.resolve(round.nextResult);},
    proof:{displayAutoStep(){calls.proof++;},requestHint(){calls.proof++;},showHint(){calls.proof++;}}};
  const boardView={renderProof(g,highlight,clues){calls.paint.push([g,highlight,clues]);}};
  const mode=makePureMode({prefetch,positionGame,verificationSummary:()=>null,
    mount:position=>{game=position;calls.mounted.push({position,prepared:calls.prepare});},
    getGame:()=>game,round,boardView,countdown,say:text=>calls.say.push([text,calls.mounted.length]),highlightTotal:on=>calls.total.push(on),ready:()=>!!game && game.state==='playing',busy,random,retryDelay:1,
    click:(i,right)=>calls.click.push([i,right]),seedOf:g=>`seed-${g.board.w}x${g.board.h}`,...(commitDelay==='default'?{}:{commitDelay}),winDelay});
  return {mode,calls,round,countdown,game:()=>game,release:()=>release()};
}

async function started(options) {
  const h=harness(options);
  h.mode.start();
  await wait(5);
  return h;
}

test('pick 覆盖 6～12 的宽高且宽高独立，五档都会出现',()=>{
  let seed=7;
  const random=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
  const {mode}=harness({random});
  const picks=Array.from({length:400},()=>mode.pick());
  const range=new Set([6,7,8,9,10,11,12]);
  assert.deepEqual(new Set(picks.map(p=>p.w)),range);
  assert.deepEqual(new Set(picks.map(p=>p.h)),range);
  assert.ok(picks.some(p=>p.w!==p.h),'宽高应各自随机');
  assert.deepEqual(new Set(picks.map(p=>p.level)),new Set(levels));
});

test('开局时开始计时',async()=>{
  const before=Date.now();
  const {game}=await started();
  assert.ok(game().started>=before && game().started<=Date.now(),'开局时应记下开始时间');
});

test('点错次数按局统计，新局清零',async()=>{
  const {mode,game}=await started();
  assert.equal(mode.api.state().wrong,0);
  mode.handle('wrong',{cell:0,kind:'safe',reason:'无法开格：A1 可能有雷。'});
  mode.handle('wrong',{cell:1,kind:'mine',reason:'无法插旗：B1 可能安全。'});
  assert.equal(mode.api.state().wrong,2);
  assert.equal(game().wrongClicks,2);
  mode.finished();
  await wait(5);
  assert.equal(mode.api.state().wrong,0,'新局应清零');
});

test('seed() 只读返回本局种子，开局前为 null，接口不可改写',async()=>{
  const h=harness();
  assert.equal(h.mode.api.seed(),null,'开局前应为 null');
  h.mode.start();
  await wait(5);
  assert.equal(h.mode.api.seed(),'seed-8x6');
  assert.equal(h.mode.api.seed(),h.mode.api.state().seed);
  assert.equal(Object.isFrozen(h.mode.api),true);
  assert.throws(()=>{'use strict';h.mode.api.seed=()=>'x';});
  assert.equal(h.mode.api.seed(),'seed-8x6');
});

test('开局后立刻预生成下一局',async()=>{
  const {calls}=await started();
  assert.equal(calls.mounted.length,1);
  assert.equal(calls.mounted[0].prepared,2,'首局 mount 时应已为首局和下一局各预生成一次');
});

// 本轮标齐：开格成功后游戏会清掉本轮红标，假 round 由 commit 结果决定是否清。
const markAll=g=>{g.manual={marked:new Map([[1,'safe']]),total:1,done:true};};

test('标齐后停 1 秒再开格，不显示倒计时',async()=>{
  const {mode,calls,game}=await started({hold:true,commitDelay:60});
  const seen=[];
  mode.api.on('committing',detail=>seen.push(detail));
  markAll(game());
  mode.handle('marked',{cells:[1],done:true});
  assert.equal(seen.length,1);
  await wait(30);
  assert.equal(calls.commit,0,'停顿结束前不应开格');
  assert.equal(mode.locked(),true,'停顿期间应锁住点击');
  await wait(60);
  assert.equal(calls.commit,1);
  assert.deepEqual(calls.run,[],'开格前不应显示倒计时');
});

test('默认开格停顿为 1 秒',async()=>{
  const {mode,calls,game}=await started({hold:true,commitDelay:'default'});
  markAll(game());
  mode.handle('marked',{cells:[1],done:true});
  await wait(900);
  assert.equal(calls.commit,0,'不到 1 秒不应开格');
  await wait(200);
  assert.equal(calls.commit,1,'1 秒后应开格');
});

test('每局开局都清空状态栏文字，上一局的通关提示不带进新局',async()=>{
  const {mode,calls}=await started();
  assert.deepEqual(calls.say,[['',1]],'首局挂载后应清空状态栏');
  const done=mode.finished();
  await done;
  await wait(5);
  assert.equal(calls.mounted.length,2);
  assert.deepEqual(calls.say,[['',1],['',2]],'换局挂载后应再次清空状态栏');
});

test('通关后停 1 秒，再倒计时 5 秒换局',async()=>{
  const {mode,calls}=await started({winDelay:40});
  mode.finished();
  await wait(20);
  assert.deepEqual(calls.run,[],'通关后先停顿，不应立即倒计时');
  assert.equal(mode.api.state().status,'won');
  await wait(40);
  assert.deepEqual(calls.run,[[5,'next']]);
  assert.equal(calls.mounted.length,2);
  assert.equal(calls.prepare,3,'第二局开局后也应立即预生成');
});

test('求解一格只确认一格，取编号最小的格',async()=>{
  const {mode,calls,round,game}=await started();
  round.nextResult={move:{safe:[9,4],mines:[7],sources:[]}};
  assert.deepEqual(await mode.api.solveOne(),{ok:true});
  assert.deepEqual(calls.record,[[[4],'safe']]);
  // 已确认和已插旗的格跳过。
  game().manual={marked:new Map([[4,'safe']]),done:false};
  game().flags.add(7);
  assert.deepEqual(await mode.api.solveOne(),{ok:true});
  assert.deepEqual(calls.record[1],[[9],'safe']);
  game().manual.marked.set(9,'safe');
  game().flags.delete(7);
  await mode.api.solveOne();
  assert.deepEqual(calls.record[2],[[7],'mine']);
  assert.equal(calls.record.length,3);
});

test('提示只高亮线索，不打开推导窗口',async()=>{
  const {mode,calls,game}=await started();
  assert.deepEqual(await mode.api.hint(),{ok:true});
  assert.equal(calls.paint.length,1);
  assert.equal(calls.paint[0][0],game());
  assert.deepEqual(calls.paint[0][1],{sources:[3,5]});
  assert.deepEqual(calls.paint[0][2],[]);
  assert.equal(calls.proof,0,'不应调用推导窗口的显示函数');
  // 局面变化时清除高亮。
  mode.handle('marked',{cells:[1],done:false});
  assert.equal(calls.paint.length,2);
  assert.equal(calls.paint[1][1],null);
});

test('开格中与通关倒计时期间操作返回 busy',async()=>{
  const h=await started({hold:true,commits:Array(1000).fill(false)});
  markAll(h.game());
  h.mode.handle('marked',{cells:[1],done:true});
  await wait(5);
  assert.equal(h.mode.api.state().status,'committing');
  for(const result of [h.mode.api.click(0),h.mode.api.rightClick(0),await h.mode.api.hint(),await h.mode.api.solveOne()])
    assert.deepEqual(result,{ok:false,reason:'busy'});
  h.mode.finished();
  await wait(5);
  assert.equal(typeof h.mode.api.state().countdown,'number');
  assert.deepEqual(h.mode.api.click(0),{ok:false,reason:'busy'});
  assert.equal(h.mode.api.state().status,'won');
  assert.equal(h.calls.click.length,0);
  assert.equal(h.calls.next,0);
});

test('标齐后提示与求解一格返回 busy',async()=>{
  const {mode,calls,game}=await started();
  game().manual={marked:new Map([[1,'safe']]),done:true};
  assert.deepEqual(await mode.api.hint(),{ok:false,reason:'busy'});
  assert.deepEqual(await mode.api.solveOne(),{ok:false,reason:'busy'});
  assert.equal(calls.next,0);
});

test('请求进行中再次提示返回 busy',async()=>{
  const {mode}=await started();
  const first=mode.api.hint();
  assert.deepEqual(await mode.api.solveOne(),{ok:false,reason:'busy'});
  assert.deepEqual(await first,{ok:true});
});

test('首局开局前返回 loading',async()=>{
  const {mode}=harness();
  assert.deepEqual(mode.api.click(0),{ok:false,reason:'loading'});
  assert.deepEqual(await mode.api.hint(),{ok:false,reason:'loading'});
  assert.equal(mode.api.state().status,'loading');
});

test('不存在的格子返回 invalid 且不点击',async()=>{
  const {mode,calls,game}=await started();
  const {w,h}=game().board;
  for(const cell of ['Z99','I1','A7','A0','',-1,w*h,1.5,undefined,null,{},'B3x'])
    assert.deepEqual(mode.api.click(cell),{ok:false,reason:'invalid'},String(cell));
  assert.deepEqual(mode.api.rightClick(-1),{ok:false,reason:'invalid'});
  assert.equal(calls.click.length,0);
});

test('已打开的数字格和已插旗的格照样点击，交给游戏处理',async()=>{
  const {mode,calls,game}=await started();
  game().visible[2]=1;
  game().flags.add(3);
  assert.deepEqual(mode.api.click(2),{ok:true},'点数字可自动开格');
  assert.deepEqual(mode.api.rightClick(2),{ok:true},'右键数字可自动插旗');
  assert.deepEqual(mode.api.rightClick(3),{ok:true},'右键旗子可拔旗');
  assert.deepEqual(mode.api.click(3),{ok:true});
  assert.deepEqual(calls.click,[[2,false],[2,true],[3,true],[3,false]]);
  assert.equal(calls.play.length,0,'接口不应绕过点击直接调用 play');
});

test('坐标 B3 解析为编号 (3-1)*w+1',async()=>{
  const {mode,calls,game}=await started();
  const w=game().board.w;
  assert.deepEqual(mode.api.click('B3'),{ok:true});
  assert.deepEqual(mode.api.rightClick('h6'),{ok:true});
  assert.deepEqual(mode.api.click(0),{ok:true});
  assert.deepEqual(calls.click,[[(3-1)*w+1,false],[5*w+7,true],[0,false]]);
});

test('读取局面并订阅新局事件',async()=>{
  const h=harness();
  const games=[];
  const off=h.mode.api.on('game',detail=>games.push(detail));
  h.mode.start();
  await wait(5);
  assert.deepEqual(games,[{w:8,h:6,mines:10,level:'network'}]);
  h.game().flags.add(4);
  h.game().manual={marked:new Map([[1,'safe']]),total:3,done:false};
  const state=h.mode.api.state();
  assert.deepEqual({...state,visible:state.visible.length},
    {w:8,h:6,mines:10,level:'network',seed:'seed-8x6',status:'playing',visible:48,flags:[4],confirmed:1,total:3,wrong:0,countdown:null});
  off();
  h.mode.finished();
  await wait(5);
  assert.equal(games.length,1,'取消订阅后不再收到');
});

test('游戏请求进行中点格返回 busy，不点击',async()=>{
  let busy=true;
  const {mode,calls}=await started({busy:()=>busy});
  assert.deepEqual(mode.api.click(0),{ok:false,reason:'busy'});
  assert.deepEqual(mode.api.rightClick(0),{ok:false,reason:'busy'});
  assert.deepEqual(await mode.api.solveOne(),{ok:false,reason:'busy'});
  assert.equal(calls.click.length,0);
  busy=false;
  assert.deepEqual(mode.api.click(0),{ok:true});
});

test('求解一格未能落标时返回 busy',async()=>{
  const {mode,calls,round}=await started();
  round.drop=true;
  assert.deepEqual(await mode.api.solveOne(),{ok:false,reason:'busy'});
  assert.equal(calls.record.length,1);
});

test('开格失败时持续重试直到成功',async()=>{
  const {mode,calls,game}=await started({commits:[false,false,false]});
  const g=game();
  markAll(g);
  // 第四次成功时游戏清掉本轮红标。
  mode.handle('marked',{cells:[1],done:true});
  await wait(40);
  assert.equal(calls.commit,4);
  g.manual=undefined;
  assert.equal(mode.api.state().status,'playing');
});

test('重试中换局则停止开格',async()=>{
  const {mode,calls,game}=await started({commits:Array(1000).fill(false)});
  markAll(game());
  mode.handle('marked',{cells:[1],done:true});
  await wait(20);
  assert.ok(calls.commit>=2,'应在重试');
  mode.finished();
  await wait(20);
  assert.equal(calls.mounted.length,2);
  const count=calls.commit;
  await wait(30);
  assert.equal(calls.commit,count,'换局后不应再开格');
  assert.equal(mode.api.state().status,'playing');
});

test('开格中与通关换局期间 locked 为真，请求进行中不算',async()=>{
  const commits=[false,false,false];
  const h=await started({hold:true,commits});
  assert.equal(h.mode.locked(),false);
  const request=h.mode.api.hint();
  assert.equal(h.mode.locked(),false,'请求进行中不应锁住手点');
  await request;
  markAll(h.game());
  h.mode.handle('marked',{cells:[1],done:true});
  assert.equal(h.mode.locked(),true,'开格进行中应锁住');
  await wait(40);
  h.game().manual=undefined;
  assert.equal(h.mode.locked(),false,'开格后应解锁');
  h.mode.finished();
  await wait(5);
  assert.equal(h.mode.locked(),true,'通关倒计时期间应锁住');
  h.release();
  await wait(5);
  assert.equal(h.mode.locked(),false,'换局后应解锁');
});

test('开格重试从第二次起静默',async()=>{
  const {mode,calls,game}=await started({commits:[false,false]});
  markAll(game());
  mode.handle('marked',{cells:[1],done:true});
  await wait(40);
  assert.equal(calls.commit,3);
  assert.equal(calls.commitOptions[0]?.quiet,undefined,'首次开格应照常反馈');
  assert.deepEqual(calls.commitOptions.slice(1).map(o=>o?.quiet),[true,true]);
});

test('提示用到总雷数时高亮 pure 面板的雷数，局面变化时清除',async()=>{
  const {mode,calls,round}=await started();
  round.nextResult={move:{safe:[1],mines:[],sources:[-1,3]}};
  assert.deepEqual(await mode.api.hint(),{ok:true});
  assert.equal(calls.total.at(-1),true);
  mode.handle('marked',{cells:[1],done:false});
  assert.equal(calls.total.at(-1),false);
  round.nextResult={move:{safe:[1],mines:[],sources:[3]}};
  await mode.api.hint();
  assert.equal(calls.total.at(-1),false,'不用总雷数时不高亮');
});

test('拔旗事件转给订阅者并清除提示高亮',async()=>{
  const {mode,calls}=await started();
  const seen=[];
  mode.api.on('unflagged',detail=>seen.push(detail));
  await mode.api.hint();
  mode.handle('unflagged',{cell:3});
  assert.deepEqual(seen,[{cell:3}]);
  assert.equal(calls.paint.at(-1)[1],null);
});
