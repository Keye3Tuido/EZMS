'use strict';

// 核心分片：Node 端全部加载；页面端只登记名字，每次权解档搜索由 features/generation/core-shards.js 随机加载一片。
// 由 scripts/cores/add-block.cjs --shards 维护。
(names=>{if(typeof module!=='undefined') module.exports=names.map(name=>require('./'+name)); else globalThis.coreShardNames=names;})([
  'weighted-scan-20261204-0',
  'weighted-scan-20261204-1',
  'weighted-scan-20261204-2',
  'weighted-scan-20261204-3',
  'weighted-scan-20261204-4',
  'weighted-scan-20261204-5',
  'weighted-scan-20261204-6',
  'weighted-scan-20261204-7',
]);
