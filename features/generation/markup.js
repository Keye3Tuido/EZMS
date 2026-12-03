'use strict';

const generationMarkup = {
  'generation-settings': `
    <form id="settings" class="settings" autocomplete="off" novalidate aria-label="棋局设置">
      <label>宽度<input id="width" type="number" min="1" value="5" required></label>
      <label>高度<input id="height" type="number" min="1" value="5" required></label>
      <div class="form-actions"><button id="generate" class="primary" type="submit">生成棋局</button><button id="cancel" type="button" class="is-inactive" aria-hidden="true" disabled>取消</button></div>
      <fieldset id="difficultyLevel" class="level-switch">
        <legend>难度</legend>
        <label title="优先各轮推理代价之和最高的棋局"><input id="levelNormal" type="radio" name="level" value="normal" checked>普通</label>
        <label title="在各轮代价之和与最难一轮之间折中，每次搜索随机取折中程度"><input id="levelHard" type="radio" name="level" value="hard">困难</label>
        <label title="优先最难一轮推理代价最高的棋局"><input id="levelExtreme" type="radio" name="level" value="extreme">极难</label>
      </fieldset>
    </form>
`,
  'start-candidate': `
          <button id="useCandidate" type="button" class="primary start-candidate" aria-describedby="status" disabled><svg class="icon" aria-hidden="true"><use href="#play"/></svg>开局</button>
`,
  'search-card': `
          <div id="searchCard" class="board-card search-card" hidden>
            <div class="search-summary">
              <p id="status" class="status" role="status" tabindex="0"></p>
            </div>
          </div>
`
};
