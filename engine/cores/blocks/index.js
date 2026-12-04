'use strict';

// 全部核心块（Node 端），按加入顺序；由 scripts/cores/add-block.cjs 维护，页面端由 index.html 逐个加载。
module.exports=[
  require('./weighted-walk-20261204'),
  require('./weighted-enum6-20261204'),
  require('./weighted-scan-20261204'),
];
