'use strict';

const generationMarkup = {
  'generation-settings': `
    <form id="settings" class="settings" autocomplete="off" novalidate aria-label="棋局设置">
      <label>宽度<input id="width" type="number" min="1" value="5" required></label>
      <label>高度<input id="height" type="number" min="1" value="5" required></label>
      <div class="form-actions"><button id="generate" class="primary" type="submit">生成棋局</button><button id="cancel" type="button" class="is-inactive" aria-hidden="true" disabled>取消</button></div>
      <fieldset id="difficultyLevel" class="level-switch">
        <legend>难度</legend>
        <label title="只靠数字之间相加相减就能解完，整局需要动脑的地方尽量多"><input id="levelNormal" type="radio" name="level" value="normal" checked>普通</label>
        <label title="数字两两相连成链或成网，没有被三个数字同时围住的格；一步要同时看的数字尽量多"><input id="levelNetwork" type="radio" name="level" value="network">网络</label>
        <label title="有的地方要把一个数字的条件算两遍才能推出，这样的步骤尽量多"><input id="levelWeighted" type="radio" name="level" value="weighted">权解</label>
        <label title="有的地方要用到“雷数只能是整数”才能推出，这样的步骤尽量多"><input id="levelInteger" type="radio" name="level" value="integer">数推</label>
        <label title="数字排得很密，一步推理里被三个以上数字同时围住的格尽量多"><input id="levelDense" type="radio" name="level" value="dense">密排</label>
      </fieldset>
    </form>
`,
  'start-candidate': `
          <button id="useCandidate" type="button" class="primary start-candidate" aria-describedby="status candidateHint" disabled><svg class="icon" aria-hidden="true"><use href="#play"/></svg>开局</button>
          <p id="candidateHint" class="start-hint">搜索越久，棋局可能越难</p>
`,
  'search-card': `
          <div id="searchCard" class="board-card search-card" hidden>
            <div class="search-summary">
              <p id="status" class="status" role="status" tabindex="0"></p>
            </div>
          </div>
`
};
