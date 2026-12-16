'use strict';

// 预生成下一局：按 pick() 给出的档位和尺寸，用游戏的生成线程在后台备好一局，供 next() 取用。
// 与游戏的生成相同：线程给出通过无猜认证的候选后，再搜片刻，取最接近本档目标的一局。
// 首次 prepare 用 firstSettle（默认不等），之后用 settle，让后台有时间多搜。
function makeGamePrefetch({makePool,poolOptions,coreShards,pick,settle=1200,firstSettle=0}) {
  let prepared, waiting, first=true;

  function deliver(candidate) {
    if(waiting) {const resolve=waiting;waiting=undefined;resolve(candidate);}
    else prepared=candidate;
  }

  async function prepare() {
    const p=pick(), delay=first?firstSettle:settle;
    first=false;
    // 核心分片载入失败时不带分片照常生成，否则这一局永远备不好。
    let block;
    if(p.level==='weighted' && coreShards?.count()) {
      try {block=await coreShards.pick();} catch(error) {console.error(error);}
    }
    const shard=block?`coreBlocks.push(${JSON.stringify(block)});\n`:'';
    let timer, delivered=false;
    const pool=makePool({...poolOptions,openWorker:code=>poolOptions.openWorker(shard+code),
      onChange(){},onStart(){},onProgress(){},
      onCandidate() {timer??=setTimeout(()=>finish(pool.candidate),delay);},
      onResult:(result,resultP)=>finish({...result,p:resultP}),
      onFailure:(_kind,_detail,candidate)=>candidate ? finish(candidate) : setTimeout(prepare,1000)});
    function finish(candidate) {
      if(delivered) return;
      delivered=true;
      clearTimeout(timer);
      pool.stop(true);
      deliver(candidate);
    }
    pool.start(p);
  }

  // 有已备好的候选就立即兑现，否则等到下一个候选。
  function next() {
    if(!prepared) return new Promise(resolve=>{waiting=resolve;});
    const candidate=prepared;
    prepared=undefined;
    return Promise.resolve(candidate);
  }

  return {prepare:()=>{void prepare();},next};
}

if(typeof module!=='undefined') module.exports=makeGamePrefetch;
