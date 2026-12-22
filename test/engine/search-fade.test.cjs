'use strict';
// 开局后的成功提示几秒后渐隐并隐藏，不一直遮挡棋盘；搜索进度与错误提示保持显示。
const test=require('node:test');
const assert=require('node:assert/strict');
const makeView=require('../../features/generation/view');

function fixture() {
  const timers=[];
  const el=()=>({hidden:true,textContent:'',dataset:{},classList:{set:new Set(),add(c){this.set.add(c);},remove(c){this.set.delete(c);},contains(c){return this.set.has(c);}}});
  const els={status:el(),searchCard:el()};
  const view=makeView({$:id=>els[id],fields:[],timers:{setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimeout:id=>{if(timers[id-1]) timers[id-1].fn=null;}}});
  const run=()=>{const pending=timers.splice(0);for(const t of pending) t.fn?.();};
  return {els,view,run,timers};
}

test('成功提示先停留，再渐隐，最后隐藏',()=>{
  const {els,view,run,timers}=fixture();
  view.saySearch('已开局','success');
  assert.equal(els.searchCard.hidden,false);
  assert.ok(timers.length===1 && timers[0].ms===1000,'先停留 1 秒');
  run();
  assert.ok(els.searchCard.classList.contains('fading'),'开始渐隐');
  assert.equal(els.searchCard.hidden,false);
  run();
  assert.equal(els.searchCard.hidden,true,'渐隐结束后隐藏');
  assert.ok(!els.searchCard.classList.contains('fading'));
});

test('进度和错误提示不渐隐；新提示会取消正在进行的渐隐',()=>{
  const {els,view,run,timers}=fixture();
  view.saySearch('已搜索 3 轮');
  view.saySearch('出错','error');
  assert.equal(timers.length,0);
  view.saySearch('已开局','success');
  run();
  view.saySearch('正在构造开局');
  assert.ok(!els.searchCard.classList.contains('fading'));
  run();
  assert.equal(els.searchCard.hidden,false,'后来的提示不被旧计时隐藏');
});
