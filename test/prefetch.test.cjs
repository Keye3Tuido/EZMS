const assert=require('node:assert/strict');
const test=require('node:test');
const {setTimeout:wait}=require('node:timers/promises');
const makeGamePrefetch=require('../features/game/prefetch.js');

// 假生成线程：start 时记录请求，由测试手动触发 onCandidate。
function setup(options={}) {
  const pools=[], picks=[];
  const makePool=opts=>{
    let candidate;
    const pool={opts,start(p) {candidate={board:{w:p.w,h:p.h},report:{},p};},stop(){},get candidate(){return candidate;}};
    pools.push(pool);
    return pool;
  };
  const pick=()=>{const p={w:7,h:7,level:'normal',n:picks.length};picks.push(p);return p;};
  const prefetch=makeGamePrefetch({makePool,poolOptions:{openWorker:code=>code},pick,settle:50,firstSettle:0,...options});
  return {prefetch,pools,picks};
}

test('next 在候选到达前等待，到达后兑现同一候选',async()=>{
  const {prefetch,pools,picks}=setup();
  let got;
  const promise=prefetch.next().then(candidate=>{got=candidate;});
  await wait(10);
  assert.equal(got,undefined);
  prefetch.prepare();
  await wait(10);
  pools[0].opts.onCandidate();
  await promise;
  assert.equal(got.p,picks[0]);
});

test('首次用 firstSettle，之后用 settle',async()=>{
  const {prefetch,pools}=setup();
  prefetch.prepare();
  await wait(10);
  pools[0].opts.onCandidate();
  await prefetch.next();
  prefetch.prepare();
  await wait(10);
  let done=false;
  const promise=prefetch.next().then(()=>{done=true;});
  pools[1].opts.onCandidate();
  await wait(20);
  assert.equal(done,false);
  await wait(60);
  assert.equal(done,true);
  await promise;
});

test('每次 prepare 调用一次 pick',async()=>{
  const {prefetch,picks}=setup();
  prefetch.prepare();prefetch.prepare();prefetch.prepare();
  await wait(10);
  assert.equal(picks.length,3);
});

test('取核心分片失败时不带分片照常生成',async()=>{
  const coreShards={count:()=>1,pick:()=>Promise.reject(new Error('分片载入失败'))};
  const errors=[], log=console.error;
  console.error=error=>errors.push(error);
  try {
    const {prefetch,pools}=setup({coreShards,pick:()=>({w:7,h:7,level:'weighted'})});
    prefetch.prepare();
    await wait(10);
    assert.equal(pools.length,1,'应照常启动生成线程');
    assert.equal(pools[0].opts.openWorker('x'),'x','不应带分片');
    pools[0].opts.onCandidate();
    const candidate=await prefetch.next();
    assert.equal(candidate.p.level,'weighted');
    assert.equal(errors.length,1);
  } finally {console.error=log;}
});
