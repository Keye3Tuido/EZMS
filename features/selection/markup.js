'use strict';

const selectionMarkup = {
  'selection-readout': `
          <dl id="selectionReadout" class="board-card selection-readout" tabindex="0" aria-label="选区信息" hidden>
            <div><dt>选区</dt><dd id="selectionTerms"></dd></div>
            <div><dt>=</dt><dd id="selectionBounds" aria-live="polite" aria-label="可能的加权雷数"></dd></div>
          </dl>
`,
  'selection-launcher': `
    <button type="button" id="selectionMenu" class="orb launcher" title="选区（长按清空）" aria-label="选区" aria-expanded="false" aria-controls="selectionFlower"><svg class="icon" aria-hidden="true"><use href="#selectionIcon"/></svg></button>
`,
  'selection-menu': `
  <div id="selectionFlower" class="radial selection-flower" role="group" aria-label="选区工具" inert>
    <svg class="radial-track" viewBox="-134 -138 268 240" aria-hidden="true"><defs><linearGradient id="selectionArc" gradientUnits="userSpaceOnUse" x1="-65" x2="65"><stop stop-color="#8c57c9"/><stop offset="1" stop-color="#e3b238"/></linearGradient></defs><path id="selectionTrack" pathLength="1" stroke="url(#selectionArc)"/></svg>
    <button type="button" id="selectionAdd" class="orb petal" aria-label="增加选区" title="增加选区" aria-pressed="false"><svg class="icon" aria-hidden="true"><use href="#selectionAddIcon"/></svg></button>
    <button type="button" id="selectionUndo" class="orb petal" aria-label="撤销选区" title="撤销选区" disabled><svg class="icon" aria-hidden="true"><use href="#undoIcon"/></svg></button>
    <button type="button" id="selectionRedo" class="orb petal" aria-label="重做选区" title="重做选区" disabled><svg class="icon" aria-hidden="true"><use href="#redoIcon"/></svg></button>
    <button type="button" id="selectionSubtract" class="orb petal" aria-label="减去选区" title="减去选区" aria-pressed="false"><svg class="icon" aria-hidden="true"><use href="#selectionSubtractIcon"/></svg></button>
  </div>
`
};
