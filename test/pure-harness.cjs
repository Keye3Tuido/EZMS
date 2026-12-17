const {setTimeout:wait}=require('node:timers/promises');
const makePureMode=require('../features/game/pure.js');
const makeMoves=require('../features/game/moves.js');
const {makeManualBatch}=require('../features/marking/model.js');

// 假预生成、假对局控制器和假倒计时：记录调用，倒计时默认立即完成，hold 时由测试放行。
// truth：每格的真实结论（默认 C3、E3 有雷，其余安全）；targets：本轮需要确认的格（默认全部）；numberAction：模拟点数字。
function harness({hold=false,size={w:8,h:6,mines:10},random,busy=()=>false,commits=[],commitDelay=0,winDelay=0,
  truth=Array.from({length:48},(_,i)=>i===18||i===20?'mine':'safe'),targets,numberAction=()=>null}={}) {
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
    // 假 stageStep：与游戏一致，整组结论中未确认且未插旗的格一次落标，没有新增时返回 false。
    stageStep(a){
      const {safe,mines}=a.move;
      calls.stage=(calls.stage??[]);calls.stage.push(a.move);
      const g=game;
      g.manual??={marked:new Map(),done:false};
      const added=[...safe,...mines.filter(i=>!g.flags.has(i))].filter(i=>!g.manual.marked.has(i));
      for(const i of safe) if(!g.manual.marked.has(i)) g.manual.marked.set(i,'safe');
      for(const i of mines) if(!g.manual.marked.has(i)) g.manual.marked.set(i,'mine');
      return Promise.resolve(added.length>0);
    },
    // 批量作答：judge 给出完整判定，applyMoves 按步骤落标（与 controller 同一套记录规则）。
    judgment:()=>({status:'complete',state:truth}),
    judge(g){calls.judge=(calls.judge??0)+1;return Promise.resolve(round.judgment(g));},
    applyMoves(g,ops){
      calls.applied=(calls.applied??[]);calls.applied.push(ops);
      for(const op of ops) {
        if(op.unflag!==undefined) {g.flags.delete(op.unflag);g.manual?.refreshTargets();continue;}
        g.manual??=makeManualBatch(truth,g.flags,fakeEngine.confirmationTargets);
        g.manual.record(op.cells,op.kind);
      }
    },
    proof:{displayAutoStep(){calls.proof++;},requestHint(){calls.proof++;},showHint(){calls.proof++;}}};
  const fakeEngine={numberAction,
    confirmationTargets:(state,flags)=>new Set((targets??state.map((_,i)=>i)).filter(i=>!flags.has(i)))};
  const boardView={renderProof(g,highlight,clues){calls.paint.push([g,highlight,clues]);}};
  const mode=makePureMode({prefetch,positionGame,verificationSummary:()=>null,
    mount:position=>{game=position;calls.mounted.push({position,prepared:calls.prepare});},
    getGame:()=>game,round,moves:makeMoves({engine:fakeEngine,makeManualBatch}),boardView,countdown,say:text=>calls.say.push([text,calls.mounted.length]),highlightTotal:on=>calls.total.push(on),ready:()=>!!game && game.state==='playing',busy,random,retryDelay:1,
    click:(i,right)=>calls.click.push([i,right]),seedOf:g=>`seed-${g.board.w}x${g.board.h}`,...(commitDelay==='default'?{}:{commitDelay}),winDelay});
  return {mode,calls,round,countdown,game:()=>game,release:()=>release()};
}

async function started(options) {
  const h=harness(options);
  h.mode.start();
  await wait(5);
  return h;
}

module.exports={harness,started};
