const test=require('node:test');
const assert=require('node:assert/strict');
const {limit,longFiles,reverseDependencies}=require('../scripts/check-architecture.cjs');

test(`代码文件都不超过 ${limit} 行`,()=>{
  assert.deepEqual(longFiles(),[]);
});

test('页面脚本只依赖同层或更低层的模块',()=>{
  assert.deepEqual(reverseDependencies(),[]);
});
