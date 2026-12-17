const test=require('node:test');
const assert=require('node:assert/strict');
const {engine,positionSeeds,settings,easy,search}=require('./helpers.cjs');

test('选区雷数使用整个公开局面，包括远处线索和已确认格',()=>{
  const p={w:7,h:1,mines:2};
  const visible=[-1,1,-1,-1,1,-1,-1];
  const known=new Map([[0,0],[5,1]]);
  const weights=new Map([[0,9],[2,2],[3,4],[5,7],[6,8]]);
  assert.deepEqual(engine.selectionTotals(p,visible,known,weights),{status:'complete',values:[2]});
  assert.deepEqual(engine.selectionTotals(p,visible,known,weights,0),{status:'budget'});
});


test('低难度搜索可从随机铺雷的单格开局生成多种棋局',()=>{
  const p={w:6,h:6,minPeakClues:1,minAverage:1,minMultiPercent:0};
  const starts=new Set(), layouts=new Set();
  for(let seed=0;seed<6;seed++) {
    const result=search(p,seed,10);
    assert.ok(result.board);
    if(result.route!=='random') continue;
    const {board,report}=result;
    assert.deepEqual(board.opening,[board.first]);
    assert.deepEqual(engine.verify(board,p,{certify:true}),report);
    starts.add(board.first);
    layouts.add(board.bombs.join(','));
  }
  assert.ok(starts.size>=2 && layouts.size>=2);
});


test('各项难度目标提高时，生成使用更多初始种子',()=>{
  const easy={w:5,h:5,minAverage:1,minMultiPercent:0,minPeakClues:1};
  const initial=p=>engine.generationSchedule(p,18).initial;
  assert.equal(initial(easy),3);
  for(const change of [{minAverage:2},{minMultiPercent:30},{minPeakClues:5}]) {
    assert.ok(initial({...easy,...change})>initial(easy));
  }
  assert.equal(initial({w:5,h:5}),4);
  assert.equal(initial({w:1,h:25}),3);
  assert.equal(initial({w:16,h:16}),3);
});


test('生成每到一个轮数阈值增加一个种子，并遵守棋盘尺寸和核心数上限',()=>{
  const small=engine.generationSchedule({w:5,h:5},18);
  assert.equal(small.limit,12);
  assert.deepEqual([0,31,32,63,64,Infinity].map(small.lanesAt),[4,4,5,5,6,12]);
  const medium=engine.generationSchedule({w:16,h:16},18);
  assert.equal(medium.limit,10);
  assert.deepEqual([0,15,16,32,96].map(medium.lanesAt),[3,3,4,5,9]);
  const large=engine.generationSchedule({w:30,h:16},18);
  assert.equal(large.limit,8);
  assert.deepEqual([0,7,8,16,100].map(large.lanesAt),[3,3,4,5,8]);
  assert.equal(engine.generationSchedule({w:5,h:5},8).lanesAt(1000),7);
  assert.equal(engine.generationSchedule({w:5,h:5},2).lanesAt(1000),1);
  assert.equal(engine.generationSchedule({w:2,h:2},18).lanesAt(1000),1);
});


test('单路和并行生成在辅助线程失效后仍保留原目标',async()=>{
  const {runInNewContext}=require('node:vm');
  const makeGenerationFlow=require('../../features/generation/controller');
  const makePool=require('../../features/generation/worker-pool');
  const makeGenerationView=require('../../features/generation/view');
  const makeDimensionsReader=require('../../board/dimensions-input');
  const p={w:6,h:6,level:'dense'};
  for(const [hardwareConcurrency,failStartup] of [[2,false],[18,false],[18,true]]) {
    const launched=[], mounted=[], errors=[], elements=new Map();
    const values={width:p.w,height:p.h};
    let submit, startupAttempted=false, draws=0;
    const $=id=>{
      if(!elements.has(id)) elements.set(id,{valueAsNumber:values[id],value:String(values[id]),
        addEventListener(name,handler){if(id==='settings' && name==='submit') submit=handler;},
        querySelector:()=>id==='settings'?{value:p.level}:null,classList:{toggle(){}},setAttribute(){}});
      return elements.get(id);
    };
    const searchView=makeGenerationView({$});
    const {generation}=makeGenerationFlow({
      $,engine,makePool,readDimensions:makeDimensionsReader({$,dimensionsOk:()=>true}),
      getGame:()=>undefined,isAuto:()=>false,isProofVisible:()=>false,gameRequests:{busy:false},
      stopAuto(){},say(){},logicalCores:()=>hardwareConcurrency,randomSeed:()=>[0xffffffff,0xffffffff,0x31415926][draws++]??draws,
      positionGame:result=>result,verificationSummary:()=>({}),mount:result=>mounted.push({result}),
      onChange:()=>searchView.showSearchControls(generation.searching,generation.candidate),
      saySearch(text,kind){if(kind==='error') errors.push(text);if(kind==='success') mounted.at(-1).text=text;},
      openWorker(code){
        if(failStartup && launched.length===1 && !startupAttempted) {
          startupAttempted=true;
          throw Error('浏览器无法启动辅助线程');
        }
        const lane={code,postMessage(message){
          if(message.p) this.message=message;
        },terminate(){this.terminated=true;}};
        launched.push(lane);
        return lane;
      }
    });
    submit({preventDefault(){}});
    const schedule=engine.generationSchedule(p,hardwareConcurrency);
    const initial=failStartup?1:schedule.initial;
    assert.equal(launched.length,initial);
    assert.deepEqual(launched.map(lane=>lane.message.originalTarget),[true,...Array(initial-1).fill(false)]);
    const original=launched[0];
    original.onerror();
    assert.ok(original.terminated);
    assert.equal(launched.length,initial+1);
    const replacement=launched.at(-1);
    assert.equal(replacement.message.originalTarget,true);
    const modes=[];
    await runInNewContext(`${replacement.code}
onmessage({data:message});`,{
      message:replacement.message, postMessage(){}, setTimeout, performance,
      makeMinesEngine:()=>({*generate(settings,_seed,_onCandidate,options) {
        assert.deepEqual(settings,p);
        assert.equal(options.originalTarget,true);
        modes.push(options.originalTarget);
        yield {tried:1};
        modes.push(options.originalTarget);
      }})
    });
    assert.deepEqual(modes,[true,true]);
    const candidate={report:{averageClues:2,advancedDensity:.3,clues:8,openingMinimum:true}};
    const candidateLane=initial===1?replacement:launched[1];
    candidateLane.onmessage({data:{progress:{tried:1000,passed:1},candidate}});
    assert.equal(generation.candidate.report.clues,8);
    // 新的最优候选立即以只读方式显示在棋盘上。
    assert.equal(mounted.length,1);
    assert.equal(mounted[0].result.board,candidate.board);
    const active=launched.filter(lane=>!lane.terminated);
    const limit=failStartup?1:schedule.limit;
    assert.equal(active.length,limit);
    assert.deepEqual(active.filter(lane=>lane.message.originalTarget),[replacement]);
    for(const lane of active) if(lane!==replacement) lane.onerror();
    assert.equal(draws,launched.length+Number(failStartup));
    assert.deepEqual(launched.slice(0,2).map(lane=>lane.message.seed),[0xffffffff,failStartup?0x31415926:0xffffffff]);
    assert.deepEqual(errors,[]);
    replacement.onerror();
    assert.equal(launched.length,limit+1);
    assert.ok(launched.every(lane=>lane.terminated));
    assert.equal(errors.length,1);
    assert.equal(generation.searching,false);
    assert.equal(generation.candidate.report,candidate.report);
    const useCandidate=elements.get('useCandidate');
    assert.equal(useCandidate.disabled,false);
    useCandidate.onclick();
    assert.equal(mounted.length,2);
    assert.equal(mounted[1].result.board,candidate.board);
    assert.match(mounted[1].text,/^已开局/);
    assert.equal(generation.candidate,undefined);
    assert.equal(useCandidate.disabled,true);
  }
});


test('五档难度按各轮代价的不同汇总比较候选',()=>{
  // 每项为一轮的最贵一步线索数；超出简单阈值 2 的部分计入难度。
  const report=costs=>({stepFacts:costs.map((clues,round)=>({round,clues})),clues:Math.max(...costs),advancedDensity:.1,averageClues:1.5});
  const single=report([9,1]), many=report([4,4,4,4,4,4]), twin=report([7,7,1]);
  // D_1：single 7，many 12，twin 10；D_∞：7、2、5。
  const order=p=>[single,many,twin].sort(engine.generationRanking({w:20,h:20,...p}).compareClosest);
  assert.deepEqual(order({level:'normal'}),[many,twin,single]);
  assert.deepEqual(order({level:'dense'}),[single,twin,many]);
  assert.deepEqual(order({level:'network'}),[single,twin,many]);
  assert.equal(engine.generationRanking({w:20,h:20,level:'dense'}).target.peak,399);
  assert.equal(engine.generationSchedule({w:20,h:20,level:'normal'},4).continuous,true);
  assert.equal(engine.generationSchedule({w:20,h:20},4).continuous,false);
});


test('普通与网络档按会话抽取的目标线索数比较候选，未抽取时保持原顺序',()=>{
  // 均满足两档结构：单轮、只含 ±1、没有三数共盖格。
  const report=clues=>({stepFacts:[{round:0,clues}],clues,advancedDensity:.1,averageClues:1.5});
  const few=report(8), many=report(16);
  const order=(level,p)=>[few,many].sort(engine.generationRanking({w:12,h:12,level,...p}).compareClosest);
  // 会话目标为 8 时贴近 8 的候选优先，目标为 16 时反过来。
  for(const level of ['normal','network']) {
    assert.deepEqual(order(level,{variant:{peak:8}}),[few,many]);
    assert.deepEqual(order(level,{variant:{peak:16}}),[many,few]);
    // 未抽取目标时旧顺序不变：峰值与各轮难度更大的在前。
    assert.deepEqual(order(level,{}),[many,few]);
  }
});


test('认证报告记录单步推导牵涉的多集合数',()=>{
  // 用户反馈的 20×20 棋局含 8 组恰好三条数字共同覆盖的区域。
  const {board,visible,flags}=positionSeeds.decode("!~!U$_%/U:wf8?bk(%}h@X3dTT?4R)[/62v{mRSsDs6Y>t]ww(xlFhzBE@6Eqw>8MT|p/I,aKK/iW2P!?+z'A=wTw=Rnr/hsoItHE;");
  const report=engine.verifyPlayable(board,board,{visible,marks:flags,flags,opening:true});
  assert.equal(report.status,'passed');
  assert.ok(Number.isInteger(report.multiSets) && report.multiSets>=1);
  const plain=engine.verify({w:3,h:1,ns:engine.adj(3,1),bombs:[false,false,true],clues:[0,1,0],opening:[0],first:0,mines:1},{w:3,h:1},{certify:true});
  assert.equal(plain.multiSets,0);
});


test('持续搜索在线程找到达标局后换新种子，并保留最优候选直到开局',()=>{
  const makePool=require('../../features/generation/worker-pool');
  const lanes=[], candidates=[];
  const pool=makePool({rank:engine.generationRanking,scheduleFor:engine.generationSchedule,logicalCores:()=>2,
    randomSeed:()=>lanes.length+1,onChange(){},onStart(){},onProgress(){},onFailure(){},onCandidate:()=>candidates.push(pool.candidate),
    onResult:()=>assert.fail('持续搜索不应结束'),
    openWorker:code=>{const lane={code,postMessage(message){this.message=message;},terminate(){this.terminated=true;}};lanes.push(lane);return lane;}});
  pool.start({w:8,h:8,level:'normal'});
  const first=lanes[0];
  const result=report=>({data:{result:{board:{},report,tried:3,passed:1}}});
  first.onmessage(result({clues:4,advancedDensity:.2,averageClues:1.5,multiSets:1}));
  assert.ok(first.terminated);
  assert.equal(pool.searching,true);
  assert.equal(candidates.length,1);
  const next=lanes.at(-1);
  assert.notEqual(next,first);
  next.onmessage(result({clues:6,advancedDensity:.1,averageClues:1.5,multiSets:1}));
  assert.equal(pool.candidate.report.advancedDensity,.2);
  lanes.at(-1).onmessage(result({clues:3,advancedDensity:.3,averageClues:1.5,multiSets:0}));
  assert.equal(pool.candidate.report.advancedDensity,.3);
  assert.equal(candidates.length,2);
  pool.stop(true);
  assert.equal(pool.searching,false);
  assert.ok(lanes.every(lane=>lane.terminated));
});


test('跨种子比较最接近候选时保留峰值优先规则',()=>{
  const rank=engine.generationRanking({w:5,h:5});
  const report=(clues,advancedDensity)=>({clues,advancedDensity,averageClues:1.8});
  assert.ok(rank.compareClosest(report(4,.7),report(3,.9))<0);
  assert.ok(rank.compareClosest(report(5,.1),report(4,.9))<0);
  assert.ok(rank.compareClosest(report(5,.29),report(8,.25))<0);
});


test('游戏内的可能取值包含下一步需要猜的公开局面',()=>{
  const position={w:3,h:1,mines:1}, visible=[-1,1,-1];
  const board=engine.publicBoard(position,visible).board;
  assert.equal(engine.verify(board,position,{certify:true,visible}).status,'stuck');
  const publicState=engine.classify(position,visible);
  assert.equal(publicState.state[0],'either');
  assert.equal(publicState.state[2],'either');
  assert.deepEqual(engine.selectionTotals(position,visible,new Map(),new Map([[0,1],[2,-1]])),
    {status:'complete',values:[-1,1]});
});



test('选区动态规划保留大幅正负系数产生的稀疏取值',()=>{
  const position={w:6,h:1,mines:2}, visible=[-1,1,-1,-1,1,-1];
  const weights=new Map([[0,-9500],[2,1],[3,-2],[5,60000]]);
  assert.deepEqual(engine.selectionTotals(position,visible,new Map(),weights),
    {status:'complete',values:[-9502,-1,50500,60001]});
});


test('区域传递按公开条件判定，与穷举的小盘布雷一致', () => {
  const w=3,h=2,ns=engine.adj(w,h),size=w*h;
  const layouts=Array.from({length:1<<size},(_,mask)=>ns.map((_,i)=>(mask>>i)&1));
  for(const bombs of layouts) for(let opened=0;opened<1<<size;opened++) {
    if(bombs.some((mine,i)=>mine && (opened>>i&1))) continue;
    const mines=bombs.reduce((a,b)=>a+b),p={w,h,mines};
    const visible=ns.map((row,i)=>opened>>i&1?row.reduce((sum,v)=>sum+bombs[v],0):-1);
    const possible=layouts.filter(layout=>layout.reduce((a,b)=>a+b)===mines && visible.every((clue,i)=>
      clue<0 || !layout[i] && clue===ns[i].reduce((sum,v)=>sum+layout[v],0)));
    const expected=visible.map((clue,i)=>clue>=0?'open':possible.every(a=>a[i])?'mine':
      possible.every(a=>!a[i])?'safe':'either');
    const result=engine.transfer(p,visible);
    assert.equal(result.status,'complete');
    assert.deepEqual(result.state,expected);
  }
  const p={w:6,h:1,mines:2}, visible=[-1,1,-1,-1,1,-1];
  assert.deepEqual(engine.transfer(p,visible).state,['either','open','either','either','open','either']);
  assert.equal(engine.transfer({...p,mines:1},visible).status,'invalid');
  assert.equal(engine.transfer(p,visible,{nodeBudget:0}).status,'budget');
});


test('前向传递和反向核验在同一预算内完成 12×12 的公开局面判定', () => {
  const p={w:12,h:12,mines:59};
  const visible=[
    '001.3.3.3.3.',
    '002.........',
    '235.6.6.6.3.',
    '............',
    '4.6.4.4.4.3.',
    '............',
    '2.4.3.3.3.3.',
    '............',
    '3.5.2.3.6.6.',
    '............',
    '2.4.3.4.6.6.',
    '............',
  ].join('').split('').map(cell=>cell==='.'?-1:Number(cell));
  const nodeBudget=120000;
  const result=engine.classify(p,visible,{nodeBudget});
  assert.equal(result.status,'complete');
  assert.ok(result.nodes<=nodeBudget);
  assert.deepEqual(result.state.flatMap((status,v)=>status==='safe'?[v]:[]),[3]);
  assert.deepEqual(result.state.flatMap((status,v)=>status==='mine'?[v]:[]),[15,27,36,37,38,39]);
  const smallBudget=1000;
  const partial=engine.classify(p,visible,{nodeBudget:smallBudget});
  assert.equal(partial.status,'budget');
  assert.ok(partial.nodes<=smallBudget);
  assert.ok(partial.state.every((status,v)=>status==='unknown' || status===result.state[v]));
});


test('完整枚举保留不同开局，并排除同一个初始信息下必须猜的布局', () => {
  const boards=[...engine.enumerateNoGuess({w:3,h:1,mines:1})];
  assert.equal(boards.length,5);
  const identities=boards.map(board=>`${board.bombs.findIndex(Boolean)}:${engine.opening(board).join(',')}`);
  assert.equal(new Set(identities).size,boards.length);
  assert.ok(boards.every(board=>board.opening.length!==1 || board.opening[0]!==1));
});


test('修改筛选回调或返回值收到的棋盘，不影响后续逆向枚举', () => {
  const p={w:3,h:2,mines:2};
  const identity=board=>`${board.bombs}:${board.clues}:${board.opening}:${board.ns.map(row=>row.join(',')).join(';')}`;
  const expected=[...engine.enumerateNoGuess(p)].map(identity);
  function modify(board) {
    board.opening.length=0;
    board.bombs.fill(false);
    board.clues.fill(0);
    board.ns[0].length=0;
    board.ns.pop();
  }
  const filtered=[];
  Array.from(engine.enumerateNoGuess(p,{accept:board=>{
    filtered.push(identity(board));
    modify(board);
    return true;
  }}));
  assert.deepEqual(filtered,expected);

  const consumed=[];
  for(const board of engine.enumerateNoGuess(p)) {
    consumed.push(identity(board));
    modify(board);
  }
  assert.deepEqual(consumed,expected);
});


test('逆向构造与独立的 3×2 穷举回放得到同一批可通关开局', () => {
  const w=3,h=2,ns=engine.adj(w,h),size=w*h;
  const layouts=Array.from({length:1<<size},(_,mask)=>ns.map((_,i)=>Boolean(mask>>i&1)));
  const expected=new Set();
  for(const [mask,bombs] of layouts.entries()) {
    const mines=bombs.filter(Boolean).length;
    const clues=ns.map(row=>row.filter(v=>bombs[v]).length);
    for(let bits=1;bits<1<<size;bits++) {
      const opening=ns.flatMap((_,v)=>bits>>v&1?[v]:[]);
      if(opening.some(v=>bombs[v] || clues[v]===0 && ns[v].some(u=>!(bits>>u&1)))) continue;
      const visible=ns.map((_,v)=>bits>>v&1?clues[v]:-1);
      for(;;) {
        const possible=layouts.filter(layout=>layout.filter(Boolean).length===mines && visible.every((n,v)=>
          n<0 || !layout[v] && ns[v].filter(u=>layout[u]).length===n));
        const safe=ns.flatMap((_,v)=>visible[v]<0 && possible.every(layout=>!layout[v])?[v]:[]);
        if(!safe.length) break;
        for(const v of safe) visible[v]=clues[v];
      }
      if(visible.filter(n=>n>=0).length===size-mines) expected.add(`${mask}:${opening}`);
    }
  }
  const actual=[...engine.enumerateNoGuess({w,h})].map(board=>
    `${board.bombs.reduce((bits,mine,i)=>bits+(Number(mine)<<i),0)}:${board.opening}`);
  assert.equal(new Set(actual).size,actual.length);
  assert.deepEqual(new Set(actual),expected);
  assert.deepEqual([...engine.enumerateNoGuess({w,h},{accept:()=>false})],[]);
});


test('高峰值生长未达标时继续搜索并保留已认证候选', () => {
  const p={w:5,h:13,minPeakClues:24,minAverage:1,minMultiPercent:0};
  const generator=engine.generate(p,9);
  const results=Array.from({length:6},()=>generator.next().value);
  const [previous,current]=results.slice(-2);
  assert.ok(current.constructed>previous.constructed);
  assert.ok(current.candidate);
  assert.deepEqual(engine.verify(current.candidate.board,p,{certify:true}),current.candidate.report);
});


test('数字草稿精确列出总雷数，包括取值之间有空档的局面', () => {
  const p={w:4,h:4};
  const visible=[-1,-1,-1,-1,-1,3,-1,2,1,-1,-1,2,-1,1,1,-1];
  assert.deepEqual(engine.possibleMineTotals({...p,mines:4},visible),{status:'complete',values:[3,5,6]});
  assert.deepEqual(engine.possibleMineTotals({w:3,h:1},[-1,2,-1]),{status:'complete',values:[2]});
  assert.deepEqual(engine.possibleMineTotals({w:3,h:1},[2,-1,-1]),{status:'invalid'});
  assert.deepEqual(engine.possibleMineTotals({w:3,h:1},[-1,-1,-1]),{status:'complete',values:[0,1,2,3]});
  assert.deepEqual(engine.possibleMineTotals(p,visible,0),{status:'budget'});
});


test('5×5 高峰值搜索从随机相消结构得到已认证的强候选', () => {
  const p={w:5,h:5,minPeakClues:11,minAverage:1,minMultiPercent:0};
  const rounds=engine.generate(p,1,undefined,{originalTarget:true});
  let result;
  for(let round=0;round<100;round++) {
    result=rounds.next().value;
    assert.equal(result.target.peak,11);
    if(result.board || result.candidate?.report.clues>=9) break;
  }
  const {board,report}=result.board ? result : result.candidate;
  assert.ok(report.clues>=9,`实际认证峰值为 ${report.clues}`);
  assert.deepEqual(engine.verify(board,p,{certify:true}),report);
});


test('有界随机抽样跳过无法均分的末尾值', () => {
  const {random}=require('../../engine/board')();
  // 这个状态的第一次抽样为 2^32 − 1，无法均分到三个区间。
  const seed=0x37f1bbb3, raw=random(seed), bounded=random(seed);
  assert.equal(raw(2**32),2**32-1);
  const span=Math.floor(2**32/3);
  assert.equal(bounded(3),Math.floor(raw(2**32)/span));
  assert.equal(bounded(2**32),raw(2**32));
});


test('10×10 峰值 30 从不同种子生成的雷位不局限于两个对称类', () => {
  const p={w:10,h:10,minPeakClues:30}, layouts=new Set(), openings=new Set();
  function symmetricKey(cells) {
    const keys=[];
    for(const mirror of [false,true]) for(let turns=0;turns<4;turns++) {
      const rotated=[];
      for(const [v,value] of cells.entries()) {
        let x=mirror?9-v%10:v%10, y=Math.floor(v/10);
        for(let turn=0;turn<turns;turn++) [x,y]=[9-y,x];
        rotated[x+10*y]=value;
      }
      keys.push(rotated.join(','));
    }
    return keys.sort()[0];
  }
  for(const seed of [2,3,8]) {
    const generator=engine.generate(p,seed,undefined,{originalTarget:seed===3});
    let result;
    for(let i=0;i<70 && !result?.board;i++) result=generator.next().value;
    assert.ok(result?.board,`种子 ${seed} 未生成棋局`);
    const {board,report}=result;
    assert.equal(report.openingMinimum,true);
    assert.ok(engine.generationRanking(p).fits(report));
    assert.deepEqual(engine.verify(board,p,{certify:true}),report);
    layouts.add(symmetricKey(board.bombs));
    openings.add(symmetricKey(engine.opening(board)));
  }
  assert.ok(layouts.size>2,`棋局仅有 ${layouts.size} 种非对称布局`);
  assert.ok(openings.size>2,`开局仅有 ${openings.size} 种非对称局面`);
});


test('10×10 峰值 30 优先认证首步没有短解的密排棋局', () => {
  const p={w:10,h:10,minPeakClues:30};
  const rounds=engine.generate(p,2,undefined,{originalTarget:true});
  let result;
  for(let i=0;i<50 && !result?.board;i++) result=rounds.next().value;
  assert.ok(result?.board,'未找到达标棋局');
  assert.equal(result.route,'dense-transfer');
  assert.ok(result.constructed<=30,`送交完整认证的布局有 ${result.constructed} 个`);
  assert.ok(engine.generationRanking(p).fits(result.report));
  assert.deepEqual(engine.verify(result.board,p,{certify:true}),result.report);
});
