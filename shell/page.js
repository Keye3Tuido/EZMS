'use strict';

// Classic scripts supply local markup so the page also works when opened from disk.
// 各功能的标记由 app.js 传入，外壳不直接依赖功能模块。
function mountGamePage(document,features) {
  for(const sections of features) {
    for(const [id,html] of Object.entries(sections)) {
      const slot=document.getElementById(`slot-${id}`);
      slot.innerHTML=html;
      slot.replaceWith(slot.content);
    }
  }
}
