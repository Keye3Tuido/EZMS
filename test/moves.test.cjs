const assert=require('node:assert/strict');
const test=require('node:test');
const {setTimeout:wait}=require('node:timers/promises');
const {harness,started}=require('./pure-harness.cjs');

// ===== 批量作答：checkMoves / applyMoves =====
// 8×6 棋盘：A1=0, B1=1, B2=9, C3=18（雷）, E3=20（雷）。

test('checkMoves 三格全对：返回凭据，零点击，局面与事件不变',async()=>{
  const {mode,calls,game}=await started();
  const events=[];
  for(const type of ['wrong','marked','unflagged','committing']) mode.api.on(type,d=>events.push(type));
  const r=await mode.api.checkMoves('left',['B1','B2','D1']);
  assert.equal(r.ok,true);
  assert.match(r.token,/^m_/);
  assert.equal(calls.click.length,0);
  assert.equal(calls.applied,undefined);
  assert.equal(game().manual,undefined);
  assert.deepEqual(events,[]);
  assert.equal(mode.api.state().wrong,0);
});

test('checkMoves 最后一格错：整条 wrong，无凭据，无点击，错误计数不变',async()=>{
  const {mode,calls}=await started();
  const r=await mode.api.checkMoves('left',['B1','B2','C3']);
  assert.deepEqual(r,{ok:false,reason:'wrong'});
  assert.equal(calls.click.length,0);
  assert.equal(calls.applied,undefined);
  assert.equal(mode.api.state().wrong,0);
  assert.deepEqual(await mode.api.checkMoves('right',['C3','B1']),{ok:false,reason:'wrong'});
});

test('checkMoves 非法输入整条 invalid：越界、格式、空数组、按键、非字符串',async()=>{
  const {mode}=await started();
  for(const [button,cells] of [['left',['B1','C0']],['left',['B1','I1']],['left',['B1','A7']],['left',['B1','1B']],
    ['left',['B1','B01']],['left',[]],['left','B1'],['up',['B1']],['left',['B1',1]],['left',[' B1']]])
    assert.deepEqual(await mode.api.checkMoves(button,cells),{ok:false,reason:'invalid'},JSON.stringify([button,cells]));
  assert.equal((await mode.api.checkMoves('left',['b1','h6'])).ok,true);
});

test('checkMoves 首局未开局为 loading；操作进行中为 busy',async()=>{
  const h=harness();
  assert.deepEqual(await h.mode.api.checkMoves('left',['B1']),{ok:false,reason:'loading'});
  assert.deepEqual(await h.mode.api.applyMoves('m_1'),{ok:false,reason:'loading'});
  const b=await started({busy:()=>true});
  assert.deepEqual(await b.mode.api.checkMoves('left',['B1']),{ok:false,reason:'busy'});
});

test('applyMoves 整条落标一次，凭据用后即 stale；并发同一凭据最多成功一次',async()=>{
  const {mode,calls,game}=await started();
  const {token}=await mode.api.checkMoves('left',['B1','B2']);
  const results=await Promise.all([mode.api.applyMoves(token),mode.api.applyMoves(token)]);
  assert.deepEqual(results.map(r=>r.ok).sort(),[false,true]);
  assert.equal(results.find(r=>!r.ok).reason,'stale');
  assert.equal(calls.applied.length,1);
  assert.deepEqual([...game().manual.marked.keys()],[1,9]);
  assert.deepEqual(await mode.api.applyMoves(token),{ok:false,reason:'stale'});
});

test('applyMoves 参数无效为 invalid，不存在的凭据为 stale',async()=>{
  const {mode}=await started();
  for(const bad of [undefined,'',5,null]) assert.deepEqual(await mode.api.applyMoves(bad),{ok:false,reason:'invalid'});
  assert.deepEqual(await mode.api.applyMoves('m_999'),{ok:false,reason:'stale'});
});

test('查询通过后修改原坐标数组，执行仍按查询时的坐标',async()=>{
  const {mode,calls}=await started();
  const cells=['B1','B2'];
  const {token}=await mode.api.checkMoves('left',cells);
  cells.length=0; cells.push('C3');
  assert.equal((await mode.api.applyMoves(token)).ok,true);
  assert.deepEqual(calls.applied[0],[{cells:[1],kind:'safe'},{cells:[9],kind:'safe'}]);
});

test('查询通过后局面变化（旗子、红标、换局）：旧凭据 stale 且不落标',async()=>{
  for(const change of [g=>g.flags.add(20),g=>{g.manual={marked:new Map([[0,'safe']]),done:false};},g=>{g.visible[40]=0;}]) {
    const {mode,calls,game}=await started();
    const {token}=await mode.api.checkMoves('left',['B1']);
    change(game());
    assert.deepEqual(await mode.api.applyMoves(token),{ok:false,reason:'stale'});
    assert.equal(calls.applied,undefined);
  }
  const h=await started();
  const {token}=await h.mode.api.checkMoves('left',['B1']);
  h.mode.finished();
  await wait(5);
  assert.deepEqual(await h.mode.api.applyMoves(token),{ok:false,reason:'stale'});
});

test('查询期间局面变化：返回 stale，不据旧局面判错',async()=>{
  const h=await started();
  h.round.judgment=g=>{g.flags.add(30);return {status:'complete',state:Array(48).fill('mine')};};
  assert.deepEqual(await h.mode.api.checkMoves('left',['B1']),{ok:false,reason:'stale'});
});

test('核对未完成或失败：不据此判错，返回 error，busy 时返回 busy',async()=>{
  const h=await started();
  h.round.judgment=()=>null;
  assert.deepEqual(await h.mode.api.checkMoves('left',['C3']),{ok:false,reason:'error'});
  h.round.judge=()=>Promise.reject(new Error('boom'));
  const quiet=console.error; console.error=()=>{};
  try {assert.deepEqual(await h.mode.api.checkMoves('left',['B1']),{ok:false,reason:'error'});} finally {console.error=quiet;}
  let isBusy=false;
  const b=await started({busy:()=>isBusy});
  b.round.judge=()=>{isBusy=true;return Promise.resolve(null);};
  assert.deepEqual(await b.mode.api.checkMoves('left',['B1']),{ok:false,reason:'busy'});
});

test('执行失败返回 error，凭据被消费',async()=>{
  const h=await started();
  const {token}=await h.mode.api.checkMoves('left',['B1']);
  h.round.applyMoves=()=>{throw new Error('boom');};
  const quiet=console.error; console.error=()=>{};
  try {assert.deepEqual(await h.mode.api.applyMoves(token),{ok:false,reason:'error'});} finally {console.error=quiet;}
  assert.deepEqual(await h.mode.api.applyMoves(token),{ok:false,reason:'stale'});
});

test('重复坐标保留；已确认的格全部无效果为 noop',async()=>{
  const {mode,calls}=await started();
  const {token}=await mode.api.checkMoves('left',['B1','B1','B2','B1']);
  await mode.api.applyMoves(token);
  assert.deepEqual(calls.applied[0],[{cells:[1],kind:'safe'},{cells:[9],kind:'safe'}]);
  assert.deepEqual(await mode.api.checkMoves('left',['B1','B2']),{ok:false,reason:'noop'});
});

test('右键拔旗：与手动一致，后一步看到前一步的结果；左键点旗格点错',async()=>{
  const h=await started();
  h.game().flags.add(18);
  const r=await h.mode.api.checkMoves('right',['C3']);
  assert.equal(r.ok,true);
  await h.mode.api.applyMoves(r.token);
  assert.deepEqual(h.calls.applied[0],[{unflag:18}]);
  assert.equal(h.game().flags.has(18),false);
  const g=await started();
  g.game().flags.add(18);
  assert.deepEqual(await g.mode.api.checkMoves('left',['C3']),{ok:false,reason:'wrong'});
});

test('右键先拔旗再标同一格：同一指令内按顺序生效',async()=>{
  const h=await started();
  h.game().flags.add(18);
  const r=await h.mode.api.checkMoves('right',['C3','C3','C3']);
  await h.mode.api.applyMoves(r.token);
  assert.deepEqual(h.calls.applied[0],[{unflag:18},{cells:[18],kind:'mine'}]);
});

test('数字联动：点数字按游戏规则确认周围格，错误联动整条 wrong',async()=>{
  const numberAction=(ns,visible,flags,i)=>i===0?{kind:'flag',cells:[18,20]}:i===2?{kind:'open',cells:[1,18]}:null;
  const h=await started({numberAction});
  h.game().visible[0]=2; h.game().visible[2]=1;
  const ok=await h.mode.api.checkMoves('right',['A1']);
  await h.mode.api.applyMoves(ok.token);
  assert.deepEqual(h.calls.applied[0],[{cells:[18,20],kind:'mine'}]);
  const bad=await started({numberAction});
  bad.game().visible[2]=1;
  assert.deepEqual(await bad.mode.api.checkMoves('left',['B1','C1']),{ok:false,reason:'wrong'});
});

test('中途标齐而坐标未用完：整条 invalid；恰好最后一格标齐则成功',async()=>{
  const h=await started({targets:[1,9]});
  assert.deepEqual(await h.mode.api.checkMoves('left',['B1','B2','D1']),{ok:false,reason:'invalid'});
  const r=await h.mode.api.checkMoves('left',['B1','B2']);
  assert.equal(r.ok,true);
  await h.mode.api.applyMoves(r.token);
  assert.equal(h.game().manual.done,true);
});
