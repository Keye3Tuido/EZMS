const test=require('node:test');
const assert=require('node:assert/strict');
const {enumerateJunctions,analyzeModule,tableSource,tableFile}=require('../scripts/build-junction-table.cjs');
const junctionTable=require('../engine/junction-table');

test('集合摆法表与枚举脚本的输出一致',()=>{
  assert.equal(require('node:fs').readFileSync(tableFile,'utf8'),tableSource(enumerateJunctions()));
});

test('1～8 集合共 47 种摆法，且每种摆法的数字都覆盖共同格',()=>{
  const counts=junctionTable.reduce((m,{k})=>(m[k]=(m[k]??0)+1,m),{});
  assert.deepEqual(counts,{1:1,2:5,3:9,4:13,5:10,6:6,7:2,8:1});
  for(const {owners,common} of junctionTable) {
    assert.ok(common.length>=1);
    for(const [x,y] of common) for(const [ox,oy] of owners) {
      assert.equal(Math.max(Math.abs(x-ox),Math.abs(y-oy)),1);
    }
  }
});

test('按区域雷数分析模块，与逐格穷举雷位的结论一致',()=>{
  // 同一区域的格子对模块内数字等价，区域雷数为 0 或满时整组钉死。逐格穷举验证这一点。
  let checked=0;
  for(const layout of enumerateJunctions()) {
    const {cells,scenarios}=analyzeModule(layout);
    if(cells>17) continue;
    const list=layout.regions.flatMap(region=>region.cells.map(()=>region.owners));
    const seen=new Map();
    for(let mask=0;mask<1<<cells;mask++) {
      const values=layout.owners.map(()=>0);
      for(const [i,owners] of list.entries()) if(mask>>i&1) for(const o of owners) values[o]++;
      const key=values.join(',');
      const entry=seen.get(key)??{and:-1,or:0,layouts:0};
      entry.and&=mask; entry.or|=mask; entry.layouts++;
      seen.set(key,entry);
    }
    assert.equal(seen.size,scenarios.length);
    for(const scenario of scenarios) {
      const {and,or,layouts}=seen.get(scenario.values.join(','));
      let fixed=0;
      for(let i=0;i<cells;i++) fixed+=Number((and>>i&1)===(or>>i&1));
      assert.equal(fixed,scenario.fixedCells);
      assert.equal(layouts,scenario.layouts);
    }
    checked++;
  }
  assert.ok(checked>=30);
});

test('交换规则不改变模块内任何数字，且方向数等于区域数减数字数',()=>{
  for(const {k,regions,freedom,exchanges} of junctionTable) {
    // k 条数字在模块内线性无关，所以自由度恰为区域数减 k。
    assert.equal(freedom,regions.length-k);
    assert.equal(exchanges.length,freedom);
    for(const vector of exchanges) for(let i=0;i<k;i++) {
      assert.equal(regions.reduce((sum,{owners},j)=>sum+(owners.includes(i)?vector[j]:0),0),0);
    }
  }
});
