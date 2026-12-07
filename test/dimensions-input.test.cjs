const assert=require('node:assert/strict');
const test=require('node:test');
const makeDimensionsReader=require('../board/dimensions-input');

function reader(values) {
  const focused=[];
  const $=id=>({valueAsNumber:values[id],focus:()=>focused.push(id)});
  return {read:makeDimensionsReader({$,dimensionsOk:()=>true}),focused};
}

test('生成棋局时边长低于下限被拒绝，并聚焦对应输入',()=>{
  const {read,focused}=reader({width:6,height:6});
  assert.deepEqual(read('width','height',6),{w:6,h:6});
  const narrow=reader({width:5,height:9});
  assert.throws(()=>narrow.read('width','height',6),/宽度至少为 6。/);
  assert.deepEqual(narrow.focused,['width']);
  const short=reader({width:9,height:5});
  assert.throws(()=>short.read('width','height',6),/高度至少为 6。/);
  assert.deepEqual(short.focused,['height']);
});

test('不传下限时仍允许小于生成下限的尺寸，供编辑器自定草稿使用',()=>{
  const {read}=reader({width:3,height:1});
  assert.deepEqual(read('width','height'),{w:3,h:1});
  assert.deepEqual(read('width','height',1),{w:3,h:1});
});

test('小于下限的尺寸仍先按正整数校验，非整数与零给出原提示',()=>{
  const zero=reader({width:0,height:5});
  assert.throws(()=>zero.read('width','height',6),/宽度须为正整数。/);
  const fractional=reader({width:5.5,height:5});
  assert.throws(()=>fractional.read('width','height',6),/宽度须为正整数。/);
});
