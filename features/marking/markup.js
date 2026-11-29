'use strict';

const markingMarkup = {
  'mark-history': `
          <div id="markHistory" class="mark-history is-inactive" aria-hidden="true">
            <button type="button" id="undoMark" class="icon-button" title="撤销记号" aria-label="撤销记号"><svg class="icon" aria-hidden="true"><use href="#undoIcon"/></svg></button>
            <button type="button" id="redoMark" class="icon-button" title="重做记号" aria-label="重做记号"><svg class="icon" aria-hidden="true"><use href="#redoIcon"/></svg></button>
          </div>
`,
  'mark-launcher': `
    <button type="button" id="markMenu" class="orb launcher" title="蓝色记号（长按清空）" aria-label="蓝色记号" aria-expanded="false" aria-controls="markFlower"><svg class="icon" aria-hidden="true"><use href="#pen"/></svg></button>
`,
  'mark-menu': `
  <div id="markFlower" class="radial marking" role="group" aria-label="蓝色记号工具" inert>
    <svg class="radial-track" viewBox="-134 -138 268 240" aria-hidden="true"><defs><linearGradient id="inkArc" gradientUnits="userSpaceOnUse" x1="0" y1="-93" x2="0" y2="55"><stop stop-color="#398dbe"/><stop offset="1" stop-color="#6754d0"/></linearGradient><linearGradient id="redInkArc" gradientUnits="userSpaceOnUse" x1="-65" x2="65"><stop stop-color="#d67089"/><stop offset="1" stop-color="#9b1e42"/></linearGradient></defs><path id="inkTrack" stroke="url(#inkArc)"/><path id="redInkTrack" d="M -54 -26 Q -32 0 0 0 T 54 -26" pathLength="1" stroke="url(#redInkArc)"/></svg>
  </div>
`
};
