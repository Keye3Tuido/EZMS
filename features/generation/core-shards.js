'use strict';

// 核心分片（engine/cores/shards）：每次权解档搜索随机加载一片，交给生成线程；加载过的分片留在内存里复用。
// 页面用 <script> 加载分片文件，直接打开 index.html、网站和安卓离线缓存都适用。加载失败时返回 undefined，
// 搜索只用始终加载的核心块。
function makeCoreShards({names=[],random=Math.random,load=loadCoreShard}={}) {
  const loading=new Map();
  function get(name) {
    if(!loading.has(name)) loading.set(name,load(name).catch(()=>{loading.delete(name);}));
    return loading.get(name);
  }
  // 随机取一片；没有分片时返回 undefined。
  async function pick() {
    if(!names.length) return;
    return get(names[Math.floor(random()*names.length)%names.length]);
  }
  return {pick,count:()=>names.length};
}

function loadCoreShard(name) {
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=`engine/cores/shards/${name}.js`;
    script.onload=()=>{script.remove();const block=globalThis.coreShards?.[name];block ? resolve(block) : reject(new Error(name));};
    script.onerror=()=>{script.remove();reject(new Error(name));};
    document.head.append(script);
  });
}

if(typeof module!=='undefined') module.exports=makeCoreShards;
