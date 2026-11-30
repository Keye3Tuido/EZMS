'use strict';

const seedMarkup = {
  'seed-buttons': `
      <button type="button" id="importPosition"><svg class="icon" aria-hidden="true"><use href="#importIcon"/></svg>导入种子</button>
      <button type="button" id="exportPosition"><svg class="icon" aria-hidden="true"><use href="#exportIcon"/></svg>导出种子</button>
      <span id="draftCheckStatus" class="status" role="status" hidden></span>
      <button type="button" id="cancelDraftCheck" aria-describedby="draftCheckStatus" hidden>取消核对</button>
`,
  'seed-dialog': `
  <dialog id="seedDialog" aria-labelledby="seedDialogTitle">
    <div class="dialog-head"><h2 id="seedDialogTitle"></h2><button type="button" id="closeSeedDialog" class="icon-button" title="关闭" aria-label="关闭种子窗口"><svg class="icon" aria-hidden="true"><use href="#closeIcon"/></svg></button></div>
    <form id="seedForm">
      <label>局面种子<textarea id="positionSeedText" rows="4" spellcheck="false" autocomplete="off" autocapitalize="off"></textarea></label>
      <p id="seedFeedback" class="status" role="status" tabindex="-1"></p>
      <div class="dialog-actions"><button type="button" id="copyPosition">复制种子</button><button type="submit" class="primary" id="confirmImport">导入</button></div>
    </form>
  </dialog>
`
};
