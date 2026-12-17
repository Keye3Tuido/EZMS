'use strict';

const editorMarkup = {
  'editor-settings': `
    <form id="editorSettings" class="settings editor-settings" autocomplete="off" aria-label="编辑器尺寸" hidden>
      <label>宽度<input id="editWidth" type="number" min="1" value="5" required></label>
      <label>高度<input id="editHeight" type="number" min="1" value="5" required></label>
      <div class="form-actions"><button type="submit">调整尺寸</button><button id="blankPosition" type="button">新建空白</button><button id="copyGamePosition" type="button">从游戏复制</button></div>
    </form>
`,
  'play-position': `
      <button type="button" id="playPosition" hidden><svg class="icon" aria-hidden="true"><use href="#play"/></svg>载入游戏</button>
`,
  'editor-tools': `
          <div id="editTools" class="edit-tools" role="group" aria-label="编辑格子" hidden>
            <div class="mode-switch" role="group" aria-label="摆局方式">
              <button type="button" data-draft="mine" aria-pressed="true"><svg class="icon" aria-hidden="true"><use href="#mine"/></svg>标雷</button>
              <button type="button" data-draft="numbers" aria-pressed="false"><svg class="icon" aria-hidden="true"><use href="#formulaIcon"/></svg>标数字</button>
            </div>
            <div id="mineTools" class="edit-tools">
              <button type="button" data-edit="mine" aria-pressed="true" title="悬停格子时按 M 切换雷位"><svg class="icon" aria-hidden="true"><use href="#mine"/></svg>雷位</button>
              <button type="button" data-edit="open" aria-pressed="false" title="悬停格子时按 O 开格或盖回"><svg class="icon" aria-hidden="true"><use href="#eye"/></svg>开格</button>
              <button type="button" data-edit="question" aria-pressed="false" title="悬停格子时按 ? 标为安全问号">?</button>
              <button type="button" data-edit="flag" aria-pressed="false" title="悬停格子时按 F 插旗或拔旗"><svg class="icon" aria-hidden="true"><use href="#flag"/></svg>旗标</button>
              <p class="editor-shortcuts">
                <span>鼠标指向格子后按</span>
                <span><kbd>M</kbd> 放雷或移除</span>
                <span><kbd>O</kbd> 开格或盖回</span>
                <span><kbd>F</kbd> 插旗或拔旗</span>
                <span><kbd>?</kbd> 安全问号</span>
              </p>
            </div>
            <div id="numberTools" class="number-tools" hidden>
              <label>总雷数<select id="draftMines" aria-describedby="draftMineStatus" disabled></select></label>
              <span id="draftMineStatus" role="status"></span>
              <div id="digitPalette" class="digit-palette" role="group" aria-label="填入数字" title="悬停格子时按 0–8 填入数字，按 ? 标安全问号，按 Delete 盖回"></div>
              <p class="editor-shortcuts">
                <span>鼠标指向格子后按</span>
                <span><kbd>0–8</kbd> 填入数字</span>
                <span><kbd>?</kbd> 安全问号</span>
                <span><kbd>Delete</kbd> 或 <kbd>Backspace</kbd> 盖回格子</span>
              </p>
            </div>
          </div>
`,
  'editor-proof-launcher': `
    <button type="button" id="draftProof" class="orb launcher" title="显示推导" aria-label="显示推导" aria-controls="proofPane" aria-pressed="false" hidden><svg class="icon" aria-hidden="true"><use href="#formulaIcon"/></svg></button>
`
};
